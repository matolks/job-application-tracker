// Copied from core/contacts.js by scripts/build-skill.mjs. Edit that file instead.
// The people in your job search: referrals, recruiters, alumni, friends at
// companies you're applying to. They're kept in contacts.json, next to the
// applications file, with the same lock and automatic backups.
//
// The skill and the desktop app both use this file. The skill carries its own
// copy (scripts/contacts.mjs). Make changes here, then run
// `npm run build:skill` to update that copy.

import fs from "node:fs";
import path from "node:path";
import { normalizeLinkedIn, normalizeRelationship } from "./catalog.mjs";
import {
  TrackerError,
  isIsoDate,
  resolveDataDir,
  todayIsoDate,
  withDataLock,
  writeJsonAtomic,
} from "./store.mjs";

export const CONTACTS_FORMAT = "job-application-tracker-contacts";
export const CONTACTS_VERSION = 1;

const CONTACTS_FILE_NAME = "contacts.json";
const BACKUP_PREFIX = "contacts-";
const MAX_AUTOMATIC_BACKUPS = 50;
const BACKUP_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

const text = (field) => (typeof field === "string" ? field.trim() : "");
const isoOrEmpty = (field) => (isIsoDate(text(field)) ? text(field) : "");

function normalizeApplicationIds(list) {
  if (!Array.isArray(list)) return [];
  const ids = list.map(Number).filter((id) => Number.isFinite(id) && id > 0);
  return [...new Set(ids)];
}

export { normalizeLinkedIn };

export function normalizePerson(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = Number(value.id);
  const name = text(value.name);
  if (!name) return null;
  return {
    id: Number.isInteger(id) && id > 0 ? id : 0,
    name,
    company: text(value.company),
    title: text(value.title),
    relationship: normalizeRelationship(value.relationship),
    email: text(value.email),
    phone: text(value.phone),
    linkedin: normalizeLinkedIn(value.linkedin),
    howMet: text(value.howMet),
    lastContacted: isoOrEmpty(value.lastContacted),
    nextFollowUp: isoOrEmpty(value.nextFollowUp),
    applicationIds: normalizeApplicationIds(value.applicationIds),
    notes: text(value.notes),
  };
}

// Every contact gets a small id that stays the same, so the skill and the
// app can point at one. Missing or repeated ids get new ones.
export function normalizePeople(list) {
  if (!Array.isArray(list)) return [];
  const people = list.map(normalizePerson).filter(Boolean);
  const seen = new Set();
  let nextId = people.reduce((max, p) => Math.max(max, p.id), 0) + 1;
  for (const person of people) {
    if (!person.id || seen.has(person.id)) person.id = nextId++;
    seen.add(person.id);
  }
  return people;
}

