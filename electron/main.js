import { app, BrowserWindow, dialog, ipcMain, net, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore, legacySqlitePaths } from "../core/store.js";
import { RESUME_EXTENSIONS, SearchFilesError, applyProfileForm, blankProfile, createSearchFiles, profileForm } from "../core/search-files.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEV_SERVER_URL =
  process.env.VITE_DEV_SERVER_URL ?? "http://127.0.0.1:5173";

const RENDERER_DIST = path.join(__dirname, "../dist");

// The installed app, and `npm start`, load the built files in dist/.
// `npm run desktop` loads the dev server instead, for live reloading.
const useBuiltRenderer = app.isPackaged || process.argv.includes("--built");

// The app icon. The installed app gets it from electron-builder; when run
// from the project folder, it's set here for the window and the Dock.
const ICON_PATH = path.join(__dirname, "../build/icon.png");

let mainWindow = null;
const store = createStore();
const searchFiles = createSearchFiles({ dataDir: store.dataDir });
let lastOwnRevision = null;
let dataWatcher = null;

function toRendererState(state) {
  return {
    version: state.version,
    revision: state.revision,
    applications: state.applications,
  };
}

function loadStateForRenderer() {
  try {
    return { state: toRendererState(store.read()) };
  } catch (error) {
    if (error.code !== "CORRUPT") throw error;
    const movedTo = store.quarantineCorrupt();
    return {
      state: toRendererState(store.read()),
      warning: `The data file could not be read and was moved to ${movedTo}. Restore a backup from Settings.`,
    };
  }
}

async function migrateLegacyData() {
  const candidates = [
    path.join(app.getPath("userData"), "data", "job-applications.sqlite"),
    ...legacySqlitePaths(),
  ];
  try {
    await store.migrateLegacySqlite([...new Set(candidates)]);
  } catch (error) {
    console.error("Legacy data migration failed:", error);
  }
}

// When the skill (or anything else) changes the data file, tell the window
// so it shows the new data instead of saving over it.
function watchDataFile() {
  fs.mkdirSync(store.dataDir, { recursive: true });
  let timer = null;
  let profileTimer = null;
  dataWatcher = fs.watch(store.dataDir, (eventType, fileName) => {
    // The skill changed the search profile: Settings reloads it if it has
    // no unsaved edits.
    if (fileName === path.basename(searchFiles.profileFile)) {
      clearTimeout(profileTimer);
      profileTimer = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("search:changed");
      }, 150);
      return;
    }
    if (fileName && fileName !== path.basename(store.dataFile)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      let state;
      try {
        state = store.read();
      } catch {
        return;
      }
      if (state.revision === lastOwnRevision) return;
      mainWindow.webContents.send("app-state:changed", toRendererState(state));
    }, 150);
  });
}

function isAllowedRendererUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (useBuiltRenderer) {
      return url.protocol === "file:";
    }
    return url.origin === new URL(DEV_SERVER_URL).origin;
  } catch {
    return false;
  }
}

function assertTrustedSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error("Untrusted IPC sender.");
  }
  const senderUrl = event.senderFrame?.url ?? "";
  if (!isAllowedRendererUrl(senderUrl)) {
    throw new Error("Untrusted IPC sender URL.");
  }
}

function getBackupDefaultFileName() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `job-application-tracker-backup-${timestamp}.json`;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
    // Started from a terminal, the window can open behind it on macOS.
    if (!app.isPackaged) app.focus({ steal: true });
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  if (useBuiltRenderer) {
    await mainWindow.loadFile(path.join(RENDERER_DIST, "index.html"));
  } else {
    await mainWindow.loadURL(DEV_SERVER_URL);
  }
}

// App settings that only the desktop app uses. Kept apart from the
// applications file, which the skill shares.
const SETTINGS_DEFAULTS = { showLogos: true };

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function readSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    return {
      showLogos: typeof saved.showLogos === "boolean" ? saved.showLogos : SETTINGS_DEFAULTS.showLogos,
    };
  } catch {
    return { ...SETTINGS_DEFAULTS };
  }
}

function writeSettings(settings) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), `${JSON.stringify(settings, null, 2)}\n`);
}

// Company logos. The only thing that leaves the computer is the company's
// website name (like "stripe.com"), sent to Google's public icon service.
// Each logo is saved in the data folder, so it's fetched once.
const LOGO_DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const LOGO_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico", "image/webp": "webp", "image/gif": "gif" };
const LOGO_MAX_BYTES = 200 * 1024;
const LOGO_RETRY_MS = 30 * 24 * 60 * 60 * 1000;
const logoFailures = new Set();

function logoDir() {
  return path.join(store.dataDir, "logos");
}

