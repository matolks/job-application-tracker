export type ApplicationStatus =
  | "Saved"
  | "Applied"
  | "Interviewing"
  | "Accepted"
  | "Rejected"
  | "Ghosted"
  | "Not interested";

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
  // YYYY-MM-DD. For a Saved job that was never applied to, the day it was
  // added. The other dates are "" when not known; older data may lack them.
  dateApplied: string;
  // The day it went into the tracker.
  dateAdded?: string;
  // When the company posted the job.
  datePosted?: string;
  // The last day to apply.
  deadline?: string;
  // The day the status last changed.
  statusDate?: string;
  // Only on Not interested jobs: the status it had before, and why.
  previousStatus?: ApplicationStatus;
  notInterestedReason?: string;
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
// The job search profile as the Settings screen edits it. The file can hold
// more (experience thresholds and anything the skill adds); those stay as
// they are when Settings saves.
export type WatchedBoard = { name: string; ats: string; slug: string };

export type SearchProfileForm = {
  roles: { titles: string[]; keywords: string[]; excludeTitles: string[] };
  skills: string[];
  locations: { preferred: string[]; acceptable: string[] };
  companies: { include: string[]; skip: string[]; watch: WatchedBoard[] };
  experience: { years: number };
  maxAgeDays: number;
  includeInternships: boolean;
  includeCoops: boolean;
  about: string;
};

export type SearchProfileState = {
  exists: boolean;
  // The file is there but isn't valid JSON.
  broken: boolean;
  // Changes whenever the file does, so a save can't overwrite a change the
  // skill made in the meantime.
  version: string | null;
  previousExists: boolean;
  form: SearchProfileForm | null;
  path: string;
};

export type SearchCallResult<T> = ({ ok: true } & T) | { ok: false; code: string; message: string };

// Someone in your job search network. Saved in contacts.json, shared with
// the tracker skill. See core/contacts.js.
export type Person = {
  id: number;
  name: string;
  company: string;
  title: string;
  // Like "Referral", "Recruiter" or "Alum".
  relationship: string;
  email: string;
  phone: string;
  linkedin: string;
  howMet: string;
  // YYYY-MM-DD, or "".
  lastContacted: string;
  nextFollowUp: string;
  // Applications this person is connected to, like the one they referred.
  applicationIds: number[];
  notes: string;
};

export type ContactsState = {
  revision: number;
  contacts: Person[];
};
