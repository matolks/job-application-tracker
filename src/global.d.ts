import type {
  ContactsState,
  PersistedAppState,
  SearchCallResult,
  SearchProfileForm,
  SearchProfileState,
} from "./types";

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
      search: {
        getProfile: () => Promise<SearchProfileState>;
        saveProfile: (
          form: SearchProfileForm,
          version: string | null,
        ) => Promise<SearchCallResult<{ profile: SearchProfileState }>>;
        createProfile: () => Promise<SearchCallResult<{ profile: SearchProfileState }>>;
        importProfile: () => Promise<
          SearchCallResult<{ canceled?: true; profile?: SearchProfileState }>
        >;
        restorePreviousProfile: () => Promise<
          SearchCallResult<{ restored: boolean; profile: SearchProfileState }>
        >;
        onProfileChange: (callback: () => void) => () => void;
      };
      contacts: {
        load: () => Promise<{ state: ContactsState; warning?: string }>;
        save: (
          state: ContactsState,
        ) => Promise<{ ok: true; state: ContactsState } | { ok: false; conflict: true; state: ContactsState }>;
        onExternalChange: (callback: (state: ContactsState) => void) => () => void;
      };
      onExternalChange: (callback: (state: PersistedAppState) => void) => () => void;
    };
  }
}

export {};
