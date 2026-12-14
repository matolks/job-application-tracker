// Copies core/store.js, core/catalog.js and the license into each skill
// folder, so a skill works on its own when someone downloads just that
// folder. The job-search skill needs them to save jobs to the tracker,
// plus core/search-files.js for the search profile and resumes. The tracker
// skill also gets core/contacts.js for the networking list.
// With --check it changes nothing and just reports if the copy is stale.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillDirs = ["job-application-tracker", "job-search"].map((name) => path.join(root, "skill", name));
// Imports between core files point at .js; the skill copies are .mjs.
const copied = (file) =>
  `// Copied from core/${file} by scripts/build-skill.mjs. Edit that file instead.\n` +
  fs.readFileSync(path.join(root, "core", file), "utf8").replace(/from "\.\/([\w-]+)\.js"/g, 'from "./$1.mjs"');

const outputs = skillDirs.flatMap((skillDir) => [
  { target: path.join(skillDir, "scripts", "store.mjs"), content: copied("store.js") },
  { target: path.join(skillDir, "scripts", "catalog.mjs"), content: copied("catalog.js") },
  { target: path.join(skillDir, "LICENSE"), content: fs.readFileSync(path.join(root, "LICENSE"), "utf8") },
]);
// Only the tracker skill keeps the networking contacts.
outputs.push({
  target: path.join(root, "skill", "job-application-tracker", "scripts", "contacts.mjs"),
  content: copied("contacts.js"),
});
// Only the job-search skill reads the search profile and the resumes.
outputs.push({
  target: path.join(root, "skill", "job-search", "scripts", "search-files.mjs"),
  content: copied("search-files.js"),
});

const check = process.argv.includes("--check");
const stale = [];
for (const { target, content } of outputs) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
  if (current === content) continue;
  if (check) stale.push(path.relative(root, target));
  else fs.writeFileSync(target, content, "utf8");
}

if (check && stale.length) {
  console.error(`Skill files out of date: ${stale.join(", ")}. Run npm run build:skill.`);
  process.exit(1);
}
console.log(
  check
    ? "Skill files up to date."
    : `Skills built in ${skillDirs.map((d) => path.relative(root, d)).join(", ")}`,
);
