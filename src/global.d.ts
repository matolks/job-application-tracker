import type { PersistedAppState } from "./types";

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
      onExternalChange: (callback: (state: PersistedAppState) => void) => () => void;
    };
  }
}

export {};
