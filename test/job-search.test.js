import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildQueries,
  canonicalLink,
  editProfile,
  experienceBand,
  fetchBoard,
  matchLocation,
  normalizeProfile,
  parseBoard,
  parseExperience,
  scoreBatch,
  titleLevel,
} from "../skill/job-search/scripts/lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "skill", "job-search", "scripts", "search.mjs");
const trackerCli = path.join(root, "skill", "job-application-tracker", "scripts", "tracker.mjs");

const rawProfile = {
  roles: {
    titles: ["Software Engineer", "Embedded Software Engineer", "Firmware Engineer"],
    keywords: ["software", "embedded", "firmware"],
    excludeTitles: ["sales", "technician"],
  },
  skills: ["C", "C++", "Python", "Linux", "RTOS"],
  locations: { preferred: ["New York, NY", "Philadelphia, PA", "Florida", "Remote"], acceptable: ["East Coast"] },
  companies: { include: ["Acme Robotics"], skip: ["Badco"], watch: [] },
};
const { profile } = normalizeProfile(rawProfile);

const longText = (body) => `${body}\n${"We build robots and the software that runs them. ".repeat(6)}`;

function run(dir, cmd, ...args) {
  try {
    const out = execFileSync(process.execPath, [cmd, ...args], {
      env: { ...process.env, JOB_TRACKER_DIR: dir },
      encoding: "utf8",
    });
    return JSON.parse(out);
  } catch (error) {
    return JSON.parse(error.stdout);
  }
}

test("reads the years a posting asks for", () => {
  assert.equal(parseExperience("Requirements: 2+ years of experience with embedded C.").min, 2);
  assert.equal(parseExperience("A minimum of three (3) years of professional experience.").min, 3);
  const range = parseExperience("1-3 years of experience in software development.");
  assert.equal(range.min, 1);
  assert.equal(range.max, 3);
  assert.equal(parseExperience("This laptop comes with a 2 year warranty.").min, null);
  assert.equal(parseExperience("Founded 10 years ago, we have experience shipping robots.").min !== 5, true);
});

test("takes the highest required minimum and ignores preferred sections", () => {
  const text = [
    "Requirements:",
    "• 2+ years of experience with C",
    "• 1+ year of experience with Python",
    "Nice to have",
    "• 6+ years of experience with motor control",
  ].join("\n");
  const exp = parseExperience(text);
  assert.equal(exp.min, 2);
  assert.equal(exp.preferredOnly, false);
  assert.match(exp.quote, /2\+ years/);
});

test("years only in preferred count as preferred", () => {
  const exp = parseExperience("Experience with Linux. 3+ years of experience preferred.");
  assert.equal(exp.min, 3);
  assert.equal(exp.preferredOnly, true);
});

test("alternatives in one sentence take the easier path, and or equivalent is noted", () => {
  const exp = parseExperience("BS with 3+ years of experience, or MS with 1+ year of experience.");
  assert.equal(exp.min, 1);
  assert.equal(exp.orEquivalent, true);
  assert.equal(parseExperience("2+ years of experience or equivalent experience.").orEquivalent, true);
});

test("spots entry-level wording", () => {
  assert.equal(parseExperience("New grads welcome. Class of 2026.").entryLevel, true);
  assert.equal(parseExperience("0-2 years of experience").entryLevel, true);
});

test("experience bands are soft", () => {
  assert.equal(experienceBand(null, false), "unknown");
  assert.equal(experienceBand(1, false), "fit");
  assert.equal(experienceBand(2, false), "stretch");
  assert.equal(experienceBand(3, false), "reach");
  assert.equal(experienceBand(4, false), "reach");
  assert.equal(experienceBand(5, false), "drop");
  assert.equal(experienceBand(2, true), "fit");
  assert.equal(experienceBand(5, true), "reach");
  assert.equal(experienceBand(3, false, { years: 1 }), "stretch");
});

