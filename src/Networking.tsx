// The Networking screen: the people in your job search, like a referral at a
// company you applied to or a recruiter you've talked to. They're saved in
// contacts.json, which the tracker skill also reads and writes.
//
// People show as cards. Clicking one opens their profile on the right, with
// all their details, the applications they're linked to and the
// conversations you logged.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpDown,
  Briefcase,
  CalendarClock,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MessageSquarePlus,
  Pencil,
  Phone,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { RELATIONSHIPS, normalizeLinkedIn, normalizeRelationship } from "../core/catalog.js";
import { Combobox } from "./Combobox";
import { emptyPerson, isFollowUpDue, logConversation, nextPersonId } from "./contacts";
import { isValidEmail, shortDate } from "./details";
import type { JobApplication, Person } from "./types";

const ALL = "";
const DUE = "__due";

type SortKey = "name" | "recent" | "followUp";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "recent", label: "Last talked" },
  { id: "followUp", label: "Follow-up date" },
];

type NetworkingProps = {
  people: Person[];
  applications: JobApplication[];
  onSave: (people: Person[]) => void;
  searchTerm: string;
  today: string;
  isAddOpen: boolean;
  onOpenAdd: () => void;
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

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

// "today", "yesterday", "5 days ago", or a short date further back.
function relativeDay(date: string, today: string): string {
  const days = daysBetween(date, today);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days > 1 && days < 14) return `${days} days ago`;
  return shortDate(date);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2);
  return letters.toUpperCase();
}

const AVATAR_TONES = ["applied", "interviewing", "accepted", "saved", "rejected", "accent"];

function avatarTone(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span className={`person-avatar tone-${avatarTone(name)}${large ? " person-avatar--large" : ""}`} aria-hidden>
      {initials(name)}
    </span>
  );
}

// Lucide has no brand icons, so LinkedIn's mark is drawn here.
function LinkedInIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9.75h4v11H3v-11Zm6.5 0h3.8v1.5h.05c.53-1 1.83-1.8 3.4-1.8 3.6 0 4.25 2.2 4.25 5.1v6.2h-4v-5.5c0-1.3-.03-3-1.85-3s-2.1 1.4-2.1 2.9v5.6h-4v-11Z" />
    </svg>
  );
}

function hasLinkedInLink(person: Person): boolean {
  return /^https?:\/\//.test(person.linkedin);
}

// A round button that copies something and shows a check for a moment.
function CopyButton({ text, label, children }: { text: string; label: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className={`reach-button${copied ? " reach-button--done" : ""}`}
      title={copied ? "Copied" : `Copy ${text}`}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {});
      }}
    >
      {copied ? <Check size={15} strokeWidth={2.6} /> : children}
    </button>
  );
}

function LinkedInButton({ person }: { person: Person }) {
  return (
    <button
      type="button"
      className="reach-button reach-button--linkedin"
      title="Open LinkedIn profile"
      aria-label={`Open ${person.name}'s LinkedIn`}
      onClick={(e) => {
        e.stopPropagation();
        window.appStorage.openExternal(person.linkedin);
      }}
    >
      <LinkedInIcon size={15} />
    </button>
  );
}

function ReachButtons({ person }: { person: Person }) {
  if (!person.email && !person.phone && !hasLinkedInLink(person)) return null;
  return (
    <div className="reach-buttons">
      {person.email && (
        <CopyButton text={person.email} label={`Copy ${person.name}'s email`}>
          <Mail size={15} strokeWidth={2.2} />
        </CopyButton>
      )}
      {person.phone && (
        <CopyButton text={person.phone} label={`Copy ${person.name}'s phone number`}>
          <Phone size={15} strokeWidth={2.2} />
        </CopyButton>
      )}
      {hasLinkedInLink(person) && <LinkedInButton person={person} />}
    </div>
  );
}

