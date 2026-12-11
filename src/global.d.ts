import type { PersistedAppState } from "./types";

export type AppSettings = { showLogos: boolean };

export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; conflict: true; state: PersistedAppState };

declare global {
  interface Window {
    appStorage: {
      load: () => Promise<{ state: PersistedAppState; warning?: string }>;
      save: (state: PersistedAppState) => Promise<SaveResult>;
      reset: () => Promise<PersistedAppState>;
      exportBackup: () => Promise<{ canceled: true } | { canceled: false; filePath: string }>;
      importBackup: () => Promise<PersistedAppState | null>;
      restoreLatestBackup: () => Promise<PersistedAppState | null>;
      openBackupFolder: () => Promise<{ opened: boolean; error?: string }>;
      clearOldBackups: () => Promise<{
        deletedCount: number;
        keptCount: number;
        backupDir: string;
      }>;
      openExternal: (url: string) => Promise<void>;
      getLogo: (domain: string) => Promise<string | null>;
      getSettings: () => Promise<AppSettings>;
      setSettings: (changes: Partial<AppSettings>) => Promise<AppSettings>;
      onExternalChange: (callback: (state: PersistedAppState) => void) => () => void;
    };
  }
}

export {};