test("reads seniority from titles", () => {
  assert.equal(titleLevel("Senior Software Engineer"), "senior");
  assert.equal(titleLevel("Sr. Firmware Engineer"), "senior");
  assert.equal(titleLevel("Software Engineer III"), "high");
  assert.equal(titleLevel("Software Engineer II"), "mid");
  assert.equal(titleLevel("Software Engineer I"), "entry");
  assert.equal(titleLevel("New Grad Software Engineer"), "entry");
  assert.equal(titleLevel("Software Engineering Intern, Summer 2027"), "intern");
  assert.equal(titleLevel("Embedded Software Engineer"), "unknown");
  assert.equal(titleLevel("C/C++ I/O Engineer"), "unknown");
});

test("matches cities, states, regions and remote", () => {
  assert.equal(matchLocation("Hybrid - New York, NY", profile).tier, "preferred");
  assert.equal(matchLocation("Tampa, FL", profile).tier, "preferred");
  assert.equal(matchLocation("Boston, MA", profile).tier, "acceptable");
  assert.equal(matchLocation("San Francisco, CA", profile).tier, "outside");
  assert.equal(matchLocation("San Francisco, CA; Remote - US", profile).tier, "preferred");
  assert.equal(matchLocation("Remote - Canada", profile).tier, "outside");
  assert.equal(matchLocation("", profile).tier, "unknown");
});

test("canonical links drop tracking but keep ids", () => {
  assert.equal(
    canonicalLink("https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc&refId=x"),
    "https://www.linkedin.com/jobs/view/4012345678",
  );
  assert.equal(
    canonicalLink("https://www.indeed.com/rc/clk?jk=abc123&from=jobalert&tk=9"),
    "https://www.indeed.com/viewjob?jk=abc123",
  );
  assert.equal(
    canonicalLink("https://acme.com/careers/?gh_jid=555&utm_source=x&gh_src=y"),
    "https://acme.com/careers?gh_jid=555",
  );
  assert.equal(canonicalLink("jobs.lever.co/acme/1/"), "https://jobs.lever.co/acme/1");
});

test("parses Greenhouse, Lever and Ashby boards", () => {
  const gh = parseBoard(
    "greenhouse",
    {
      jobs: [
        {
          title: "Firmware Engineer",
          absolute_url: "https://boards.greenhouse.io/acme/jobs/1",
          location: { name: "Philadelphia, PA" },
          updated_at: "2026-12-01T10:00:00-05:00",
          content: "&lt;p&gt;Requirements:&lt;/p&gt;&lt;ul&gt;&lt;li&gt;2+ years of experience in C&lt;/li&gt;&lt;/ul&gt;",
        },
      ],
    },
    "Acme",
  );
  assert.equal(gh[0].company, "Acme");
  assert.equal(gh[0].postedAt, "2026-12-01");
  assert.match(gh[0].description, /• 2\+ years of experience in C/);

  const lever = parseBoard(
    "lever",
    [
      {
        text: "Software Engineer",
        hostedUrl: "https://jobs.lever.co/acme/2",
        categories: { location: "New York, NY", allLocations: ["New York, NY", "Chicago, IL"] },
        workplaceType: "hybrid",
        descriptionPlain: "Build things.",
        lists: [{ text: "Requirements", content: "<li>1+ years of experience</li>" }],
        createdAt: Date.parse("2026-11-20T00:00:00Z"),
      },
    ],
    "Acme",
  );
  assert.equal(lever[0].location, "New York, NY; Chicago, IL");
  assert.match(lever[0].description, /Requirements:\n• 1\+ years/);

  const ashby = parseBoard("ashby", {
    jobs: [
      { title: "Hidden", isListed: false },
      { title: "AI Engineer", location: "Miami, FL", isRemote: true, jobUrl: "https://jobs.ashbyhq.com/acme/3", descriptionPlain: "x", publishedAt: "2026-12-05T00:00:00Z" },
    ],
  }, "Acme");
  assert.equal(ashby.length, 1);
  assert.equal(ashby[0].location, "Miami, FL; Remote");
});

test("fetchBoard reports a missing board", async () => {
  const fake = async () => ({ ok: false, status: 404 });
  await assert.rejects(fetchBoard("greenhouse", "nope", { fetchImpl: fake }), /No greenhouse board called "nope"/);
  const ok = async (url) => {
    assert.match(url, /boards-api\.greenhouse\.io\/v1\/boards\/acme\/jobs\?content=true/);
    return { ok: true, status: 200, json: async () => ({ jobs: [] }) };
  };
  assert.deepEqual(await fetchBoard("greenhouse", "acme", { fetchImpl: ok }), []);
});

