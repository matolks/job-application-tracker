// The Networking screen: the people in your job search, like a referral at a
// company you applied to or a recruiter you've talked to. They're saved in
// contacts.json, which the tracker skill also reads and writes.

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Mail, MessageSquarePlus, Pencil, StickyNote, Trash2, X } from "lucide-react";
import { RELATIONSHIPS, normalizeLinkedIn, normalizeRelationship } from "../core/catalog.js";
import { Combobox } from "./Combobox";
import { emptyPerson, isFollowUpDue, logConversation, nextPersonId } from "./contacts";
import { isValidEmail, shortDate } from "./details";
import type { JobApplication, Person } from "./types";

const ALL = "";
const DUE = "__due";

type NetworkingProps = {
  people: Person[];
  applications: JobApplication[];
  onSave: (people: Person[]) => void;
  searchTerm: string;
  today: string;
  isAddOpen: boolean;
  onCloseAdd: () => void;
};

function applicationLabel(app: JobApplication): string {
  return app.jobTitle ? `${app.companyName}, ${app.jobTitle}` : app.companyName;
}

function customRelationshipLabel(text: string): string {
  return `Use "${normalizeRelationship(text)}"`;
}

function matches(person: Person, query: string): boolean {
  return [person.name, person.company, person.title, person.relationship, person.email, person.howMet, person.notes].some(
    (field) => field.toLowerCase().includes(query),
  );
}

