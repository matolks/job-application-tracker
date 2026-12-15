import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withDateChanges } from "../core/catalog.js";
import { createStore, normalizeApplication, todayIsoDate } from "../core/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "skill", "job-application-tracker", "scripts", "tracker.mjs");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "jat-test-"));
}

function run(dir, ...args) {
  try {
    const out = execFileSync(process.execPath, [cli, ...args], {
      env: { ...process.env, JOB_TRACKER_DIR: dir },
      encoding: "utf8",
    });
    return JSON.parse(out);
  } catch (error) {
    return JSON.parse(error.stdout);
  }
}

const sample = {
  id: 1,
  dateApplied: "2026-01-02",
  companyName: "Acme",
  jobTitle: "Engineer",
  location: "Remote",
  link: "",
  coverLetter: false,
  reference: false,
  status: "Applied",
};

test("missing data file reads as empty at revision 0", () => {
  const store = createStore({ dataDir: tempDir() });
  const state = store.read();
  assert.equal(state.revision, 0);
  assert.deepEqual(state.applications, []);
});

test("writes bump the revision and identical writes are no-ops", () => {
  const store = createStore({ dataDir: tempDir() });
  assert.equal(store.write([sample]).revision, 1);
  assert.equal(store.write([sample]).revision, 1);
  assert.equal(store.write([{ ...sample, status: "Rejected" }]).revision, 2);
});

test("a stale expectedRevision is rejected without writing", () => {
  const store = createStore({ dataDir: tempDir() });
  store.write([sample]);
  store.update((apps) => [...apps, { ...sample, id: 2, companyName: "Other" }]);
  assert.throws(
    () => store.write([], { expectedRevision: 1 }),
    (error) => error.code === "CONFLICT" && error.details.state.applications.length === 2,
  );
  assert.equal(store.read().applications.length, 2);
});

test("each change leaves a backup that restore --latest brings back", () => {
  const store = createStore({ dataDir: tempDir() });
  store.write([sample]);
  store.reset();
  assert.equal(store.read().applications.length, 0);
  const result = store.restoreLatestBackup();
  assert.equal(result.state.applications.length, 1);
});

test("a corrupt data file is reported, then quarantined on restore", () => {
  const store = createStore({ dataDir: tempDir() });
  store.write([sample]);
  store.write([sample, { ...sample, id: 2 }]);
  fs.writeFileSync(store.dataFile, "{not json");
  assert.throws(() => store.read(), (error) => error.code === "CORRUPT");
  store.restoreLatestBackup();
  assert.equal(store.read().applications.length, 1);
  assert.ok(fs.readdirSync(store.backupDir).some((f) => f.startsWith("corrupt-applications-")));
});

test("imports old SQLite app state once", async (t) => {
  let sqlite;
  try {
    sqlite = await import("node:sqlite");
  } catch {
    t.skip("node:sqlite not available");
    return;
  }
  const dir = tempDir();
  const legacy = path.join(dir, "legacy.sqlite");
  const db = new sqlite.DatabaseSync(legacy);
  db.exec("CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  db.prepare("INSERT INTO app_state (key, value) VALUES ('main', ?)").run(
    JSON.stringify({ version: 1, applications: [sample] }),
  );
  db.close();
  const store = createStore({ dataDir: path.join(dir, "data") });
  const first = await store.migrateLegacySqlite([legacy]);
  assert.equal(first.migrated, true);
  assert.equal(store.read().applications[0].companyName, "Acme");
  const second = await store.migrateLegacySqlite([legacy]);
  assert.equal(second.migrated, false);
});

