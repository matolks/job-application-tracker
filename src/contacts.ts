// Loads and saves the networking contacts for the desktop app. The data
// lives in contacts.json next to the applications; the tracker skill reads
// and writes the same file.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ContactsState, Person } from "./types";

export function emptyPerson(): Person {
  return {
    id: 0,
    name: "",
    company: "",
    title: "",
    relationship: "",
    email: "",
    phone: "",
    linkedin: "",
    howMet: "",
    lastContacted: "",
    nextFollowUp: "",
    applicationIds: [],
    notes: "",
  };
}

export function nextPersonId(people: Person[]): number {
  return people.reduce((max, p) => Math.max(max, p.id), 0) + 1;
}

export function isFollowUpDue(person: Person, today: string): boolean {
  return Boolean(person.nextFollowUp) && person.nextFollowUp <= today;
}

// A conversation: the last-contacted date moves forward and a dated line
// goes on the notes. A follow-up that has now passed is cleared, unless a
// new one is given. Same rules as the skill's `contact log`.
export function logConversation(
  person: Person,
  { date, note, nextFollowUp }: { date: string; note: string; nextFollowUp: string },
): Person {
  const line = `${date}: ${note.trim()}`;
  const next: Person = {
    ...person,
    notes: person.notes ? `${person.notes}\n${line}` : line,
  };
  if (!person.lastContacted || date > person.lastContacted) next.lastContacted = date;
  if (nextFollowUp) next.nextFollowUp = nextFollowUp;
  else if (person.nextFollowUp && person.nextFollowUp <= date) next.nextFollowUp = "";
  return next;
}

export function useContacts(showMessage: (message: string) => void) {
  const [people, setPeople] = useState<Person[]>([]);
  const revisionRef = useRef(0);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  // Bumped when data comes in from outside, so saves queued before it are
  // dropped instead of overwriting it.
  const epochRef = useRef(0);

  const apply = useCallback((state: ContactsState) => {
    epochRef.current += 1;
    revisionRef.current = state.revision ?? 0;
    setPeople(state.contacts);
  }, []);

  useEffect(() => {
    let ignore = false;
    window.appStorage.contacts
      .load()
      .then(({ state, warning }) => {
        if (ignore) return;
        apply(state);
        if (warning) showMessage(warning);
      })
      .catch((error) => {
        console.error(error);
        if (!ignore) showMessage("Could not load your contacts.");
      });
    return () => {
      ignore = true;
    };
  }, [apply, showMessage]);

  useEffect(() => {
    return window.appStorage.contacts.onExternalChange((state) => {
      if ((state.revision ?? 0) <= revisionRef.current) return;
      apply(state);
      showMessage("Contacts updated outside the app");
    });
  }, [apply, showMessage]);

  // Saves one after another, so each save knows the revision before it.
  const save = useCallback(
    (next: Person[]) => {
      setPeople(next);
      const epoch = epochRef.current;
      queueRef.current = queueRef.current.then(async () => {
        if (epoch !== epochRef.current) return;
        try {
          const result = await window.appStorage.contacts.save({
            revision: revisionRef.current,
            contacts: next,
          });
          if (result.ok) {
            // Keep our own list on screen; only the revision moves on.
            revisionRef.current = result.state.revision;
          } else {
            apply(result.state);
            showMessage("Contacts were changed outside the app. Those changes were loaded; redo your last edit.");
          }
        } catch (error) {
          console.error(error);
          showMessage("Could not save your contacts.");
        }
      });
    },
    [apply, showMessage],
  );

  return { people, save };
}
