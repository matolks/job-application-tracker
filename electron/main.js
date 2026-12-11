import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore, legacySqlitePaths } from "../core/store.js";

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
  dataWatcher = fs.watch(store.dataDir, (eventType, fileName) => {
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