test("CLI add, duplicate guard, update, ghost and stats", () => {
  const dir = tempDir();
  const added = run(dir, "add", "--company", "Acme", "--title", "Engineer", "--date", "2026-01-02");
  assert.equal(added.ok, true);
  assert.equal(added.application.status, "Applied");

  const dup = run(dir, "add", "--company", "acme", "--title", "engineer");
  assert.equal(dup.error.code, "DUPLICATE");
  assert.equal(dup.error.details.existing.id, added.application.id);

  const updated = run(dir, "update", String(added.application.id), "--cover-letter", "--status", "saved");
  assert.equal(updated.application.coverLetter, true);
  assert.equal(updated.application.status, "Saved");
  run(dir, "update", String(added.application.id), "--status", "Applied", "--date", "2026-01-02");

  assert.equal(run(dir, "ghost", "--days", "30", "--dry-run").count, 1);
  assert.equal(run(dir, "list", "--status", "Applied").count, 1);
  assert.equal(run(dir, "ghost", "--days", "30").count, 1);
  assert.equal(run(dir, "stats").byStatus.Ghosted, 1);

  assert.equal(run(dir, "update", "999", "--status", "Rejected").error.code, "NOT_FOUND");
  assert.equal(run(dir, "add", "--company", "X", "--title", "Y", "--date", "2026-02-30").error.code, "INVALID_DATE");
});

test("dates: posted and deadline, and today's date when the status changes", () => {
  const dir = tempDir();
  const today = todayIsoDate();
  const saved = run(dir, "add", "--company", "Acme", "--title", "Engineer", "--status", "Saved",
    "--date", "2026-01-02", "--posted", "2026-01-01", "--deadline", "2026-03-01").application;
  assert.equal(saved.datePosted, "2026-01-01");
  assert.equal(saved.deadline, "2026-03-01");
  assert.equal(saved.dateAdded, today);

  const id = String(saved.id);
  const applied = run(dir, "update", id, "--status", "Applied").application;
  assert.equal(applied.dateApplied, today);
  assert.equal(applied.statusDate, today);

  const backdated = run(dir, "update", id, "--status", "Rejected", "--date", "2026-01-05").application;
  assert.equal(backdated.dateApplied, "2026-01-05");
  assert.equal(run(dir, "update", id, "--deadline", "").application.deadline, "");
  assert.equal(run(dir, "update", id, "--posted", "yesterday").error.code, "INVALID_DATE");

  run(dir, "add", "--company", "Beta", "--title", "Engineer", "--posted", "2026-02-01");
  run(dir, "add", "--company", "Gamma", "--title", "Engineer");
  const byPosted = run(dir, "list", "--sort", "posted").applications.map((a) => a.companyName);
  assert.deepEqual(byPosted, ["Beta", "Acme", "Gamma"]);
  assert.equal(run(dir, "list", "--sort", "salary").error.code, "INVALID_ARGUMENT");
});

test("older entries get their new dates from dateApplied", () => {
  const app = normalizeApplication({ id: 1, dateApplied: "2026-01-02", companyName: "Acme", status: "Ghosted" });
  assert.equal(app.dateAdded, "2026-01-02");
  assert.equal(app.statusDate, "2026-01-02");
  assert.equal(app.datePosted, "");
  assert.equal(app.deadline, "");
});

test("a status change in the app's save keeps a date set by hand", () => {
  const before = { status: "Saved", dateApplied: "2026-01-02", statusDate: "2026-01-02" };
  const moved = withDateChanges(before, { ...before, status: "Applied" }, "2026-02-01");
  assert.equal(moved.dateApplied, "2026-02-01");
  assert.equal(moved.statusDate, "2026-02-01");
  const byHand = withDateChanges(before, { ...before, status: "Applied", dateApplied: "2026-01-20" }, "2026-02-01");
  assert.equal(byHand.dateApplied, "2026-01-20");
  const same = { ...before, notes: "x" };
  assert.equal(withDateChanges(before, same, "2026-02-01"), same);
});

