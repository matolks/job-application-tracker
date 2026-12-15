#!/usr/bin/env node
// The command-line tool the skill runs. It needs Node 18 or newer and
// nothing else, and it never goes online. Every command prints one JSON
// result. If something goes wrong, the result has "ok": false and the
// process exits with code 1.

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  STATUSES,
  TrackerError,
  createStore,
  isIsoDate,
  nextApplicationId,
  normalizeWebsite,
  thankYousOwed,
  todayIsoDate,
} from "./store.mjs";
import {
  JOB_TITLES,
  RELATIONSHIPS,
  SOURCES,
  normalizeLocation,
  normalizeRelationship,
  normalizeSource,
  NOT_INTERESTED,
  restoredStatus,
  withDateChanges,
} from "./catalog.mjs";
import {
  appendDatedNote,
  createContactStore,
  findSamePerson,
  followUpsDue,
  nextContactId,
  normalizeLinkedIn,
} from "./contacts.mjs";
import { newestDailyFile, planImport } from "./import-file.mjs";

const HELP = `Usage: node tracker.mjs <command> [options]

Commands
  list      [--status S] [--source SRC] [--search TEXT] [--since YYYY-MM-DD] [--limit N]
            [--sort applied|posted|added|deadline|updated] [--all]
            (Not interested jobs are left out unless you pass --all or --status "Not interested")
  get       <id>
  add       --company C --title T [--location L] [--link URL] [--website DOMAIN]
            [--status S] [--date YYYY-MM-DD] [--posted YYYY-MM-DD] [--deadline YYYY-MM-DD]
            [--cover-letter] [--reference]
            [--source SRC] [--notes TEXT] [--contact-name N] [--contact-title T]
            [--contact-email E] [--allow-duplicate]
  update    <id> [any add option] [--append-note TEXT] [--reason TEXT]
            (--cover-letter true|false; pass "" to clear a text field, --posted or --deadline)
  not-interested <id> [--reason TEXT]   Set a job aside; the job search won't add it again
  bring-back <id>                       Move a Not interested job back to where it was
  interview add <id> [--date YYYY-MM-DD] [--interviewer "Name, Title"] [--notes TEXT]
            [--thank-you-sent [YYYY-MM-DD]] [--keep-status] [--allow-duplicate]
  interview update <id> <interview-id> [--date D] [--interviewer I] [--notes TEXT]
            [--thank-you-sent [YYYY-MM-DD|false]]
  interview delete <id> <interview-id>
  thank-yous                         Interviews that still need a thank-you
  titles    [--search TEXT]          Job titles already used, plus common ones
  locations [--search TEXT]          Known locations, in the form to use
  sources                            Sources to pick from, plus ones already used
  delete    <id>
  import    [FILE] [--dry-run]       Add the new jobs (and contacts) from a batch file in one
                                     step. With no FILE, uses the newest dated .json in ~/Downloads.
                                     Skips anything already tracked and changes nothing existing.
  stats     [--stale-days N]
  ghost     --days N [--dry-run]     Move Applied entries older than N days to Ghosted
  backup    --out FILE               Export a backup file
  restore   (--latest | --file FILE) Restore from an automatic or exported backup
  backups                            List automatic backups
  migrate                            Import data from the old desktop database (v1.1.1 and earlier)
  where                              Show where data is stored

Networking
  contact add    --name N [--company C] [--title T] [--relationship R] [--email E]
                 [--phone P] [--linkedin URL] [--how-met TEXT] [--last-contacted D]
                 [--follow-up D] [--application <id>]... [--notes TEXT] [--allow-duplicate]
  contact update <contact-id> [any contact add option] [--append-note TEXT]
                 [--unlink-application <id>]...   (pass "" to clear a text field or date)
  contact list   [--search TEXT] [--company C] [--relationship R] [--application <id>] [--limit N]
  contact get    <contact-id>
  contact log    <contact-id> --note TEXT [--date D] [--follow-up D]
  contact delete <contact-id>
  contact restore --latest
  follow-ups     [--days N]          Contacts to follow up with today (or within N days)

Statuses: ${STATUSES.join(", ")}
Sources: ${SOURCES.join(", ")} (anything else is kept as typed)
Relationships: ${RELATIONSHIPS.join(", ")} (anything else is kept as typed)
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
  posted: { type: "string" },
  deadline: { type: "string" },
  sort: { type: "string" },
  all: { type: "boolean" },
  reason: { type: "string" },
  "cover-letter": { type: "string" },
  reference: { type: "string" },
  source: { type: "string" },
  notes: { type: "string" },
  "append-note": { type: "string" },
  "contact-name": { type: "string" },
  "contact-title": { type: "string" },
  "contact-email": { type: "string" },
  interviewer: { type: "string" },
  "thank-you-sent": { type: "string" },
  "keep-status": { type: "boolean" },
  "allow-duplicate": { type: "boolean" },
  "stale-days": { type: "string" },
  days: { type: "string" },
  "dry-run": { type: "boolean" },
  out: { type: "string" },
  file: { type: "string" },
  latest: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  name: { type: "string" },
  relationship: { type: "string" },
  email: { type: "string" },
  phone: { type: "string" },
  linkedin: { type: "string" },
  "how-met": { type: "string" },
  "last-contacted": { type: "string" },
  "follow-up": { type: "string" },
  application: { type: "string", multiple: true },
  "unlink-application": { type: "string", multiple: true },
  note: { type: "string" },
};

function fail(code, message, details) {
  throw new TrackerError(code, message, details);
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

// Let people write either "--cover-letter" or "--cover-letter false", and
// "--thank-you-sent" (today) or "--thank-you-sent 2026-12-01".
function normalizeFlagArgs(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--cover-letter" || arg === "--reference" || arg === "--thank-you-sent") {
      const nextArg = argv[i + 1];
      const takesValue =
        nextArg === "true" ||
        nextArg === "false" ||
        (arg === "--thank-you-sent" && /^\d{4}-\d{2}-\d{2}$/.test(nextArg ?? ""));
      if (takesValue) {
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

// true means today, false clears it, or a date.
function parseThankYou(value) {
  if (value === undefined) return undefined;
  const v = value.trim().toLowerCase();
  if (["true", "yes", "1"].includes(v)) return todayIsoDate();
  if (["false", "no", "0", ""].includes(v)) return "";
  return parseDate(value, "thank-you-sent");
}

function parseEmail(value) {
  if (value === undefined) return undefined;
  const email = value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("INVALID_ARGUMENT", "--contact-email must look like name@example.com.");
  }
  return email;
}

// Only the contact parts that were passed, so update can change one of them.
function contactChanges(values) {
  const changes = {};
  if (values["contact-name"] !== undefined) changes.name = values["contact-name"].trim();
  if (values["contact-title"] !== undefined) changes.title = values["contact-title"].trim();
  if (values["contact-email"] !== undefined) changes.email = parseEmail(values["contact-email"]);
  return changes;
}

function datedNote(text) {
  return `${todayIsoDate()}: ${text.trim()}`;
}

function appendNote(existing, text) {
  if (!text || !text.trim()) fail("INVALID_ARGUMENT", "--append-note cannot be empty.");
  return existing ? `${existing}\n${datedNote(text)}` : datedNote(text);
}

// Got any reply: an interview, an offer or a rejection.
function gotResponse(a) {
  return (
    ["Interviewing", "Accepted", "Rejected"].includes(effectiveStatus(a)) || (a.interviews ?? []).length > 0
  );
}

// For a Not interested job, the status it had before.
function effectiveStatus(a) {
  return a.status === NOT_INTERESTED ? restoredStatus(a) : a.status;
}

function rate(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 1000) / 1000 : null;
}

function owedList(apps, today) {
  return apps
    .flatMap((a) =>
      thankYousOwed(a, today).map((i) => ({
        id: a.id,
        companyName: a.companyName,
        jobTitle: a.jobTitle,
        interviewId: i.id,
        interviewDate: i.date,
        interviewer: i.interviewer,
        contactEmail: a.contact?.email ?? "",
        daysSinceInterview: daysBetween(i.date, today),
      })),
    )
    .sort((a, b) => a.interviewDate.localeCompare(b.interviewDate));
}

function findInterviewOrFail(app, interviewId) {
  const interview = app.interviews.find((i) => i.id === interviewId);
  if (!interview) fail("NOT_FOUND", `Application ${app.id} has no interview with id ${interviewId}.`);
  return interview;
}

function parseBool(value, name) {
  if (value === undefined) return undefined;
  const v = value.toLowerCase();
  if (["true", "yes", "1"].includes(v)) return true;
  if (["false", "no", "0"].includes(v)) return false;
  fail("INVALID_ARGUMENT", `--${name} must be true or false.`);
}

// Letters only, so "not-interested" and "Not Interested" both match.
const statusKey = (value) => value.toLowerCase().replace(/[^a-z]/g, "");

function parseStatus(value) {
  if (value === undefined) return undefined;
  const match = STATUSES.find((s) => statusKey(s) === statusKey(value));
  if (!match) fail("INVALID_STATUS", `Status must be one of: ${STATUSES.join(", ")}.`);
  return match;
}

function parseDate(value, name = "date") {
  if (value === undefined) return undefined;
  if (!isIsoDate(value)) fail("INVALID_DATE", `--${name} must be a real date in YYYY-MM-DD form.`);
  return value;
}

// What list --sort can order by, newest first (deadline: soonest first).
const SORT_FIELDS = {
  applied: "dateApplied",
  posted: "datePosted",
  added: "dateAdded",
  deadline: "deadline",
  updated: "statusDate",
};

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

// --- Networking contacts ---------------------------------------------------

function parseContactEmail(value) {
  if (value === undefined) return undefined;
  const email = value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("INVALID_ARGUMENT", "--email must look like name@example.com.");
  }
  return email;
}

// A date, or "" to clear it.
function parseOptionalDate(value, name) {
  if (value === undefined) return undefined;
  if (!value.trim()) return "";
  return parseDate(value.trim(), name);
}

function parseContactId(value) {
  const id = Number(value);
  if (value === undefined || !Number.isInteger(id) || id < 1) {
    fail("INVALID_ARGUMENT", "A contact id is required.");
  }
  return id;
}

function parseIdList(values, name) {
  return (values ?? []).flatMap((v) => v.split(",")).map((v) => {
    const id = Number(v.trim());
    if (!Number.isFinite(id) || id < 1) fail("INVALID_ARGUMENT", `--${name} needs application ids.`);
    return id;
  });
}

// The contact fields that were passed. "" clears a field.
function contactFields(values) {
  const fields = {};
  if (values.name !== undefined) fields.name = values.name.trim();
  if (values.company !== undefined) fields.company = values.company.trim();
  if (values.title !== undefined) fields.title = values.title.trim();
  if (values.relationship !== undefined) fields.relationship = normalizeRelationship(values.relationship);
  if (values.email !== undefined) fields.email = parseContactEmail(values.email);
  if (values.phone !== undefined) fields.phone = values.phone.trim();
  if (values.linkedin !== undefined) fields.linkedin = normalizeLinkedIn(values.linkedin);
  if (values["how-met"] !== undefined) fields.howMet = values["how-met"].trim();
  if (values["last-contacted"] !== undefined) fields.lastContacted = parseOptionalDate(values["last-contacted"], "last-contacted");
  if (values["follow-up"] !== undefined) fields.nextFollowUp = parseOptionalDate(values["follow-up"], "follow-up");
  if (values.notes !== undefined) fields.notes = values.notes.trim();
  return fields;
}

function applicationSummary(app) {
  return { id: app.id, companyName: app.companyName, jobTitle: app.jobTitle, status: app.status };
}

function assertApplicationsExist(applications, ids) {
  for (const id of ids) {
    if (!applications.some((a) => a.id === id)) fail("NOT_FOUND", `No application with id ${id}.`);
  }
}

function findContactOrFail(people, id) {
  const person = people.find((p) => p.id === id);
  if (!person) fail("NOT_FOUND", `No contact with id ${id}.`);
  return person;
}

// A contact plus the applications it's linked to.
function withApplications(person, applications) {
  const linked = person.applicationIds
    .map((id) => applications.find((a) => a.id === id))
    .filter(Boolean)
    .map(applicationSummary);
  const missing = person.applicationIds.filter((id) => !applications.some((a) => a.id === id));
  return {
    ...person,
    applications: linked,
    ...(missing.length ? { missingApplicationIds: missing } : {}),
  };
}

// Stats still work if the contacts file is damaged; contact commands say so.
function readContactsOrEmpty(store) {
  try {
    return createContactStore({ dataDir: store.dataDir }).read().contacts;
  } catch {
    return [];
  }
}

const contactCommands = {
  add(contacts, applications, values) {
    const fields = contactFields(values);
    if (!fields.name) fail("INVALID_ARGUMENT", "--name is required.");
    const applicationIds = parseIdList(values.application, "application");
    assertApplicationsExist(applications, applicationIds);
    // With no company given, use the first linked application's.
    if (!fields.company && applicationIds.length) {
      fields.company = applications.find((a) => a.id === applicationIds[0]).companyName;
    }
    let added;
    contacts.update((people) => {
      const same = findSamePerson(people, fields);
      if (same && !values["allow-duplicate"]) {
        fail(
          "DUPLICATE",
          "This person is already in your contacts. Update them, or pass --allow-duplicate.",
          { existing: same, matchedOn: fields.email && same.email.toLowerCase() === fields.email.toLowerCase() ? "email" : "name-and-company" },
        );
      }
      added = { id: nextContactId(people), ...fields, applicationIds };
      return [...people, added];
    });
    const saved = findContactOrFail(contacts.read().contacts, added.id);
    return { ok: true, contact: withApplications(saved, applications) };
  },

  update(contacts, applications, values, id) {
    const fields = contactFields(values);
    const link = parseIdList(values.application, "application");
    const unlink = new Set(parseIdList(values["unlink-application"], "unlink-application"));
    assertApplicationsExist(applications, link);
    const appendText = values["append-note"];
    if (appendText !== undefined && !appendText.trim()) fail("INVALID_ARGUMENT", "--append-note cannot be empty.");
    if (!Object.keys(fields).length && !link.length && !unlink.size && appendText === undefined) {
      fail("INVALID_ARGUMENT", "Nothing to update. Pass at least one field.");
    }
    if (fields.name === "") fail("INVALID_ARGUMENT", "--name cannot be empty.");
    let before;
    contacts.update((people) => {
      before = findContactOrFail(people, id);
      return people.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, ...fields };
        next.applicationIds = [...new Set([...p.applicationIds, ...link])].filter((a) => !unlink.has(a));
        if (appendText !== undefined) next.notes = appendDatedNote(next.notes, appendText);
        return next;
      });
    });
    const after = findContactOrFail(contacts.read().contacts, id);
    return { ok: true, before, contact: withApplications(after, applications) };
  },

  list(contacts, applications, values) {
    const query = (values.search ?? "").trim().toLowerCase();
    const company = (values.company ?? "").trim().toLowerCase();
    const relationship = values.relationship !== undefined ? normalizeRelationship(values.relationship).toLowerCase() : "";
    const [applicationId] = parseIdList(values.application, "application");
    const limit = parsePositiveInt(values.limit, "limit");
    let people = contacts.read().contacts;
    if (company) people = people.filter((p) => p.company.toLowerCase().includes(company));
    if (relationship) people = people.filter((p) => p.relationship.toLowerCase() === relationship);
    if (applicationId) people = people.filter((p) => p.applicationIds.includes(applicationId));
    if (query) {
      people = people.filter((p) =>
        [p.name, p.company, p.title, p.relationship, p.email, p.howMet, p.notes].some((f) =>
          f.toLowerCase().includes(query),
        ),
      );
    }
    people = [...people].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    const total = people.length;
    if (limit) people = people.slice(0, limit);
    return { ok: true, total, count: people.length, contacts: people };
  },

  get(contacts, applications, values, id) {
    return { ok: true, contact: withApplications(findContactOrFail(contacts.read().contacts, id), applications) };
  },

  // A conversation: sets the last-contacted date and adds a dated note. A
  // follow-up date that has now passed is cleared, unless a new one is given.
  log(contacts, applications, values, id) {
    const note = (values.note ?? "").trim();
    if (!note) fail("INVALID_ARGUMENT", "--note is required, like --note \"Coffee chat about the team\".");
    const date = parseDate(values.date ?? todayIsoDate());
    const followUp = parseOptionalDate(values["follow-up"], "follow-up");
    let before;
    contacts.update((people) => {
      before = findContactOrFail(people, id);
      return people.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, notes: appendDatedNote(p.notes, note, date) };
        if (!p.lastContacted || date > p.lastContacted) next.lastContacted = date;
        if (followUp !== undefined) next.nextFollowUp = followUp;
        else if (p.nextFollowUp && p.nextFollowUp <= date) next.nextFollowUp = "";
        return next;
      });
    });
    const after = findContactOrFail(contacts.read().contacts, id);
    return { ok: true, before, contact: withApplications(after, applications) };
  },

  delete(contacts, applications, values, id) {
    let removed;
    contacts.update((people) => {
      removed = findContactOrFail(people, id);
      return people.filter((p) => p.id !== id);
    });
    return { ok: true, deleted: removed };
  },

  restore(contacts, applications, values) {
    if (!values.latest) fail("INVALID_ARGUMENT", "Pass --latest.");
    const result = contacts.restoreLatestBackup();
    if (!result) fail("NO_BACKUP", "No valid automatic contacts backup found.");
    return { ok: true, restoredFrom: result.restoredFrom, count: result.state.contacts.length };
  },
};

function followUpList(people, applications, today, days) {
  return followUpsDue(people, today, days).map((p) => ({
    id: p.id,
    name: p.name,
    company: p.company,
    title: p.title,
    relationship: p.relationship,
    email: p.email,
    lastContacted: p.lastContacted,
    nextFollowUp: p.nextFollowUp,
    overdue: p.nextFollowUp < today,
    applications: withApplications(p, applications).applications,
  }));
}

const commands = {
  list(store, values) {
    const status = parseStatus(values.status);
    const since = parseDate(values.since, "since");
    const limit = parsePositiveInt(values.limit, "limit");
    const query = (values.search ?? "").trim().toLowerCase();
    const source = values.source !== undefined ? normalizeSource(values.source).toLowerCase() : "";
    let apps = store.read().applications;
    const hidden = status || values.all ? 0 : apps.filter((a) => a.status === NOT_INTERESTED).length;
    if (status) apps = apps.filter((a) => a.status === status);
    else if (!values.all) apps = apps.filter((a) => a.status !== NOT_INTERESTED);
    if (since) apps = apps.filter((a) => a.dateApplied >= since);
    if (source) apps = apps.filter((a) => a.source.toLowerCase() === source);
    if (query) {
      apps = apps.filter((a) =>
        [a.companyName, a.jobTitle, a.location, a.source, a.contact.name, a.notes].some((f) =>
          f.toLowerCase().includes(query),
        ),
      );
    }
    const sortKey = values.sort ?? "applied";
    const field = SORT_FIELDS[sortKey];
    if (!field) fail("INVALID_ARGUMENT", `--sort must be one of ${Object.keys(SORT_FIELDS).join(", ")}.`);
    // Jobs without that date go last.
    apps = [...apps].sort((a, b) => {
      if (!a[field] || !b[field]) return (a[field] ? -1 : 0) + (b[field] ? 1 : 0) || b.id - a.id;
      const order = field === "deadline" ? a[field].localeCompare(b[field]) : b[field].localeCompare(a[field]);
      return order || b.id - a.id;
    });
    const total = apps.length;
    if (limit) apps = apps.slice(0, limit);
    return { ok: true, total, count: apps.length, ...(hidden ? { notInterestedHidden: hidden } : {}), applications: apps };
  },

  get(store, values, positionals) {
    const id = parseId(positionals[0]);
    const application = findOrFail(store.read().applications, id);
    const people = createContactStore({ dataDir: store.dataDir })
      .read()
      .contacts.filter((p) => p.applicationIds.includes(id))
      .map((p) => ({ id: p.id, name: p.name, title: p.title, relationship: p.relationship, email: p.email }));
    return { ok: true, application, people };
  },

  add(store, values) {
    const company = (values.company ?? "").trim();
    const title = (values.title ?? "").trim();
    if (!company) fail("INVALID_ARGUMENT", "--company is required.");
    if (!title) fail("INVALID_ARGUMENT", "--title is required.");
    const location = parseLocation(values.location ?? "");
    const entry = {
      dateApplied: parseDate(values.date) ?? todayIsoDate(),
      dateAdded: todayIsoDate(),
      datePosted: parseOptionalDate(values.posted, "posted") ?? "",
      deadline: parseOptionalDate(values.deadline, "deadline") ?? "",
      companyName: company,
      jobTitle: title,
      location: location.location,
      link: normalizeLink(values.link),
      website: parseWebsite(values.website) ?? "",
      coverLetter: parseBool(values["cover-letter"], "cover-letter") ?? false,
      reference: parseBool(values.reference, "reference") ?? false,
      status: parseStatus(values.status) ?? "Applied",
      source: normalizeSource(values.source ?? ""),
      contact: { name: "", title: "", email: "", ...contactChanges(values) },
      ...(values.reason !== undefined ? { notInterestedReason: values.reason.trim() } : {}),
      notes: values["append-note"] !== undefined
        ? appendNote((values.notes ?? "").trim(), values["append-note"])
        : (values.notes ?? "").trim(),
      interviews: [],
    };
    let added;
    const saved = store.update((apps) => {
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
    const application = saved.applications.find((a) => a.id === added.id) ?? added;
    return { ok: true, application, ...locationNote(location) };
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
    if (values.posted !== undefined) changes.datePosted = parseOptionalDate(values.posted, "posted");
    if (values.deadline !== undefined) changes.deadline = parseOptionalDate(values.deadline, "deadline");
    if (values["cover-letter"] !== undefined) changes.coverLetter = parseBool(values["cover-letter"], "cover-letter");
    if (values.reference !== undefined) changes.reference = parseBool(values.reference, "reference");
    if (values.source !== undefined) changes.source = normalizeSource(values.source);
    if (values.notes !== undefined) changes.notes = values.notes.trim();
    if (values.reason !== undefined) changes.notInterestedReason = values.reason.trim();
    const contact = contactChanges(values);
    const appendText = values["append-note"];
    if (appendText !== undefined && !appendText.trim()) fail("INVALID_ARGUMENT", "--append-note cannot be empty.");
    if (
      Object.keys(changes).length === 0 &&
      Object.keys(contact).length === 0 &&
      appendText === undefined
    ) {
      fail("INVALID_ARGUMENT", "Nothing to update. Pass at least one field.");
    }
    if (changes.companyName === "") fail("INVALID_ARGUMENT", "--company cannot be empty.");
    if (changes.jobTitle === "") fail("INVALID_ARGUMENT", "--title cannot be empty.");
    let before;
    let after;
    const saved = store.update((apps) =>
      apps.map((a) => {
        if (a.id !== id) return a;
        before = a;
        after = { ...a, ...changes, contact: { ...a.contact, ...contact } };
        if (appendText !== undefined) after.notes = appendNote(after.notes, appendText);
        // A status change dates itself; --date wins over the automatic applied date.
        after = withDateChanges(a, after, todayIsoDate(), { dateAppliedSet: values.date !== undefined });
        if (changes.notInterestedReason !== undefined && after.status !== NOT_INTERESTED) {
          fail("INVALID_ARGUMENT", "--reason is only for Not interested jobs. Use not-interested <id> --reason TEXT.");
        }
        return after;
      }),
    );
    if (!after) fail("NOT_FOUND", `No application with id ${id}.`);
    // The saved copy, with today's date filled in if the status changed.
    const application = saved.applications.find((a) => a.id === id) ?? after;
    return { ok: true, before, application, ...locationNote(location) };
  },

  delete(store, values, positionals) {
    const id = parseId(positionals[0]);
    let removed;
    store.update((apps) => {
      removed = findOrFail(apps, id);
      return apps.filter((a) => a.id !== id);
    });
    // Contacts linked to it stay, just without the link.
    const contacts = createContactStore({ dataDir: store.dataDir });
    if (contacts.exists()) {
      contacts.update((people) =>
        people.map((p) => ({ ...p, applicationIds: p.applicationIds.filter((a) => a !== id) })),
      );
    }
    return { ok: true, deleted: removed };
  },

  import(store, values, positionals) {
    const file = positionals[0] ? path.resolve(positionals[0]) : newestDailyFile();
    if (!file) fail("NOT_FOUND", "No file given, and no dated .json file (like 2026-12-15.json) in ~/Downloads.");
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      fail(error.code === "ENOENT" ? "NOT_FOUND" : "INVALID_FILE", `Could not read ${file}: ${error.message}`);
    }
    const today = todayIsoDate();
    const contacts = createContactStore({ dataDir: store.dataDir });
    let plan = planImport(parsed, store.read().applications, contacts.exists() ? contacts.read().contacts : [], today);
    if (!plan.addedApps.length && !plan.addedPeople.length && !plan.invalidJobs.length && !plan.skippedJobs.length && !plan.skippedPeople.length) {
      fail(
        "INVALID_FILE",
        `${path.basename(file)} has no jobs or contacts to import.` +
          (plan.ignored.length ? ` It only has: ${plan.ignored.join(", ")}.` : ""),
      );
    }
    if (!values["dry-run"]) {
      // Plan again inside each save, so nothing that changed meanwhile is lost.
      if (plan.addedApps.length) {
        store.update((apps) => {
          plan = planImport(parsed, apps, [], today);
          return [...plan.addedApps, ...apps];
        });
      }
      const apps = store.read().applications;
      const people = planImport(parsed, apps, contacts.exists() ? contacts.read().contacts : [], today);
      if (people.addedPeople.length) {
        contacts.update((current) => {
          const latest = planImport(parsed, apps, current, today);
          plan = { ...plan, addedPeople: latest.addedPeople, skippedPeople: latest.skippedPeople };
          return [...current, ...latest.addedPeople];
        });
      } else {
        plan = { ...plan, addedPeople: [], skippedPeople: people.skippedPeople };
      }
    }
    const apps = values["dry-run"] ? [...plan.addedApps, ...store.read().applications] : store.read().applications;
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, apps.filter((a) => a.status === s).length]));
    const short = (a) => ({ id: a.id, company: a.companyName, title: a.jobTitle, location: a.location, status: a.status });
    return {
      ok: true,
      file,
      dryRun: Boolean(values["dry-run"]),
      added: plan.addedApps.map(short),
      skipped: plan.skippedJobs,
      ...(plan.invalidJobs.length ? { invalid: plan.invalidJobs } : {}),
      ...(plan.addedPeople.length || plan.skippedPeople.length
        ? { contactsAdded: plan.addedPeople.map((p) => ({ id: p.id, name: p.name, company: p.company })), contactsSkipped: plan.skippedPeople }
        : {}),
      ...(plan.ignored.length ? { notImported: plan.ignored } : {}),
      totals: { applications: apps.length, ...byStatus },
    };
  },

  "not-interested"(store, values, positionals) {
    const id = parseId(positionals[0]);
    let before;
    const saved = store.update((apps) =>
      apps.map((a) => {
        if (a.id !== id) return a;
        before = a;
        const reason = values.reason !== undefined ? values.reason.trim() : a.notInterestedReason;
        return withDateChanges(a, { ...a, status: NOT_INTERESTED, notInterestedReason: reason ?? "" }, todayIsoDate());
      }),
    );
    if (!before) fail("NOT_FOUND", `No application with id ${id}.`);
    return { ok: true, before, application: saved.applications.find((a) => a.id === id) };
  },

  "bring-back"(store, values, positionals) {
    const id = parseId(positionals[0]);
    let before;
    const saved = store.update((apps) =>
      apps.map((a) => {
        if (a.id !== id) return a;
        before = a;
        if (a.status !== NOT_INTERESTED) fail("INVALID_ARGUMENT", `Application ${id} isn't in Not interested.`);
        return withDateChanges(a, { ...a, status: restoredStatus(a) }, todayIsoDate());
      }),
    );
    if (!before) fail("NOT_FOUND", `No application with id ${id}.`);
    return { ok: true, before, application: saved.applications.find((a) => a.id === id) };
  },

  interview(store, values, positionals) {
    const [action, rawId, rawInterviewId] = positionals;
    if (!["add", "update", "delete"].includes(action)) {
      fail("INVALID_ARGUMENT", "Use interview add, interview update or interview delete.");
    }
    const id = parseId(rawId);
    const fields = {};
    if (values.date !== undefined) fields.date = parseDate(values.date);
    if (values.interviewer !== undefined) fields.interviewer = values.interviewer.trim();
    if (values.notes !== undefined) fields.notes = values.notes.trim();
    if (values["thank-you-sent"] !== undefined) fields.thankYouSent = parseThankYou(values["thank-you-sent"]);

    let result;
    store.update((apps) =>
      apps.map((a) => {
        if (a.id !== id) return a;
        const app = { ...a, interviews: [...a.interviews] };
        if (action === "add") {
          const interview = { date: "", interviewer: "", thankYouSent: "", notes: "", ...fields };
          const same = app.interviews.find(
            (i) =>
              i.date === interview.date &&
              sameText(i.interviewer, interview.interviewer),
          );
          if (same && !values["allow-duplicate"]) {
            fail(
              "DUPLICATE",
              "This interview is already logged. Update it, or pass --allow-duplicate.",
              { existing: same, applicationId: id },
            );
          }
          interview.id = app.interviews.reduce((max, i) => Math.max(max, i.id), 0) + 1;
          app.interviews.push(interview);
          const previousStatus = app.status;
          if (!values["keep-status"] && ["Saved", "Applied", "Ghosted"].includes(app.status)) {
            app.status = "Interviewing";
            Object.assign(app, withDateChanges({ ...app, status: previousStatus }, app, todayIsoDate()));
          }
          result = {
            interview,
            ...(previousStatus !== app.status ? { statusChanged: { from: previousStatus, to: app.status } } : {}),
          };
        } else {
          const interviewId = parseId(rawInterviewId);
          const existing = findInterviewOrFail(app, interviewId);
          if (action === "delete") {
            app.interviews = app.interviews.filter((i) => i.id !== interviewId);
            result = { deleted: existing };
          } else {
            if (Object.keys(fields).length === 0) fail("INVALID_ARGUMENT", "Nothing to update. Pass at least one field.");
            const updated = { ...existing, ...fields };
            app.interviews = app.interviews.map((i) => (i.id === interviewId ? updated : i));
            result = { before: existing, interview: updated };
          }
        }
        result.application = app;
        return app;
      }),
    );
    if (!result) fail("NOT_FOUND", `No application with id ${id}.`);
    // Hand back the saved form (sorted, with ids) rather than our draft.
    const saved = findOrFail(store.read().applications, id);
    const savedInterview = result.interview && saved.interviews.find((i) => i.id === result.interview.id);
    return { ok: true, ...result, ...(savedInterview ? { interview: savedInterview } : {}), application: saved };
  },

  "thank-yous"(store) {
    const today = todayIsoDate();
    const owed = owedList(store.read().applications, today);
    return { ok: true, count: owed.length, owed };
  },

  sources(store) {
    const counts = new Map();
    for (const a of store.read().applications) {
      if (a.source) counts.set(a.source, (counts.get(a.source) ?? 0) + 1);
    }
    const used = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([source, count]) => ({ source, count }));
    return { ok: true, known: SOURCES, used };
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
    const submittedApps = apps.filter((a) => effectiveStatus(a) !== "Saved");
    const submitted = submittedApps.length;
    const responded = submittedApps.filter(gotResponse).length;
    const bySourceMap = new Map();
    for (const a of submittedApps) {
      const key = a.source || "Unknown";
      const entry = bySourceMap.get(key) ?? { source: key, submitted: 0, responded: 0, interviewed: 0 };
      entry.submitted++;
      if (gotResponse(a)) entry.responded++;
      if (a.interviews.length > 0 || a.status === "Interviewing") entry.interviewed++;
      bySourceMap.set(key, entry);
    }
    const bySource = [...bySourceMap.values()]
      .map((e) => ({ ...e, responseRate: rate(e.responded, e.submitted) }))
      .sort((a, b) => b.submitted - a.submitted || a.source.localeCompare(b.source));
    const upcomingInterviews = apps
      .flatMap((a) =>
        a.interviews
          .filter((i) => i.date && i.date >= today)
          .map((i) => ({ id: a.id, companyName: a.companyName, jobTitle: a.jobTitle, interviewId: i.id, date: i.date, interviewer: i.interviewer })),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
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
      responseRate: rate(responded, submitted),
      bySource,
      interviewsLogged: apps.reduce((n, a) => n + a.interviews.length, 0),
      upcomingInterviews,
      thankYousOwed: owedList(apps, today),
      staleDays,
      staleApplied: stale,
      followUpsDue: followUpList(readContactsOrEmpty(store), apps, today, 0),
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
        const next = withDateChanges(a, { ...a, status: "Ghosted" }, todayIsoDate());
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

  contact(store, values, positionals) {
    const [action, rawId] = positionals;
    const handler = contactCommands[action];
    if (!handler) {
      fail("INVALID_ARGUMENT", "Use contact add, update, list, get, log, delete or restore.");
    }
    const contacts = createContactStore({ dataDir: store.dataDir });
    const id = ["update", "get", "log", "delete"].includes(action) ? parseContactId(rawId) : undefined;
    return handler(contacts, store.read().applications, values, id);
  },

  "follow-ups"(store, values) {
    const days = values.days !== undefined ? parsePositiveInt(values.days, "days") : 0;
    const contacts = createContactStore({ dataDir: store.dataDir });
    const due = followUpList(contacts.read().contacts, store.read().applications, todayIsoDate(), days);
    return { ok: true, count: due.length, followUps: due };
  },

  where(store) {
    return {
      ok: true,
      dataDir: store.dataDir,
      dataFile: store.dataFile,
      backupDir: store.backupDir,
      dataFileExists: store.exists(),
      contactsFile: createContactStore({ dataDir: store.dataDir }).contactsFile,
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
