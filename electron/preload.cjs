const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("appStorage", {
  load: () => ipcRenderer.invoke("app-state:load"),
  save: (state) => ipcRenderer.invoke("app-state:save", state),
  reset: () => ipcRenderer.invoke("app-state:reset"),
  exportBackup: () => ipcRenderer.invoke("app-state:export-backup"),
  importBackup: () => ipcRenderer.invoke("app-state:import-backup"),
  restoreLatestBackup: () =>
    ipcRenderer.invoke("app-state:restore-latest-backup"),
  openBackupFolder: () => ipcRenderer.invoke("app-state:open-backup-folder"),
  clearOldBackups: () => ipcRenderer.invoke("app-state:clear-old-backups"),
  openExternal: (url) => ipcRenderer.invoke("app-state:open-external", url),
  getLogo: (domain) => ipcRenderer.invoke("logo:get", domain),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (changes) => ipcRenderer.invoke("settings:set", changes),
  search: {
    getProfile: () => ipcRenderer.invoke("search:get-profile"),
    saveProfile: (form, version) => ipcRenderer.invoke("search:save-profile", form, version),
    createProfile: () => ipcRenderer.invoke("search:create-profile"),
    importProfile: () => ipcRenderer.invoke("search:import-profile"),
    restorePreviousProfile: () => ipcRenderer.invoke("search:restore-previous-profile"),
    onProfileChange: (callback) => {
      const listener = () => callback();
      ipcRenderer.on("search:changed", listener);
      return () => ipcRenderer.removeListener("search:changed", listener);
    },
  },
  contacts: {
    load: () => ipcRenderer.invoke("contacts:load"),
    save: (state) => ipcRenderer.invoke("contacts:save", state),
    onExternalChange: (callback) => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on("contacts:changed", listener);
      return () => ipcRenderer.removeListener("contacts:changed", listener);
    },
  },
  onExternalChange: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("app-state:changed", listener);
    return () => ipcRenderer.removeListener("app-state:changed", listener);
  },
});