test("Not interested: set aside with a reason, hidden from list, brought back", () => {
  const dir = tempDir();
  const today = todayIsoDate();
  const saved = run(dir, "add", "--company", "Acme", "--title", "Engineer", "--status", "Saved",
    "--date", "2026-01-02").application;
  const applied = run(dir, "add", "--company", "Beta", "--title", "Engineer", "--date", "2026-01-03").application;
  const id = String(saved.id);

  const passed = run(dir, "not-interested", id, "--reason", "Too senior").application;
  assert.equal(passed.status, "Not interested");
  assert.equal(passed.previousStatus, "Saved");
  assert.equal(passed.notInterestedReason, "Too senior");
  assert.equal(passed.dateApplied, "2026-01-02");
  assert.equal(passed.statusDate, today);

  const list = run(dir, "list");
  assert.deepEqual(list.applications.map((a) => a.companyName), ["Beta"]);
  assert.equal(list.notInterestedHidden, 1);
  assert.equal(run(dir, "list", "--status", "not-interested").total, 1);
  assert.equal(run(dir, "list", "--all").total, 2);
  assert.equal(run(dir, "stats").byStatus["Not interested"], 1);
  assert.equal(run(dir, "update", String(applied.id), "--reason", "x").error.code, "INVALID_ARGUMENT");
  assert.equal(run(dir, "update", id, "--reason", "Wrong city").application.notInterestedReason, "Wrong city");

  const back = run(dir, "bring-back", id).application;
  assert.equal(back.status, "Saved");
  assert.equal(back.previousStatus, undefined);
  assert.equal(back.notInterestedReason, undefined);
  assert.equal(back.dateApplied, "2026-01-02");
  assert.equal(run(dir, "bring-back", id).error.code, "INVALID_ARGUMENT");

  const fromApplied = run(dir, "update", String(applied.id), "--status", "Not Interested").application;
  assert.equal(fromApplied.previousStatus, "Applied");
  assert.equal(run(dir, "bring-back", String(applied.id)).application.status, "Applied");
});

test("a Not interested entry without previousStatus goes back to Saved", () => {
  const app = normalizeApplication({ id: 1, dateApplied: "2026-01-02", companyName: "Acme", status: "Not interested" });
  assert.equal(app.previousStatus, "Saved");
  assert.equal(app.notInterestedReason, "");
  const plain = normalizeApplication({ id: 2, dateApplied: "2026-01-02", companyName: "Acme", status: "Applied", previousStatus: "Saved" });
  assert.equal(plain.previousStatus, undefined);
  // Leaving Not interested from a Saved job and applying sets the applied date.
  const moved = withDateChanges(app, { ...app, status: "Applied" }, "2026-02-01");
  assert.equal(moved.dateApplied, "2026-02-01");
  assert.equal(moved.previousStatus, undefined);
});

test("CLI treats the same job link as a duplicate even with a different title", () => {
  const dir = tempDir();
  run(dir, "add", "--company", "Acme", "--title", "Engineer", "--link", "https://www.acme.com/jobs/7/");
  const dup = run(dir, "add", "--company", "ACME Inc", "--title", "Software Engineer", "--link", "acme.com/jobs/7");
  assert.equal(dup.error.code, "DUPLICATE");
  assert.equal(dup.error.details.matchedOn, "link");
  assert.equal(run(dir, "add", "--company", "Acme", "--title", "Designer", "--link", "acme.com/jobs/8").ok, true);
});

test("a version 1 file loads unchanged, with the new fields empty", () => {
  const dir = tempDir();
  fs.writeFileSync(
    path.join(dir, "applications.json"),
    JSON.stringify({ format: "job-application-tracker", version: 1, revision: 4, applications: [sample] }),
  );
  const store = createStore({ dataDir: dir });
  const [app] = store.read().applications;
  assert.equal(app.companyName, "Acme");
  assert.equal(app.status, "Applied");
  assert.equal(app.source, "");
  assert.deepEqual(app.contact, { name: "", title: "", email: "" });
  assert.equal(app.notes, "");
  assert.deepEqual(app.interviews, []);

  // The first save marks the file as version 2 and backs up the old one.
  const saved = store.write(store.read().applications);
  assert.equal(saved.revision, 5);
  assert.equal(JSON.parse(fs.readFileSync(store.dataFile, "utf8")).version, 2);
  assert.equal(store.listBackups().length, 1);
});