test("builds site searches from the profile", () => {
  const queries = buildQueries(profile);
  assert.ok(queries.some((q) => q.query.startsWith("site:boards.greenhouse.io")));
  assert.ok(queries.some((q) => q.query.includes("site:myworkdayjobs.com")));
  assert.ok(queries.some((q) => q.query.includes('"Acme Robotics" careers')));
  assert.ok(queries.filter((q) => q.query.startsWith("site:")).every((q) => q.query.includes('"Philadelphia"')));
});

test("scores a batch, merges duplicates and skips tracked jobs", () => {
  const candidates = [
    {
      company: "Acme Robotics",
      title: "Embedded Software Engineer",
      location: "Philadelphia, PA",
      link: "https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=x",
      source: "LinkedIn alert",
    },
    {
      company: "Acme Robotics",
      title: "Embedded Software Engineer",
      location: "Philadelphia, PA",
      link: "https://boards.greenhouse.io/acme/jobs/1",
      source: "Greenhouse",
      description: longText("Requirements:\n• 2+ years of experience with C and RTOS on Linux"),
    },
    { company: "Bigco", title: "Senior Firmware Engineer", location: "New York, NY", link: "https://jobs.lever.co/bigco/1" },
    { company: "Badco", title: "Software Engineer", location: "Remote", link: "https://jobs.lever.co/badco/1" },
    { company: "Westco", title: "Sales Engineer", location: "Remote", link: "https://jobs.lever.co/westco/1" },
    {
      company: "Midco",
      title: "Software Engineer",
      location: "Boston, MA",
      link: "https://builtin.com/job/midco/1",
      description: longText("Requirements: 5+ years of experience in C++."),
    },
    { company: "Tracked Inc", title: "Firmware Engineer", location: "Remote", link: "https://jobs.ashbyhq.com/tracked/1" },
  ];
  const applications = [{ id: 7, companyName: "tracked inc", jobTitle: "Firmware Engineer", link: "", status: "Applied" }];
  const result = scoreBatch(candidates, profile, applications, { today: "2026-12-11" });

  assert.equal(result.mergedDuplicates, 1);
  assert.equal(result.kept.length, 1);
  const acme = result.kept[0];
  assert.equal(acme.n, 1);
  assert.equal(acme.verdict, "stretch");
  assert.equal(acme.source, "Company site");
  assert.deepEqual(acme.alsoFoundOn, ["LinkedIn"]);
  assert.equal(acme.link, "https://boards.greenhouse.io/acme/jobs/1");
  assert.match(acme.summary, /Embedded Software Engineer title; in Philadelphia, PA; uses C, Linux, RTOS/);
  assert.match(acme.summary, /stretch worth applying to/);

  const why = Object.fromEntries(result.dropped.map((d) => [d.company, d.summary]));
  assert.match(why.Bigco, /senior/);
  assert.match(why.Badco, /skip list/);
  assert.match(why.Westco, /title has "sales"/);
  assert.match(why.Midco, /asks 5\+ years/);
  assert.equal(result.alreadyTracked[0].trackedId, 7);
});

