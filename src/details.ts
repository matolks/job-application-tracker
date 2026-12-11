// The extra details on an application: where it was found, one contact,
// notes and the interviews. Kept as one object while a form is open, so the
// add and edit forms can share the same fields.
import { normalizeSource } from "../core/catalog.js";
import type { ApplicationStatus, Contact, Interview, JobApplication } from "./types";

export type Details = {
  source: string;
  contact: Contact;
  notes: string;
  interviews: Interview[];
};

export function emptyDetails(): Details {
  return { source: "", contact: { name: "", title: "", email: "" }, notes: "", interviews: [] };
}

export function detailsFrom(app: JobApplication): Details {
  return {
    source: app.source ?? "",
    contact: { name: "", title: "", email: "", ...app.contact },
    notes: app.notes ?? "",
    interviews: (app.interviews ?? []).map((i) => ({ ...i })),
  };
}

// Tidied up the way the skill saves them, so both agree.
export function cleanDetails(details: Details): Details {
  return {
    source: normalizeSource(details.source),
    contact: {
      name: details.contact.name.trim(),
      title: details.contact.title.trim(),
      email: details.contact.email.trim(),
    },
    notes: details.notes.trim(),
    interviews: details.interviews
      .map((i) => ({
        ...i,
        interviewer: i.interviewer.trim(),
        notes: i.notes.trim(),
      }))
      // A row left completely blank isn't worth keeping.
      .filter((i) => i.date || i.interviewer || i.notes || i.thankYouSent)
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.id - b.id),
  };
}

export function newInterview(interviews: Interview[]): Interview {
  const id = interviews.reduce((max, i) => Math.max(max, i.id), 0) + 1;
  return { id, date: "", interviewer: "", thankYouSent: "", notes: "" };
}

// Logging an interview means the application has moved on, unless it already
// ended in an offer or a rejection.
export function statusAfterInterviews(status: ApplicationStatus, interviews: Interview[]): ApplicationStatus {
  return interviews.length > 0 && (status === "Saved" || status === "Applied" || status === "Ghosted")
    ? "Interviewing"
    : status;
}

export function thankYousOwed(app: JobApplication, today: string): Interview[] {
  return (app.interviews ?? []).filter((i) => i.date && i.date <= today && !i.thankYouSent);
}

export function nextInterview(app: JobApplication, today: string): Interview | undefined {
  return (app.interviews ?? []).find((i) => i.date && i.date >= today);
}

export function isValidEmail(value: string): boolean {
  return !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-12-20" to "Dec 20".
export function shortDate(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return month && day ? `${MONTHS[month - 1]} ${day}` : iso;
}
