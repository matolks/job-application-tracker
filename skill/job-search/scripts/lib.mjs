// Matching logic for the job-search skill: reading the search profile,
// building search queries, pulling jobs from public company job boards,
// reading experience requirements, scoring and de-duplicating.
// No dependencies beyond Node 18. Only fetchBoard goes online.

import { US_STATES, normalizeLocation, normalizeSource } from "./catalog.mjs";

// ---------------------------------------------------------------------------
// Profile

export const DEFAULT_EXPERIENCE = {
  years: 0,
  // A posting's minimum years, compared with these, decides the band:
  // below stretchFrom is a fit, then stretch, then reach, and dropFrom or
  // more is dropped.
  stretchFrom: 2,
  reachFrom: 3,
  dropFrom: 5,
  // A reach is only kept when the rest of the job scores at least this.
  keepReachIfScore: 60,
};

const REGIONS = {
  "east coast": ["ME", "NH", "VT", "MA", "RI", "CT", "NY", "NJ", "PA", "DE", "MD", "DC", "VA", "NC", "SC", "GA", "FL"],
  "west coast": ["WA", "OR", "CA"],
  "new england": ["ME", "NH", "VT", "MA", "RI", "CT"],
  "tri-state": ["NY", "NJ", "CT"],
  midwest: ["OH", "MI", "IN", "IL", "WI", "MN", "IA", "MO", "ND", "SD", "NE", "KS"],
};

const STATE_BY_NAME = Object.fromEntries(
  Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr]),
);

function asList(value) {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value])
    .filter((v) => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
}

// One entry of the profile's location lists: "New York, NY", "FL",
// "Florida", "East Coast" or "Remote".
export function parsePlace(entry) {
  const text = entry.trim();
  const lower = text.toLowerCase();
  if (/^(remote|anywhere)$/.test(lower)) return { kind: "remote", label: "Remote" };
  if (REGIONS[lower]) return { kind: "states", states: REGIONS[lower], label: text };
  const abbr = US_STATES[text.toUpperCase()] ? text.toUpperCase() : STATE_BY_NAME[lower];
  if (abbr) return { kind: "states", states: [abbr], label: US_STATES[abbr] };
  const { location } = normalizeLocation(text);
  return { kind: "city", location, label: location };
}

export function normalizeProfile(raw) {
  const problems = [];
  const p = raw && typeof raw === "object" ? raw : {};
  const roles = p.roles ?? {};
  const locations = p.locations ?? {};
  const companies = p.companies ?? {};
  const profile = {
    about: typeof p.about === "string" ? p.about : "",
    roles: {
      titles: asList(roles.titles),
      keywords: asList(roles.keywords).map((k) => k.toLowerCase()),
      excludeTitles: asList(roles.excludeTitles).map((k) => k.toLowerCase()),
    },
    skills: asList(p.skills),
    experience: { ...DEFAULT_EXPERIENCE, ...(p.experience ?? {}) },
    locations: {
      preferred: asList(locations.preferred).map(parsePlace),
      acceptable: asList(locations.acceptable).map(parsePlace),
    },
    companies: {
      include: asList(companies.include),
      skip: asList(companies.skip),
      watch: (Array.isArray(companies.watch) ? companies.watch : []).filter(
        (w) => w && typeof w.slug === "string" && typeof w.ats === "string",
      ),
    },
    maxAgeDays: Number.isFinite(p.maxAgeDays) ? p.maxAgeDays : 30,
    includeInternships: p.includeInternships === true,
    // Co-ops are on unless turned off: they're often open to new grads.
    includeCoops: p.includeCoops !== false,
  };
  if (!profile.roles.titles.length && !profile.roles.keywords.length) {
    problems.push("roles.titles or roles.keywords needs at least one entry.");
  }
  if (!profile.skills.length) problems.push("skills is empty, so matches can't be checked against your skills.");
  if (!profile.locations.preferred.length && !profile.locations.acceptable.length) {
    problems.push("locations.preferred is empty, so every location will count.");
  }
  for (const w of profile.companies.watch) {
    if (!BOARD_ATS.includes(w.ats.toLowerCase())) {
      problems.push(`companies.watch: "${w.ats}" for ${w.name ?? w.slug} isn't one of ${BOARD_ATS.join(", ")}.`);
    }
  }
  const e = profile.experience;
  if (!(e.stretchFrom <= e.reachFrom && e.reachFrom <= e.dropFrom)) {
    problems.push("experience needs stretchFrom <= reachFrom <= dropFrom.");
  }
  return { profile, problems };
}

// Fields that "edit" can add to or remove from, and the ones it can set.
export const LIST_FIELDS = [
  "roles.titles",
  "roles.keywords",
  "roles.excludeTitles",
  "skills",
  "locations.preferred",
  "locations.acceptable",
  "companies.include",
  "companies.skip",
];
export const SET_FIELDS = {
  about: "text",
  "experience.years": "number",
  "experience.stretchFrom": "number",
  "experience.reachFrom": "number",
  "experience.dropFrom": "number",
  "experience.keepReachIfScore": "number",
  maxAgeDays: "number",
  includeInternships: "boolean",
  includeCoops: "boolean",
};

