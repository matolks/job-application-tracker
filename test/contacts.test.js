import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createContactStore,
  followUpsDue,
  normalizeLinkedIn,
  normalizePeople,
} from "../core/contacts.js";
import { normalizeRelationship } from "../core/catalog.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "skill", "job-application-tracker", "scripts", "tracker.mjs");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "jat-contacts-"));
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

function addApplication(dir) {
  return run(dir, "add", "--company", "Acme", "--title", "Engineer").application.id;
}

test("people get ids, need a name and keep known relationships tidy", () => {
  const people = normalizePeople([
    { name: "Jo Park", relationship: "recruiter" },
    { name: "  " },
    { id: 1, name: "Sam Lee", relationship: "alumni", lastContacted: "not a date" },
  ]);
  assert.equal(people.length, 2);
  assert.deepEqual(people.map((p) => p.id), [2, 1]);
  assert.equal(people[0].relationship, "Recruiter");
  assert.equal(people[1].relationship, "Alum");
  assert.equal(people[1].lastContacted, "");
  assert.equal(normalizeRelationship("Old boss"), "Old boss");
});

test("LinkedIn handles and bare links become full profile links", () => {
  assert.equal(normalizeLinkedIn("jo-park"), "https://www.linkedin.com/in/jo-park");
  assert.equal(normalizeLinkedIn("linkedin.com/in/jo-park/"), "https://linkedin.com/in/jo-park");
  assert.equal(normalizeLinkedIn(""), "");
});

test("follow-ups due are the ones on or before the cutoff, soonest first", () => {
  const people = normalizePeople([
    { name: "Later", nextFollowUp: "2026-12-20" },
    { name: "Overdue", nextFollowUp: "2026-12-01" },
    { name: "Today", nextFollowUp: "2026-12-14" },
    { name: "None" },
  ]);
  assert.deepEqual(followUpsDue(people, "2026-12-14").map((p) => p.name), ["Overdue", "Today"]);
  assert.equal(followUpsDue(people, "2026-12-14", 7).length, 3);
});

test("the contact store saves with revisions, backups and conflict checks", () => {
  const dir = tempDir();
  const contacts = createContactStore({ dataDir: dir });
  assert.equal(contacts.read().revision, 0);
  assert.equal(contacts.write([{ name: "Jo Park" }]).revision, 1);
  assert.equal(contacts.write([{ id: 1, name: "Jo Park" }]).revision, 1);
  contacts.update((people) => [...people, { name: "Sam Lee" }]);
  assert.equal(contacts.read().contacts.length, 2);
  assert.throws(() => contacts.write([], { expectedRevision: 1 }), { code: "CONFLICT" });
  assert.ok(contacts.listBackups().length >= 1);
  // The applications file is left alone.
  assert.equal(fs.existsSync(path.join(dir, "applications.json")), false);
});

test("a damaged contacts file is reported and can be restored from a backup", () => {
  const dir = tempDir();
  const contacts = createContactStore({ dataDir: dir });
  contacts.write([{ name: "Jo Park" }]);
  contacts.write([{ name: "Jo Park" }, { name: "Sam Lee" }]);
  fs.writeFileSync(contacts.contactsFile, "{oops");
  assert.throws(() => contacts.read(), { code: "CORRUPT" });
  const result = contacts.restoreLatestBackup();
  assert.equal(result.state.contacts.length, 1);
  assert.ok(contacts.listBackups().length >= 1);
});

test("contact add links an application, fills the company and refuses duplicates", () => {
  const dir = tempDir();
  const appId = addApplication(dir);
  const added = run(dir, "contact", "add", "--name", "Jo Park", "--relationship", "referrer",
    "--email", "jo@acme.com", "--application", String(appId));
  assert.equal(added.ok, true);
  assert.equal(added.contact.company, "Acme");
  assert.equal(added.contact.relationship, "Referral");
  assert.deepEqual(added.contact.applications.map((a) => a.id), [appId]);

  const dupe = run(dir, "contact", "add", "--name", "Someone", "--email", "JO@acme.com");
  assert.equal(dupe.error.code, "DUPLICATE");
  assert.equal(dupe.error.details.matchedOn, "email");

  assert.equal(run(dir, "contact", "add", "--name", "X", "--application", "123").error.code, "NOT_FOUND");
  assert.equal(run(dir, "contact", "add", "--name", "Y", "--email", "nope").error.code, "INVALID_ARGUMENT");

  const people = run(dir, "get", String(appId)).people;
  assert.deepEqual(people.map((p) => p.name), ["Jo Park"]);
});

test("contact log bumps the last-contacted date and clears a passed follow-up", () => {
  const dir = tempDir();
  run(dir, "contact", "add", "--name", "Jo Park", "--follow-up", "2026-01-05", "--last-contacted", "2026-01-01");
  const logged = run(dir, "contact", "log", "1", "--note", "Coffee chat", "--date", "2026-01-10");
  assert.equal(logged.contact.lastContacted, "2026-01-10");
  assert.equal(logged.contact.nextFollowUp, "");
  assert.equal(logged.contact.notes, "2026-01-10: Coffee chat");

  // An older conversation doesn't move the date back; a new follow-up is kept.
  const older = run(dir, "contact", "log", "1", "--note", "Earlier call", "--date", "2026-01-02",
    "--follow-up", "2026-02-01");
  assert.equal(older.contact.lastContacted, "2026-01-10");
  assert.equal(older.contact.nextFollowUp, "2026-02-01");
  assert.equal(run(dir, "contact", "log", "1").error.code, "INVALID_ARGUMENT");
});

test("contact update, list, unlink and delete", () => {
  const dir = tempDir();
  const appId = addApplication(dir);
  run(dir, "contact", "add", "--name", "Jo Park", "--company", "Acme", "--phone", "555-0100");
  run(dir, "contact", "add", "--name", "Sam Lee", "--company", "Globex", "--relationship", "Alum");

  const updated = run(dir, "contact", "update", "1", "--phone", "", "--application", String(appId),
    "--append-note", "Met at the career fair");
  assert.equal(updated.contact.phone, "");
  assert.deepEqual(updated.contact.applicationIds, [appId]);
  assert.match(updated.contact.notes, /: Met at the career fair$/);

  assert.equal(run(dir, "contact", "list", "--relationship", "alumni").total, 1);
  assert.equal(run(dir, "contact", "list", "--company", "acme").contacts[0].name, "Jo Park");
  assert.equal(run(dir, "contact", "list", "--application", String(appId)).total, 1);

  // Deleting the application leaves the contact without the link.
  run(dir, "delete", String(appId));
  assert.deepEqual(run(dir, "contact", "get", "1").contact.applicationIds, []);

  assert.equal(run(dir, "contact", "delete", "2").deleted.name, "Sam Lee");
  assert.equal(run(dir, "contact", "get", "2").error.code, "NOT_FOUND");
});

test("follow-ups and stats list who's due", () => {
  const dir = tempDir();
  run(dir, "contact", "add", "--name", "Jo Park", "--follow-up", "2020-01-01");
  run(dir, "contact", "add", "--name", "Sam Lee", "--follow-up", "2999-01-01");
  const due = run(dir, "follow-ups");
  assert.equal(due.count, 1);
  assert.equal(due.followUps[0].overdue, true);
  assert.equal(run(dir, "stats").followUpsDue.length, 1);
});