test("interviews get unique ids and are sorted by date", () => {
  const store = createStore({ dataDir: tempDir() });
  store.write([
    {
      ...sample,
      status: "Interviewing",
      interviews: [
        { id: 1, date: "2026-02-10", interviewer: "B" },
        { id: 1, date: "2026-02-01", interviewer: "A", thankYouSent: "not a date" },
        { date: "", interviewer: "C" },
      ],
    },
  ]);
  const [app] = store.read().applications;
  assert.equal(app.status, "Interviewing");
  assert.deepEqual(
    app.interviews.map((i) => [i.interviewer, i.date, i.thankYouSent]),
    [["A", "2026-02-01", ""], ["B", "2026-02-10", ""], ["C", "", ""]],
  );
  assert.equal(new Set(app.interviews.map((i) => i.id)).size, 3);
});

test("a file from a newer version is read but never overwritten", () => {
  const dir = tempDir();
  const file = path.join(dir, "applications.json");
  const newer = JSON.stringify({ format: "job-application-tracker", version: 99, revision: 1, applications: [sample] });
  fs.writeFileSync(file, newer);
  const store = createStore({ dataDir: dir });
  assert.equal(store.read().applications.length, 1);
  assert.throws(() => store.write([]), (error) => error.code === "NEWER_FORMAT");
  assert.equal(fs.readFileSync(file, "utf8"), newer);
});

test("CLI source, contact, notes and interviews", () => {
  const dir = tempDir();
  const added = run(
    dir, "add", "--company", "Acme", "--title", "Engineer", "--date", "2026-01-02",
    "--source", "linkedin", "--contact-name", "Jo Park", "--contact-email", "jo@acme.com",
  );
  assert.equal(added.application.source, "LinkedIn");
  assert.equal(added.application.contact.name, "Jo Park");
  const id = String(added.application.id);

  assert.equal(run(dir, "update", id, "--contact-email", "nope").error.code, "INVALID_ARGUMENT");
  const noted = run(dir, "update", id, "--contact-title", "Recruiter", "--append-note", "Recruiter replied");
  assert.equal(noted.application.contact.name, "Jo Park");
  assert.equal(noted.application.contact.title, "Recruiter");
  assert.match(noted.application.notes, /^\d{4}-\d{2}-\d{2}: Recruiter replied$/);

  const first = run(dir, "interview", "add", id, "--date", "2026-01-10", "--interviewer", "Sam Lee, Manager");
  assert.equal(first.ok, true);
  assert.deepEqual(first.statusChanged, { from: "Applied", to: "Interviewing" });
  assert.equal(first.interview.id, 1);
  const again = run(dir, "interview", "add", id, "--date", "2026-01-10", "--interviewer", "sam lee, manager");
  assert.equal(again.error.code, "DUPLICATE");

  assert.equal(run(dir, "thank-yous").count, 1);
  assert.equal(run(dir, "stats").thankYousOwed.length, 1);
  const thanked = run(dir, "interview", "update", id, "1", "--thank-you-sent", "2026-01-11");
  assert.equal(thanked.interview.thankYouSent, "2026-01-11");
  assert.equal(run(dir, "thank-yous").count, 0);

  // A second application from another source that got no reply.
  run(dir, "add", "--company", "Beta", "--title", "Engineer", "--source", "Handshake");
  const stats = run(dir, "stats");
  assert.equal(stats.byStatus.Interviewing, 1);
  assert.equal(stats.responseRate, 0.5);
  const linkedIn = stats.bySource.find((s) => s.source === "LinkedIn");
  assert.deepEqual([linkedIn.submitted, linkedIn.responded, linkedIn.responseRate], [1, 1, 1]);
  assert.equal(stats.bySource.find((s) => s.source === "Handshake").responseRate, 0);

  assert.equal(run(dir, "list", "--source", "LINKEDIN").count, 1);
  assert.equal(run(dir, "list", "--search", "jo park").count, 1);
  assert.equal(run(dir, "interview", "delete", id, "1").deleted.interviewer, "Sam Lee, Manager");
  assert.equal(run(dir, "interview", "delete", id, "1").error.code, "NOT_FOUND");
});

