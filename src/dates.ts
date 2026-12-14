// Sorting the applications list by date, and short date labels. See
// withDateChanges in core/catalog.js for when a job's dates change.

import { shortDate } from "./details";
import type { JobApplication } from "./types";

export type DateSort = "added" | "posted" | "applied" | "deadline";

export const DATE_SORTS: { id: DateSort; label: string }[] = [
  { id: "added", label: "Recently added" },
  { id: "posted", label: "Recently posted" },
  { id: "applied", label: "Recently applied" },
  { id: "deadline", label: "Deadline soonest" },
];

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

// "today", "3d ago", "5w ago", or the date itself after a few months.
export function age(date: string, today: string): string {
  const days = daysBetween(date, today);
  if (days <= 0) return "today";
  if (days < 14) return `${days}d ago`;
  if (days < 90) return `${Math.floor(days / 7)}w ago`;
  return shortDate(date);
}

export const dateAdded = (app: JobApplication) => app.dateAdded || app.dateApplied;

// Newest first, except deadlines, which go soonest first. Jobs without the
// date go last, newest added first.
export function sortByDate(apps: JobApplication[], sort: DateSort, today: string): JobApplication[] {
  const value = (app: JobApplication): string => {
    if (sort === "posted") return app.datePosted ?? "";
    if (sort === "applied") return app.status === "Saved" ? "" : app.dateApplied;
    // A deadline that has passed goes to the end.
    if (sort === "deadline") return app.deadline && app.deadline >= today ? app.deadline : "";
    return dateAdded(app);
  };
  const fallback = (a: JobApplication, b: JobApplication) =>
    dateAdded(b).localeCompare(dateAdded(a)) || b.id - a.id;
  return [...apps].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (!x || !y) return (x ? -1 : 0) + (y ? 1 : 0) || fallback(a, b);
    return (sort === "deadline" ? x.localeCompare(y) : y.localeCompare(x)) || fallback(a, b);
  });
}
