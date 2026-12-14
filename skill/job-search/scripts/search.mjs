#!/usr/bin/env node
// The command-line tool the job-search skill runs. Needs Node 18 or newer.
// Every command prints one JSON result. If something goes wrong, the result
// has "ok": false and the process exits with code 1.
//
// Only "boards" and "board" go online, to the public job-board APIs of
// Greenhouse, Lever and Ashby. Searching the web and reading alert emails is
// the agent's job; this tool builds the queries and scores what comes back.

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { TrackerError, createStore, nextApplicationId, normalizeWebsite, resolveDataDir, todayIsoDate } from "./store.mjs";
import { normalizeLocation } from "./catalog.mjs";
import { SearchFilesError, createSearchFiles } from "./search-files.mjs";
import {
  ALERT_SENDERS,
  BOARD_ATS,
  SEARCH_SITES,
  buildQueries,
  canonicalLink,
  fetchBoard,
  findTracked,
  editProfile,
  normalizeProfile,
  scoreBatch,
} from "./lib.mjs";

const HELP = `Usage: node search.mjs <command> [options]

Commands
  profile   [--init]                 Check the search profile (--init copies the example if there is none)
  edit      [--add FIELD=VALUE] [--remove [FIELD=]VALUE] [--set FIELD=VALUE]
            [--watch ATS/SLUG --company NAME] [--unwatch SLUG] [--dry-run]
                                     Change the profile (each option can repeat)
  queries                            Web searches to run and email alert searches, built from the profile
  boards    [--out FILE]             Pull jobs from the company boards listed in companies.watch
  board     <greenhouse|lever|ashby> <slug> [--company NAME] [--out FILE]
  score     --in FILE [--out FILE]   Score candidate jobs against the profile and the tracker
  save      --in SCORED (--pick 1,3,5 | --all) [--dry-run]
                                     Add picked jobs to the tracker as Saved
  resumes   [--add FILE [--label NAME]] [--default ID|NAME]
                                     List saved resumes (the default first), add one, or pick the default
  where                              Show where the profile, resumes and tracker data live

Options
  --profile FILE   Use this profile instead of the default
  --all-titles     (boards, board) Keep every job, not just ones whose title fits the profile
  --today DATE     (score) Score as if today were DATE (for tests)
  --label NAME     (resumes --add) What the resume is for, like "Applied AI"

Profile: $JOB_TRACKER_DIR/search-profile.json, or ~/.job-application-tracker/search-profile.json
Resumes: the resumes folder next to it. The desktop app's Settings also edits the profile.`;

const OPTIONS = {
  profile: { type: "string" },
  init: { type: "boolean" },
  out: { type: "string" },
  in: { type: "string" },
  company: { type: "string" },
  pick: { type: "string" },
  all: { type: "boolean" },
  "all-titles": { type: "boolean" },
  "dry-run": { type: "boolean" },
  today: { type: "string" },
  label: { type: "string" },
  default: { type: "string" },
  help: { type: "boolean" },
  add: { type: "string", multiple: true },
  remove: { type: "string", multiple: true },
  set: { type: "string", multiple: true },
  watch: { type: "string", multiple: true },
  unwatch: { type: "string", multiple: true },
};