function getPath(obj, dotted) {
  return dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);
}

function setPath(obj, dotted, value) {
  const keys = dotted.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (!o[k] || typeof o[k] !== "object" || Array.isArray(o[k])) o[k] = {};
    o = o[k];
  }
  o[keys.at(-1)] = value;
}

// Two list entries are the same if they match ignoring case, or, for
// locations, if they name the same place ("boston" and "Boston, MA").
function sameEntry(field, a, b) {
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true;
  if (!field.startsWith("locations.")) return false;
  return parsePlace(a).label.toLowerCase() === parsePlace(b).label.toLowerCase();
}

// Apply plain changes to a raw profile object and say what changed.
// ops: [{ op: "add" | "remove", field, value }, { op: "set", field, value },
//       { op: "watch", ats, slug, name }, { op: "unwatch", slug }]
// "remove" with field "*" removes the value from every list it's in, for
// requests like "drop remote" that don't say which list.
// Returns { profile, changes, unchanged }. Throws on an unknown field or a
// value of the wrong type. The input object isn't modified.
export function editProfile(raw, ops) {
  const profile = structuredClone(raw && typeof raw === "object" ? raw : {});
  const changes = [];
  const unchanged = [];
  for (const { op, field, value, ats, slug, name } of ops) {
    if (op === "add" || op === "remove") {
      const fields = op === "remove" && field === "*" ? LIST_FIELDS : [field];
      if (!fields.every((f) => LIST_FIELDS.includes(f))) {
        throw new Error(`Can't ${op} "${field}". Lists that can change: ${LIST_FIELDS.join(", ")}.`);
      }
      const text = String(value ?? "").trim();
      if (!text) throw new Error(`Nothing to ${op} for ${field}.`);
      let hit = false;
      for (const f of fields) {
        const list = asList(getPath(profile, f));
        if (op === "add") {
          if (list.some((v) => sameEntry(f, v, text))) {
            unchanged.push(`${f} already has ${text}`);
          } else {
            setPath(profile, f, [...list, text]);
            changes.push(`+ ${f}: ${text}`);
          }
          hit = true;
        } else {
          const kept = list.filter((v) => !sameEntry(f, v, text));
          if (kept.length !== list.length) {
            setPath(profile, f, kept);
            for (const v of list.filter((x) => !kept.includes(x))) changes.push(`- ${f}: ${v}`);
            hit = true;
          }
        }
      }
      if (op === "remove" && !hit) unchanged.push(`${text} isn't in ${field === "*" ? "the profile" : field}`);
    } else if (op === "set") {
      const kind = SET_FIELDS[field];
      if (!kind) throw new Error(`Can't set "${field}". Settable: ${Object.keys(SET_FIELDS).join(", ")}.`);
      let next;
      if (kind === "number") {
        next = Number(value);
        if (!Number.isFinite(next) || next < 0) throw new Error(`${field} needs a number of 0 or more, not "${value}".`);
      } else if (kind === "boolean") {
        if (!["true", "false", true, false].includes(value)) throw new Error(`${field} needs true or false, not "${value}".`);
        next = value === true || value === "true";
      } else {
        next = String(value ?? "").trim();
      }
      const before = getPath(profile, field);
      if (before === next) {
        unchanged.push(`${field} is already ${next}`);
      } else {
        setPath(profile, field, next);
        changes.push(`~ ${field}: ${before === undefined ? "(default)" : before} -> ${next}`);
      }
    } else if (op === "watch") {
      const a = String(ats ?? "").toLowerCase();
      if (!BOARD_ATS.includes(a)) throw new Error(`Board type "${ats}" isn't one of ${BOARD_ATS.join(", ")}.`);
      if (!slug) throw new Error("watch needs the company's board slug.");
      const watch = Array.isArray(profile.companies?.watch) ? profile.companies.watch : [];
      if (watch.some((w) => w?.slug?.toLowerCase() === slug.toLowerCase() && w?.ats?.toLowerCase() === a)) {
        unchanged.push(`already watching ${a}/${slug}`);
      } else {
        setPath(profile, "companies.watch", [...watch, { name: name || slug, ats: a, slug }]);
        changes.push(`+ companies.watch: ${name || slug} (${a}/${slug})`);
      }
    } else if (op === "unwatch") {
      const watch = Array.isArray(profile.companies?.watch) ? profile.companies.watch : [];
      const key = String(slug ?? "").toLowerCase();
      const kept = watch.filter((w) => w?.slug?.toLowerCase() !== key && w?.name?.toLowerCase() !== key);
      if (kept.length === watch.length) {
        unchanged.push(`${slug} isn't in companies.watch`);
      } else {
        setPath(profile, "companies.watch", kept);
        for (const w of watch.filter((x) => !kept.includes(x))) changes.push(`- companies.watch: ${w.name ?? w.slug} (${w.ats}/${w.slug})`);
      }
    } else {
      throw new Error(`Unknown change "${op}".`);
    }
  }
  return { profile, changes, unchanged };
}

