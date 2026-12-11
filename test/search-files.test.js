import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SearchFilesError,
  applyProfileForm,
  blankProfile,
  cleanList,
  createSearchFiles,
  profileForm,
} from "../core/search-files.js";
import { createStore } from "../core/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "skill", "job-search", "scripts", "search.mjs");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "jat-search-"));
}

function fakeFile(dir, name, bytes = "resume") {
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}

const raw = {
  about: "Entry-level search",
  roles: { titles: ["Software Engineer"], keywords: ["backend"], excludeTitles: ["sales"] },
  skills: ["C", "Python"],
  experience: { years: 0, stretchFrom: 2, reachFrom: 3, dropFrom: 5, keepReachIfScore: 60 },
  locations: { preferred: ["New York, NY", "Remote"], acceptable: ["East Coast"] },
  companies: {
    include: ["Formlabs"],
    skip: [],
    watch: [
      { name: "Stripe", ats: "greenhouse", slug: "stripe" },
      { name: "Ramp", ats: "ashby", slug: "ramp" },
    ],
  },
  maxAgeDays: 30,
  includeInternships: false,
  notesFromSkill: "kept as is",
};

test("cleans list entries", () => {
  assert.deepEqual(cleanList(["  Python ", "python", "", 3, "Go  lang"]), ["Python", "Go lang"]);
  assert.deepEqual(cleanList("nope"), []);
});

test("settings edit the profile and keep what they don't show", () => {
  const form = profileForm(raw);
  assert.deepEqual(form.locations.preferred, ["New York, NY", "Remote"]);
  assert.equal(form.companies.watch.length, 2);

  form.locations.preferred = ["New York, NY"];
  form.skills.push("Rust", "rust");
  form.companies.watch = [{ name: "Ramp", ats: "ashby", slug: "ramp" }];
  form.experience.years = 1;
  form.includeInternships = true;
  const next = applyProfileForm(raw, form);

  assert.deepEqual(next.locations.preferred, ["New York, NY"]);
  assert.deepEqual(next.skills, ["C", "Python", "Rust"]);
  assert.deepEqual(next.companies.watch, [{ name: "Ramp", ats: "ashby", slug: "ramp" }]);
  assert.equal(next.experience.years, 1);
  assert.equal(next.experience.dropFrom, 5);
  assert.equal(next.includeInternships, true);
  assert.equal(next.notesFromSkill, "kept as is");
  // The original isn't changed.
  assert.equal(raw.companies.watch.length, 2);
});

test("settings can remove watched boards but not add them", () => {
  const form = profileForm(raw);
  form.companies.watch.push({ name: "Evil", ats: "greenhouse", slug: "evil" });
  const next = applyProfileForm(raw, form);
  assert.deepEqual(next.companies.watch.map((w) => w.slug), ["stripe", "ramp"]);
});

test("settings reject bad numbers", () => {
  assert.throws(() => applyProfileForm(raw, { experience: { years: -1 } }), SearchFilesError);
  assert.throws(() => applyProfileForm(raw, { maxAgeDays: 0 }), SearchFilesError);
  assert.throws(() => applyProfileForm(raw, { maxAgeDays: 2.5 }), SearchFilesError);
  assert.throws(() => applyProfileForm(raw, null), SearchFilesError);
});

test("saving keeps the previous version and a dated backup", () => {
  const dir = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  assert.equal(files.readProfile().exists, false);

  const first = files.saveProfile(raw, { expectedVersion: null });
  assert.equal(first.exists, true);
  assert.equal(first.previousExists, false);

  const second = files.saveProfile({ ...raw, skills: ["Go"] }, { expectedVersion: first.version });
  assert.notEqual(second.version, first.version);
  assert.equal(second.previousExists, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(files.previousProfileFile, "utf8")).skills, ["C", "Python"]);
  const backups = fs.readdirSync(path.join(dir, "backups")).filter((n) => n.startsWith("search-profile-"));
  assert.equal(backups.length, 1);

  // A save based on an old version is refused, so a change the skill made
  // in between isn't lost.
  assert.throws(
    () => files.saveProfile(raw, { expectedVersion: first.version }),
    (error) => error.code === "CONFLICT",
  );
  assert.throws(
    () => files.saveProfile(raw, { expectedVersion: null }),
    (error) => error.code === "CONFLICT",
  );
});