export function Networking({
  people,
  applications,
  onSave,
  searchTerm,
  today,
  isAddOpen,
  onCloseAdd,
}: NetworkingProps) {
  const [filter, setFilter] = useState(ALL);
  const [editing, setEditing] = useState<Person | null>(null);
  const [loggingId, setLoggingId] = useState<number | null>(null);

  const dueCount = people.filter((p) => isFollowUpDue(p, today)).length;
  const relationshipsInUse = useMemo(
    () => [...new Set(people.map((p) => p.relationship).filter(Boolean))].sort(),
    [people],
  );

  const visible = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return people
      .filter((p) => (filter === DUE ? isFollowUpDue(p, today) : !filter || p.relationship === filter))
      .filter((p) => !query || matches(p, query))
      .sort((a, b) =>
        filter === DUE
          ? a.nextFollowUp.localeCompare(b.nextFollowUp)
          : a.name.localeCompare(b.name) || a.id - b.id,
      );
  }, [people, filter, searchTerm, today]);

  const appsById = useMemo(() => new Map(applications.map((a) => [a.id, a])), [applications]);
  const formPerson = isAddOpen ? emptyPerson() : editing;

  function savePerson(person: Person) {
    if (person.id) {
      onSave(people.map((p) => (p.id === person.id ? person : p)));
    } else {
      onSave([...people, { ...person, id: nextPersonId(people) }]);
    }
    setEditing(null);
    onCloseAdd();
  }

  function deletePerson(person: Person) {
    if (!window.confirm(`Remove ${person.name} from your contacts?`)) return;
    onSave(people.filter((p) => p.id !== person.id));
  }

  const logging = people.find((p) => p.id === loggingId) ?? null;

  return (
    <section>
      <div className="table-toolbar">
        <label className="location-filter">
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Show some contacts">
            <option value={ALL}>Everyone ({people.length})</option>
            <option value={DUE}>Follow-up due ({dueCount})</option>
            {relationshipsInUse.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-header contacts-grid">
        <span>Name</span>
        <span>Company</span>
        <span>Relationship</span>
        <span>Reach</span>
        <span>Last talked</span>
        <span>Follow up</span>
        <span>Actions</span>
      </div>
      <div className="table-body">
        {visible.length === 0 ? (
          <div className="empty-state">
            {people.length === 0
              ? "No contacts yet. Add the people who can help, like a referral or a recruiter."
              : `No contacts${searchTerm ? ` matching "${searchTerm}"` : " here"}.`}
          </div>
        ) : (
          <div className="location-group-panel contacts-panel">
            {visible.map((person) => {
              const linked = person.applicationIds.map((id) => appsById.get(id)).filter(Boolean) as JobApplication[];
              return (
                <article className="application-row contacts-grid" key={person.id}>
                  <span className="person-cell" title={person.name}>
                    <span className="company-name">{person.name}</span>
                    {person.title && <span className="row-subtext">{person.title}</span>}
                  </span>
                  <span className="person-cell" title={linked.map(applicationLabel).join("\n") || undefined}>
                    {person.company || <span className="muted">—</span>}
                    {linked.length > 0 && (
                      <span className="row-subtext">
                        {linked.length === 1 ? linked[0].status : `${linked.length} applications`}
                      </span>
                    )}
                  </span>
                  <span className="source-text">{person.relationship || <span className="muted">—</span>}</span>
                  <span className="reach-cell">
                    {person.email && (
                      <button
                        className="job-link"
                        title={`Copy ${person.email}`}
                        aria-label={`Copy ${person.name}'s email`}
                        onClick={() => navigator.clipboard?.writeText(person.email)}
                      >
                        <Mail size={12} aria-hidden /> Email
                      </button>
                    )}
                    {person.linkedin && /^https?:\/\//.test(person.linkedin) && (
                      <button
                        className="job-link"
                        title={person.linkedin}
                        aria-label={`Open ${person.name}'s LinkedIn`}
                        onClick={() => window.appStorage.openExternal(person.linkedin)}
                      >
                        LinkedIn <ExternalLink size={11} aria-hidden />
                      </button>
                    )}
                    {!person.email && !person.linkedin && (
                      <span className="muted" title={person.phone || undefined}>
                        {person.phone || "—"}
                      </span>
                    )}
                  </span>
                  <span className="date-text">
                    {person.lastContacted ? shortDate(person.lastContacted) : <span className="muted">—</span>}
                    {person.notes && (
                      <span className="note-indicator" title={person.notes} aria-label="Has notes">
                        <StickyNote size={13} strokeWidth={2.2} />
                      </span>
                    )}
                  </span>
                  <span>
                    {!person.nextFollowUp ? (
                      <span className="muted">—</span>
                    ) : isFollowUpDue(person, today) ? (
                      <span className="owed-chip" title={`Follow up by ${person.nextFollowUp}`}>
                        {person.nextFollowUp === today ? "Today" : `Due ${shortDate(person.nextFollowUp)}`}
                      </span>
                    ) : (
                      <span className="date-text">{shortDate(person.nextFollowUp)}</span>
                    )}
                  </span>
                  <div className="row-actions">
                    <button onClick={() => setLoggingId(person.id)} title="Log a conversation">
                      <MessageSquarePlus size={13} /> Log
                    </button>
                    <button className="icon-action" onClick={() => setEditing(person)} aria-label={`Edit ${person.name}`}>
                      <Pencil size={13} />
                    </button>
                    <button
                      className="icon-action"
                      onClick={() => deletePerson(person)}
                      aria-label={`Remove ${person.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {formPerson && (
        <PersonForm
          key={formPerson.id || "new"}
          initial={formPerson}
          applications={applications}
          relationshipOptions={[...new Set([...RELATIONSHIPS, ...relationshipsInUse])]}
          onCancel={() => {
            setEditing(null);
            onCloseAdd();
          }}
          onSave={savePerson}
        />
      )}

      {logging && (
        <LogForm
          person={logging}
          today={today}
          onCancel={() => setLoggingId(null)}
          onSave={(entry) => {
            onSave(people.map((p) => (p.id === logging.id ? logConversation(p, entry) : p)));
            setLoggingId(null);
          }}
        />
      )}
    </section>
  );
}

type PersonFormProps = {
  initial: Person;
  applications: JobApplication[];
  relationshipOptions: string[];
  onCancel: () => void;
  onSave: (person: Person) => void;
};

function useEscape(onCancel: () => void) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);
}

function PersonForm({ initial, applications, relationshipOptions, onCancel, onSave }: PersonFormProps) {
  useEscape(onCancel);
  const [person, setPerson] = useState<Person>(initial);
  const set = (changes: Partial<Person>) => setPerson((p) => ({ ...p, ...changes }));
  const isNew = !initial.id;
  const linked = person.applicationIds
    .map((id) => applications.find((a) => a.id === id))
    .filter(Boolean) as JobApplication[];
  const linkable = applications
    .filter((a) => !person.applicationIds.includes(a.id))
    .sort((a, b) => a.companyName.localeCompare(b.companyName));

  function linkApplication(rawId: string) {
    const app = applications.find((a) => a.id === Number(rawId));
    if (!app) return;
    set({
      applicationIds: [...person.applicationIds, app.id],
      company: person.company || app.companyName,
    });
  }

  function handleSave() {
    onSave({
      ...person,
      name: person.name.trim(),
      company: person.company.trim(),
      title: person.title.trim(),
      relationship: normalizeRelationship(person.relationship),
      email: person.email.trim(),
      phone: person.phone.trim(),
      linkedin: normalizeLinkedIn(person.linkedin),
      howMet: person.howMet.trim(),
      notes: person.notes.trim(),
    });
  }

  return (
    <div className="modal-backdrop" onMouseDown={onCancel} aria-modal="true" role="dialog" aria-labelledby="person-modal-title">
      <section className="modal modal--wide" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="person-modal-title">{isNew ? "Add contact" : "Edit contact"}</h2>
        <label>
          Name
          <input type="text" value={person.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
        </label>
        <div className="form-pair">
          <label>
            Company
            <input type="text" value={person.company} onChange={(e) => set({ company: e.target.value })} />
          </label>
          <label>
            Title
            <input
              type="text"
              value={person.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="e.g. Senior Engineer"
            />
          </label>
        </div>
        <label>
          Relationship
          <Combobox
            value={person.relationship}
            onChange={(relationship) => set({ relationship })}
            options={relationshipOptions}
            placeholder="How you know them, e.g. Referral or Alum"
            customLabel={customRelationshipLabel}
            onCommit={(text) => set({ relationship: normalizeRelationship(text) })}
          />
        </label>
        <fieldset className="field-group">
          <legend>Contact details</legend>
          <div className="contact-grid">
            <input
              type="text"
              value={person.email}
              onChange={(e) => set({ email: e.target.value })}
              placeholder="Email"
              aria-label="Email"
            />
            <input
              type="text"
              value={person.phone}
              onChange={(e) => set({ phone: e.target.value })}
              placeholder="Phone"
              aria-label="Phone"
            />
            <input
              type="text"
              className="contact-email"
              value={person.linkedin}
              onChange={(e) => set({ linkedin: e.target.value })}
              placeholder="LinkedIn profile link or handle"
              aria-label="LinkedIn"
            />
          </div>
          {!isValidEmail(person.email) && (
            <span className="field-hint field-hint--warning">Enter an email like name@company.com.</span>
          )}
        </fieldset>
        <label>
          How you met
          <input
            type="text"
            value={person.howMet}
            onChange={(e) => set({ howMet: e.target.value })}
            placeholder="e.g. Career fair, through a friend"
          />
        </label>
        <div className="form-pair">
          <label>
            Last talked
            <input type="date" value={person.lastContacted} onChange={(e) => set({ lastContacted: e.target.value })} />
          </label>
          <label>
            Follow up by
            <input type="date" value={person.nextFollowUp} onChange={(e) => set({ nextFollowUp: e.target.value })} />
          </label>
        </div>
        <fieldset className="field-group">
          <legend>Applications</legend>
          {linked.length > 0 && (
            <div className="chip-box chip-box--static">
              {linked.map((app) => (
                <span key={app.id} className="chip">
                  {applicationLabel(app)}
                  <button
                    type="button"
                    onClick={() => set({ applicationIds: person.applicationIds.filter((id) => id !== app.id) })}
                    aria-label={`Unlink ${applicationLabel(app)}`}
                    title="Unlink"
                  >
                    <X size={12} strokeWidth={2.8} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <select value="" onChange={(e) => linkApplication(e.target.value)} aria-label="Link an application">
            <option value="">{linkable.length ? "Link an application…" : "No applications to link"}</option>
            {linkable.map((app) => (
              <option key={app.id} value={app.id}>
                {applicationLabel(app)} ({app.status})
              </option>
            ))}
          </select>
        </fieldset>
        <label>
          Notes
          <textarea value={person.notes} onChange={(e) => set({ notes: e.target.value })} rows={4} />
        </label>
        <div className="modal-actions">
          <button className="secondary-button" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="primary-button"
            onClick={handleSave}
            disabled={!person.name.trim() || !isValidEmail(person.email)}
          >
            {isNew ? "Add contact" : "Save changes"}
          </button>
        </div>
      </section>
    </div>
  );
}

type LogFormProps = {
  person: Person;
  today: string;
  onCancel: () => void;
  onSave: (entry: { date: string; note: string; nextFollowUp: string }) => void;
};

function LogForm({ person, today, onCancel, onSave }: LogFormProps) {
  useEscape(onCancel);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [nextFollowUp, setNextFollowUp] = useState("");

  return (
    <div className="modal-backdrop" onMouseDown={onCancel} aria-modal="true" role="dialog" aria-labelledby="log-modal-title">
      <section className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="log-modal-title">Log a conversation with {person.name}</h2>
        <label>
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          What you talked about
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} autoFocus />
        </label>
        <label>
          Next follow-up
          <input type="date" value={nextFollowUp} onChange={(e) => setNextFollowUp(e.target.value)} />
          <span className="field-hint">Optional. A follow-up date that has passed is cleared.</span>
        </label>
        <div className="modal-actions">
          <button className="secondary-button" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="primary-button"
            disabled={!note.trim() || !date}
            onClick={() => onSave({ date, note, nextFollowUp })}
          >
            Save
          </button>
        </div>
      </section>
    </div>
  );
}
