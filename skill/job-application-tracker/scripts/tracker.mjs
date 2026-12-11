#!/usr/bin/env node
// The command-line tool the skill runs. It needs Node 18 or newer and
// nothing else, and it never goes online. Every command prints one JSON
// result. If something goes wrong, the result has "ok": false and the
// process exits with code 1.

import { parseArgs } from "node:util";
import {
  STATUSES,
  TrackerError,
  createStore,
  isIsoDate,
  nextApplicationId,
  normalizeWebsite,
  todayIsoDate,
} from "./store.mjs";
import { JOB_TITLES, normalizeLocation } from "./catalog.mjs";

const HELP = `Usage: node tracker.mjs <command> [options]

Commands
  list      [--status S] [--search TEXT] [--since YYYY-MM-DD] [--limit N]
  get       <id>
  add       --company C --title T [--location L] [--link URL] [--website DOMAIN]
            [--status S] [--date YYYY-MM-DD] [--cover-letter] [--reference]
            [--allow-duplicate]
  update    <id> [--company C] [--title T] [--location L] [--link URL] [--website DOMAIN]
            [--status S] [--date YYYY-MM-DD] [--cover-letter true|false]
            [--reference true|false]
  titles    [--search TEXT]          Job titles already used, plus common ones
  locations [--search TEXT]          Known locations, in the form to use
  delete    <id>
  stats     [--stale-days N]
  ghost     --days N [--dry-run]     Move Applied entries older than N days to Ghosted
  backup    --out FILE               Export a backup file
  restore   (--latest | --file FILE) Restore from an automatic or exported backup
  backups                            List automatic backups
  migrate                            Import data from the old desktop database (v1.1.1 and earlier)
  where                              Show where data is stored

Statuses: ${STATUSES.join(", ")}
Data folder: $JOB_TRACKER_DIR or ~/.job-application-tracker`;

const OPTIONS = {
  status: { type: "string" },
  search: { type: "string" },
  since: { type: "string" },
  limit: { type: "string" },
  company: { type: "string" },
  title: { type: "string" },
  location: { type: "string" },
  link: { type: "string" },
  website: { type: "string" },
  date: { type: "string" },
  "cover-letter": { type: "string" },
  reference: { type: "string" },
  "allow-duplicate": { type: "boolean" },
  "stale-days": { type: "string" },
  days: { type: "string" },
  "dry-run": { type: "boolean" },
  out: { type: "string" },
  file: { type: "string" },
  latest: { type: "boolean" },
  help: { type: "boolean", short: "h" },
};

function fail(code, message, details) {
  throw new TrackerError(code, message, details);
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

// Let people write either "--cover-letter" or "--cover-letter false".
function normalizeFlagArgs(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--cover-letter" || arg === "--reference") {
      const nextArg = argv[i + 1];
      if (nextArg === "true" || nextArg === "false") {
        out.push(`${arg}=${nextArg}`);
        i++;
      } else {
        out.push(`${arg}=true`);
      }
    } else {
      out.push(arg);
    }
  }
  return out;
}

function parseBool(value, name) {
  if (value === undefined) return undefined;
  const v = value.toLowerCase();
  if (["true", "yes", "1"].includes(v)) return true;
  if (["false", "no", "0"].includes(v)) return false;
  fail("INVALID_ARGUMENT", `--${name} must be true or false.`);
}

function parseStatus(value) {
  if (value === undefined) return undefined;
  const match = STATUSES.find((s) => s.toLowerCase() === value.trim().toLowerCase());
  if (!match) fail("INVALID_STATUS", `Status must be one of: ${STATUSES.join(", ")}.`);
  return match;
}

function parseDate(value, name = "date") {
  if (value === undefined) return undefined;
  if (!isIsoDate(value)) fail("INVALID_DATE", `--${name} must be a real date in YYYY-MM-DD form.`);
  return value;
}

function parsePositiveInt(value, name) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) fail("INVALID_ARGUMENT", `--${name} must be a positive whole number.`);
  return n;
}

function parseId(value) {
  const id = Number(value);
  if (value === undefined || !Number.isFinite(id)) fail("INVALID_ARGUMENT", "An application id is required.");
  return id;
}

