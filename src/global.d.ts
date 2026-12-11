import type {
  PersistedAppState,
  Resume,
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
        listResumes: () => Promise<Resume[]>;
        addResumes: () => Promise<{ added: string[]; errors: string[]; resumes: Resume[] }>;
        renameResume: (id: string, label: string) => Promise<SearchCallResult<{ resumes: Resume[] }>>;
        setDefaultResume: (id: string) => Promise<SearchCallResult<{ resumes: Resume[] }>>;
        removeResume: (id: string) => Promise<SearchCallResult<{ resumes: Resume[] }>>;
        openResume: (id: string) => Promise<SearchCallResult<{ opened: boolean; error?: string }>>;
        openResumesFolder: () => Promise<{ opened: boolean; error?: string }>;
        onProfileChange: (callback: () => void) => () => void;
      };
      onExternalChange: (callback: (state: PersistedAppState) => void) => () => void;
    };
  }
}

export {};
