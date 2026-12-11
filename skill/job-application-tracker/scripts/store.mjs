// GENERATED from core/store.js by scripts/build-skill.mjs. Do not edit here.
// Shared data layer for every edition of Job Application Tracker.
// Plain Node, no dependencies, no network access. The skill ships a copy of
// this file as scripts/store.mjs (see scripts/build-skill.mjs); edit it here.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const FORMAT = "job-application-tracker";
export const CURRENT_VERSION = 1;
export const STATUSES = ["Saved", "Applied", "Accepted", "Rejected", "Ghosted"];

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

// Data location shared by the skill and the desktop app.
// JOB_TRACKER_DIR overrides it, for tests or a synced folder.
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

export function normalizeApplication(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = Number(value.id);
  const text = (field) => (typeof field === "string" ? field.trim() : "");
  const dateApplied = text(value.dateApplied);
  return {
    id: Number.isFinite(id) ? id : Date.now(),
    dateApplied: dateApplied || todayIsoDate(),
    companyName: text(value.companyName),
    jobTitle: text(value.jobTitle),
    location: text(value.location),
    link: text(value.link),
    coverLetter: Boolean(value.coverLetter),
    reference: Boolean(value.reference),
    status: VALID_STATUSES.has(value.status) ? value.status : "Saved",
  };
}

export function normalizeApplications(list) {
  return Array.isArray(list) ? list.map(normalizeApplication).filter(Boolean) : [];
}

// Accepts the current file format, the old SQLite app state
// ({ version, applications }) and backup payloads ({ state: ... }).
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

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function createStore({ dataDir = resolveDataDir() } = {}) {
  const dataFile = path.join(dataDir, DATA_FILE_NAME);
  const lockFile = path.join(dataDir, LOCK_FILE_NAME);
  const backupDir = path.join(dataDir, "backups");

  function ensureDirs() {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  // Cross-process lock so the app and the skill never interleave writes.
  function withLock(fn) {
    ensureDirs();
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
      revision: Number.isInteger(parsed.revision) ? parsed.revision : 0,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      applications,
    };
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
        // Leave files that cannot be deleted.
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
    const normalized = normalizeApplications(applications);
    if (JSON.stringify(normalized) === JSON.stringify(current.applications)) {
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
    return next;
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

    // Replace the whole list. If expectedRevision is given and the file has
    // moved on since then, nothing is written and CONFLICT is thrown.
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

    // Locked read-modify-write. fn receives a copy of the list and returns
    // the new list.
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

    // Move an unreadable data file aside so a fresh one can be started.
    quarantineCorrupt: quarantine,

    // One-time import from the SQLite database used by desktop versions up to
    // 1.1.1. Only runs when no data file exists yet. The old file is untouched.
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

// Where desktop versions up to 1.1.1 kept their SQLite file. Electron names
// the folder after the app: "job-application-tracker" in development and
// "Job Application Tracker" in installed builds.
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