export function nextContactId(people) {
  return people.reduce((max, p) => Math.max(max, p.id), 0) + 1;
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Contacts with a follow-up date on or before today (plus withinDays),
// soonest first.
export function followUpsDue(people, today = todayIsoDate(), withinDays = 0) {
  const cutoff = withinDays > 0 ? addDays(today, withinDays) : today;
  return people
    .filter((p) => p.nextFollowUp && p.nextFollowUp <= cutoff)
    .sort((a, b) => a.nextFollowUp.localeCompare(b.nextFollowUp) || a.name.localeCompare(b.name));
}

// A dated line at the end of the notes, like "2026-12-14: Coffee chat".
export function appendDatedNote(existing, note, date = todayIsoDate()) {
  const line = `${date}: ${text(note)}`;
  return existing ? `${existing}\n${line}` : line;
}

// The same person: same email, or same name at the same company.
export function findSamePerson(people, candidate, ignoreId) {
  const email = text(candidate.email).toLowerCase();
  const name = text(candidate.name).toLowerCase();
  const company = text(candidate.company).toLowerCase();
  return people.find(
    (p) =>
      p.id !== ignoreId &&
      ((email && p.email.toLowerCase() === email) ||
        (name && p.name.toLowerCase() === name && p.company.toLowerCase() === company)),
  );
}

function extractPeople(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const source = parsed.state && typeof parsed.state === "object" ? parsed.state : parsed;
  if (!Array.isArray(source.contacts)) return null;
  return normalizePeople(source.contacts);
}

function emptyState() {
  return {
    format: CONTACTS_FORMAT,
    version: CONTACTS_VERSION,
    fileVersion: CONTACTS_VERSION,
    revision: 0,
    updatedAt: null,
    contacts: [],
  };
}

function timestampForFileName() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export function createContactStore({ dataDir = resolveDataDir() } = {}) {
  const contactsFile = path.join(dataDir, CONTACTS_FILE_NAME);
  const backupDir = path.join(dataDir, "backups");

  function readUnlocked() {
    let raw;
    try {
      raw = fs.readFileSync(contactsFile, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return emptyState();
      throw error;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TrackerError("CORRUPT", `Contacts file is not valid JSON: ${contactsFile}`);
    }
    const contacts = extractPeople(parsed);
    if (!contacts) {
      throw new TrackerError("CORRUPT", `Contacts file has no contacts list: ${contactsFile}`);
    }
    return {
      format: CONTACTS_FORMAT,
      version: CONTACTS_VERSION,
      fileVersion: Number.isInteger(parsed.version) ? parsed.version : CONTACTS_VERSION,
      revision: Number.isInteger(parsed.revision) ? parsed.revision : 0,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      contacts,
    };
  }

  function listBackups() {
    fs.mkdirSync(backupDir, { recursive: true });
    return fs
      .readdirSync(backupDir)
      .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(".json"))
      .map((name) => {
        const filePath = path.join(backupDir, name);
        return { fileName: name, filePath, mtimeMs: fs.statSync(filePath).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  }

  function pruneBackups() {
    const cutoff = Date.now() - BACKUP_RETENTION_MS;
    const files = listBackups();
    const doomed = new Set(files.filter((f) => f.mtimeMs < cutoff).map((f) => f.filePath));
    for (const f of files.slice(MAX_AUTOMATIC_BACKUPS)) doomed.add(f.filePath);
    for (const filePath of doomed) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // If a backup can't be deleted, just leave it.
      }
    }
  }

  function backupCurrent(current, backupType) {
    if (current.revision === 0 && current.contacts.length === 0) return;
    const fileName = `${BACKUP_PREFIX}${backupType}-${timestampForFileName()}-${Math.random()
      .toString(16)
      .slice(2, 8)}.json`;
    writeJsonAtomic(path.join(backupDir, fileName), {
      backupType,
      appName: "Job Application Tracker",
      createdAt: new Date().toISOString(),
      state: { version: CONTACTS_VERSION, contacts: current.contacts },
    });
    pruneBackups();
  }

  // If the file is damaged, move it into backups so nothing is lost.
  function quarantine() {
    if (!fs.existsSync(contactsFile)) return null;
    fs.mkdirSync(backupDir, { recursive: true });
    const target = path.join(backupDir, `corrupt-contacts-${timestampForFileName()}.json`);
    fs.renameSync(contactsFile, target);
    return target;
  }

  function commit(current, contacts, backupType) {
    if (current.fileVersion > CONTACTS_VERSION) {
      throw new TrackerError(
        "NEWER_FORMAT",
        `The contacts file was saved by a newer version of the tracker (format ${current.fileVersion}). Update this copy before making changes.`,
        { fileVersion: current.fileVersion, supportedVersion: CONTACTS_VERSION },
      );
    }
    const normalized = normalizePeople(contacts);
    if (JSON.stringify(normalized) === JSON.stringify(current.contacts)) return current;
    backupCurrent(current, backupType);
    const next = {
      format: CONTACTS_FORMAT,
      version: CONTACTS_VERSION,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
      contacts: normalized,
    };
    writeJsonAtomic(contactsFile, next);
    return { ...next, fileVersion: CONTACTS_VERSION };
  }

  return {
    dataDir,
    contactsFile,
    backupDir,

    exists() {
      return fs.existsSync(contactsFile);
    },

    read() {
      return readUnlocked();
    },

    // Save a whole new list. Pass expectedRevision to say "I last saw this
    // version"; if someone else saved since, we stop rather than overwrite.
    write(contacts, { expectedRevision, backupType = "before-save" } = {}) {
      return withDataLock(dataDir, () => {
        const current = readUnlocked();
        if (expectedRevision !== undefined && expectedRevision !== current.revision) {
          throw new TrackerError("CONFLICT", "The contacts file was changed by another process.", {
            state: current,
          });
        }
        return commit(current, contacts, backupType);
      });
    },

    // Load the latest list, let fn change it, and save the result.
    update(fn, { backupType = "before-save" } = {}) {
      return withDataLock(dataDir, () => {
        const current = readUnlocked();
        return commit(current, fn(structuredClone(current.contacts), current), backupType);
      });
    },

    listBackups,

    quarantineCorrupt: quarantine,

    restoreLatestBackup() {
      for (const backup of listBackups()) {
        let contacts;
        try {
          contacts = extractPeople(JSON.parse(fs.readFileSync(backup.filePath, "utf8")));
        } catch {
          contacts = null;
        }
        if (!contacts) continue;
        const state = withDataLock(dataDir, () => {
          let current;
          try {
            current = readUnlocked();
          } catch (error) {
            if (error.code !== "CORRUPT") throw error;
            quarantine();
            current = emptyState();
          }
          return commit(current, contacts, "before-restore");
        });
        return { state, restoredFrom: backup.filePath };
      }
      return null;
    },
  };
}
