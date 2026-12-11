// Runs before the desktop app starts or is built, so a missing step fails
// with a clear message instead of silently doing nothing.
// With --electron it also makes sure the Electron program is downloaded.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));

function fail(lines) {
  console.error(["", ...lines.map((line) => `  ${line}`), ""].join("\n"));
  process.exit(1);
}

// Vite and Electron both need Node 22.12 or newer.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  fail([
    `You're running Node ${process.versions.node}, and the desktop app needs Node 22.12 or newer.`,
    "Install the current LTS from https://nodejs.org, then run:",
    "  rm -rf node_modules && npm install",
  ]);
}

const needed = ["vite", "electron", "concurrently", "wait-on"];
const missing = needed.filter((name) => {
  try {
    require.resolve(`${name}/package.json`);
    return false;
  } catch {
    return true;
  }
});
if (missing.length > 0) {
  fail([
    `Missing packages: ${missing.join(", ")}.`,
    "Run this first, in the project folder:",
    "  npm install",
  ]);
}

if (process.argv.includes("--electron")) {
  const electronDir = path.dirname(require.resolve("electron/package.json"));
  const pathFile = path.join(electronDir, "path.txt");
  const binary = fs.existsSync(pathFile)
    ? path.join(electronDir, "dist", fs.readFileSync(pathFile, "utf8"))
    : null;
  if (!binary || !fs.existsSync(binary)) {
    console.log(
      "Downloading Electron (about 100 MB, first run only). This can take a minute or two...",
    );
  }
  try {
    // Requiring the package downloads the program if it isn't there yet.
    require("electron");
  } catch (error) {
    fail([
      "Electron could not be downloaded.",
      String(error.message ?? error),
      "Check your internet connection, then run:",
      "  rm -rf node_modules/electron && npm install",
    ]);
  }
}