test("a reach is kept only when the rest fits strongly", () => {
  const strong = {
    company: "Acme Robotics",
    title: "Embedded Software Engineer",
    location: "New York, NY",
    link: "https://a.example/1",
    description: longText("Requirements: 3+ years of experience in C, C++, Python, Linux and RTOS."),
  };
  const weak = {
    company: "Otherco",
    title: "Software Developer",
    location: "Boston, MA",
    link: "https://b.example/1",
    description: longText("Requirements: 3+ years of experience in Java."),
  };
  const { kept, dropped } = scoreBatch([strong, weak], profile, [], { today: "2026-12-11" });
  assert.equal(kept[0].company, "Acme Robotics");
  assert.equal(kept[0].verdict, "reach");
  assert.match(dropped[0].summary, /isn't a strong enough fit/);
});

test("the CLI scores and saves picks to the tracker as Saved", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jat-search-"));
  assert.equal(run(dir, cli, "score", "--in", "x.json").error.code, "NO_PROFILE");
  assert.equal(run(dir, cli, "profile", "--init").ok, true);
  fs.writeFileSync(path.join(dir, "search-profile.json"), JSON.stringify(rawProfile));
  assert.deepEqual(run(dir, cli, "profile").problems, []);

  const candidates = path.join(dir, "candidates.json");
  const scored = path.join(dir, "scored.json");
  fs.writeFileSync(
    candidates,
    JSON.stringify({
      jobs: [
        {
          company: "Acme Robotics",
          title: "Firmware Engineer",
          location: "Philadelphia",
          link: "https://boards.greenhouse.io/acme/jobs/9?gh_src=z",
          description: longText("Requirements:\n• 1+ year of experience with C"),
        },
        { company: "Sunco", title: "Software Engineer I", location: "Miami, FL", link: "https://wellfound.com/jobs/5" },
      ],
    }),
  );
  const result = run(dir, cli, "score", "--in", candidates, "--out", scored, "--today", "2026-12-11");
  assert.equal(result.ok, true);
  assert.equal(result.kept.length, 2);

  const first = run(dir, cli, "save", "--in", scored, "--pick", "1");
  assert.equal(first.saved.length, 1);
  const again = run(dir, cli, "save", "--in", scored, "--all");
  assert.equal(again.saved.length, 1);
  assert.equal(again.skipped.length, 1);
  assert.equal(run(dir, cli, "save", "--in", scored, "--pick", "9").error.code, "INVALID_ARGUMENT");

  const list = run(dir, trackerCli, "list", "--status", "Saved");
  assert.equal(list.total, 2);
  const acme = list.applications.find((a) => a.companyName === "Acme Robotics");
  assert.equal(acme.location, "Philadelphia, PA");
  assert.equal(acme.link, "https://boards.greenhouse.io/acme/jobs/9");
  assert.equal(acme.source, "Company site");
  assert.match(acme.notes, /Found by job search/);
  const sunco = list.applications.find((a) => a.companyName === "Sunco");
  assert.equal(sunco.source, "Wellfound");

  // A job marked Not interested still counts as seen, so it's never added again.
  assert.equal(run(dir, trackerCli, "not-interested", String(acme.id)).ok, true);
  run(dir, trackerCli, "delete", String(sunco.id));
  const later = run(dir, cli, "save", "--in", scored, "--all");
  assert.deepEqual(later.saved.map((j) => j.company), ["Sunco"]);
  assert.deepEqual(later.skipped.map((j) => j.status), ["Not interested"]);
});

test("clear year counts count even without the word experience", () => {
  assert.equal(parseExperience("• 3-5 years of hands-on embedded software development.").min, 3);
  assert.equal(parseExperience("Comes with a 2+ year warranty.").min, null);
  assert.equal(parseExperience("Founded 10 years ago.").min, null);
  assert.equal(parseExperience("Strong C. B.S. in Computer Engineering or equivalent experience.").orEquivalent, false);
});