function normalizeLink(raw) {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

// Treat "https://www.Site.com/job/1/" and "site.com/job/1" as the same link.
// Query strings are kept, because some job boards put the job id there.
function linkKey(raw) {
  if (!raw) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = url.pathname.replace(/\/+$/, "");
    return `${host}${pathname}${url.search}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

// Locations are stored as "City, ST", "City, Country" or "Remote", so the
// same place always groups together. Unknown places are kept as typed.
function parseLocation(raw) {
  if (raw === undefined) return undefined;
  return normalizeLocation(raw);
}

function locationNote(parsed) {
  return parsed && parsed.custom && parsed.location
    ? { locationNote: `"${parsed.location}" isn't in the known locations list, so it was saved as typed. Run \`locations --search\` to check for the standard spelling.` }
    : {};
}

function parseWebsite(raw) {
  if (raw === undefined) return undefined;
  const site = normalizeWebsite(raw);
  if (raw.trim() && !site) fail("INVALID_ARGUMENT", "--website must be a domain like stripe.com.");
  return site;
}

function sameText(a, b) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function daysBetween(isoDate, today) {
  return Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${isoDate}T00:00:00Z`)) / 86400000);
}

function findOrFail(applications, id) {
  const app = applications.find((a) => a.id === id);
  if (!app) fail("NOT_FOUND", `No application with id ${id}.`);
  return app;
}

const commands = {
  list(store, values) {
    const status = parseStatus(values.status);
    const since = parseDate(values.since, "since");
    const limit = parsePositiveInt(values.limit, "limit");
    const query = (values.search ?? "").trim().toLowerCase();
    let apps = store.read().applications;
    if (status) apps = apps.filter((a) => a.status === status);
    if (since) apps = apps.filter((a) => a.dateApplied >= since);
    if (query) {
      apps = apps.filter((a) =>
        [a.companyName, a.jobTitle, a.location].some((f) => f.toLowerCase().includes(query)),
      );
    }
    apps = [...apps].sort((a, b) => b.dateApplied.localeCompare(a.dateApplied) || b.id - a.id);
    const total = apps.length;
    if (limit) apps = apps.slice(0, limit);
    return { ok: true, total, count: apps.length, applications: apps };
  },

  get(store, values, positionals) {
    const id = parseId(positionals[0]);
    return { ok: true, application: findOrFail(store.read().applications, id) };
  },

  add(store, values) {
    const company = (values.company ?? "").trim();
    const title = (values.title ?? "").trim();
    if (!company) fail("INVALID_ARGUMENT", "--company is required.");
    if (!title) fail("INVALID_ARGUMENT", "--title is required.");
    const location = parseLocation(values.location ?? "");
    const entry = {
      dateApplied: parseDate(values.date) ?? todayIsoDate(),
      companyName: company,
      jobTitle: title,
      location: location.location,
      link: normalizeLink(values.link),
      website: parseWebsite(values.website) ?? "",
      coverLetter: parseBool(values["cover-letter"], "cover-letter") ?? false,
      reference: parseBool(values.reference, "reference") ?? false,
      status: parseStatus(values.status) ?? "Applied",
    };
    let added;
    store.update((apps) => {
      const newLinkKey = linkKey(entry.link);
      const sameLink = newLinkKey ? apps.find((a) => linkKey(a.link) === newLinkKey) : undefined;
      const sameJob = apps.find(
        (a) => sameText(a.companyName, company) && sameText(a.jobTitle, title),
      );
      const duplicate = sameLink ?? sameJob;
      if (duplicate && !values["allow-duplicate"]) {
        fail(
          "DUPLICATE",
          sameLink
            ? "This job link is already in the tracker. Update that entry, or pass --allow-duplicate."
            : "An application for this company and title already exists. Update it, or pass --allow-duplicate.",
          { existing: duplicate, matchedOn: sameLink ? "link" : "company-and-title" },
        );
      }
      added = { id: nextApplicationId(apps), ...entry };
      return [added, ...apps];
    });
    return { ok: true, application: added, ...locationNote(location) };
  },

  update(store, values, positionals) {
    const id = parseId(positionals[0]);
    const changes = {};
    if (values.company !== undefined) changes.companyName = values.company.trim();
    if (values.title !== undefined) changes.jobTitle = values.title.trim();
    const location = parseLocation(values.location);
    if (location) changes.location = location.location;
    if (values.link !== undefined) changes.link = normalizeLink(values.link);
    if (values.website !== undefined) changes.website = parseWebsite(values.website);
    if (values.status !== undefined) changes.status = parseStatus(values.status);
    if (values.date !== undefined) changes.dateApplied = parseDate(values.date);
    if (values["cover-letter"] !== undefined) changes.coverLetter = parseBool(values["cover-letter"], "cover-letter");
    if (values.reference !== undefined) changes.reference = parseBool(values.reference, "reference");
    if (Object.keys(changes).length === 0) fail("INVALID_ARGUMENT", "Nothing to update. Pass at least one field.");
    if (changes.companyName === "") fail("INVALID_ARGUMENT", "--company cannot be empty.");
    if (changes.jobTitle === "") fail("INVALID_ARGUMENT", "--title cannot be empty.");
    let before;
    let after;
    store.update((apps) =>
      apps.map((a) => {
        if (a.id !== id) return a;
        before = a;
        after = { ...a, ...changes };
        return after;
      }),
    );
    if (!after) fail("NOT_FOUND", `No application with id ${id}.`);
    return { ok: true, before, application: after, ...locationNote(location) };
  },

  delete(store, values, positionals) {
    const id = parseId(positionals[0]);
    let removed;
    store.update((apps) => {
      removed = findOrFail(apps, id);
      return apps.filter((a) => a.id !== id);
    });
    return { ok: true, deleted: removed };
  },

  titles(store, values) {
    const query = (values.search ?? "").trim().toLowerCase();
    const matches = (t) => !query || t.toLowerCase().includes(query);
    const counts = new Map();
    for (const a of store.read().applications) {
      if (a.jobTitle) counts.set(a.jobTitle, (counts.get(a.jobTitle) ?? 0) + 1);
    }
    const used = [...counts.entries()]
      .filter(([t]) => matches(t))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([title, count]) => ({ title, count }));
    const usedLower = new Set(used.map((u) => u.title.toLowerCase()));
    const common = JOB_TITLES.filter((t) => matches(t) && !usedLower.has(t.toLowerCase()));
    return { ok: true, used, common };
  },

  locations(store, values) {
    const query = (values.search ?? "").trim();
    const known = query ? normalizeLocation(query) : null;
    const used = [...new Set(store.read().applications.map((a) => a.location).filter(Boolean))].sort();
    return {
      ok: true,
      ...(known ? { standardForm: known.location, isKnown: !known.custom } : {}),
      used: query ? used.filter((l) => l.toLowerCase().includes(query.toLowerCase())) : used,
    };
  },

  stats(store, values) {
    const staleDays = parsePositiveInt(values["stale-days"], "stale-days") ?? 21;
    const apps = store.read().applications;
    const today = todayIsoDate();
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    const byMonth = {};
    for (const a of apps) {
      byStatus[a.status]++;
      const month = a.dateApplied.slice(0, 7);
      byMonth[month] = (byMonth[month] ?? 0) + 1;
    }
    const submitted = apps.length - byStatus.Saved;
    const responded = byStatus.Accepted + byStatus.Rejected;
    const stale = apps
      .filter((a) => a.status === "Applied" && daysBetween(a.dateApplied, today) >= staleDays)
      .map((a) => ({ id: a.id, companyName: a.companyName, jobTitle: a.jobTitle, dateApplied: a.dateApplied, daysSinceApplied: daysBetween(a.dateApplied, today) }))
      .sort((a, b) => b.daysSinceApplied - a.daysSinceApplied);
    return {
      ok: true,
      total: apps.length,
      byStatus,
      byMonth: Object.fromEntries(Object.entries(byMonth).sort()),
      withCoverLetter: apps.filter((a) => a.coverLetter).length,
      withReference: apps.filter((a) => a.reference).length,
      responseRate: submitted > 0 ? Math.round((responded / submitted) * 1000) / 1000 : null,
      staleDays,
      staleApplied: stale,
    };
  },

  ghost(store, values) {
    const days = parsePositiveInt(values.days, "days");
    if (!days) fail("INVALID_ARGUMENT", "--days is required.");
    const today = todayIsoDate();
    const isStale = (a) => a.status === "Applied" && daysBetween(a.dateApplied, today) >= days;
    if (values["dry-run"]) {
      const would = store.read().applications.filter(isStale);
      return { ok: true, dryRun: true, count: would.length, applications: would };
    }
    const moved = [];
    store.update((apps) =>
      apps.map((a) => {
        if (!isStale(a)) return a;
        const next = { ...a, status: "Ghosted" };
        moved.push(next);
        return next;
      }),
    );
    return { ok: true, dryRun: false, count: moved.length, applications: moved };
  },

  backup(store, values) {
    if (!values.out) fail("INVALID_ARGUMENT", "--out FILE is required.");
    const filePath = store.exportBackup(values.out);
    return { ok: true, filePath, count: store.read().applications.length };
  },

  restore(store, values) {
    if (values.file) {
      const state = store.importBackup(values.file);
      return { ok: true, restoredFrom: values.file, count: state.applications.length };
    }
    if (values.latest) {
      const result = store.restoreLatestBackup();
      if (!result) fail("NO_BACKUP", "No valid automatic backup found.");
      return { ok: true, restoredFrom: result.restoredFrom, count: result.state.applications.length };
    }
    fail("INVALID_ARGUMENT", "Pass --latest or --file FILE.");
  },

  backups(store) {
    const files = store.listBackups().map((b) => ({
      fileName: b.fileName,
      filePath: b.filePath,
      modifiedAt: new Date(b.mtimeMs).toISOString(),
    }));
    return { ok: true, backupDir: store.backupDir, count: files.length, backups: files };
  },

  async migrate(store) {
    const result = await store.migrateLegacySqlite();
    return {
      ok: true,
      migrated: result.migrated,
      reason: result.reason,
      from: result.from,
      count: result.count,
      dataFile: store.dataFile,
    };
  },

  where(store) {
    return {
      ok: true,
      dataDir: store.dataDir,
      dataFile: store.dataFile,
      backupDir: store.backupDir,
      dataFileExists: store.exists(),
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
    parsed = parseArgs({ args: normalizeFlagArgs(rest), options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    fail("INVALID_ARGUMENT", error.message);
  }
  if (parsed.values.help) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const store = createStore();
  print(await handler(store, parsed.values, parsed.positionals));
}

main().catch((error) => {
  const known = error instanceof TrackerError;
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
