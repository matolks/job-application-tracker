// Copied from core/search-files.js by scripts/build-skill.mjs. Edit that file instead.
// The job search profile and the saved resumes. The desktop app's Settings
// edits the profile; the job-search skill reads and writes both. Both live next to the
// applications file, in ~/.job-application-tracker (or $JOB_TRACKER_DIR):
//
//   search-profile.json            what the job search looks for
//   search-profile.previous.json   the version before the last change
//   resumes/                       copies of the resumes you added
//   resumes/resumes.json           their names and which one is the default
//
// Only built-in Node modules, no network. The job-search skill carries a copy
// (scripts/search-files.mjs). Edit this file, then run `npm run build:skill`.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveDataDir } from "./store.mjs";

export const PROFILE_FILE_NAME = "search-profile.json";
export const PREVIOUS_PROFILE_FILE_NAME = "search-profile.previous.json";
const PROFILE_BACKUP_PREFIX = "search-profile-";
const MAX_PROFILE_BACKUPS = 20;
const RESUME_INDEX_NAME = "resumes.json";

export const RESUME_EXTENSIONS = [".pdf", ".docx", ".doc", ".txt", ".md", ".rtf"];
export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

// The lists Settings shows, in the order it shows them.
export const PROFILE_LISTS = [
  "roles.titles",
  "roles.keywords",
  "roles.excludeTitles",
  "skills",
  "locations.preferred",
  "locations.acceptable",
  "companies.include",
  "companies.skip",
];
const MAX_LIST_ENTRIES = 300;
const MAX_ENTRY_LENGTH = 120;

export class SearchFilesError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SearchFilesError";
    this.code = code;
  }
}

export function blankProfile() {
  return {
    about: "",
    roles: { titles: [], keywords: [], excludeTitles: [] },
    skills: [],
    experience: { years: 0 },
    locations: { preferred: [], acceptable: [] },
    companies: { include: [], skip: [], watch: [] },
    maxAgeDays: 30,
    includeInternships: false,
    includeCoops: true,
  };
}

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

// Trimmed, no blanks, no repeats (ignoring case), not too long.
export function cleanList(value) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item !== "string") continue;
    const text = item.trim().replace(/\s+/g, " ").slice(0, MAX_ENTRY_LENGTH);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length >= MAX_LIST_ENTRIES) break;
  }
  return out;
}

function watchKey(w) {
  return `${String(w?.ats ?? "").toLowerCase()}/${String(w?.slug ?? "").toLowerCase()}`;
}

// What the Settings screen edits, taken from a profile file.
export function profileForm(raw) {
  const p = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const form = {};
  for (const field of PROFILE_LISTS) setPath(form, field, cleanList(getPath(p, field)));
  const years = Number(p.experience?.years);
  form.experience = { years: Number.isFinite(years) && years >= 0 ? years : 0 };
  form.maxAgeDays = Number.isFinite(p.maxAgeDays) && p.maxAgeDays > 0 ? p.maxAgeDays : 30;
  form.includeInternships = p.includeInternships === true;
  form.includeCoops = p.includeCoops !== false;
  form.about = typeof p.about === "string" ? p.about : "";
  form.companies.watch = (Array.isArray(p.companies?.watch) ? p.companies.watch : [])
    .filter((w) => w && typeof w.slug === "string" && typeof w.ats === "string")
    .map((w) => ({ name: typeof w.name === "string" && w.name ? w.name : w.slug, ats: w.ats, slug: w.slug }));
  return form;
}

