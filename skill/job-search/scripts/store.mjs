// Copied from core/store.js by scripts/build-skill.mjs. Edit that file instead.
// Everything that reads or saves your applications lives here. The skill and
// the desktop app both use this file, so they always agree on the data.
// It only uses built-in Node modules and never touches the network. (The
// desktop app fetches company logos itself, in electron/main.js.)
// The skill carries its own copy (scripts/store.mjs). Make changes here, then
// run `npm run build:skill` to update that copy.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const FORMAT = "job-application-tracker";
// Version 2 added interviews, notes, source, a contact and the Interviewing
// status. Version 1 files load as they are; the new fields start empty.
export const CURRENT_VERSION = 2;
// "Not interested" holds jobs you passed on; they stay so the job search skips them.
export const STATUSES = ["Saved", "Applied", "Interviewing", "Accepted", "Rejected", "Ghosted", "Not interested"];

const DATA_FILE_NAME = "applications.json";
const LOCK_FILE_NAME = "applications.lock";
const BACKUP_PREFIX = "job-application-tracker-";
const MAX_AUTOMATIC_BACKUPS = 50;
const BACKUP_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
const LOCK_TIMEOUT_MS = 5000;
const LOCK_STALE_MS = 10000;
const VALID_STATUSES = new Set(STATUSES);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export class TrackerError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "TrackerError";
    this.code = code;
    this.details = details;
  }
}

// Your data lives in ~/.job-application-tracker by default. Set
// JOB_TRACKER_DIR to keep it somewhere else, like a synced folder.
export function resolveDataDir(env = process.env) {
  if (env.JOB_TRACKER_DIR && env.JOB_TRACKER_DIR.trim()) {
    return path.resolve(env.JOB_TRACKER_DIR.trim());
  }
  return path.join(os.homedir(), ".job-application-tracker");
}

export function todayIsoDate() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function isIsoDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// The company's own website, kept as a bare domain like "stripe.com".
// Optional; the desktop app uses it to show the company's logo.
export function normalizeWebsite(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : "";
  } catch {
    return "";
  }
}

const text = (field) => (typeof field === "string" ? field.trim() : "");
const isoOrEmpty = (field) => (isIsoDate(text(field)) ? text(field) : "");

// One person to follow up with, like a recruiter or the referral.
export function normalizeContact(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return { name: text(source.name), title: text(source.title), email: text(source.email) };
}

// A single interview. thankYouSent is the date the thank-you went out, or ""
// if it hasn't yet. The date can be "" when it isn't known.
function normalizeInterview(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = Number(value.id);
  return {
    id: Number.isInteger(id) && id > 0 ? id : 0,
    date: isoOrEmpty(value.date),
    interviewer: text(value.interviewer),
    thankYouSent: isoOrEmpty(value.thankYouSent),
    notes: text(value.notes),
  };
}

// Oldest first, undated last. Every interview gets an id that's unique
// within its application, so the skill and the app can point at one.
export function normalizeInterviews(list) {
  if (!Array.isArray(list)) return [];
  const interviews = list.map(normalizeInterview).filter(Boolean);
  const seen = new Set();
  let nextId = interviews.reduce((max, i) => Math.max(max, i.id), 0) + 1;
  for (const interview of interviews) {
    if (!interview.id || seen.has(interview.id)) interview.id = nextId++;
    seen.add(interview.id);
  }
  return interviews.sort(
    (a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.id - b.id,
  );
}

// Interviews whose date has passed with no thank-you recorded.
export function thankYousOwed(application, today = todayIsoDate()) {
  return (application.interviews ?? []).filter(
    (i) => i.date && i.date <= today && !i.thankYouSent,
  );
}

export function normalizeApplication(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = Number(value.id);
  const dateApplied = text(value.dateApplied) || todayIsoDate();
  const status = VALID_STATUSES.has(value.status) ? value.status : "Saved";
  // Only a Not interested job keeps where it came from and why.
  const setAside =
    status === "Not interested"
      ? {
          previousStatus:
            VALID_STATUSES.has(value.previousStatus) && value.previousStatus !== "Not interested"
              ? value.previousStatus
              : "Saved",
          notInterestedReason: text(value.notInterestedReason),
        }
      : {};
  return {
    id: Number.isFinite(id) ? id : Date.now(),
    dateApplied,
    // Older entries only have dateApplied, which was the day they were added.
    dateAdded: isoOrEmpty(value.dateAdded) || dateApplied,
    datePosted: isoOrEmpty(value.datePosted),
    deadline: isoOrEmpty(value.deadline),
    statusDate: isoOrEmpty(value.statusDate) || dateApplied,
    companyName: text(value.companyName),
    jobTitle: text(value.jobTitle),
    location: text(value.location),
    link: text(value.link),
    website: normalizeWebsite(value.website),
    coverLetter: Boolean(value.coverLetter),
    reference: Boolean(value.reference),
    status,
    ...setAside,
    source: text(value.source),
    contact: normalizeContact(value.contact),
    notes: typeof value.notes === "string" ? value.notes.trim() : "",
    interviews: normalizeInterviews(value.interviews),
  };
}

export function normalizeApplications(list) {
  return Array.isArray(list) ? list.map(normalizeApplication).filter(Boolean) : [];
}

// Pull the list of applications out of any file we've ever written:
// the current format, the old desktop app's format, or a backup.
function extractApplications(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const source = parsed.state && typeof parsed.state === "object" ? parsed.state : parsed;
  if (!Array.isArray(source.applications)) return null;
  return normalizeApplications(source.applications);
}

function emptyState() {
  return {
    format: FORMAT,
    version: CURRENT_VERSION,
    fileVersion: CURRENT_VERSION,
    revision: 0,
    updatedAt: null,
    applications: [],
  };
}

export function nextApplicationId(applications) {
  const maxId = applications.reduce((max, app) => Math.max(max, app.id), 0);
  return Math.max(Date.now(), maxId + 1);
}

function timestampForFileName() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Only one program saves at a time. If the app and the skill both try at
// once, the second waits a moment instead of clobbering the first. The
// applications and the contacts share this one lock.
export function withDataLock(dataDir, fn) {
  const lockFile = path.join(dataDir, LOCK_FILE_NAME);
  fs.mkdirSync(path.join(dataDir, "backups"), { recursive: true });
  const started = Date.now();
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(lockFile, "wx");
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_STALE_MS) {
          fs.rmSync(lockFile, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > LOCK_TIMEOUT_MS) {
        throw new TrackerError("LOCKED", `Data file is locked by another process (${lockFile}).`);
      }
      sleepSync(25);
    }
  }
  try {
    return fn();
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lockFile, { force: true });
  }
}