// ---------------------------------------------------------------------------
// Where to look

// Sites searched with site: queries. Each one is open to search engines and
// doesn't need a sign-in to read a posting.
export const SEARCH_SITES = [
  { name: "Greenhouse", sites: ["boards.greenhouse.io", "job-boards.greenhouse.io"], source: "Company site" },
  { name: "Lever", sites: ["jobs.lever.co"], source: "Company site" },
  { name: "Ashby", sites: ["jobs.ashbyhq.com"], source: "Company site" },
  { name: "Workday", sites: ["myworkdayjobs.com"], source: "Company site" },
  { name: "SmartRecruiters", sites: ["jobs.smartrecruiters.com"], source: "Company site" },
  { name: "Built In", sites: ["builtin.com/job"], source: "Job board" },
  { name: "Wellfound", sites: ["wellfound.com/jobs"], source: "Wellfound" },
  { name: "Work at a Startup", sites: ["workatastartup.com/jobs"], source: "Job board" },
];

// Sites that block automated reading, used through their alert emails.
export const ALERT_SENDERS = [
  { name: "LinkedIn", gmail: "from:linkedin.com (job OR jobs) newer_than:14d", source: "LinkedIn" },
  { name: "Indeed", gmail: "from:indeed.com (job OR jobs) newer_than:14d", source: "Indeed" },
  { name: "Handshake", gmail: "from:joinhandshake.com newer_than:14d", source: "Handshake" },
  { name: "Glassdoor", gmail: "from:glassdoor.com (job OR jobs) newer_than:14d", source: "Glassdoor" },
  { name: "ZipRecruiter", gmail: "from:ziprecruiter.com newer_than:14d", source: "ZipRecruiter" },
  { name: "Built In", gmail: "from:builtin.com newer_than:14d", source: "Job board" },
  { name: "Wellfound", gmail: "from:wellfound.com newer_than:14d", source: "Wellfound" },
];

const ENTRY_TERMS = ['"new grad"', '"entry level"', '"early career"', "junior", '"university graduate"'];

function quoted(text) {
  return `"${text.replace(/"/g, "")}"`;
}

function locationTerms(profile) {
  const terms = [];
  let remote = false;
  for (const place of [...profile.locations.preferred, ...profile.locations.acceptable]) {
    if (place.kind === "remote") remote = true;
    else if (place.kind === "city") terms.push(quoted(place.location.split(",")[0]));
    else if (place.states.length <= 2) terms.push(...place.states.map((s) => quoted(US_STATES[s])));
  }
  if (remote) terms.push("remote");
  return [...new Set(terms)].slice(0, 8);
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function buildQueries(profile) {
  const titles = profile.roles.titles.length ? profile.roles.titles : profile.roles.keywords;
  const titleGroups = chunk(titles.map(quoted), 3).map((g) => `(${g.join(" OR ")})`);
  const where = locationTerms(profile);
  const whereClause = where.length ? ` (${where.join(" OR ")})` : "";
  const queries = [];
  for (const site of SEARCH_SITES) {
    const siteClause = site.sites.map((s) => `site:${s}`).join(" OR ");
    for (const group of titleGroups) {
      queries.push({ site: site.name, source: site.source, query: `${siteClause} ${group}${whereClause}` });
    }
  }
  const ats = SEARCH_SITES.filter((s) => s.source === "Company site")
    .flatMap((s) => s.sites)
    .map((s) => `site:${s}`)
    .join(" OR ");
  const keywords = profile.roles.keywords.slice(0, 4).map(quoted);
  queries.push({
    site: "Company job boards, entry level",
    source: "Company site",
    query: `${ats} (${ENTRY_TERMS.join(" OR ")})${keywords.length ? ` (${keywords.join(" OR ")})` : ""}${whereClause}`,
  });
  if (profile.includeCoops) {
    queries.push({
      site: "Company job boards, co-ops",
      source: "Company site",
      query: `${ats} ("co-op" OR coop)${keywords.length ? ` (${keywords.join(" OR ")})` : ""}${whereClause}`,
    });
  }
  // Companies you want get a search of their own on top of the others.
  // They never narrow the search; only companies.skip removes anyone.
  for (const name of profile.companies.include) {
    queries.push({
      site: `${name} careers`,
      source: "Company site",
      query: `${quoted(name)} careers ${titleGroups[0] ?? ""}`.trim(),
    });
  }
  return queries;
}

// ---------------------------------------------------------------------------
// Public company job boards (no sign-in, documented for this use)

export const BOARD_ATS = ["greenhouse", "lever", "ashby"];

export function boardUrl(ats, slug) {
  const s = encodeURIComponent(slug);
  switch (ats.toLowerCase()) {
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`;
    case "lever":
      return `https://api.lever.co/v0/postings/${s}?mode=json`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=false`;
    default:
      return null;
  }
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—", hellip: "…" };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (whole, code) => {
    const c = code.toLowerCase();
    if (c.startsWith("#x")) return String.fromCodePoint(parseInt(c.slice(2), 16));
    if (c.startsWith("#") && c !== "#39") return String.fromCodePoint(parseInt(c.slice(1), 10));
    return ENTITIES[c] ?? whole;
  });
}