// Put what Settings sends back into the profile. Anything Settings doesn't
// edit (the experience thresholds, notes the skill keeps) stays as it was.
// Watched boards can only be removed here; the skill adds them, since it
// checks the board address first.
export function applyProfileForm(raw, form) {
  if (!form || typeof form !== "object" || Array.isArray(form)) {
    throw new SearchFilesError("INVALID_PROFILE", "The search settings weren't readable.");
  }
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : blankProfile();
  const next = structuredClone(base);
  for (const field of PROFILE_LISTS) {
    const value = getPath(form, field);
    if (value !== undefined) setPath(next, field, cleanList(value));
  }
  if (form.experience?.years !== undefined) {
    const years = Number(form.experience.years);
    if (!Number.isFinite(years) || years < 0 || years > 50) {
      throw new SearchFilesError("INVALID_PROFILE", "Years of experience needs a number from 0 to 50.");
    }
    setPath(next, "experience.years", Math.round(years * 2) / 2);
  }
  if (form.maxAgeDays !== undefined) {
    const days = Number(form.maxAgeDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new SearchFilesError("INVALID_PROFILE", "Posting age needs a whole number of days from 1 to 365.");
    }
    next.maxAgeDays = days;
  }
  if (form.includeInternships !== undefined) next.includeInternships = form.includeInternships === true;
  if (form.includeCoops !== undefined) next.includeCoops = form.includeCoops !== false;
  if (typeof form.about === "string") next.about = form.about.trim().slice(0, 500);
  if (Array.isArray(form.companies?.watch)) {
    const keep = new Set(form.companies.watch.map(watchKey));
    const current = Array.isArray(base.companies?.watch) ? base.companies.watch : [];
    setPath(next, "companies.watch", structuredClone(current.filter((w) => keep.has(watchKey(w)))));
  }
  return next;
}

// A file that could be a search profile: an object with at least one of the
// things a profile has.
export function looksLikeProfile(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return ["roles", "skills", "locations", "companies", "experience"].some((k) => k in value);
}

function contentVersion(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function writeFileAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(temp, text, "utf8");
  fs.renameSync(temp, filePath);
}

function timestampForFileName(date) {
  return date.toISOString().replace(/[:.]/g, "-");
}