test("old profile backups are pruned", () => {
  const dir = tempDir();
  let tick = 0;
  const files = createSearchFiles({ dataDir: dir, now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)) });
  for (let i = 0; i < 25; i++) files.saveProfile({ ...raw, maxAgeDays: i + 1 });
  const backups = fs.readdirSync(path.join(dir, "backups")).filter((n) => n.startsWith("search-profile-"));
  assert.equal(backups.length, 20);
});

test("profile backups don't get mixed up with application backups", () => {
  const dir = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  files.saveProfile(raw);
  files.saveProfile(blankProfile());
  const store = createStore({ dataDir: dir });
  assert.equal(store.restoreLatestBackup(), null);
});

test("restoring the previous profile can itself be undone", () => {
  const dir = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  assert.equal(files.restorePreviousProfile(), null);
  files.saveProfile(raw);
  files.saveProfile({ ...raw, skills: ["Go"] });
  files.restorePreviousProfile();
  assert.deepEqual(files.readProfile().raw.skills, ["C", "Python"]);
  files.restorePreviousProfile();
  assert.deepEqual(files.readProfile().raw.skills, ["Go"]);
});

test("a broken profile file is reported, not thrown", () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "search-profile.json"), "{ not json");
  const state = createSearchFiles({ dataDir: dir }).readProfile();
  assert.equal(state.exists, true);
  assert.equal(state.broken, true);
  assert.equal(state.raw, null);
});

test("imports a profile file and refuses anything else", () => {
  const dir = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  const good = fakeFile(dir, "mine.json", JSON.stringify(raw));
  const notProfile = fakeFile(dir, "other.json", JSON.stringify({ applications: [] }));
  const broken = fakeFile(dir, "broken.json", "{");
  assert.throws(() => files.importProfile(notProfile), (e) => e.code === "INVALID_PROFILE");
  assert.throws(() => files.importProfile(broken), (e) => e.code === "INVALID_PROFILE");
  assert.equal(files.readProfile().exists, false);
  files.importProfile(good);
  assert.deepEqual(files.readProfile().raw.skills, ["C", "Python"]);
});

test("adds resumes, keeps one default and names them", () => {
  const dir = tempDir();
  const src = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  assert.deepEqual(files.listResumes(), []);

  const ai = files.addResume(fakeFile(src, "Vince_Resume_AI.pdf"), { label: "Applied AI" });
  assert.equal(ai.isDefault, true);
  assert.equal(ai.label, "Applied AI");
  const sys = files.addResume(fakeFile(src, "Resume Systems.docx"));
  assert.equal(sys.isDefault, false);
  assert.equal(sys.label, "Resume Systems");
  // Same file name again gets its own copy.
  const again = files.addResume(fakeFile(src, "Vince_Resume_AI.pdf", "newer"));
  assert.equal(again.file, "Vince_Resume_AI (2).pdf");
  // The originals are copied, not moved.
  assert.equal(fs.existsSync(path.join(src, "Vince_Resume_AI.pdf")), true);

  files.setDefaultResume(sys.id);
  const list = files.listResumes();
  assert.equal(list[0].id, sys.id);
  assert.equal(list.filter((r) => r.isDefault).length, 1);

  files.renameResume(again.id, "  AI, newer  ");
  assert.equal(files.listResumes().find((r) => r.id === again.id).label, "AI, newer");
  files.renameResume(again.id, "");
  assert.equal(files.listResumes().find((r) => r.id === again.id).label, "Vince Resume AI (2)");
});