// HTML to plain text, keeping line breaks at block ends so sections like
// "Preferred qualifications" stay on their own lines.
export function htmlToText(html) {
  if (!html) return "";
  let text = decodeEntities(String(html));
  text = text
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\/\s*(p|div|li|ul|ol|h[1-6]|tr|section)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  text = decodeEntities(text);
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function isoDay(value) {
  if (value === undefined || value === null || value === "") return "";
  const d = typeof value === "number" ? new Date(value) : new Date(String(value));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

// Turn one board's JSON into the candidate shape the scorer reads.
export function parseBoard(ats, data, companyName) {
  const company = companyName ?? "";
  switch (ats.toLowerCase()) {
    case "greenhouse":
      return (data?.jobs ?? []).map((j) => ({
        company: company || j.company_name || "",
        title: j.title ?? "",
        location: j.location?.name ?? "",
        link: j.absolute_url ?? "",
        description: htmlToText(j.content ?? ""),
        postedAt: isoDay(j.first_published ?? j.updated_at),
        source: "Greenhouse",
      }));
    case "lever":
      return (Array.isArray(data) ? data : []).map((j) => {
        const lists = (j.lists ?? [])
          .map((l) => `${l.text ?? ""}:\n${htmlToText(l.content ?? "")}`)
          .join("\n");
        const locations = j.categories?.allLocations?.length
          ? j.categories.allLocations.join("; ")
          : j.categories?.location ?? "";
        return {
          company,
          title: j.text ?? "",
          location: j.workplaceType === "remote" && !/remote/i.test(locations) ? `${locations}; Remote` : locations,
          link: j.hostedUrl ?? "",
          description: [j.descriptionPlain ?? htmlToText(j.description ?? ""), lists, j.additionalPlain ?? ""]
            .filter(Boolean)
            .join("\n"),
          postedAt: isoDay(j.createdAt),
          source: "Lever",
        };
      });
    case "ashby":
      return (data?.jobs ?? [])
        .filter((j) => j.isListed !== false)
        .map((j) => {
          const places = [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter(Boolean);
          if (j.isRemote || j.workplaceType === "Remote") places.push("Remote");
          return {
            company,
            title: j.title ?? "",
            location: [...new Set(places)].join("; "),
            link: j.jobUrl ?? "",
            description: j.descriptionPlain ?? htmlToText(j.descriptionHtml ?? ""),
            postedAt: isoDay(j.publishedAt),
            source: "Ashby",
          };
        });
    default:
      throw new Error(`Unknown board type "${ats}". Use one of ${BOARD_ATS.join(", ")}.`);
  }
}

export async function fetchBoard(ats, slug, { company, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  const url = boardUrl(ats, slug);
  if (!url) throw new Error(`Unknown board type "${ats}". Use one of ${BOARD_ATS.join(", ")}.`);
  const response = await fetchImpl(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status === 404) throw new Error(`No ${ats} board called "${slug}".`);
  if (!response.ok) throw new Error(`${ats} board "${slug}" answered ${response.status}.`);
  return parseBoard(ats, await response.json(), company);
}

// ---------------------------------------------------------------------------
// Links and duplicates

const TRACKING_PARAMS = /^(utm_.*|trk.*|refid|trackingid|ref|src|source|gclid|fbclid|mc_[a-z]+|lever-(source|origin).*|gh_src|iis|iisn|ccuid|mcid|from|alid|tk|lipi|midtoken|midsig|eid|otptoken)$/i;

// The same job reached through an email, a search result and the company
// site should have one link. Tracking parameters go; ids stay.
export function canonicalLink(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "";
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return trimmed;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/)?.[1] ?? url.searchParams.get("currentJobId");
    if (id) return `https://www.linkedin.com/jobs/view/${id}`;
  }
  if (/(^|\.)indeed\.com$/.test(host)) {
    const jk = url.searchParams.get("jk") ?? url.searchParams.get("vjk");
    if (jk) return `https://www.indeed.com/viewjob?jk=${jk}`;
  }
  const kept = [...url.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.test(k));
  const search = kept.length ? `?${new URLSearchParams(kept).toString()}` : "";
  const pathname = url.pathname.replace(/\/+$/, "") || "";
  return `https://${host}${pathname}${search}`;
}

function textKey(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();
}

export function jobKey(company, title) {
  return `${textKey(company)}|${textKey(title)}`;
}

// Find a tracked application that is the same job, by link or by company
// and title (the same rules the tracker's add command uses).
export function findTracked(job, applications) {
  const link = canonicalLink(job.link);
  const key = jobKey(job.company, job.title);
  return (
    (link && applications.find((a) => canonicalLink(a.link) === link)) ||
    applications.find((a) => jobKey(a.companyName, a.jobTitle) === key) ||
    null
  );
}

// ---------------------------------------------------------------------------
// Experience and level

const WORD_NUMBERS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15,
};
const WORD_NUMBER = new RegExp(`\\b(${Object.keys(WORD_NUMBERS).join("|")})\\b(\\s*\\(\\d+\\))?`, "gi");

const PREFERRED_HEADING = /\b(prefer|nice[- ]to[- ]have|bonus|desired|desirable|ideal|extra credit|stand out|plus)\b/i;
const REQUIRED_HEADING = /\b(require|minimum|basic qualifications|must[- ]have|qualifications|what you('ll)? (need|bring)|who you are|about you|you have|you bring|you'll need)\b/i;
const PREFERRED_SENTENCE = /\b(prefer(red|ably)?|nice[- ]to[- ]have|bonus|is a plus|a plus|ideally|desired|desirable|strongly considered)\b/i;
const OR_EQUIVALENT = /\bor equivalent\b|\bequivalent (practical |work |professional )?experience\b|\bor (an? )?(related )?(master'?s?|ms|m\.s\.|phd|ph\.d\.|graduate degree)/i;
const ENTRY_TEXT = /\b(new grad(uate)?s?|recent (college )?grad(uate)?s?|entry[- ]level|early[- ]career|no (prior |professional )?experience (is )?(required|necessary)|class of 20\d\d|graduating (in|by) 20\d\d|0\s*(?:-|–|to)\s*[1-2]\s*(?:years?|yrs?))\b/i;

function sentences(text) {
  return text
    .split(/(?<=[.;!?])\s+|\s*•\s*|\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Words that mean a number of years is about something other than the
// applicant's experience ("a 2 year warranty", "founded 10 years ago").
const NOT_EXPERIENCE = /\b(warranty|ago|old|founded|history|vest(ing|s|ed)?|contract|commitment|within|every|anniversary|term|lease|guarantee)\b/i;

function yearsIn(sentence) {
  const s = sentence.toLowerCase();
  const mentionsExperience = /\bexperience\b|\bexp\b/.test(s);
  if (!mentionsExperience && NOT_EXPERIENCE.test(s)) return [];
  const found = [];
  const add = (min, max) => {
    if (Number.isFinite(min) && min <= 25 && (max === undefined || max <= 30)) found.push({ min, max });
  };
  // "3-5 years", "2+ years" and "minimum 3 years" are clear on their own.
  // A bare "3 years" only counts next to the word experience.
  for (const m of s.matchAll(/(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/g)) add(+m[1], +m[2]);
  for (const m of s.matchAll(/(\d{1,2})\s*\+\s*(?:years?|yrs?)|(\d{1,2})\s*(?:years?|yrs?)\s*\+|(\d{1,2})\s*or more\s*(?:years?|yrs?)/g)) {
    add(+(m[1] ?? m[2] ?? m[3]));
  }
  for (const m of s.matchAll(/(?:at least|minimum of|minimum|min\.|more than|over)\s*(\d{1,2})\s*(?:years?|yrs?)/g)) add(+m[1]);
  if (!found.length && mentionsExperience) {
    for (const m of s.matchAll(/(\d{1,2})\s*(?:years?|yrs?)(?:'|’)?\s+(?:of\s+)?(?:[a-z/+#-]+\s+){0,5}?(?:experience|exp\b)/g)) {
      add(+m[1]);
    }
  }
  return found;
}

// Read what a posting asks for in years. Returns the minimum that binds
// (the highest required minimum; within one sentence the lowest, since
// "3 years, or 1 with a master's" are alternatives), whether that's only
// preferred, and the sentence it came from.
export function parseExperience(text) {
  const result = { min: null, max: null, preferredOnly: false, orEquivalent: false, entryLevel: false, quote: "" };
  if (!text) return result;
  const normalized = String(text).replace(WORD_NUMBER, (whole, word, paren) =>
    paren ? paren.replace(/\D/g, "") : String(WORD_NUMBERS[word.toLowerCase()]),
  );
  result.entryLevel = ENTRY_TEXT.test(normalized);
  const required = [];
  const preferred = [];
  let section = "none";
  for (const line of normalized.split("\n")) {
    const trimmed = line.trim();
    const looksLikeHeading =
      trimmed.length > 0 &&
      trimmed.length < 70 &&
      !/^[•*-]/.test(trimmed) &&
      (/:$/.test(trimmed) || trimmed.split(/\s+/).length <= 5) &&
      !/\d\s*\+?\s*(years?|yrs?)/i.test(trimmed);
    if (looksLikeHeading && PREFERRED_HEADING.test(trimmed)) {
      section = "preferred";
      continue;
    }
    if (looksLikeHeading && REQUIRED_HEADING.test(trimmed)) {
      section = "required";
      continue;
    }
    for (const sentence of sentences(trimmed)) {
      const years = yearsIn(sentence);
      if (!years.length) continue;
      const lowest = years.reduce((a, b) => (b.min < a.min ? b : a));
      const mention = { ...lowest, quote: sentence.length > 180 ? `${sentence.slice(0, 177)}...` : sentence };
      if (OR_EQUIVALENT.test(sentence)) result.orEquivalent = true;
      if (section === "preferred" || PREFERRED_SENTENCE.test(sentence)) preferred.push(mention);
      else required.push(mention);
    }
  }
  const pool = required.length ? required : preferred;
  if (!pool.length) return result;
  const binding = pool.reduce((a, b) => (b.min > a.min ? b : a));
  return {
    ...result,
    min: binding.min,
    max: binding.max ?? null,
    preferredOnly: !required.length,
    quote: binding.quote,
  };
}

const SENIOR_TITLE = /\b(senior|sr\.?|staff|principal|lead|leader|manager|director|head|vp|vice president|chief|architect|distinguished|fellow|expert)\b/i;
const HIGH_LEVEL = /\b(iii|iv|v|vi)\b|\b(engineer|developer|swe|sde)\s*(3|4|5|6)\b|\blevel\s*(3|4|5|6)\b|\b(l|e|ic)[4-9]\b/i;
const MID_LEVEL = /\b(ii)\b|\b(engineer|developer|swe|sde)\s*2\b|\blevel\s*2\b/i;
const COOP_TITLE = /\bco-?ops?\b/i;
const INTERN_TITLE = /\b(intern|internship|summer 20\d\d)\b/i;
const ENTRY_TITLE = /\b(new grad(uate)?|graduate|entry[- ]level|junior|jr\.?|early[- ]career|university|associate|apprentice|residency|rotational)\b|\s(i|1)\s*$|\blevel\s*1\b/i;

export function titleLevel(title) {
  const t = String(title ?? "");
  if (COOP_TITLE.test(t)) return "coop";
  if (INTERN_TITLE.test(t)) return "intern";
  if (SENIOR_TITLE.test(t)) return "senior";
  if (HIGH_LEVEL.test(t)) return "high";
  if (MID_LEVEL.test(t)) return "mid";
  if (ENTRY_TITLE.test(t)) return "entry";
  return "unknown";
}

export function experienceBand(minYears, preferredOnly, settings) {
  const e = { ...DEFAULT_EXPERIENCE, ...(settings ?? {}) };
  if (minYears === null || minYears === undefined) return "unknown";
  const gap = minYears - (e.years ?? 0);
  const order = ["fit", "stretch", "reach", "drop"];
  let band = gap < e.stretchFrom ? 0 : gap < e.reachFrom ? 1 : gap < e.dropFrom ? 2 : 3;
  if (preferredOnly && band > 0) band -= 1;
  return order[band];
}

// ---------------------------------------------------------------------------
// Locations

function splitLocations(raw) {
  return String(raw ?? "")
    .split(/;|\||\/|\s+or\s+|\s+·\s+|\n|,\s*(?=(?:remote|hybrid)\b)/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

const NON_US_REMOTE = /\b(canada|uk|united kingdom|europe|emea|apac|india|germany|mexico|brazil|latam|australia|ireland|poland|spain|portugal|france|netherlands|singapore|japan|israel)\b/i;

function stateOf(location) {
  const m = location.match(/,\s*([A-Z]{2})$/);
  return m && US_STATES[m[1]] ? m[1] : null;
}

function placeMatches(place, loc) {
  if (place.kind === "remote") return loc.remote;
  if (place.kind === "states") return Boolean(loc.state && place.states.includes(loc.state));
  return loc.location === place.location;
}

// Compare a job's location text with the profile. A job listed in several
// places counts if any one of them fits.
export function matchLocation(raw, profile) {
  const parts = splitLocations(raw);
  if (!parts.length) return { tier: "unknown", label: "" };
  const prefs = profile.locations.preferred;
  const ok = profile.locations.acceptable;
  if (!prefs.length && !ok.length) return { tier: "any", label: parts.join("; ") };
  let best = { tier: "outside", label: parts.join("; ") };
  for (const part of parts) {
    const remoteText = /\bremote\b|\banywhere\b|work from home|\bwfh\b/i.test(part);
    const normalized = normalizeLocation(part);
    const loc = {
      remote: remoteText && !(NON_US_REMOTE.test(part) && !/\b(us|usa|united states|north america|americas)\b/i.test(part)),
      location: normalized.location,
      state: stateOf(normalized.location),
    };
    const label = loc.remote ? "Remote" : normalized.location;
    if (prefs.some((p) => placeMatches(p, loc))) return { tier: "preferred", label };
    if (ok.some((p) => placeMatches(p, loc))) best = { tier: "acceptable", label };
    else if (best.tier === "outside" && /^(united states|usa?|us)$/i.test(part)) best = { tier: "unknown", label: part };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Scoring

function includesWord(haystack, needle) {
  const n = needle.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${n}($|[^a-z0-9+#])`, "i").test(haystack);
}

const LEVEL_WORDS = /\b(senior|sr|junior|jr|staff|principal|lead|associate|entry[- ]level|new grad(uate)?|early career|i{1,3}|iv|[1-5])\b/gi;

function titleMatch(title, profile) {
  const t = title.toLowerCase().replace(LEVEL_WORDS, " ").replace(/[^a-z0-9+#/ ]+/g, " ").replace(/\s+/g, " ");
  const longestFirst = [...profile.roles.titles].sort((a, b) => b.split(/\s+/).length - a.split(/\s+/).length);
  for (const target of longestFirst) {
    const words = target.toLowerCase().replace(LEVEL_WORDS, " ").split(/[^a-z0-9+#]+/).filter(Boolean);
    if (words.length && words.every((w) => includesWord(t, w))) return { points: 35, label: target };
  }
  const keyword = profile.roles.keywords.find((k) => includesWord(title.toLowerCase(), k));
  if (keyword) return { points: 25, label: keyword };
  return null;
}

const SOURCE_RANK = { "Company site": 3, Wellfound: 2, "Job board": 2, Handshake: 2, LinkedIn: 1, Indeed: 1, Glassdoor: 1, ZipRecruiter: 1 };

// Turn whatever the candidate says about its source into one of the
// tracker's sources. Company job-board hosts count as the company's site.
export function trackerSource(job) {
  const raw = String(job.source ?? "").toLowerCase();
  let host;
  try {
    host = new URL(canonicalLink(job.link)).hostname;
  } catch {
    host = "";
  }
  const text = `${raw} ${host}`;
  if (/greenhouse|lever|ashby|workday|smartrecruiters|company|careers/.test(text)) return "Company site";
  if (/linkedin/.test(text)) return "LinkedIn";
  if (/indeed/.test(text)) return "Indeed";
  if (/handshake/.test(text)) return "Handshake";
  if (/glassdoor/.test(text)) return "Glassdoor";
  if (/ziprecruiter/.test(text)) return "ZipRecruiter";
  if (/wellfound|angel/.test(text)) return "Wellfound";
  if (/built ?in|workatastartup|work at a startup|board/.test(text)) return "Job board";
  return normalizeSource(job.source ?? "") || "Job board";
}

function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function daysSince(isoDate, today) {
  if (!isoDate) return null;
  const t = Date.parse(`${isoDate}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.floor((Date.parse(`${today}T00:00:00Z`) - t) / 86400000);
}

function yearsPhrase(exp) {
  const years = exp.max !== null && exp.max !== undefined ? `${exp.min}-${exp.max}` : `${exp.min}+`;
  return `${years} years${exp.preferredOnly ? " (preferred, not required)" : ""}${exp.orEquivalent ? " or equivalent" : ""}`;
}

// Score one job against the profile. Returns a verdict (fit, stretch,
// reach or drop), a 0-100 score, the reasons, and one summary line.
export function scoreJob(job, profile, { today } = {}) {
  const day = today ?? new Date().toISOString().slice(0, 10);
  const title = String(job.title ?? "").trim();
  const company = String(job.company ?? "").trim();
  const text = [job.description, job.snippet].filter(Boolean).join("\n");
  const reasons = [];
  const drops = [];
  let score = 0;

  if (profile.companies.skip.some((c) => textKey(c) === textKey(company))) drops.push(`${company} is on your skip list`);
  const excluded = profile.roles.excludeTitles.find((k) => includesWord(title.toLowerCase(), k));
  if (excluded) drops.push(`title has "${excluded}"`);

  const level = titleLevel(title);
  if (level === "senior") drops.push("senior, staff or lead title");
  if (level === "high") drops.push("level III or higher title");
  if (level === "intern" && !profile.includeInternships) drops.push("internship");
  if (level === "coop" && !profile.includeCoops) drops.push("co-op");

  const match = titleMatch(title, profile);
  if (!match) drops.push("title isn't one of your target roles");
  else {
    score += match.points;
    reasons.push(match.points >= 35 ? `${match.label} title` : `title mentions ${match.label}`);
  }

  if (text.length >= 200) {
    const hits = profile.skills.filter((s) => includesWord(text, s) || includesWord(title, s));
    score += Math.min(25, hits.length * 5);
    if (hits.length) reasons.push(`uses ${hits.slice(0, 4).join(", ")}`);
    else reasons.push("none of your listed skills mentioned");
  } else {
    score += 10;
    reasons.push("no full description to check skills");
  }

  const where = matchLocation(job.location, profile);
  if (where.tier === "preferred") score += 20;
  else if (where.tier === "acceptable") score += 14;
  else if (where.tier === "any") score += 14;
  else if (where.tier === "unknown") {
    score += 8;
    reasons.push("location not stated");
  } else drops.push(`${where.label || "location"} is outside your locations`);
  if (where.label && where.tier !== "outside" && where.tier !== "unknown") {
    reasons.splice(match ? 1 : 0, 0, where.label === "Remote" ? "remote" : `in ${where.label}`);
  }

  if (profile.companies.include.some((c) => textKey(c) === textKey(company))) {
    score += 10;
    reasons.push("on your company list");
  }

  const exp = parseExperience(text);
  if (exp.min === null && level === "mid") {
    exp.min = 2;
    exp.quote = `"${title}" is a level II title, which usually means about 2 years`;
  }
  if (level === "entry" || exp.entryLevel) {
    score += 10;
    reasons.push("entry level");
  }
  const band = experienceBand(exp.min, exp.preferredOnly, profile.experience);
  if (band === "fit") {
    score += 10;
    reasons.push(`asks ${yearsPhrase(exp)}`);
  } else if (band === "stretch") {
    reasons.push(`asks ${yearsPhrase(exp)}, a stretch worth applying to`);
  } else if (band === "reach") {
    score -= 15;
    reasons.push(`asks ${yearsPhrase(exp)}, a reach`);
  } else if (band === "drop") {
    drops.push(`asks ${yearsPhrase(exp)}`);
  } else {
    score += 3;
    if (text.length >= 200) reasons.push("no years of experience stated");
  }

  const age = daysSince(job.postedAt, day);
  if (age !== null && age > profile.maxAgeDays) {
    score -= 10;
    reasons.push(`posted ${age} days ago`);
  }

  score = Math.max(0, Math.min(100, score));
  let verdict = band === "unknown" ? "fit" : band;
  if (drops.length) verdict = "drop";
  else if (band === "reach" && score < profile.experience.keepReachIfScore) {
    verdict = "drop";
    drops.push(`asks ${yearsPhrase(exp)} and the rest isn't a strong enough fit`);
  }

  return {
    verdict,
    score,
    level,
    location: where.tier === "outside" ? normalizeLocation(splitLocations(job.location)[0] ?? "").location : where.label,
    locationTier: where.tier,
    experience: exp,
    reasons: verdict === "drop" ? drops : reasons,
    summary: verdict === "drop" ? `Dropped: ${drops.join("; ")}.` : `${capitalize(reasons.join("; "))}.`,
  };
}

// Score a batch: drop what doesn't fit, flag what's already tracked, and
// merge the same job found in several places (keeping the company's own
// link when there is one).
export function scoreBatch(candidates, profile, applications = [], { today } = {}) {
  const unique = new Map();
  const merged = [];
  for (const raw of candidates) {
    if (!raw || !raw.company || !raw.title) continue;
    const job = { ...raw, link: canonicalLink(raw.link), trackerSource: trackerSource(raw) };
    const byLink = job.link ? [...unique.values()].find((j) => j.link === job.link) : undefined;
    const existing = byLink ?? unique.get(jobKey(job.company, job.title));
    if (!existing) {
      unique.set(jobKey(job.company, job.title), job);
      continue;
    }
    const better = (SOURCE_RANK[job.trackerSource] ?? 0) > (SOURCE_RANK[existing.trackerSource] ?? 0);
    const keep = better ? { ...job } : existing;
    const other = better ? existing : job;
    keep.description = [keep.description, other.description].sort((a, b) => (b ?? "").length - (a ?? "").length)[0] ?? "";
    keep.location = keep.location || other.location;
    keep.postedAt = keep.postedAt || other.postedAt;
    keep.deadline = keep.deadline || other.deadline;
    keep.alsoFoundOn = [...new Set([...(keep.alsoFoundOn ?? []), other.trackerSource])].filter((s) => s !== keep.trackerSource);
    unique.set(jobKey(keep.company, keep.title), keep);
    if (byLink && jobKey(existing.company, existing.title) !== jobKey(keep.company, keep.title)) {
      unique.delete(jobKey(existing.company, existing.title));
    }
    merged.push(`${other.company} - ${other.title}`);
  }

  const kept = [];
  const dropped = [];
  const alreadyTracked = [];
  const order = { fit: 0, stretch: 1, reach: 2 };
  for (const job of unique.values()) {
    const tracked = findTracked(job, applications);
    const result = scoreJob(job, profile, { today });
    const entry = {
      company: job.company,
      title: job.title,
      location: result.location,
      link: job.link,
      website: job.website ?? "",
      source: job.trackerSource,
      ...(job.alsoFoundOn?.length ? { alsoFoundOn: job.alsoFoundOn } : {}),
      postedAt: job.postedAt ?? "",
      ...(job.deadline ? { deadline: job.deadline } : {}),
      verdict: result.verdict,
      score: result.score,
      summary: result.summary,
      experience: result.experience,
    };
    if (tracked) alreadyTracked.push({ ...entry, trackedId: tracked.id, trackedStatus: tracked.status });
    else if (result.verdict === "drop") dropped.push(entry);
    else kept.push(entry);
  }
  kept.sort((a, b) => order[a.verdict] - order[b.verdict] || b.score - a.score);
  kept.forEach((job, i) => {
    job.n = i + 1;
  });
  return { kept, dropped, alreadyTracked, mergedDuplicates: merged.length };
}