test("skill copy of the store matches core", () => {
  execFileSync(process.execPath, [path.join(root, "scripts", "build-skill.mjs"), "--check"]);
});

test("import adds new jobs and contacts from a batch file, once", () => {
  const dir = tempDir();
  const home = tempDir();
  const downloads = path.join(home, "Downloads");
  fs.mkdirSync(downloads);
  const existing = run(dir, "add", "--company", "Acme", "--title", "Engineer", "--status", "Rejected",
    "--link", "https://acme.com/jobs/1").application;
  const batch = {
    date: "2026-12-15",
    instructions_for_mac: "ignored",
    applications: [
      { company: "Acme", title: "Different title", link: "https://www.acme.com/jobs/1/", status: "Saved" },
      { company: "acme", title: "engineer", status: "Saved" },
      { company: "Beta", title: "Software Engineer I", location: "NYC", link: "https://beta.com/j/2",
        datePosted: "2026-12-10", coverLetter: "", status: "Saved", source: "Wellfound", notes: "0-2 years" },
      { companyName: "Gamma", jobTitle: "Developer", contact: "Ryan Maher", status: "Saved" },
      { company: "Beta", title: "Software Engineer I" },
      { title: "No company" },
    ],
    contacts: [{ name: "Ryan Maher", company: "Gamma", followUp: "2026-12-16", linkApplications: ["Gamma"] }],
    linkFixes: [],
  };
  fs.writeFileSync(path.join(downloads, "2026-12-14.json"), "{}");
  const file = path.join(downloads, "2026-12-15 (1).json");
  fs.writeFileSync(file, JSON.stringify(batch));
  fs.utimesSync(path.join(downloads, "2026-12-14.json"), new Date(2026, 0, 1), new Date(2026, 0, 1));

  const importNewest = (...args) =>
    JSON.parse(execFileSync(process.execPath, [cli, "import", ...args], {
      env: { ...process.env, JOB_TRACKER_DIR: dir, HOME: home, USERPROFILE: home },
      encoding: "utf8",
    }));

  const dry = importNewest("--dry-run");
  assert.equal(dry.file, file);
  assert.equal(dry.added.length, 2);
  assert.equal(run(dir, "list").total, 1);

  const result = importNewest();
  assert.deepEqual(result.added.map((a) => a.company), ["Beta", "Gamma"]);
  assert.deepEqual(result.skipped.map((s) => s.reason), [
    "already tracked (same link)",
    "already tracked (same company and title)",
    "listed twice in the file",
  ]);
  assert.equal(result.invalid.length, 1);
  assert.deepEqual(result.notImported, ["linkFixes"]);
  assert.equal(result.totals.applications, 3);
  assert.equal(result.totals.Saved, 2);
  assert.equal(result.contactsAdded[0].name, "Ryan Maher");

  const beta = run(dir, "list", "--search", "Beta").applications[0];
  assert.equal(beta.location, "New York, NY");
  assert.equal(beta.datePosted, "2026-12-10");
  assert.equal(beta.dateAdded, todayIsoDate());
  assert.equal(beta.coverLetter, false);
  assert.equal(run(dir, "get", String(existing.id)).application.status, "Rejected");
  const gamma = run(dir, "list", "--search", "Gamma").applications[0];
  assert.equal(gamma.contact.name, "Ryan Maher");
  const ryan = run(dir, "contact", "list").contacts[0];
  assert.equal(ryan.nextFollowUp, "2026-12-16");
  assert.deepEqual(ryan.applicationIds, [gamma.id]);
  assert.ok(fs.readdirSync(path.join(dir, "backups")).length > 0);

  const again = importNewest(file);
  assert.equal(again.added.length, 0);
  assert.equal(again.contactsSkipped.length, 1);
  assert.equal(run(dir, "import", path.join(home, "missing.json")).error.code, "NOT_FOUND");
});
