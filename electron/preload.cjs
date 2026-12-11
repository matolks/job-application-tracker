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
    listResumes: () => ipcRenderer.invoke("search:list-resumes"),
    addResumes: () => ipcRenderer.invoke("search:add-resumes"),
    renameResume: (id, label) => ipcRenderer.invoke("search:rename-resume", id, label),
    setDefaultResume: (id) => ipcRenderer.invoke("search:set-default-resume", id),
    removeResume: (id) => ipcRenderer.invoke("search:remove-resume", id),
    openResume: (id) => ipcRenderer.invoke("search:open-resume", id),
    openResumesFolder: () => ipcRenderer.invoke("search:open-resumes-folder"),
    onProfileChange: (callback) => {
      const listener = () => callback();
      ipcRenderer.on("search:changed", listener);
      return () => ipcRenderer.removeListener("search:changed", listener);
    },
  },
  onExternalChange: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("app-state:changed", listener);
    return () => ipcRenderer.removeListener("app-state:changed", listener);
  },
});