function cachedLogo(domain) {
  for (const [type, ext] of Object.entries(LOGO_TYPES)) {
    const file = path.join(logoDir(), `${domain}.${ext}`);
    if (fs.existsSync(file)) {
      return `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
    }
  }
  return null;
}

function recentlyMissing(domain) {
  try {
    const stat = fs.statSync(path.join(logoDir(), `${domain}.none`));
    return Date.now() - stat.mtimeMs < LOGO_RETRY_MS;
  } catch {
    return false;
  }
}

async function fetchLogo(domain) {
  const url = `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(domain)}`;
  const response = await net.fetch(url, { signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return { missing: true };
  if (!response.ok) throw new Error(`Logo service answered ${response.status}`);
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const ext = LOGO_TYPES[type];
  if (!ext) return { missing: true };
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > LOGO_MAX_BYTES) return { missing: true };
  return { type, ext, bytes };
}

async function getLogo(domain) {
  if (typeof domain !== "string" || domain.length > 253 || !LOGO_DOMAIN.test(domain)) return null;
  if (!readSettings().showLogos) return null;
  const cached = cachedLogo(domain);
  if (cached) return cached;
  if (recentlyMissing(domain) || logoFailures.has(domain)) return null;
  try {
    const result = await fetchLogo(domain);
    fs.mkdirSync(logoDir(), { recursive: true });
    if (result.missing) {
      fs.writeFileSync(path.join(logoDir(), `${domain}.none`), "");
      return null;
    }
    fs.writeFileSync(path.join(logoDir(), `${domain}.${result.ext}`), result.bytes);
    return `data:${result.type};base64,${result.bytes.toString("base64")}`;
  } catch (error) {
    // Offline or the service is down: try again next time the app starts.
    console.warn(`Could not get the logo for ${domain}:`, error?.message ?? error);
    logoFailures.add(domain);
    return null;
  }
}

ipcMain.handle("logo:get", (event, domain) => {
  assertTrustedSender(event);
  return getLogo(domain);
});

ipcMain.handle("settings:get", (event) => {
  assertTrustedSender(event);
  return readSettings();
});

ipcMain.handle("settings:set", (event, changes) => {
  assertTrustedSender(event);
  const next = readSettings();
  if (changes && typeof changes.showLogos === "boolean") next.showLogos = changes.showLogos;
  writeSettings(next);
  return next;
});

// Search settings: the job search profile and saved resumes, shared with the
// job-search skill. See core/search-files.js.

function searchProfileForRenderer() {
  const current = searchFiles.readProfile();
  return {
    exists: current.exists,
    broken: current.broken,
    version: current.version,
    previousExists: current.previousExists,
    form: current.raw ? profileForm(current.raw) : null,
    path: searchFiles.profileFile,
  };
}

// Errors the screen can show as they are, instead of a generic failure.
async function searchCall(fn) {
  try {
    return { ok: true, ...(await fn()) };
  } catch (error) {
    if (!(error instanceof SearchFilesError)) throw error;
    return { ok: false, code: error.code, message: error.message };
  }
}

const RESUME_ID = /^[a-z0-9-]{1,64}$/;
function checkResumeId(id) {
  if (typeof id !== "string" || !RESUME_ID.test(id)) throw new TypeError("Invalid resume id.");
  return id;
}

ipcMain.handle("search:get-profile", (event) => {
  assertTrustedSender(event);
  return searchProfileForRenderer();
});

ipcMain.handle("search:save-profile", (event, form, version) => {
  assertTrustedSender(event);
  return searchCall(() => {
    if (version !== null && typeof version !== "string") throw new TypeError("Invalid profile version.");
    const current = searchFiles.readProfile();
    const next = applyProfileForm(current.raw ?? blankProfile(), form);
    searchFiles.saveProfile(next, { expectedVersion: version });
    return { profile: searchProfileForRenderer() };
  });
});

ipcMain.handle("search:create-profile", (event) => {
  assertTrustedSender(event);
  return searchCall(() => {
    searchFiles.saveProfile(blankProfile(), { expectedVersion: null });
    return { profile: searchProfileForRenderer() };
  });
});

ipcMain.handle("search:import-profile", async (event) => {
  assertTrustedSender(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Import search profile",
    properties: ["openFile"],
    filters: [{ name: "Search profile", extensions: ["json"] }],
  });
  if (result.canceled || result.filePaths.length === 0) return { ok: true, canceled: true };
  return searchCall(() => {
    searchFiles.importProfile(result.filePaths[0]);
    return { profile: searchProfileForRenderer() };
  });
});

ipcMain.handle("search:restore-previous-profile", (event) => {
  assertTrustedSender(event);
  return searchCall(() => {
    const restored = searchFiles.restorePreviousProfile();
    return { restored: Boolean(restored), profile: searchProfileForRenderer() };
  });
});

ipcMain.handle("search:list-resumes", (event) => {
  assertTrustedSender(event);
  return searchFiles.listResumes();
});

ipcMain.handle("search:add-resumes", async (event) => {
  assertTrustedSender(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Add resumes",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Resumes", extensions: RESUME_EXTENSIONS.map((e) => e.slice(1)) }],
  });
  if (result.canceled) return { added: [], errors: [], resumes: searchFiles.listResumes() };
  const added = [];
  const errors = [];
  for (const file of result.filePaths) {
    try {
      added.push(searchFiles.addResume(file).label);
    } catch (error) {
      if (!(error instanceof SearchFilesError)) throw error;
      errors.push(error.message);
    }
  }
  return { added, errors, resumes: searchFiles.listResumes() };
});

ipcMain.handle("search:rename-resume", (event, id, label) => {
  assertTrustedSender(event);
  return searchCall(() => {
    searchFiles.renameResume(checkResumeId(id), typeof label === "string" ? label : "");
    return { resumes: searchFiles.listResumes() };
  });
});

ipcMain.handle("search:set-default-resume", (event, id) => {
  assertTrustedSender(event);
  return searchCall(() => {
    searchFiles.setDefaultResume(checkResumeId(id));
    return { resumes: searchFiles.listResumes() };
  });
});

ipcMain.handle("search:remove-resume", (event, id) => {
  assertTrustedSender(event);
  return searchCall(() => {
    searchFiles.removeResume(checkResumeId(id));
    return { resumes: searchFiles.listResumes() };
  });
});

ipcMain.handle("search:open-resume", (event, id) => {
  assertTrustedSender(event);
  return searchCall(async () => {
    const error = await shell.openPath(searchFiles.resumePath(checkResumeId(id)));
    return error ? { opened: false, error } : { opened: true };
  });
});

ipcMain.handle("search:open-resumes-folder", async (event) => {
  assertTrustedSender(event);
  fs.mkdirSync(searchFiles.resumesDir, { recursive: true });
  const error = await shell.openPath(searchFiles.resumesDir);
  return { opened: error === "", error: error || undefined };
});

ipcMain.handle("app-state:open-external", async (event, url) => {
  assertTrustedSender(event);
  if (typeof url !== "string" || !url.startsWith("http")) return;
  await shell.openExternal(url);
});

ipcMain.handle("app-state:load", (event) => {
  assertTrustedSender(event);
  return loadStateForRenderer();
});

ipcMain.handle("app-state:save", (event, state) => {
  assertTrustedSender(event);
  if (!state || typeof state !== "object" || !Array.isArray(state.applications)) {
    throw new TypeError("Invalid app state.");
  }
  try {
    const saved = store.write(state.applications, {
      expectedRevision: Number.isInteger(state.revision) ? state.revision : undefined,
    });
    lastOwnRevision = saved.revision;
    return { ok: true, revision: saved.revision };
  } catch (error) {
    if (error.code !== "CONFLICT") throw error;
    return { ok: false, conflict: true, state: toRendererState(error.details.state) };
  }
});

ipcMain.handle("app-state:reset", (event) => {
  assertTrustedSender(event);
  const saved = store.reset();
  lastOwnRevision = saved.revision;
  return toRendererState(saved);
});

ipcMain.handle("app-state:export-backup", async (event) => {
  assertTrustedSender(event);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Export Backup",
    defaultPath: getBackupDefaultFileName(),
    filters: [{ name: "JSON Backup", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  store.exportBackup(result.filePath);
  return {
    canceled: false,
    filePath: result.filePath,
  };
});

ipcMain.handle("app-state:import-backup", async (event) => {
  assertTrustedSender(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Import Backup",
    properties: ["openFile"],
    filters: [{ name: "JSON Backup", extensions: ["json"] }],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  const saved = store.importBackup(result.filePaths[0]);
  lastOwnRevision = saved.revision;
  return toRendererState(saved);
});

ipcMain.handle("app-state:restore-latest-backup", async (event) => {
  assertTrustedSender(event);
  const result = store.restoreLatestBackup();
  if (!result) return null;
  lastOwnRevision = result.state.revision;
  return toRendererState(result.state);
});

ipcMain.handle("app-state:open-backup-folder", async (event) => {
  assertTrustedSender(event);
  fs.mkdirSync(store.backupDir, { recursive: true });
  const errorMessage = await shell.openPath(store.backupDir);
  return {
    opened: errorMessage === "",
    error: errorMessage || undefined,
  };
});

ipcMain.handle("app-state:clear-old-backups", async (event) => {
  assertTrustedSender(event);
  return store.clearOldBackups();
});

app.whenReady().then(async () => {
  if (!app.isPackaged && process.platform === "darwin" && fs.existsSync(ICON_PATH)) {
    app.dock?.setIcon(ICON_PATH);
  }
  await migrateLegacyData();
  watchDataFile();
  await createWindow();
}).catch((error) => {
  // Without this, a failed start leaves Electron running with no window.
  console.error("The desktop app could not start:", error);
  if (app.isPackaged) {
    dialog.showErrorBox("Job Application Tracker could not start", String(error?.message ?? error));
  } else if (!useBuiltRenderer) {
    console.error(`Is the dev server running at ${DEV_SERVER_URL}? Start the app with: npm start`);
  }
  app.exit(1);
});
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on("before-quit", () => {
  dataWatcher?.close();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