// "roles.titles=Data Engineer" -> { field, value }. For --remove a bare
// value means "wherever it is".
function splitChange(text, option, bareField) {
  const eq = text.indexOf("=");
  if (eq < 0) {
    if (bareField) return { field: bareField, value: text };
    fail("INVALID_ARGUMENT", `--${option} needs FIELD=VALUE, like "roles.titles=Data Engineer".`);
  }
  return { field: text.slice(0, eq).trim(), value: text.slice(eq + 1).trim() };
}

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fail(code, message, details) {
  throw new TrackerError(code, message, details);
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function profilePath(values) {
  return values.profile ? path.resolve(values.profile) : path.join(resolveDataDir(), "search-profile.json");
}

function readJson(file, what) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") fail("NOT_FOUND", `No ${what} at ${file}.`);
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    fail("INVALID_JSON", `The ${what} at ${file} is not valid JSON.`);
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function loadProfile(values) {
  const file = profilePath(values);
  if (!fs.existsSync(file)) {
    fail("NO_PROFILE", `No search profile at ${file}. Build one from the user's resume (run "resumes" for the ones they saved; see SKILL.md), or run "profile --init" to start from the example.`, { profilePath: file });
  }
  const { profile, problems } = normalizeProfile(readJson(file, "search profile"));
  return { file, profile, problems };
}

function readCandidates(file) {
  const data = readJson(file, "candidates file");
  const list = Array.isArray(data) ? data : data.jobs ?? data.kept;
  if (!Array.isArray(list)) fail("INVALID_ARGUMENT", `${file} should hold a list of jobs, or {"jobs": [...]}.`);
  return list;
}

function trackerApplications() {
  try {
    return createStore().read().applications;
  } catch (error) {
    if (error instanceof TrackerError) throw error;
    return [];
  }
}

function titleFilter(jobs, profile, allTitles) {
  if (allTitles) return jobs;
  // Keep jobs whose title fits, even if the years or the place rule them
  // out later, so "score" can say why. Drop off-target and senior titles now.
  const offTitle = /target roles|senior, staff or lead|level III|internship|co-op|title has "/;
  const { kept, dropped } = scoreBatch(jobs, profile, []);
  const near = new Set(
    [...kept, ...dropped.filter((d) => !offTitle.test(d.summary))].map((j) => `${j.company}|${j.title}|${j.link}`),
  );
  return jobs.filter((j) => near.has(`${j.company}|${j.title}|${canonicalLink(j.link)}`));
}

function short(job) {
  return {
    ...(job.n ? { n: job.n } : {}),
    verdict: job.verdict,
    score: job.score,
    company: job.company,
    title: job.title,
    location: job.location,
    link: job.link,
    source: job.source,
    summary: job.summary,
  };
}

const commands = {
  profile(values) {
    const file = profilePath(values);
    if (values.init) {
      if (fs.existsSync(file)) fail("EXISTS", `A profile already exists at ${file}. Edit it instead.`, { profilePath: file });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(path.join(skillDir, "profile.example.json"), file);
      return { ok: true, created: file, note: "This is the example profile. Replace it with the user's own roles, skills and locations before searching." };
    }
    const { profile, problems } = loadProfile(values);
    return {
      ok: true,
      profilePath: file,
      problems,
      summary: {
        titles: profile.roles.titles,
        keywords: profile.roles.keywords,
        skills: profile.skills.length,
        preferredLocations: profile.locations.preferred.map((p) => p.label),
        acceptableLocations: profile.locations.acceptable.map((p) => p.label),
        experience: profile.experience,
        watchedBoards: profile.companies.watch.map((w) => `${w.name ?? w.slug} (${w.ats})`),
      },
    };
  },

  edit(values) {
    const ops = [
      ...(values.set ?? []).map((t) => ({ op: "set", ...splitChange(t, "set") })),
      ...(values.add ?? []).map((t) => ({ op: "add", ...splitChange(t, "add") })),
      ...(values.remove ?? []).map((t) => ({ op: "remove", ...splitChange(t, "remove", "*") })),
      ...(values.watch ?? []).map((t) => {
        const [ats, slug] = t.split("/").map((x) => x.trim());
        return { op: "watch", ats, slug, name: values.company };
      }),
      ...(values.unwatch ?? []).map((t) => ({ op: "unwatch", slug: t.trim() })),
    ];
    if (!ops.length) fail("INVALID_ARGUMENT", "Nothing to change. Use --add, --remove, --set, --watch or --unwatch.");
    const file = profilePath(values);
    if (!fs.existsSync(file)) fail("NO_PROFILE", `No search profile at ${file}. Build one first (see SKILL.md).`, { profilePath: file });
    const raw = readJson(file, "search profile");
    let result;
    try {
      result = editProfile(raw, ops);
    } catch (error) {
      fail("INVALID_ARGUMENT", error.message);
    }
    const { problems } = normalizeProfile(result.profile);
    const dryRun = Boolean(values["dry-run"]);
    let previous;
    if (!dryRun && result.changes.length) {
      previous = path.join(path.dirname(file), "search-profile.previous.json");
      if (values.profile) {
        fs.copyFileSync(file, previous);
        writeJson(file, result.profile);
      } else {
        // Same save the desktop app uses: keeps the previous version and a
        // dated copy in backups/.
        createSearchFiles().saveProfile(result.profile);
      }
    }
    return { ok: true, dryRun, profilePath: file, changes: result.changes, unchanged: result.unchanged, problems, ...(previous ? { previous } : {}) };
  },

  queries(values) {
    const { profile, problems } = loadProfile(values);
    return {
      ok: true,
      problems,
      web: buildQueries(profile),
      email: ALERT_SENDERS,
      sites: SEARCH_SITES.map((s) => s.name),
      boards: profile.companies.watch.map((w) => `${w.name ?? w.slug} (${w.ats})`),
    };
  },

  async boards(values) {
    const { profile } = loadProfile(values);
    if (!profile.companies.watch.length) {
      return { ok: true, count: 0, jobs: [], note: "companies.watch is empty, so there are no boards to pull." };
    }
    const jobs = [];
    const errors = [];
    for (const w of profile.companies.watch) {
      try {
        const found = await fetchBoard(w.ats, w.slug, { company: w.name ?? w.slug });
        jobs.push(...titleFilter(found, profile, values["all-titles"]));
      } catch (error) {
        errors.push({ company: w.name ?? w.slug, ats: w.ats, error: error.cause?.message ?? error.message });
      }
    }
    if (values.out) writeJson(values.out, { jobs });
    return {
      ok: true,
      count: jobs.length,
      errors,
      ...(values.out ? { out: path.resolve(values.out) } : { jobs }),
    };
  },

  async board(values, positionals) {
    const [ats, slug] = positionals;
    if (!ats || !slug) fail("INVALID_ARGUMENT", `Pass a board type (${BOARD_ATS.join(", ")}) and its slug.`);
    let profile = null;
    if (!values["all-titles"]) profile = loadProfile(values).profile;
    let found;
    try {
      found = await fetchBoard(ats, slug, { company: values.company ?? slug });
    } catch (error) {
      fail("BOARD_FAILED", error.cause?.message ?? error.message);
    }
    const jobs = profile ? titleFilter(found, profile, false) : found;
    if (values.out) writeJson(values.out, { jobs });
    return { ok: true, total: found.length, count: jobs.length, ...(values.out ? { out: path.resolve(values.out) } : { jobs }) };
  },

  score(values) {
    if (!values.in) fail("INVALID_ARGUMENT", "--in FILE is required.");
    const { file, profile, problems } = loadProfile(values);
    const candidates = readCandidates(values.in);
    const today = values.today ?? todayIsoDate();
    const result = scoreBatch(candidates, profile, trackerApplications(), { today });
    const scored = { scoredAt: today, profilePath: file, ...result };
    if (values.out) writeJson(values.out, scored);
    const count = (v) => result.kept.filter((j) => j.verdict === v).length;
    return {
      ok: true,
      problems,
      candidates: candidates.length,
      counts: {
        fit: count("fit"),
        stretch: count("stretch"),
        reach: count("reach"),
        dropped: result.dropped.length,
        alreadyTracked: result.alreadyTracked.length,
        mergedDuplicates: result.mergedDuplicates,
      },
      kept: result.kept.map(short),
      alreadyTracked: result.alreadyTracked.map((j) => ({ company: j.company, title: j.title, trackedId: j.trackedId, status: j.trackedStatus })),
      dropped: result.dropped.map((j) => ({ company: j.company, title: j.title, why: j.summary })),
      ...(values.out ? { out: path.resolve(values.out) } : {}),
    };
  },

  save(values) {
    if (!values.in) fail("INVALID_ARGUMENT", "--in FILE (the output of score --out) is required.");
    const scored = readJson(values.in, "scored file");
    const kept = Array.isArray(scored.kept) ? scored.kept : fail("INVALID_ARGUMENT", `${values.in} isn't a file written by score --out.`);
    let picked;
    if (values.all) picked = kept;
    else if (values.pick) {
      const numbers = values.pick.split(/[\s,]+/).filter(Boolean).map(Number);
      const bad = numbers.filter((n) => !kept.some((j) => j.n === n));
      if (bad.length) fail("INVALID_ARGUMENT", `No kept job numbered ${bad.join(", ")}.`);
      picked = numbers.map((n) => kept.find((j) => j.n === n));
    } else fail("INVALID_ARGUMENT", "Pass --pick 1,3,5 or --all.");

    const today = todayIsoDate();
    const saved = [];
    const skipped = [];
    const build = (job) => {
      const location = normalizeLocation(job.location ?? "").location;
      const quote = job.experience?.quote ? ` Posting says: "${job.experience.quote}"` : "";
      const alsoOn = job.alsoFoundOn?.length ? ` Also listed on ${job.alsoFoundOn.join(", ")}.` : "";
      return {
        dateApplied: today,
        dateAdded: today,
        // The tracker keeps only a real YYYY-MM-DD date and drops anything else.
        datePosted: job.postedAt ?? "",
        deadline: job.deadline ?? "",
        companyName: job.company.trim(),
        jobTitle: job.title.trim(),
        location,
        link: canonicalLink(job.link),
        website: normalizeWebsite(job.website ?? "") ?? "",
        coverLetter: false,
        reference: false,
        status: "Saved",
        source: job.source ?? "",
        contact: { name: "", title: "", email: "" },
        notes: `${today}: Found by job search (${job.verdict}, score ${job.score}). ${job.summary}${alsoOn}${quote}`.slice(0, 600),
        interviews: [],
      };
    };
    const plan = (apps) => {
      const next = [...apps];
      for (const job of picked) {
        const tracked = findTracked(job, next);
        if (tracked) {
          skipped.push({ company: job.company, title: job.title, trackedId: tracked.id, status: tracked.status });
          continue;
        }
        const entry = { id: nextApplicationId(next), ...build(job) };
        next.unshift(entry);
        saved.push({ id: entry.id, company: entry.companyName, title: entry.jobTitle, location: entry.location, link: entry.link, source: entry.source });
      }
      return next;
    };
    const store = createStore();
    if (values["dry-run"]) plan(store.read().applications);
    else if (picked.length) store.update(plan);
    return { ok: true, dryRun: Boolean(values["dry-run"]), saved, skipped, dataFile: store.dataFile };
  },

  resumes(values) {
    const files = createSearchFiles();
    const pick = (key) => {
      const all = files.listResumes();
      const needle = key.trim().toLowerCase();
      const found =
        all.find((r) => r.id === key.trim()) ??
        all.find((r) => r.label.toLowerCase() === needle || r.file.toLowerCase() === needle) ??
        all.filter((r) => r.label.toLowerCase().includes(needle)).at(0);
      if (!found) fail("NOT_FOUND", `No saved resume matches "${key}". Run "resumes" to see them.`);
      return found;
    };
    const added = [];
    for (const file of values.add ?? []) {
      added.push(files.addResume(path.resolve(file), { label: values.label }));
    }
    let madeDefault;
    if (values.default) madeDefault = files.setDefaultResume(pick(values.default).id);
    const resumes = files.listResumes();
    return {
      ok: true,
      resumesDir: files.resumesDir,
      default: resumes.find((r) => r.isDefault) ?? null,
      resumes,
      ...(added.length ? { added } : {}),
      ...(madeDefault ? { madeDefault: madeDefault.label } : {}),
      ...(resumes.length ? {} : { note: "No saved resumes. Ask the user for the file and keep a copy with --add." }),
    };
  },

  where(values) {
    const file = profilePath(values);
    const store = createStore();
    const files = createSearchFiles();
    return {
      ok: true,
      profilePath: file,
      profileExists: fs.existsSync(file),
      resumesDir: files.resumesDir,
      resumes: files.listResumes().length,
      dataFile: store.dataFile,
      example: path.join(skillDir, "profile.example.json"),
    };
  },
};

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const handler = commands[command];
  if (!handler) fail("UNKNOWN_COMMAND", `Unknown command "${command}". Run with --help.`);
  let parsed;
  try {
    parsed = parseArgs({ args: rest, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    fail("INVALID_ARGUMENT", error.message);
  }
  if (parsed.values.help) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  print(await handler(parsed.values, parsed.positionals));
}

main().catch((error) => {
  const known = error instanceof TrackerError || error instanceof SearchFilesError;
  print({
    ok: false,
    error: {
      code: known ? error.code : "UNEXPECTED",
      message: error.message,
      ...(known && error.details && Object.keys(error.details).length ? { details: error.details } : {}),
    },
  });
  process.exitCode = 1;
});
