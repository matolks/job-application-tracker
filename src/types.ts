export type ApplicationStatus =
  | "Saved"
  | "Applied"
  | "Interviewing"
  | "Accepted"
  | "Rejected"
  | "Ghosted";

export type Contact = {
  name: string;
  title: string;
  email: string;
};

export type Interview = {
  id: number;
  // YYYY-MM-DD, or "" when the date isn't known.
  date: string;
  // Free text, like "Sam Lee, Engineering Manager".
  interviewer: string;
  // The date the thank-you went out, or "" if it hasn't.
  thankYouSent: string;
  notes: string;
};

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
  // How the job was found, like "LinkedIn" or "Referral".
  source?: string;
  contact?: Contact;
  notes?: string;
  interviews?: Interview[];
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