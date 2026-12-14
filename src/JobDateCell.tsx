// The dates column in the applications list: the date that matters most for
// the tab, with the posted date or the deadline under it.

import { dateAdded, daysBetween, age } from "./dates";
import { shortDate } from "./details";
import type { JobApplication } from "./types";

function deadlineNote(deadline: string, today: string): { text: string; tone: string } {
  const days = daysBetween(today, deadline);
  if (days < 0) return { text: `Closed ${shortDate(deadline)}`, tone: "past" };
  if (days === 0) return { text: "Closes today", tone: "soon" };
  if (days <= 7) return { text: `Closes in ${days}d`, tone: "soon" };
  return { text: `Closes ${shortDate(deadline)}`, tone: "" };
}

export function JobDateCell({ app, today }: { app: JobApplication; today: string }) {
  const posted = app.datePosted ?? "";
  const deadline = app.deadline ?? "";
  const saved = app.status === "Saved";
  const main = saved
    ? posted
      ? `Posted ${age(posted, today)}`
      : `Added ${shortDate(dateAdded(app))}`
    : `Applied ${shortDate(app.dateApplied)}`;
  const note = saved && deadline ? deadlineNote(deadline, today) : null;
  const sub = note ? note.text : posted && !saved ? `Posted ${shortDate(posted)}` : "";
  const title = [
    posted && `Posted ${posted}`,
    `Added ${dateAdded(app)}`,
    !saved && `Applied ${app.dateApplied}`,
    deadline && `Deadline ${deadline}`,
    app.statusDate && `${app.status} since ${app.statusDate}`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <span className="date-cell" title={title}>
      <span className="date-main">{main}</span>
      {sub && <span className={`date-sub${note?.tone ? ` date-sub--${note.tone}` : ""}`}>{sub}</span>}
    </span>
  );
}
