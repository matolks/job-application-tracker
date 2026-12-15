// Reads a batch file of jobs (and optionally contacts) and works out what to
// add, without touching anything that's already tracked. tracker.mjs's
// import command does the saving.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { STATUSES, isIsoDate, nextApplicationId, normalizeWebsite } from "./store.mjs";
import { normalizeLocation, normalizeRelationship, normalizeSource } from "./catalog.mjs";
import { findSamePerson, nextContactId, normalizeLinkedIn } from "./contacts.mjs";

const JOB_KEYS = ["applications", "addApplications", "addJobs", "jobs"];
const CONTACT_KEYS = ["contacts", "addContacts"];
// Keys that describe the file rather than ask for changes.
const INFO_KEYS = new Set(["date", "search", "instructions_for_mac", "notIncluded", "note", "notes"]);

const str = (value) => (typeof value === "string" ? value.trim() : "");
const iso = (value) => (isIsoDate(str(value)) ? str(value) : "");
const statusKey = (value) => value.toLowerCase().replace(/[^a-z]/g, "");

export function linkKey(raw) {
  if (!raw) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return `${host}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

function normalizeLink(raw) {
  const trimmed = str(raw);
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

const jobKey = (company, title) => `${company.toLowerCase()}|${title.toLowerCase()}`;

// The newest file in a folder named like a daily file: "2026-12-15.json",
// "2026-12-15-deep.json" or a browser's renamed copy, "2026-12-15 (1).json".
export function newestDailyFile(dir = path.join(os.homedir(), "Downloads")) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const found = names
    .filter((name) => /^\d{4}-\d{2}-\d{2}.*\.json$/i.test(name))
    .map((name) => {
      const file = path.join(dir, name);
      return { file, mtime: fs.statSync(file).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
  return found[0]?.file ?? null;
}

// Pull the job and contact rows out of any batch file shape used so far:
// a plain list, or an object with lists under known keys.
export function rowsFrom(parsed) {
  const jobs = [];
  const contacts = [];
  const ignored = [];
  const sort = (list) => {
    for (const row of list) {
      if (row && typeof row === "object" && !Array.isArray(row) && str(row.name)) contacts.push(row);
      else jobs.push(row);
    }
  };
  if (Array.isArray(parsed)) {
    sort(parsed);
  } else if (parsed && typeof parsed === "object") {
    for (const [key, value] of Object.entries(parsed)) {
      if (JOB_KEYS.includes(key) && Array.isArray(value)) sort(value);
      else if (CONTACT_KEYS.includes(key) && Array.isArray(value)) contacts.push(...value);
      else if (!INFO_KEYS.has(key)) ignored.push(key);
    }
  }
  return { jobs, contacts, ignored };
}

// One job row, in either shape (company/title or companyName/jobTitle).
export function jobFromRow(row, today) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return { error: "not a job entry" };
  if ("oldLink" in row || "newLink" in row) return { error: "a link fix, not a new job" };
  const companyName = str(row.companyName) || str(row.company);
  const jobTitle = str(row.jobTitle) || str(row.title);
  if (!companyName || !jobTitle) return { error: "needs a company and a title" };
  let status = "Saved";
  if (str(row.status)) {
    status = STATUSES.find((s) => statusKey(s) === statusKey(str(row.status)));
    if (!status) return { error: `unknown status "${row.status}"` };
  }
  const contact =
    typeof row.contact === "string"
      ? { name: str(row.contact), title: "", email: "" }
      : { name: str(row.contact?.name), title: str(row.contact?.title), email: str(row.contact?.email) };
  return {
    job: {
      // A Saved job's applied date is the day it was added.
      dateApplied: status === "Saved" ? today : iso(row.dateApplied) || iso(row.date) || today,
      dateAdded: today,
      datePosted: iso(row.datePosted),
      deadline: iso(row.deadline),
      companyName,
      jobTitle,
      location: normalizeLocation(str(row.location)).location,
      link: normalizeLink(row.link),
      website: normalizeWebsite(str(row.website)),
      coverLetter: row.coverLetter === true,
      reference: row.reference === true,
      status,
      source: normalizeSource(str(row.source)),
      contact,
      notes: str(row.notes),
      interviews: Array.isArray(row.interviews) ? row.interviews : [],
    },
  };
}

// Work out what to add. Nothing that's already tracked is changed.
export function planImport(parsed, applications, people, today) {
  const { jobs, contacts, ignored } = rowsFrom(parsed);
  const byLink = new Map();
  const byJob = new Map();
  const remember = (app) => {
    const k = linkKey(app.link);
    if (k && !byLink.has(k)) byLink.set(k, app);
    const j = jobKey(app.companyName, app.jobTitle);
    if (!byJob.has(j)) byJob.set(j, app);
  };
  applications.forEach(remember);

  const addedApps = [];
  const skippedJobs = [];
  const invalidJobs = [];
  let all = [...applications];
  jobs.forEach((row, index) => {
    const { job, error } = jobFromRow(row, today);
    if (error) {
      invalidJobs.push({ row: index + 1, company: str(row?.companyName) || str(row?.company), reason: error });
      return;
    }
    const sameLink = byLink.get(linkKey(job.link));
    const same = sameLink ?? byJob.get(jobKey(job.companyName, job.jobTitle));
    if (same) {
      const inFile = addedApps.includes(same);
      skippedJobs.push({
        company: job.companyName,
        title: job.jobTitle,
        reason: inFile ? "listed twice in the file" : `already tracked (${sameLink ? "same link" : "same company and title"})`,
        ...(inFile ? {} : { existingId: same.id, existingStatus: same.status }),
      });
      return;
    }
    const app = { id: nextApplicationId(all), ...job };
    all = [app, ...all];
    addedApps.push(app);
    remember(app);
  });

  const addedPeople = [];
  const skippedPeople = [];
  let everyone = [...people];
  for (const row of contacts) {
    const name = str(row?.name);
    if (!name) continue;
    const links = Array.isArray(row.linkApplications) ? row.linkApplications : [];
    const ids = new Set(Array.isArray(row.applicationIds) ? row.applicationIds.filter(Number.isInteger) : []);
    for (const link of links) {
      if (Number.isInteger(link)) ids.add(link);
      else for (const app of all) if (str(link) && app.companyName.toLowerCase() === str(link).toLowerCase()) ids.add(app.id);
    }
    const applicationIds = [...ids].filter((id) => all.some((a) => a.id === id));
    const person = {
      name,
      company: str(row.company) || (typeof links[0] === "string" ? str(links[0]) : ""),
      title: str(row.title),
      relationship: normalizeRelationship(row.relationship),
      email: str(row.email),
      phone: str(row.phone),
      linkedin: normalizeLinkedIn(row.linkedin),
      howMet: str(row.howMet),
      lastContacted: iso(row.lastContacted),
      nextFollowUp: iso(row.nextFollowUp) || iso(row.followUp),
      applicationIds,
      notes: str(row.notes),
    };
    const same = findSamePerson(everyone, person);
    if (same) {
      skippedPeople.push({ name, reason: "already in your contacts", existingId: same.id });
      continue;
    }
    const added = { id: nextContactId(everyone), ...person };
    everyone = [...everyone, added];
    addedPeople.push(added);
  }

  return { addedApps, skippedJobs, invalidJobs, addedPeople, skippedPeople, ignored };
}