test("removing the default resume hands it to the newest one left", () => {
  const dir = tempDir();
  const src = tempDir();
  let tick = 0;
  const files = createSearchFiles({ dataDir: dir, now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)) });
  const a = files.addResume(fakeFile(src, "a.pdf"));
  files.addResume(fakeFile(src, "b.pdf"));
  const c = files.addResume(fakeFile(src, "c.pdf"));
  files.removeResume(a.id);
  assert.equal(fs.existsSync(path.join(files.resumesDir, "a.pdf")), false);
  const list = files.listResumes();
  assert.equal(list.length, 2);
  assert.equal(list.find((r) => r.isDefault).id, c.id);
  assert.throws(() => files.removeResume(a.id), (e) => e.code === "NOT_FOUND");
});

test("refuses files that aren't resumes", () => {
  const dir = tempDir();
  const src = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  assert.throws(() => files.addResume(fakeFile(src, "photo.png")), (e) => e.code === "INVALID_RESUME");
  assert.throws(() => files.addResume(path.join(src, "missing.pdf")), (e) => e.code === "NOT_FOUND");
  const big = path.join(src, "big.pdf");
  fs.writeFileSync(big, Buffer.alloc(10 * 1024 * 1024 + 1));
  assert.throws(() => files.addResume(big), (e) => e.code === "INVALID_RESUME");
});

test("the resume list follows the folder", () => {
  const dir = tempDir();
  const src = tempDir();
  const files = createSearchFiles({ dataDir: dir });
  const a = files.addResume(fakeFile(src, "a.pdf"));
  // Dropped in by hand, and one deleted by hand.
  fakeFile(files.resumesDir, "Dropped In.pdf");
  fakeFile(files.resumesDir, "notes.png");
  fs.rmSync(path.join(files.resumesDir, "a.pdf"));
  const list = files.listResumes();
  assert.deepEqual(list.map((r) => r.label), ["Dropped In"]);
  assert.equal(list[0].isDefault, true);
  assert.throws(() => files.resumePath(a.id), (e) => e.code === "NOT_FOUND");
});

function run(dir, ...args) {
  try {
    return JSON.parse(execFileSync(process.execPath, [cli, ...args], { env: { ...process.env, JOB_TRACKER_DIR: dir }, encoding: "utf8" }));
  } catch (error) {
    return JSON.parse(error.stdout);
  }
}

test("the job-search skill lists, adds and picks resumes", () => {
  const dir = tempDir();
  const src = tempDir();
  assert.equal(run(dir, "resumes").default, null);

  run(dir, "resumes", "--add", fakeFile(src, "ai.pdf"), "--label", "Applied AI");
  const added = run(dir, "resumes", "--add", fakeFile(src, "systems.pdf"), "--label", "Systems");
  assert.equal(added.default.label, "Applied AI");
  assert.equal(added.resumes.length, 2);

  const picked = run(dir, "resumes", "--default", "systems");
  assert.equal(picked.default.label, "Systems");
  assert.equal(picked.madeDefault, "Systems");
  assert.equal(run(dir, "resumes", "--default", "nothing like it").error.code, "NOT_FOUND");
  assert.equal(run(dir, "resumes", "--add", fakeFile(src, "x.png")).error.code, "INVALID_RESUME");
  assert.equal(run(dir, "where").resumes, 2);
});

test("the skill's profile edits make the same backups as the app", () => {
  const dir = tempDir();
  createSearchFiles({ dataDir: dir }).saveProfile(raw);
  const result = run(dir, "edit", "--add", "skills=Rust");
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "search-profile.previous.json"), "utf8")).skills, ["C", "Python"]);
  assert.equal(fs.readdirSync(path.join(dir, "backups")).filter((n) => n.startsWith("search-profile-")).length, 1);
});

test("the skill's copy of search-files is up to date", () => {
  execFileSync(process.execPath, [path.join(root, "scripts", "build-skill.mjs"), "--check"], { encoding: "utf8" });
});

test("settings turn co-ops on or off and leave them on by default", () => {
  assert.equal(profileForm(raw).includeCoops, true);
  assert.equal(blankProfile().includeCoops, true);
  const off = applyProfileForm(raw, { ...profileForm(raw), includeCoops: false });
  assert.equal(off.includeCoops, false);
  assert.equal(profileForm(off).includeCoops, false);
});
