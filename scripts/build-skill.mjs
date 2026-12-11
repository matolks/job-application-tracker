// Copies the shared core into the skill folder so the skill stays
// self-contained. Run with --check to fail when the copy is out of date.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillDir = path.join(root, "skill", "job-application-tracker");
const header =
  "// GENERATED from core/store.js by scripts/build-skill.mjs. Do not edit here.\n";

const outputs = [
  {
    target: path.join(skillDir, "scripts", "store.mjs"),
    content: header + fs.readFileSync(path.join(root, "core", "store.js"), "utf8"),
  },
  {
    target: path.join(skillDir, "LICENSE"),
    content: fs.readFileSync(path.join(root, "LICENSE"), "utf8"),
  },
];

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
console.log(check ? "Skill files up to date." : `Skill built in ${path.relative(root, skillDir)}`);