export function createStore({ dataDir = resolveDataDir() } = {}) {
  const dataFile = path.join(dataDir, DATA_FILE_NAME);
  const backupDir = path.join(dataDir, "backups");

  function ensureDirs() {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const withLock = (fn) => withDataLock(dataDir, fn);

  function readUnlocked() {
    let raw;
    try {
      raw = fs.readFileSync(dataFile, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return emptyState();
      throw error;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TrackerError("CORRUPT", `Data file is not valid JSON: ${dataFile}`);
    }
    const applications = extractApplications(parsed);
    if (!applications) {
      throw new TrackerError("CORRUPT", `Data file has no applications list: ${dataFile}`);
    }
    return {
      format: FORMAT,
      version: CURRENT_VERSION,
      fileVersion: Number.isInteger(parsed.version) ? parsed.version : 1,
      revision: Number.isInteger(parsed.revision) ? parsed.revision : 0,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      applications,
    };
  }

  // A file saved by a newer version may hold fields this one doesn't know.
  // Saving over it would drop them, so refuse instead.
  function assertWritable(current) {
    if ((current.fileVersion ?? CURRENT_VERSION) > CURRENT_VERSION) {
      throw new TrackerError(
        "NEWER_FORMAT",
        `The data file was saved by a newer version of the tracker (format ${current.fileVersion}). Update this copy before making changes.`,
        { fileVersion: current.fileVersion, supportedVersion: CURRENT_VERSION },
      );
    }
  }

  function backupPayload(state, backupType) {
    return {
      backupType,
      appName: "Job Application Tracker",
      appStateVersion: CURRENT_VERSION,
      createdAt: new Date().toISOString(),
      state: { version: CURRENT_VERSION, applications: state.applications },
    };
  }

  function listBackups() {
    ensureDirs();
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
    if (current.revision === 0 && current.applications.length === 0) return null;
    ensureDirs();
    const fileName = `${BACKUP_PREFIX}${backupType}-${timestampForFileName()}-${Math.random()
      .toString(16)
      .slice(2, 8)}.json`;
    const filePath = path.join(backupDir, fileName);
    writeJsonAtomic(filePath, backupPayload(current, backupType));
    pruneBackups();
    return filePath;
  }

  function quarantine() {
    if (!fs.existsSync(dataFile)) return null;
    ensureDirs();
    const target = path.join(backupDir, `corrupt-applications-${timestampForFileName()}.json`);
    fs.renameSync(dataFile, target);
    return target;
  }

  function commit(current, applications, backupType) {
    assertWritable(current);
    const normalized = normalizeApplications(applications);
    if (
      current.fileVersion === CURRENT_VERSION &&
      JSON.stringify(normalized) === JSON.stringify(current.applications)
    ) {
      return current;
    }
    backupCurrent(current, backupType);
    const next = {
      format: FORMAT,
      version: CURRENT_VERSION,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
      applications: normalized,
    };
    writeJsonAtomic(dataFile, next);
    return { ...next, fileVersion: CURRENT_VERSION };
  }

  return {
    dataDir,
    dataFile,
    backupDir,

    exists() {
      return fs.existsSync(dataFile);
    },

    read() {
      return readUnlocked();
    },

    // Save a whole new list. Pass expectedRevision to say "I last saw this
    // version"; if someone else saved since, we stop rather than overwrite.
    write(applications, { expectedRevision, backupType = "before-save" } = {}) {
      return withLock(() => {
        const current = readUnlocked();
        if (expectedRevision !== undefined && expectedRevision !== current.revision) {
          throw new TrackerError(
            "CONFLICT",
            "The data file was changed by another process.",
            { state: current },
          );
        }
        return commit(current, applications, backupType);
      });
    },

    // Load the latest list, let fn change it, and save the result, all
    // without anyone else saving in between.
    update(fn, { backupType = "before-save" } = {}) {
      return withLock(() => {
        const current = readUnlocked();
        const nextApplications = fn(structuredClone(current.applications), current);
        return commit(current, nextApplications, backupType);
      });
    },

    reset() {
      return withLock(() => commit(readUnlocked(), [], "before-reset"));
    },

    exportBackup(filePath) {
      const current = readUnlocked();
      writeJsonAtomic(filePath, backupPayload(current, "manual-export"));
      return filePath;
    },

    importBackup(filePath) {
      const applications = readBackupFile(filePath);
      return withLock(() => commit(readUnlocked(), applications, "before-import"));
    },

    restoreLatestBackup() {
      for (const backup of listBackups()) {
        let applications;
        try {
          applications = readBackupFile(backup.filePath);
        } catch {
          continue;
        }
        const state = withLock(() => {
          let current;
          try {
            current = readUnlocked();
          } catch (error) {
            if (error.code !== "CORRUPT") throw error;
            quarantine();
            current = emptyState();
          }
          return commit(current, applications, "before-restore");
        });
        return { state, restoredFrom: backup.filePath };
      }
      return null;
    },

    listBackups,

    clearOldBackups() {
      const before = listBackups().length;
      pruneBackups();
      const after = listBackups().length;
      return { deletedCount: Math.max(0, before - after), keptCount: after, backupDir };
    },

    // If the data file is damaged, move it into backups so nothing is lost
    // and a fresh file can take its place.
    quarantineCorrupt: quarantine,

    // Desktop versions up to 1.1.1 stored data in SQLite. This copies it over
    // once, the first time, and leaves the old file alone.
    async migrateLegacySqlite(candidatePaths = legacySqlitePaths()) {
      if (fs.existsSync(dataFile)) return { migrated: false, reason: "data-file-exists" };
      const found = candidatePaths
        .filter((p) => fs.existsSync(p))
        .map((p) => ({ p, mtimeMs: fs.statSync(p).mtimeMs }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      if (found.length === 0) return { migrated: false, reason: "no-legacy-database" };
      let sqlite;
      try {
        sqlite = await import("node:sqlite");
      } catch {
        throw new TrackerError(
          "SQLITE_UNAVAILABLE",
          "Reading the old database needs Node 22.13 or newer (or Node 22.5+ with --experimental-sqlite).",
          { candidates: found.map((f) => f.p) },
        );
      }
      for (const { p } of found) {
        const db = new sqlite.DatabaseSync(p, { readOnly: true });
        let row;
        try {
          row = db.prepare("SELECT value FROM app_state WHERE key = 'main'").get();
        } catch {
          row = null;
        } finally {
          db.close();
        }
        if (!row?.value) continue;
        let applications;
        try {
          applications = extractApplications(JSON.parse(row.value));
        } catch {
          applications = null;
        }
        if (!applications) continue;
        const state = withLock(() => {
          if (fs.existsSync(dataFile)) return null;
          return commit(emptyState(), applications, "migration");
        });
        if (!state) return { migrated: false, reason: "data-file-exists" };
        return { migrated: true, from: p, count: applications.length, state };
      }
      return { migrated: false, reason: "legacy-database-empty" };
    },
  };
}

export function readBackupFile(filePath) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new TrackerError("INVALID_BACKUP", `Could not read backup: ${error.message}`);
  }
  const applications = extractApplications(parsed);
  if (!applications) {
    throw new TrackerError("INVALID_BACKUP", "Backup file contains no applications list.");
  }
  return applications;
}

// Where the old desktop app kept its database. The folder name differs
// between the installed app and a development build, so we check both.
export function legacySqlitePaths(env = process.env, platform = process.platform) {
  const home = os.homedir();
  let appData;
  if (platform === "darwin") appData = path.join(home, "Library", "Application Support");
  else if (platform === "win32") appData = env.APPDATA || path.join(home, "AppData", "Roaming");
  else appData = env.XDG_CONFIG_HOME || path.join(home, ".config");
  return ["Job Application Tracker", "job-application-tracker"].map((name) =>
    path.join(appData, name, "data", "job-applications.sqlite"),
  );
}