function FollowUpChip({ person, today }: { person: Person; today: string }) {
  if (!person.nextFollowUp) return null;
  const due = isFollowUpDue(person, today);
  const label =
    person.nextFollowUp === today
      ? "Follow up today"
      : due
        ? `Follow-up due ${shortDate(person.nextFollowUp)}`
        : `Follow up ${shortDate(person.nextFollowUp)}`;
  return (
    <span className={`followup-chip${due ? " followup-chip--due" : ""}`}>
      <CalendarClock size={12} strokeWidth={2.4} aria-hidden />
      {label}
    </span>
  );
}

// Lines like "2026-12-14: Coffee chat" become conversation entries, newest
// first. Anything else stays as plain notes.
function splitNotes(notes: string): { conversations: { date: string; text: string }[]; other: string } {
  const conversations: { date: string; text: string }[] = [];
  const other: string[] = [];
  for (const line of notes.split("\n")) {
    const match = /^(\d{4}-\d{2}-\d{2}): (.+)$/.exec(line.trim());
    if (match) conversations.push({ date: match[1], text: match[2] });
    else if (line.trim()) other.push(line);
  }
  conversations.sort((a, b) => b.date.localeCompare(a.date));
  return { conversations, other: other.join("\n") };
}

export function Networking({
  people,
  applications,
  onSave,
  searchTerm,
  today,
  isAddOpen,
  onOpenAdd,
  onCloseAdd,
}: NetworkingProps) {
  const [filter, setFilter] = useState(ALL);
  const [sort, setSort] = useState<SortKey>("name");
  const [editing, setEditing] = useState<Person | null>(null);
  const [loggingId, setLoggingId] = useState<number | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);

  const dueCount = people.filter((p) => isFollowUpDue(p, today)).length;
  const relationships = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of people) if (p.relationship) counts.set(p.relationship, (counts.get(p.relationship) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [people]);

  // A relationship filter that no longer matches anyone falls back to Everyone.
  const activeFilter = filter === DUE || relationships.some(([r]) => r === filter) ? filter : ALL;

  const visible = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const list = people
      .filter((p) => (activeFilter === DUE ? isFollowUpDue(p, today) : !activeFilter || p.relationship === activeFilter))
      .filter((p) => !query || matches(p, query));
    const byName = (a: Person, b: Person) => a.name.localeCompare(b.name) || a.id - b.id;
    if (sort === "recent") {
      return list.sort((a, b) => b.lastContacted.localeCompare(a.lastContacted) || byName(a, b));
    }
    if (sort === "followUp" || activeFilter === DUE) {
      return list.sort((a, b) => (a.nextFollowUp || "9999").localeCompare(b.nextFollowUp || "9999") || byName(a, b));
    }
    return list.sort(byName);
  }, [people, activeFilter, sort, searchTerm, today]);

  const appsById = useMemo(() => new Map(applications.map((a) => [a.id, a])), [applications]);
  const linkedApps = (person: Person) =>
    person.applicationIds.map((id) => appsById.get(id)).filter((a): a is JobApplication => Boolean(a));
  const formPerson = isAddOpen ? emptyPerson() : editing;
  const profile = people.find((p) => p.id === profileId) ?? null;
  const logging = people.find((p) => p.id === loggingId) ?? null;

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
    setProfileId(null);
  }

  return (
    <section className="networking">
      {people.length > 0 && (
        <div className="networking-toolbar">
          <div className="filter-chips" role="tablist" aria-label="Show some contacts">
            <FilterChip active={activeFilter === ALL} onClick={() => setFilter(ALL)} label="Everyone" count={people.length} />
            <FilterChip
              active={activeFilter === DUE}
              onClick={() => setFilter(DUE)}
              label="Follow-up due"
              count={dueCount}
              due={dueCount > 0}
            />
            {relationships.length > 0 && <span className="filter-divider" aria-hidden />}
            {relationships.map(([r, count]) => (
              <FilterChip key={r} active={activeFilter === r} onClick={() => setFilter(r)} label={r} count={count} />
            ))}
          </div>
          <label className="sort-select" title="Sort contacts">
            <ArrowUpDown size={14} strokeWidth={2.4} aria-hidden />
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort contacts">
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {people.length === 0 ? (
        <div className="networking-empty">
          <span className="networking-empty-icon">
            <Users size={26} strokeWidth={2} />
          </span>
          <h2>No contacts yet</h2>
          <p>Keep the people who can help in one place, like a referral, a recruiter or an alum at a company you like.</p>
          <button className="primary-button" onClick={onOpenAdd}>
            <UserPlus size={16} strokeWidth={2.4} aria-hidden /> Add a contact
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-state">No contacts{searchTerm.trim() ? ` matching "${searchTerm.trim()}"` : " here"}.</div>
      ) : (
        <div className="person-grid">
          {visible.map((person, index) => {
            const linked = linkedApps(person);
            const role = [person.title, person.company].filter(Boolean).join(" at ");
            return (
              <article
                className="person-card"
                key={person.id}
                style={{ animationDelay: `${Math.min(index, 12) * 25}ms` }}
                role="button"
                tabIndex={0}
                aria-label={`Open ${person.name}'s profile`}
                onClick={() => setProfileId(person.id)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    setProfileId(person.id);
                  }
                }}
              >
                <div className="person-card-top">
                  <Avatar name={person.name} />
                  <div className="person-card-id">
                    <h3 title={person.name}>{person.name}</h3>
                    <p title={role || undefined}>{role || <span className="faint">No company yet</span>}</p>
                  </div>
                </div>
                <div className="person-tags">
                  {person.relationship && <span className="relationship-pill">{person.relationship}</span>}
                  <FollowUpChip person={person} today={today} />
                </div>
                <div className="person-card-foot">
                  <span className="person-card-meta" title={person.lastContacted ? `Last talked ${person.lastContacted}` : undefined}>
                    <Clock size={13} strokeWidth={2.3} aria-hidden />
                    {person.lastContacted ? `Talked ${relativeDay(person.lastContacted, today)}` : "No talks yet"}
                    {linked.length > 0 && (
                      <span className="person-card-apps" title={linked.map(applicationLabel).join("\n")}>
                        <Briefcase size={13} strokeWidth={2.3} aria-hidden />
                        {linked.length}
                      </span>
                    )}
                  </span>
                  <ReachButtons person={person} />
                </div>
              </article>
            );
          })}
        </div>
      )}

      {profile && (
        <Profile
          person={profile}
          applications={linkedApps(profile)}
          today={today}
          covered={Boolean(formPerson || logging)}
          onClose={() => setProfileId(null)}
          onEdit={() => setEditing(profile)}
          onLog={() => setLoggingId(profile.id)}
          onDelete={() => deletePerson(profile)}
        />
      )}

      {formPerson && (
        <PersonForm
          key={formPerson.id || "new"}
          initial={formPerson}
          applications={applications}
          relationshipOptions={[...new Set([...RELATIONSHIPS, ...relationships.map(([r]) => r)])]}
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

function FilterChip({
  active,
  onClick,
  label,
  count,
  due = false,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  due?: boolean;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`filter-chip${active ? " active" : ""}${due ? " filter-chip--due" : ""}`}
      onClick={onClick}
    >
      {label}
      <span className="filter-chip-count">{count}</span>
    </button>
  );
}

function DetailRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="detail-row">
      <span className="detail-icon" aria-hidden>
        {icon}
      </span>
      <div className="detail-text">
        <span className="detail-label">{label}</span>
        <span className="detail-value">{children}</span>
      </div>
    </div>
  );
}