function cleanLabel(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

// "Vince Resume (AI).pdf" -> "Vince Resume (AI)"
function labelFromFile(fileName) {
  return cleanLabel(path.basename(fileName, path.extname(fileName)).replace(/[_]+/g, " "));
}

function safeFileName(fileName) {
  const base = path.basename(fileName).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return base && !base.startsWith(".") ? base : `resume${path.extname(fileName).toLowerCase()}`;
}

export function createSearchFiles({ dataDir = resolveDataDir(), now = () => new Date() } = {}) {
  const profileFile = path.join(dataDir, PROFILE_FILE_NAME);
  const previousProfileFile = path.join(dataDir, PREVIOUS_PROFILE_FILE_NAME);
  const backupDir = path.join(dataDir, "backups");
  const resumesDir = path.join(dataDir, "resumes");
  const resumeIndexFile = path.join(resumesDir, RESUME_INDEX_NAME);

  // ---- Profile ----------------------------------------------------------

  // { exists, version, raw, broken, previousExists }. version changes
  // whenever the file does, so a save can tell it's overwriting a change
  // the skill made in the meantime. broken means the file isn't valid JSON.
  function readProfile() {
    const previousExists = fs.existsSync(previousProfileFile);
    let text;
    try {
      text = fs.readFileSync(profileFile, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { exists: false, version: null, raw: null, broken: false, previousExists };
      throw error;
    }
    const version = contentVersion(text);
    try {
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("not an object");
      return { exists: true, version, raw, broken: false, previousExists };
    } catch {
      return { exists: true, version, raw: null, broken: true, previousExists };
    }
  }

  function pruneProfileBackups() {
    let names;
    try {
      names = fs.readdirSync(backupDir).filter((n) => n.startsWith(PROFILE_BACKUP_PREFIX) && n.endsWith(".json"));
    } catch {
      return;
    }
    names.sort();
    for (const name of names.slice(0, Math.max(0, names.length - MAX_PROFILE_BACKUPS))) {
      fs.rmSync(path.join(backupDir, name), { force: true });
    }
  }

  // Save a whole profile. The file it replaces becomes
  // search-profile.previous.json and a dated copy goes in backups/.
  // Pass expectedVersion (from readProfile) to refuse to save over a change
  // made since then; null means "only if there's no profile yet".
  function saveProfile(raw, { expectedVersion } = {}) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new SearchFilesError("INVALID_PROFILE", "A search profile has to be a JSON object.");
    }
    const current = readProfile();
    if (expectedVersion !== undefined && expectedVersion !== current.version) {
      throw new SearchFilesError("CONFLICT", "The search profile changed since it was loaded.");
    }
    const text = `${JSON.stringify(raw, null, 2)}\n`;
    if (current.exists) {
      const old = fs.readFileSync(profileFile, "utf8");
      if (old === text) return current;
      writeFileAtomic(previousProfileFile, old);
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(
        path.join(backupDir, `${PROFILE_BACKUP_PREFIX}${timestampForFileName(now())}-${crypto.randomBytes(3).toString("hex")}.json`),
        old,
        "utf8",
      );
      pruneProfileBackups();
    }
    writeFileAtomic(profileFile, text);
    return readProfile();
  }

  function importProfile(filePath) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      throw new SearchFilesError("INVALID_PROFILE", "That file isn't a search profile (it isn't valid JSON).");
    }
    if (!looksLikeProfile(parsed)) {
      throw new SearchFilesError("INVALID_PROFILE", "That file isn't a search profile (no roles, skills or locations in it).");
    }
    return saveProfile(parsed);
  }

  // Put back the version before the last change. The one it replaces becomes
  // the previous version, so this can be undone the same way.
  function restorePreviousProfile() {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(previousProfileFile, "utf8"));
    } catch {
      return null;
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    return saveProfile(raw);
  }

  // ---- Resumes ----------------------------------------------------------

  function readIndex() {
    try {
      const parsed = JSON.parse(fs.readFileSync(resumeIndexFile, "utf8"));
      return Array.isArray(parsed?.resumes) ? parsed.resumes : [];
    } catch {
      return [];
    }
  }

  function writeIndex(entries) {
    const resumes = entries.map(({ id, file, label, addedAt, isDefault }) => ({ id, file, label, addedAt, isDefault }));
    writeFileAtomic(resumeIndexFile, `${JSON.stringify({ resumes }, null, 2)}\n`);
  }

  // The index, checked against the folder: entries whose file is gone are
  // dropped, resume files dropped into the folder by hand are picked up,
  // and there's always exactly one default when there are any resumes.
  function syncedEntries() {
    const files = fs.existsSync(resumesDir)
      ? fs
          .readdirSync(resumesDir, { withFileTypes: true })
          .filter((d) => d.isFile() && RESUME_EXTENSIONS.includes(path.extname(d.name).toLowerCase()))
          .map((d) => d.name)
      : [];
    const onDisk = new Set(files);
    const seenFiles = new Set();
    const seenIds = new Set();
    const entries = [];
    for (const e of readIndex()) {
      if (!e || typeof e.file !== "string" || !onDisk.has(e.file) || seenFiles.has(e.file)) continue;
      const id = typeof e.id === "string" && /^[a-z0-9-]{1,64}$/.test(e.id) && !seenIds.has(e.id) ? e.id : crypto.randomUUID();
      seenFiles.add(e.file);
      seenIds.add(id);
      entries.push({
        id,
        file: e.file,
        label: cleanLabel(e.label) || labelFromFile(e.file),
        addedAt: typeof e.addedAt === "string" ? e.addedAt : "",
        isDefault: e.isDefault === true,
      });
    }
    for (const file of files.sort()) {
      if (seenFiles.has(file)) continue;
      const added = fs.statSync(path.join(resumesDir, file)).mtime.toISOString();
      entries.push({ id: crypto.randomUUID(), file, label: labelFromFile(file), addedAt: added, isDefault: false });
    }
    const defaults = entries.filter((e) => e.isDefault);
    if (entries.length && defaults.length !== 1) {
      const keep = defaults[0] ?? entries[0];
      for (const e of entries) e.isDefault = e === keep;
    }
    return entries;
  }

  function describe(entry) {
    const filePath = path.join(resumesDir, entry.file);
    let size = 0;
    try {
      size = fs.statSync(filePath).size;
    } catch {
      // Removed since the folder was read.
    }
    return { ...entry, path: filePath, size };
  }

  // Default first, then newest first.
  function listResumes() {
    const entries = syncedEntries();
    const before = JSON.stringify(readIndex());
    if (entries.length || fs.existsSync(resumeIndexFile)) {
      const after = entries.map(({ id, file, label, addedAt, isDefault }) => ({ id, file, label, addedAt, isDefault }));
      if (JSON.stringify(after) !== before) writeIndex(entries);
    }
    return entries
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.addedAt.localeCompare(a.addedAt))
      .map(describe);
  }

  function findEntry(entries, id) {
    const entry = entries.find((e) => e.id === id);
    if (!entry) throw new SearchFilesError("NOT_FOUND", "That resume isn't in the resumes folder anymore.");
    return entry;
  }

  // Copy a resume into the resumes folder. The original stays where it was.
  // The first resume added becomes the default.
  function addResume(sourcePath, { label } = {}) {
    const ext = path.extname(sourcePath).toLowerCase();
    if (!RESUME_EXTENSIONS.includes(ext)) {
      throw new SearchFilesError("INVALID_RESUME", `${path.basename(sourcePath)} isn't a resume file. Use ${RESUME_EXTENSIONS.join(", ")}.`);
    }
    let stat;
    try {
      stat = fs.statSync(sourcePath);
    } catch {
      throw new SearchFilesError("NOT_FOUND", `Can't find ${path.basename(sourcePath)}.`);
    }
    if (!stat.isFile()) throw new SearchFilesError("INVALID_RESUME", `${path.basename(sourcePath)} isn't a file.`);
    if (stat.size > MAX_RESUME_BYTES) {
      throw new SearchFilesError("INVALID_RESUME", `${path.basename(sourcePath)} is over 10 MB.`);
    }
    fs.mkdirSync(resumesDir, { recursive: true });
    const entries = syncedEntries();
    const wanted = safeFileName(sourcePath);
    const stem = path.basename(wanted, path.extname(wanted));
    let file = wanted;
    for (let n = 2; fs.existsSync(path.join(resumesDir, file)); n++) file = `${stem} (${n})${path.extname(wanted)}`;
    fs.copyFileSync(sourcePath, path.join(resumesDir, file), fs.constants.COPYFILE_EXCL);
    const entry = {
      id: crypto.randomUUID(),
      file,
      label: cleanLabel(label) || labelFromFile(file),
      addedAt: now().toISOString(),
      isDefault: entries.length === 0,
    };
    entries.push(entry);
    writeIndex(entries);
    return describe(entry);
  }

  function renameResume(id, label) {
    const entries = syncedEntries();
    const entry = findEntry(entries, id);
    entry.label = cleanLabel(label) || labelFromFile(entry.file);
    writeIndex(entries);
    return describe(entry);
  }

  function setDefaultResume(id) {
    const entries = syncedEntries();
    const entry = findEntry(entries, id);
    for (const e of entries) e.isDefault = e === entry;
    writeIndex(entries);
    return describe(entry);
  }

  // Delete the copy in the resumes folder (not the original you added it
  // from). If it was the default, the newest remaining one takes over.
  function removeResume(id) {
    const entries = syncedEntries();
    const entry = findEntry(entries, id);
    fs.rmSync(path.join(resumesDir, entry.file), { force: true });
    const rest = entries.filter((e) => e !== entry);
    if (entry.isDefault && rest.length) {
      const newest = [...rest].sort((a, b) => b.addedAt.localeCompare(a.addedAt))[0];
      for (const e of rest) e.isDefault = e === newest;
    }
    writeIndex(rest);
    return { removed: entry.file };
  }

  function resumePath(id) {
    return path.join(resumesDir, findEntry(syncedEntries(), id).file);
  }

  return {
    dataDir,
    profileFile,
    previousProfileFile,
    resumesDir,
    readProfile,
    saveProfile,
    importProfile,
    restorePreviousProfile,
    listResumes,
    addResume,
    renameResume,
    setDefaultResume,
    removeResume,
    resumePath,
  };
}
