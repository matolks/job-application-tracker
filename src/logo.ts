// Works out which website a company's logo comes from. Only the company's
// own site counts: job boards and hiring tools have their own logos.

const DOMAIN_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// Sites that host job posts for many companies.
const JOB_SITES = [
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "workable.com",
  "bamboohr.com",
  "smartrecruiters.com",
  "icims.com",
  "jobvite.com",
  "myworkdayjobs.com",
  "myworkdaysite.com",
  "workday.com",
  "recruitee.com",
  "breezy.hr",
  "applytojob.com",
  "teamtailor.com",
  "personio.de",
  "personio.com",
  "rippling.com",
  "taleo.net",
  "successfactors.com",
  "oraclecloud.com",
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "wellfound.com",
  "angel.co",
  "builtin.com",
  "dice.com",
  "monster.com",
  "simplyhired.com",
  "joinhandshake.com",
  "ycombinator.com",
  "otta.com",
  "welcometothejungle.com",
  "remoteok.com",
  "weworkremotely.com",
  "usajobs.gov",
];

// Where the company's short name sits in a hiring tool's address, e.g.
// boards.greenhouse.io/stripe or stripe.wd5.myworkdayjobs.com.
const SLUG_IN_PATH = ["greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "smartrecruiters.com"];
const SLUG_IN_HOST = ["myworkdayjobs.com", "bamboohr.com", "recruitee.com", "breezy.hr", "teamtailor.com"];

export function toDomain(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return DOMAIN_PATTERN.test(host) && host.length <= 253 ? host : "";
  } catch {
    return "";
  }
}

// careers.stripe.com -> stripe.com, jobs.bbc.co.uk -> bbc.co.uk
function siteOf(host: string): string {
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  const secondLast = labels[labels.length - 2];
  const last = labels[labels.length - 1];
  const keep = last.length === 2 && secondLast.length <= 3 ? 3 : 2;
  return labels.slice(-keep).join(".");
}

function belongsTo(host: string, site: string): boolean {
  return host === site || host.endsWith(`.${site}`);
}

function squash(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function slugFromJobSite(link: string, host: string): string {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    return "";
  }
  if (SLUG_IN_PATH.some((site) => belongsTo(host, site))) {
    return url.pathname.split("/").filter(Boolean)[0] ?? "";
  }
  if (SLUG_IN_HOST.some((site) => belongsTo(host, site))) {
    return host.split(".")[0];
  }
  return "";
}

function words(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// A first guess at the company's name from a job link, e.g. "Stripe" from
// stripe.com/jobs or boards.greenhouse.io/stripe. "" when the link doesn't say.
export function companyFromLink(link: string): string {
  const host = toDomain(link);
  if (!host) return "";
  if (JOB_SITES.some((site) => belongsTo(host, site))) {
    const slug = slugFromJobSite(link, host);
    try {
      return words(decodeURIComponent(slug).toLowerCase());
    } catch {
      return words(slug.toLowerCase());
    }
  }
  return words(siteOf(host).split(".")[0]);
}

type LogoSource = { website?: string; link?: string; companyName?: string };

// The company website to fetch a logo for, or "" when it isn't known.
export function logoDomain({ website, link, companyName }: LogoSource): string {
  const fromWebsite = toDomain(website);
  if (fromWebsite) return siteOf(fromWebsite);

  const host = toDomain(link);
  if (!host) return "";
  if (!JOB_SITES.some((site) => belongsTo(host, site))) return siteOf(host);

  // A hiring tool's link only names the company. Trust it when the name
  // matches exactly, like boards.greenhouse.io/stripe for Stripe.
  const slug = squash(slugFromJobSite(link ?? "", host));
  if (slug && slug === squash(companyName ?? "")) return `${slug}.com`;
  return "";
}

// One request per website for the whole session.
const logoRequests = new Map<string, Promise<string | null>>();

export function loadLogo(domain: string): Promise<string | null> {
  let request = logoRequests.get(domain);
  if (!request) {
    request = window.appStorage.getLogo(domain).catch(() => null);
    logoRequests.set(domain, request);
  }
  return request;
}

export function clearLogoRequests() {
  logoRequests.clear();
}