type ProfileProps = {
  person: Person;
  applications: JobApplication[];
  today: string;
  // True while a form is open on top, so Escape closes only that form.
  covered: boolean;
  onClose: () => void;
  onEdit: () => void;
  onLog: () => void;
  onDelete: () => void;
};

function Profile({ person, applications, today, covered, onClose, onEdit, onLog, onDelete }: ProfileProps) {
  useEscape(onClose, !covered);
  const role = [person.title, person.company].filter(Boolean).join(" at ");
  const { conversations, other } = splitNotes(person.notes);

  return (
    <div className="profile-backdrop" onMouseDown={onClose}>
      <aside
        className="profile-panel"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-name"
      >
        <div className="profile-head">
          <button className="icon-button icon-button--plain profile-close" onClick={onClose} aria-label="Close" title="Close">
            <X size={18} strokeWidth={2.4} />
          </button>
          <Avatar name={person.name} large />
          <h2 id="profile-name">{person.name}</h2>
          {role && <p className="profile-role">{role}</p>}
          <div className="person-tags profile-tags">
            {person.relationship && <span className="relationship-pill">{person.relationship}</span>}
            <FollowUpChip person={person} today={today} />
          </div>
          <div className="profile-actions">
            <button className="primary-button" onClick={onLog}>
              <MessageSquarePlus size={16} strokeWidth={2.3} aria-hidden /> Log conversation
            </button>
            <button className="secondary-button" onClick={onEdit}>
              <Pencil size={15} strokeWidth={2.3} aria-hidden /> Edit
            </button>
            <button className="secondary-button profile-delete" onClick={onDelete} aria-label={`Remove ${person.name}`} title="Remove">
              <Trash2 size={15} strokeWidth={2.3} />
            </button>
          </div>
        </div>

        <div className="profile-body">
          <section className="profile-section">
            <h3>Contact</h3>
            {!person.email && !person.phone && !person.linkedin && <p className="faint">No contact details yet.</p>}
            {person.email && (
              <DetailRow icon={<Mail size={16} />} label="Email">
                <span className="detail-copy">
                  <span className="detail-copy-text">{person.email}</span>
                  <CopyButton text={person.email} label="Copy email">
                    <Copy size={14} />
                  </CopyButton>
                </span>
              </DetailRow>
            )}
            {person.phone && (
              <DetailRow icon={<Phone size={16} />} label="Phone">
                <span className="detail-copy">
                  <span className="detail-copy-text">{person.phone}</span>
                  <CopyButton text={person.phone} label="Copy phone number">
                    <Copy size={14} />
                  </CopyButton>
                </span>
              </DetailRow>
            )}
            {person.linkedin && (
              <DetailRow icon={<LinkedInIcon size={16} />} label="LinkedIn">
                {hasLinkedInLink(person) ? (
                  <button className="detail-link" onClick={() => window.appStorage.openExternal(person.linkedin)}>
                    {person.linkedin.replace(/^https?:\/\/(www\.)?/, "")}
                    <ExternalLink size={12} aria-hidden />
                  </button>
                ) : (
                  person.linkedin
                )}
              </DetailRow>
            )}
          </section>

          <section className="profile-section">
            <h3>Details</h3>
            <DetailRow icon={<Clock size={16} />} label="Last talked">
              {person.lastContacted
                ? `${shortDate(person.lastContacted)} (${relativeDay(person.lastContacted, today)})`
                : "Not yet"}
            </DetailRow>
            <DetailRow icon={<CalendarClock size={16} />} label="Follow up by">
              {person.nextFollowUp ? shortDate(person.nextFollowUp) : "No date set"}
            </DetailRow>
            {person.howMet && (
              <DetailRow icon={<Users size={16} />} label="How you met">
                {person.howMet}
              </DetailRow>
            )}
          </section>

          {applications.length > 0 && (
            <section className="profile-section">
              <h3>Applications</h3>
              <ul className="profile-apps">
                {applications.map((app) => (
                  <li key={app.id}>
                    <span className="profile-app-name">
                      <strong>{app.companyName}</strong>
                      {app.jobTitle && <span>{app.jobTitle}</span>}
                    </span>
                    <span className={`status-pill ${app.status.toLowerCase()}`}>{app.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="profile-section">
            <h3>Conversations</h3>
            {conversations.length === 0 ? (
              <p className="faint">Nothing logged yet.</p>
            ) : (
              <ol className="timeline">
                {conversations.map((entry, i) => (
                  <li key={`${entry.date}-${i}`}>
                    <span className="timeline-date">{shortDate(entry.date)}</span>
                    <span className="timeline-text">{entry.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {other && (
            <section className="profile-section">
              <h3>Notes</h3>
              <p className="profile-notes">{other}</p>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}

type PersonFormProps = {
  initial: Person;
  applications: JobApplication[];
  relationshipOptions: string[];
  onCancel: () => void;
  onSave: (person: Person) => void;
};

function useEscape(onCancel: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel, enabled]);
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