test("editProfile adds, removes and sets without touching anything else", () => {
  const { profile, changes, unchanged } = editProfile(rawProfile, [
    { op: "add", field: "roles.titles", value: "Data Engineer" },
    { op: "add", field: "roles.titles", value: "software engineer" },
    { op: "add", field: "locations.preferred", value: "Boston" },
    { op: "remove", field: "*", value: "remote" },
    { op: "set", field: "experience.years", value: "1" },
    { op: "watch", ats: "greenhouse", slug: "stripe", name: "Stripe" },
  ]);
  assert.ok(profile.roles.titles.includes("Data Engineer"));
  assert.equal(profile.roles.titles.filter((t) => /^software engineer$/i.test(t)).length, 1);
  assert.ok(profile.locations.preferred.includes("Boston"));
  assert.ok(![...(profile.locations.preferred ?? []), ...(profile.locations.acceptable ?? [])].some((p) => /remote/i.test(p)));
  assert.equal(profile.experience.years, 1);
  assert.deepEqual(profile.companies.watch.at(-1), { name: "Stripe", ats: "greenhouse", slug: "stripe" });
  assert.deepEqual(profile.skills, rawProfile.skills);
  assert.ok(changes.includes("+ roles.titles: Data Engineer"));
  assert.ok(unchanged.some((u) => /already has software engineer/.test(u)));
  assert.notEqual(rawProfile.roles.titles.length, profile.roles.titles.length, "input isn't modified");
  assert.throws(() => editProfile(rawProfile, [{ op: "add", field: "experience.years", value: "2" }]), /Can't add/);
  assert.throws(() => editProfile(rawProfile, [{ op: "set", field: "maxAgeDays", value: "soon" }]), /number/);
  assert.throws(() => editProfile(rawProfile, [{ op: "watch", ats: "workday", slug: "x" }]), /isn't one of/);
});

test("the CLI edit previews, then saves and keeps the previous profile", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-search-edit-"));
  const file = path.join(dir, "search-profile.json");
  fs.writeFileSync(file, JSON.stringify(rawProfile));
  const preview = run(dir, cli, "edit", "--add", "companies.skip=Amazon", "--remove", "skills=Rust", "--dry-run");
  assert.equal(preview.ok, true);
  assert.deepEqual(preview.changes, ["+ companies.skip: Amazon"]);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).companies?.skip?.includes("Amazon") ?? false, false);
  const saved = run(dir, cli, "edit", "--add", "companies.skip=Amazon");
  assert.equal(saved.ok, true);
  assert.ok(JSON.parse(fs.readFileSync(file, "utf8")).companies.skip.includes("Amazon"));
  assert.ok(fs.existsSync(path.join(dir, "search-profile.previous.json")));
  const bad = run(dir, cli, "edit", "--add", "Amazon");
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "INVALID_ARGUMENT");
});

test("co-ops are kept by default and can be turned off", () => {
  const coop = {
    company: "Otherco",
    title: "Software Engineering Co-op",
    location: "New York, NY",
    link: "https://c.example/1",
    description: longText("A six-month co-op writing C and Python on Linux."),
  };
  const intern = { ...coop, title: "Software Engineering Intern", link: "https://c.example/2" };
  assert.equal(titleLevel("Firmware Co-Op, Summer 2027"), "coop");
  assert.equal(titleLevel("Software Engineer Intern"), "intern");

  const on = scoreBatch([coop, intern], profile, [], { today: "2026-12-11" });
  assert.deepEqual(on.kept.map((j) => j.title), ["Software Engineering Co-op"]);
  assert.match(on.dropped[0].summary, /internship/);

  const { profile: noCoops } = normalizeProfile({ ...rawProfile, includeCoops: false });
  const off = scoreBatch([coop], noCoops, [], { today: "2026-12-11" });
  assert.equal(off.kept.length, 0);
  assert.match(off.dropped[0].summary, /co-op/);

  assert.ok(buildQueries(profile).some((q) => q.query.includes('"co-op"')));
  assert.ok(!buildQueries(noCoops).some((q) => q.query.includes('"co-op"')));
  assert.deepEqual(editProfile(rawProfile, [{ op: "set", field: "includeCoops", value: "false" }]).changes, [
    "~ includeCoops: (default) -> false",
  ]);
});

test("target companies only raise the score; only skipped companies are dropped", () => {
  const job = (company) => ({
    company,
    title: "Software Engineer",
    location: "New York, NY",
    link: `https://t.example/${company}`,
    description: longText("New grad role. C, Python and Linux."),
  });
  const { kept, dropped } = scoreBatch([job("Acme Robotics"), job("Unlisted Co"), job("Badco")], profile, [], {
    today: "2026-12-11",
  });
  const byCompany = Object.fromEntries(kept.map((j) => [j.company, j]));
  assert.ok(byCompany["Unlisted Co"], "a company not on the list still shows");
  assert.equal(byCompany["Acme Robotics"].score - byCompany["Unlisted Co"].score, 10);
  assert.deepEqual(dropped.map((d) => d.company), ["Badco"]);
  // Every general search is still there alongside the per-company ones.
  const queries = buildQueries(profile);
  assert.ok(queries.filter((q) => !q.site.endsWith("careers")).length > 5);
});
