export type ApplicationStatus = "Saved" | "Applied" | "Accepted" | "Rejected" | "Ghosted";

export type JobApplication = {
  id: number;
  dateApplied: string;
  companyName: string;
  jobTitle: string;
  location: string;
  link: string;
  website?: string;
  coverLetter: boolean;
  reference: boolean;
  status: ApplicationStatus;
};

export type PersistedAppState = {
  version: number;
  revision?: number;
  applications: JobApplication[];
};

export type BackupExportResult = {
  canceled: boolean;
  filePath?: string;
};

export type BackupFolderResult = {
  opened: boolean;
  error?: string;
};

export type BackupCleanupResult = {
  deletedCount: number;
  keptCount: number;
  backupDir: string;
};