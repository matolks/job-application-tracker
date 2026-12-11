import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LOCATIONS, isKnownLocation, normalizeLocation } from "../core/catalog.js";
import { normalizeWebsite } from "../core/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "skill", "job-application-tracker", "scripts", "tracker.mjs");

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

test("locations are written one way", () => {
  const cases = {
    boston: "Boston, MA",
    "Boston MA": "Boston, MA",
    "boston, massachusetts": "Boston, MA",
    "Seattle, WA 98101, USA": "Seattle, WA",
    nyc: "New York, NY",
    "Hybrid - Austin, TX": "Austin, TX",
    "On-site (Denver, CO)": "Denver, CO",
    "remote (US)": "Remote",
    "Work from home": "Remote",
    "london, uk": "London, United Kingdom",
    "München, Germany": "Munich, Germany",
    "Montréal, Canada": "Montreal, Canada",
    wien: "Vienna, Austria",
  };
  for (const [input, expected] of Object.entries(cases)) {
    const result = normalizeLocation(input);
    if (result.location !== expected) {
      assert.fail(`${input} became ${result.location}, expected ${expected}`);
    }
    assert.equal(result.custom, false, input);
  }
});

test("unknown places are kept, tidied and marked custom", () => {
  assert.deepEqual(normalizeLocation("lagos, nigeria"), { location: "Lagos, Nigeria", custom: true });
  assert.deepEqual(normalizeLocation("boston, uk"), { location: "Boston, United Kingdom", custom: true });
  assert.deepEqual(normalizeLocation("Smalltown, OH"), { location: "Smalltown, OH", custom: true });
  // Portland, OR and Portland, ME are both known, so the city alone is unclear.
  assert.equal(normalizeLocation("Portland").custom, true);
  assert.deepEqual(normalizeLocation("  "), { location: "", custom: false });
});

test("every listed place is already in its standard form", () => {
  assert.equal(new Set(LOCATIONS).size, LOCATIONS.length);
  for (const location of LOCATIONS) {
    assert.equal(normalizeLocation(location).location, location);
    assert.equal(isKnownLocation(location), true);
  }
});

test("websites are kept as a bare domain", () => {
  assert.equal(normalizeWebsite("https://www.Stripe.com/jobs"), "stripe.com");
  assert.equal(normalizeWebsite("acme.io"), "acme.io");
  assert.equal(normalizeWebsite("not a site"), "");
  assert.equal(normalizeWebsite(""), "");
});

test("CLI writes the standard location and website, and lists titles and places", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jat-test-"));
  const added = run(dir, "add", "--company", "Acme", "--title", "Engineer", "--location", "boston ma", "--website", "https://www.acme.io/about");
  assert.equal(added.application.location, "Boston, MA");
  assert.equal(added.application.website, "acme.io");

  const custom = run(dir, "add", "--company", "Beta", "--title", "Engineer", "--location", "lagos, nigeria");
  assert.equal(custom.application.location, "Lagos, Nigeria");
  assert.ok(custom.locationNote);

  assert.equal(run(dir, "add", "--company", "C", "--title", "D", "--website", "nope").ok, false);

  const titles = run(dir, "titles");
  assert.deepEqual(titles.used, [{ title: "Engineer", count: 2 }]);
  assert.ok(titles.common.length > 20);

  const places = run(dir, "locations", "--search", "nyc");
  assert.equal(places.standardForm, "New York, NY");
  assert.equal(places.isKnown, true);
});
