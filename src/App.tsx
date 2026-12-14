import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Info,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  StickyNote,
  ThumbsDown,
  Trash2,
  Undo2,
  Upload,
  Users,
  X,
} from "lucide-react";
import "./App.css";

import {
  JOB_TITLES,
  LOCATIONS,
  SOURCES,
  isKnownLocation,
  normalizeLocation,
  NOT_INTERESTED,
  restoredStatus,
  withDateChanges,
} from "../core/catalog.js";
import { Combobox } from "./Combobox";
import { CompanyLogo } from "./CompanyLogo";
import { DetailsFields } from "./DetailsFields";
import { DATE_SORTS, sortByDate, type DateSort } from "./dates";
import { JobDateCell } from "./JobDateCell";
import { Networking } from "./Networking";
import { isFollowUpDue, useContacts } from "./contacts";
import { SearchRulesPanel } from "./SearchSettings";
import {
  cleanDetails,
  detailsFrom,
  emptyDetails,
  isValidEmail,
  nextInterview,
  shortDate,
  statusAfterInterviews,
  thankYousOwed,
  type Details,
} from "./details";
import { clearLogoRequests, companyFromLink, logoDomain, toDomain } from "./logo";
import type { ApplicationStatus, JobApplication, PersistedAppState } from "./types";

const STATUSES: ApplicationStatus[] = [
  "Saved",
  "Applied",
  "Interviewing",
  "Accepted",
  "Rejected",
  "Ghosted",
];
const EMPTY_APP_STATE: PersistedAppState = { version: 2, applications: [] };
const NO_LOCATION = "No location";
const ALL_LOCATIONS = "";

type SettingsTab = "general" | "search";
const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "search", label: "Job search" },
];

// The standard spelling, so "nyc" and "New York, NY" land in one group.
function locationKey(app: JobApplication): string {
  return normalizeLocation(app.location ?? "").location || NO_LOCATION;
}

function compareLocations(a: string, b: string): number {
  const rank = (value: string) => (value === "Remote" ? 0 : value === NO_LOCATION ? 2 : 1);
  return rank(a) - rank(b) || a.localeCompare(b);
}

function customLocationLabel(text: string): string {
  const { location, custom } = normalizeLocation(text);
  return custom ? `Use "${location}" (not in the list)` : `Use ${location}`;
}

function LocationHint({ value }: { value: string }) {
  // Only once the field has been tidied up, not while typing.
  if (!value.trim() || isKnownLocation(value) || normalizeLocation(value).location !== value) {
    return null;
  }
  return (
    <span className="field-hint">
      <span className="custom-tag">Custom</span>
      Not in the list of places, so check the spelling.
    </span>
  );
}

function WebsiteHint({ website, link, companyName }: { website: string; link: string; companyName: string }) {
  if (website.trim()) {
    return toDomain(website) ? null : (
      <span className="field-hint field-hint--warning">Enter a website like stripe.com.</span>
    );
  }
  const fromLink = logoDomain({ link, companyName });
  return fromLink ? <span className="field-hint">Using {fromLink} from the job link.</span> : null;
}

// Today's date where the user is, not in UTC. Otherwise anything added in the
// evening in the Americas gets tomorrow's date.
function todayIsoDate(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Same rule as the skill: never reuse an id, even if the skill just made one.
function nextApplicationId(applications: JobApplication[]): number {
  const maxId = applications.reduce((max, app) => Math.max(max, app.id), 0);
  return Math.max(Date.now(), maxId + 1);
}

function normalizeLink(rawLink: string): string {
  const trimmed = rawLink.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
}

function pillClass(status: ApplicationStatus): string {
  return status.toLowerCase().replace(/\s+/g, "-");
}

function BoolChip({ value }: { value: boolean }) {
  return (
    <span className={`bool-chip ${value ? "bool-yes" : "bool-no"}`}>
      {value ? "✓ Yes" : "No"}
    </span>
  );
}

// Under the status: a thank-you still owed, or the next interview.
function InterviewNote({ app, today }: { app: JobApplication; today: string }) {
  const owed = thankYousOwed(app, today);
  if (owed.length > 0) {
    const who = owed[0].interviewer ? ` to ${owed[0].interviewer.split(",")[0]}` : "";
    return (
      <span className="owed-chip" title={`Interview on ${owed[0].date}. No thank-you recorded${who}.`}>
        Thank-you owed
      </span>
    );
  }
  const next = nextInterview(app, today);
  if (next) {
    return (
      <span className="row-subtext" title={next.interviewer || undefined}>
        {next.date === today ? "Interview today" : `Interview ${shortDate(next.date)}`}
      </span>
    );
  }
  return null;
}

function App() {
  const [activeStatus, setActiveStatus] = useState<ApplicationStatus>("Saved");
  // The tab to go back to when leaving Not interested.
  const [returnStatus, setReturnStatus] = useState<ApplicationStatus>("Saved");
  const showingNotInterested = activeStatus === NOT_INTERESTED;
  const [searchTerm, setSearchTerm] = useState("");
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [storageMessage, setStorageMessage] = useState("");
  // Problems stay until dismissed; plain updates fade on their own.
  const isWarning = /could not|moved to|redo/i.test(storageMessage);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [view, setView] = useState<"applications" | "networking">("applications");
  const [isAddContactOpen, setIsAddContactOpen] = useState(false);
  const { people, save: saveContacts } = useContacts(setStorageMessage);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  // Unsaved edits in the Job search tab, so closing Settings can ask first.
  const searchDirtyRef = useRef(false);
  const [newLink, setNewLink] = useState("");
  const [newCompanyName, setNewCompanyName] = useState("");
  const [newJobTitle, setNewJobTitle] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newWebsite, setNewWebsite] = useState("");
  const [newCoverLetter, setNewCoverLetter] = useState(false);
  const [newReference, setNewReference] = useState(false);
  const [newStatus, setNewStatus] = useState<ApplicationStatus>("Saved");
  const [newPosted, setNewPosted] = useState("");
  const [newDeadline, setNewDeadline] = useState("");
  const [newDetails, setNewDetails] = useState<Details>(emptyDetails);
  const [editDetails, setEditDetails] = useState<Details>(emptyDetails);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLink, setEditLink] = useState("");
  const [editCompanyName, setEditCompanyName] = useState("");
  const [editJobTitle, setEditJobTitle] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editWebsite, setEditWebsite] = useState("");
  const [editCoverLetter, setEditCoverLetter] = useState(false);
  const [editReference, setEditReference] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editPosted, setEditPosted] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [editReason, setEditReason] = useState("");
  const [dateSort, setDateSort] = useState<DateSort>("added");
  const [locationFilter, setLocationFilter] = useState(ALL_LOCATIONS);
  const [showLogos, setShowLogos] = useState(true);
  const [openActionId, setOpenActionId] = useState<number | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  // Which version of the data file this screen is showing.
  const revisionRef = useRef(0);
  // Goes up each time we load fresh data from disk. Any save that was queued
  // before that is out of date, so it gets skipped.
  const epochRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const applyStoredState = useCallback((state: PersistedAppState, message?: string) => {
    epochRef.current += 1;
    revisionRef.current = state.revision ?? 0;
    setApplications(state.applications);
    if (message) setStorageMessage(message);
  }, []);

  useEffect(() => {
    let ignore = false;
    async function loadApplications() {
      try {
        const { state, warning } = await window.appStorage.load();
        if (!ignore) applyStoredState(state, warning);
      } catch (error) {
        console.error(error);
        if (!ignore) setStorageMessage("Could not load saved applications.");
      } finally {
        if (!ignore) setIsLoaded(true);
      }
    }
    loadApplications();
    return () => { ignore = true; };
  }, [applyStoredState]);

  useEffect(() => {
    window.appStorage
      .getSettings()
      .then((settings) => setShowLogos(settings.showLogos))
      .catch((error) => console.error(error));
  }, []);

  useEffect(() => {
    if (!storageMessage || isWarning) return;
    const timer = setTimeout(() => setStorageMessage(""), 8000);
    return () => clearTimeout(timer);
  }, [storageMessage, isWarning]);

  useEffect(() => {
    return window.appStorage.onExternalChange((state) => {
      if ((state.revision ?? 0) <= revisionRef.current) return;
      applyStoredState(state, "Updated outside the app");
    });
  }, [applyStoredState]);

  useEffect(() => {
    if (!isLoaded) return;
    const epoch = epochRef.current;
    const snapshot = applications;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      if (epoch !== epochRef.current) return;
      try {
        const result = await window.appStorage.save({
          ...EMPTY_APP_STATE,
          revision: revisionRef.current,
          applications: snapshot,
        });
        if (result.ok) {
          revisionRef.current = Math.max(revisionRef.current, result.revision);
        } else {
          applyStoredState(
            result.state,
            "Applications were changed outside the app. Those changes were loaded; redo your last edit.",
          );
        }
      } catch (error) {
        console.error(error);
        setStorageMessage("Could not save applications.");
      }
    });
  }, [applications, isLoaded, applyStoredState]);

  useEffect(() => {
    if (openActionId === null) return;
    function handleClick() {
      setOpenActionId(null);
      setMenuPos(null);
    }
    window.addEventListener("mousedown", handleClick);
    return () => window.removeEventListener("mousedown", handleClick);
  }, [openActionId]);

  const closeSettings = useCallback(() => {
    if (searchDirtyRef.current && !window.confirm("Close Settings without saving your search changes?")) return;
    searchDirtyRef.current = false;
    setIsSettingsOpen(false);
  }, []);

  const handleSearchDirty = useCallback((dirty: boolean) => {
    searchDirtyRef.current = dirty;
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsAddOpen(false);
      setIsAddContactOpen(false);
      closeSettings();
      setEditingId(null);
      setOpenActionId(null);
      setMenuPos(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeSettings]);

  const countByStatus = useMemo(() => {
    const counts: Record<ApplicationStatus, number> = {
      Saved: 0,
      Applied: 0,
      Interviewing: 0,
      Accepted: 0,
      Rejected: 0,
      Ghosted: 0,
      [NOT_INTERESTED]: 0,
    };
    for (const app of applications) counts[app.status]++;
    return counts;
  }, [applications]);

  // Places used in the applications with this status, for the filter.
  const locationsInTab = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of applications) {
      if (app.status !== activeStatus) continue;
      const key = locationKey(app);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => compareLocations(a, b));
  }, [applications, activeStatus]);

  const activeLocationFilter = locationsInTab.some(([location]) => location === locationFilter)
    ? locationFilter
    : ALL_LOCATIONS;

  const visibleApplications = useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    const matching = applications.filter(
      (app) =>
        app.status === activeStatus &&
        (activeLocationFilter === ALL_LOCATIONS || locationKey(app) === activeLocationFilter) &&
        [
          app.companyName,
          app.jobTitle ?? "",
          locationKey(app),
          app.source ?? "",
          app.contact?.name ?? "",
          app.notes ?? "",
        ].some((field) => field.toLowerCase().includes(query)),
    );
    return sortByDate(matching, dateSort, todayIsoDate());
  }, [applications, activeStatus, activeLocationFilter, searchTerm, dateSort]);

  const groupedApplications = useMemo(() => {
    const groups = new Map<string, JobApplication[]>();
    for (const app of visibleApplications) {
      const key = locationKey(app);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(app);
    }
    return [...groups.entries()].sort(([a], [b]) => compareLocations(a, b));
  }, [visibleApplications]);

  // Titles already used come first, most used first, then common ones.
  const titleOptions = useMemo(() => {
    const counts = new Map<string, { title: string; count: number }>();
    for (const app of applications) {
      const title = app.jobTitle?.trim();
      if (!title) continue;
      const entry = counts.get(title.toLowerCase()) ?? { title, count: 0 };
      entry.count += 1;
      counts.set(title.toLowerCase(), entry);
    }
    const used = [...counts.values()].sort((a, b) => b.count - a.count).map((e) => e.title);
    const seen = new Set(used.map((t) => t.toLowerCase()));
    return [...used, ...JOB_TITLES.filter((t) => !seen.has(t.toLowerCase()))];
  }, [applications]);

  // Known places, plus any custom ones already in use.
  const locationOptions = useMemo(() => {
    const custom = new Set<string>();
    for (const app of applications) {
      const { location, custom: isCustom } = normalizeLocation(app.location ?? "");
      if (location && isCustom) custom.add(location);
    }
    return [...LOCATIONS, ...[...custom].sort()];
  }, [applications]);

  // The usual sources first, then any others already typed in.
  const sourceOptions = useMemo(() => {
    const known = new Set(SOURCES.map((s) => s.toLowerCase()));
    const custom = new Set<string>();
    for (const app of applications) {
      const source = app.source?.trim();
      if (source && !known.has(source.toLowerCase())) custom.add(source);
    }
    return [...SOURCES, ...[...custom].sort()];
  }, [applications]);

  // Worked out once per render; the app is rarely open across midnight.
  const today = todayIsoDate();
  const followUpsDue = people.filter((p) => isFollowUpDue(p, today)).length;
  const peopleByApplication = useMemo(() => {
    const map = new Map<number, typeof people>();
    for (const person of people) {
      for (const id of person.applicationIds) map.set(id, [...(map.get(id) ?? []), person]);
    }
    return map;
  }, [people]);

  const openActionApp = applications.find((a) => a.id === openActionId) ?? null;
  const editingApp = applications.find((a) => a.id === editingId) ?? null;

  function updateStatus(id: number, status: ApplicationStatus) {
    setApplications((prev) =>
      prev.map((app) => (app.id === id ? withDateChanges(app, { ...app, status }, todayIsoDate()) : app)),
    );
  }

  // Not interested keeps the job (so the job search skips it) but out of the way.
  function setNotInterested(app: JobApplication) {
    updateStatus(app.id, NOT_INTERESTED);
    setStorageMessage(`${app.companyName} is in Not interested. Open it there to add a reason or bring it back.`);
  }

  function bringBack(app: JobApplication) {
    updateStatus(app.id, restoredStatus(app) as ApplicationStatus);
  }

  function toggleNotInterested() {
    if (showingNotInterested) {
      setActiveStatus(returnStatus);
    } else {
      setReturnStatus(activeStatus);
      setActiveStatus(NOT_INTERESTED);
    }
  }

  function deleteApplication(app: JobApplication) {
    const label = app.jobTitle ? `${app.companyName} (${app.jobTitle})` : app.companyName;
    if (!window.confirm(`Delete ${label}? You can get it back by restoring the latest backup in Settings.`)) {
      return;
    }
    setApplications((prev) => prev.filter((item) => item.id !== app.id));
    // Contacts linked to it stay, just without the link.
    if (people.some((p) => p.applicationIds.includes(app.id))) {
      saveContacts(
        people.map((p) => ({ ...p, applicationIds: p.applicationIds.filter((id) => id !== app.id) })),
      );
    }
  }

  function handleLinkChange(value: string) {
    setNewLink(value);
    const inferred = companyFromLink(value);
    if (inferred) setNewCompanyName(inferred);
  }

  function handleAddApplication() {
    if (!newCompanyName.trim()) return;
    const application: JobApplication = {
      id: nextApplicationId(applications),
      dateApplied: todayIsoDate(),
      dateAdded: todayIsoDate(),
      datePosted: newPosted,
      deadline: newDeadline,
      statusDate: todayIsoDate(),
      companyName: newCompanyName.trim(),
      jobTitle: newJobTitle.trim(),
      location: normalizeLocation(newLocation).location,
      link: normalizeLink(newLink),
      website: toDomain(newWebsite),
      coverLetter: newCoverLetter,
      reference: newReference,
      status: newStatus,
      ...cleanDetails(newDetails),
    };
    setApplications((prev) => [application, ...prev]);
    setNewLink("");
    setNewCompanyName("");
    setNewJobTitle("");
    setNewLocation("");
    setNewWebsite("");
    setNewCoverLetter(false);
    setNewReference(false);
    setNewStatus("Saved");
    setNewPosted("");
    setNewDeadline("");
    setNewDetails(emptyDetails());
    setIsAddOpen(false);
    setActiveStatus(newStatus);
  }

  function openEdit(id: number) {
    const app = applications.find((a) => a.id === id);
    if (!app) return;
    setEditingId(id);
    setEditLink(app.link);
    setEditCompanyName(app.companyName);
    setEditJobTitle(app.jobTitle ?? "");
    setEditLocation(app.location ? normalizeLocation(app.location).location : "");
    setEditWebsite(app.website ?? "");
    setEditCoverLetter(app.coverLetter);
    setEditReference(app.reference);
    setEditDate(app.dateApplied);
    setEditPosted(app.datePosted ?? "");
    setEditDeadline(app.deadline ?? "");
    setEditReason(app.notInterestedReason ?? "");
    setEditDetails(detailsFrom(app));
  }

  function handleSaveEdit() {
    if (!editingId || !editCompanyName.trim() || !editDate || !isValidEmail(editDetails.contact.email)) {
      return;
    }
    const details = cleanDetails(editDetails);
    const current = applications.find((a) => a.id === editingId);
    const status = current ? statusAfterInterviews(current.status, details.interviews) : null;
    // A first interview moves it to Interviewing, so follow it there.
    if (current && status && status !== current.status) setActiveStatus(status);
    setApplications((prev) =>
      prev.map((app) =>
        app.id === editingId
          ? withDateChanges(app, {
              ...app,
              ...details,
              status: statusAfterInterviews(app.status, details.interviews),
              link: normalizeLink(editLink),
              companyName: editCompanyName.trim(),
              jobTitle: editJobTitle.trim(),
              location: normalizeLocation(editLocation).location,
              website: toDomain(editWebsite),
              coverLetter: editCoverLetter,
              reference: editReference,
              dateApplied: editDate,
              datePosted: editPosted,
              deadline: editDeadline,
              ...(app.status === NOT_INTERESTED ? { notInterestedReason: editReason.trim() } : {}),
            }, todayIsoDate())
          : app,
      ),
    );
    setEditingId(null);
  }

  async function handleToggleLogos(value: boolean) {
    setShowLogos(value);
    try {
      const saved = await window.appStorage.setSettings({ showLogos: value });
      setShowLogos(saved.showLogos);
      clearLogoRequests();
    } catch (error) {
      console.error(error);
      setStorageMessage("Could not save the setting.");
    }
  }

  async function handleExportBackup() {
    const result = await window.appStorage.exportBackup();
    if (!result.canceled) setStorageMessage("Backup exported.");
  }

  async function handleImportBackup() {
    const restoredState = await window.appStorage.importBackup();
    if (!restoredState) return;
    applyStoredState(restoredState, "Backup imported.");
  }

  async function handleRestoreLatestBackup() {
    const restoredState = await window.appStorage.restoreLatestBackup();
    if (!restoredState) {
      setStorageMessage("No automatic backup found.");
      return;
    }
    applyStoredState(restoredState, "Latest automatic backup restored.");
  }

  async function handleOpenBackupFolder() {
    const result = await window.appStorage.openBackupFolder();
    setStorageMessage(
      result.opened ? "Backup folder opened." : result.error ?? "Could not open backup folder.",
    );
  }

  async function handleClearOldBackups() {
    const result = await window.appStorage.clearOldBackups();
    setStorageMessage(
      `Backup cleanup complete. Deleted ${result.deletedCount}, kept ${result.keptCount}.`,
    );
  }

  async function handleResetApplications() {
    if (
      !window.confirm(
        `Delete all ${applications.length} applications? A backup is saved first, so you can restore it from Settings. Your job search rules aren't touched.`,
      )
    ) {
      return;
    }
    const emptyState = await window.appStorage.reset();
    applyStoredState(emptyState, "Applications reset.");
    closeSettings();
  }

  return (
    <main className="app-shell">
      <header className="top-bar">
        {view === "networking" ? (
          <div className="view-heading">
            <button
              className="icon-button"
              onClick={() => setView("applications")}
              aria-label="Back to applications"
              title="Back to applications"
            >
              <ArrowLeft size={20} strokeWidth={2.2} />
            </button>
            <div className="view-heading-text">
              <h1>Networking</h1>
              <p>
                {people.length} {people.length === 1 ? "person" : "people"}
                {followUpsDue > 0 && ` · ${followUpsDue} follow-up${followUpsDue === 1 ? "" : "s"} due`}
              </p>
            </div>
          </div>
        ) : (
        <nav className="status-slider" aria-label="Application status filter">
          {STATUSES.map((status) => (
            <button
              key={status}
              className={`status-tab${status === activeStatus ? " active" : ""}`}
              onClick={() => setActiveStatus(status)}
              aria-pressed={status === activeStatus}
            >
              {status}
              <span className="count-badge">{countByStatus[status]}</span>
            </button>
          ))}
        </nav>
        )}
        <div className="top-actions">
          {storageMessage && (
            <div
              className={`header-notice${isWarning ? " header-notice--warning" : ""}`}
              role="status"
              title={storageMessage}
            >
              <Info size={15} strokeWidth={2.4} aria-hidden />
              <span className="header-notice-text">{storageMessage}</span>
              <button
                className="header-notice-close"
                onClick={() => setStorageMessage("")}
                aria-label="Dismiss message"
                title="Dismiss"
              >
                <X size={14} strokeWidth={2.6} />
              </button>
            </div>
          )}
          <label className="search-box" aria-label={view === "networking" ? "Search contacts" : "Search companies"}>
            <Search size={16} strokeWidth={2.5} aria-hidden />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search…"
            />
          </label>
          <button
            className="icon-button icon-button--primary"
            onClick={() => (view === "networking" ? setIsAddContactOpen(true) : setIsAddOpen(true))}
            aria-label={view === "networking" ? "Add contact" : "Add application"}
            title={view === "networking" ? "Add contact" : "Add application"}
          >
            <Plus size={20} strokeWidth={2.8} />
          </button>
          <button
            className={`icon-button${view === "networking" ? " active" : ""}`}
            onClick={() => setView(view === "networking" ? "applications" : "networking")}
            aria-label="Networking"
            aria-pressed={view === "networking"}
            title={followUpsDue ? `Networking: ${followUpsDue} follow-up${followUpsDue === 1 ? "" : "s"} due` : "Networking"}
          >
            <Users size={20} strokeWidth={2.2} />
          </button>
          <button
            className="icon-button"
            onClick={() => {
              setSettingsTab("general");
              setIsSettingsOpen(true);
            }}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={20} strokeWidth={2.2} />
          </button>
        </div>
      </header>

      {view === "networking" ? (
        <Networking
          people={people}
          applications={applications}
          onSave={saveContacts}
          searchTerm={searchTerm}
          today={today}
          isAddOpen={isAddContactOpen}
          onOpenAdd={() => setIsAddContactOpen(true)}
          onCloseAdd={() => setIsAddContactOpen(false)}
        />
      ) : (
      <section className="view-enter">
        <div className="table-toolbar">
          {(countByStatus[NOT_INTERESTED] > 0 || showingNotInterested) && (
            <button
              className={`toolbar-button${showingNotInterested ? " active" : ""}`}
              onClick={toggleNotInterested}
              aria-pressed={showingNotInterested}
              title={showingNotInterested ? `Back to ${returnStatus}` : "Jobs you passed on"}
            >
              {showingNotInterested ? (
                <>
                  <ArrowLeft size={14} strokeWidth={2.4} aria-hidden /> Back to {returnStatus}
                </>
              ) : (
                <>
                  <ThumbsDown size={14} strokeWidth={2.4} aria-hidden /> Not interested
                  <span className="count-badge">{countByStatus[NOT_INTERESTED]}</span>
                </>
              )}
            </button>
          )}
          <span className="toolbar-spacer" />
          <label className="location-filter" title="Sort">
            <ArrowUpDown size={14} strokeWidth={2.4} aria-hidden />
            <select value={dateSort} onChange={(e) => setDateSort(e.target.value as DateSort)} aria-label="Sort applications">
              {DATE_SORTS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {locationsInTab.length > 1 && (
            <label className="location-filter">
              <MapPin size={14} strokeWidth={2.4} aria-hidden />
              <select
                value={activeLocationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                aria-label="Show applications in one place"
              >
                <option value={ALL_LOCATIONS}>All locations</option>
                {locationsInTab.map(([location, count]) => (
                  <option key={location} value={location}>
                    {location} ({count})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="table-header table-grid">
          <span>Dates</span>
          <span>Company</span>
          <span>Job Title</span>
          <span>Source</span>
          <span>Link</span>
          <span>Cover Letter</span>
          <span>Reference</span>
          <span>Status</span>
          <span>Actions</span>
        </div>

        <div className="table-body">
          {visibleApplications.length === 0 ? (
            <div className="empty-state">
              {showingNotInterested ? "Nothing in Not interested" : `No ${activeStatus.toLowerCase()} applications`}
              {searchTerm ? ` matching "${searchTerm}"` : ""}.
            </div>
          ) : (
            groupedApplications.map(([location, apps], groupIndex) => (
              <div
                key={location}
                className={`location-group${groupIndex > 0 ? " location-group--gap" : ""}`}
              >
                <div className="location-group-panel">
                  <div className="location-group-header">
                    <span className="location-group-label">{location}</span>
                  </div>
                  {apps.map((app) => (
                    <article className="application-row table-grid" key={app.id}>
                      <JobDateCell app={app} today={today} />
                      <span className="company-cell" title={app.companyName}>
                        {showLogos && <CompanyLogo app={app} />}
                        <span className="company-name">{app.companyName}</span>
                        {app.notes && (
                          <span className="note-indicator" title={app.notes} aria-label="Has notes">
                            <StickyNote size={13} strokeWidth={2.2} />
                          </span>
                        )}
                      </span>
                      <span className="job-title-text" title={app.jobTitle}>
                        {app.jobTitle || <span className="muted">—</span>}
                      </span>
                      <span
                        className="source-text"
                        title={
                          [
                            app.contact?.name
                              ? `Contact: ${[app.contact.name, app.contact.title].filter(Boolean).join(", ")}`
                              : app.source,
                            peopleByApplication.get(app.id)?.length
                              ? `People: ${peopleByApplication.get(app.id)!.map((p) => p.name).join(", ")}`
                              : "",
                          ]
                            .filter(Boolean)
                            .join("\n") || undefined
                        }
                      >
                        {app.source || <span className="muted">—</span>}
                      </span>
                      {app.link ? (
                        <button
                          className="job-link"
                          onClick={() => window.appStorage.openExternal(app.link)}
                          aria-label={`Open ${app.companyName} job link`}
                        >
                          Open <ExternalLink size={11} aria-hidden />
                        </button>
                      ) : (
                        <span className="muted">—</span>
                      )}
                      <BoolChip value={app.coverLetter} />
                      <BoolChip value={app.reference} />
                      <span className="status-cell">
                        <span className={`status-pill ${pillClass(app.status)}`}>
                          {app.status}
                        </span>
                        <InterviewNote app={app} today={today} />
                        {app.status === NOT_INTERESTED && (
                          <span className="reason-note" title={app.notInterestedReason || undefined}>
                            {app.notInterestedReason || `Was ${restoredStatus(app)}`}
                          </span>
                        )}
                      </span>
                      <div className="row-actions">
                        <button
                          className="icon-action"
                          onClick={() => openEdit(app.id)}
                          aria-label={`Edit ${app.companyName}`}
                          title="Edit"
                        >
                          <Pencil size={13} />
                        </button>
                        {app.status === NOT_INTERESTED ? (
                          <button
                            className="icon-action"
                            onClick={() => bringBack(app)}
                            aria-label={`Bring back ${app.companyName} to ${restoredStatus(app)}`}
                            title={`Bring back to ${restoredStatus(app)}`}
                          >
                            <Undo2 size={13} />
                          </button>
                        ) : (
                          <button
                            className="icon-action"
                            onClick={() => setNotInterested(app)}
                            aria-label={`Not interested in ${app.companyName}`}
                            title="Not interested"
                          >
                            <ThumbsDown size={13} />
                          </button>
                        )}
                        <button
                          className="action-menu-trigger"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            if (openActionId === app.id) {
                              setOpenActionId(null);
                              setMenuPos(null);
                            } else {
                              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                              setMenuPos({
                                top: rect.bottom + 5,
                                left: rect.left,
                              });
                              setOpenActionId(app.id);
                            }
                          }}
                          aria-label={`Actions for ${app.companyName}`}
                        >
                          Actions <ChevronDown size={12} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
      )}

      {/* Action menu rendered at root level — escapes backdrop-filter stacking contexts */}
      {openActionApp != null && menuPos != null && (
        <div
          className="action-menu"
          style={{ top: menuPos.top, left: menuPos.left }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {STATUSES.filter((s) => s !== openActionApp.status).map((status) => (
            <button
              key={status}
              onClick={() => {
                updateStatus(openActionApp.id, status);
                setOpenActionId(null);
                setMenuPos(null);
              }}
            >
              {status}
            </button>
          ))}
          <button
            className="danger"
            onClick={() => {
              deleteApplication(openActionApp);
              setOpenActionId(null);
              setMenuPos(null);
            }}
          >
            <Trash2 size={12} /> Delete
          </button>
        </div>
      )}

      {isAddOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setIsAddOpen(false)}
          aria-modal="true"
          role="dialog"
          aria-labelledby="add-modal-title"
        >
          <section className="modal modal--wide" onMouseDown={(e) => e.stopPropagation()}>
            <h2 id="add-modal-title">Add application</h2>
            <label>
              Job link
              <input
                type="text"
                value={newLink}
                onChange={(e) => handleLinkChange(e.target.value)}
                placeholder="Optional, e.g. https://company.com/careers/job"
                autoFocus
              />
            </label>
            <label>
              Company name
              <input
                type="text"
                value={newCompanyName}
                onChange={(e) => setNewCompanyName(e.target.value)}
                placeholder="Required. Filled in from the link if you paste one."
              />
            </label>
            <label>
              Company website
              <input
                type="text"
                value={newWebsite}
                onChange={(e) => setNewWebsite(e.target.value)}
                placeholder="Optional, for the logo, e.g. stripe.com"
              />
              <WebsiteHint website={newWebsite} link={newLink} companyName={newCompanyName} />
            </label>
            <label>
              Job title
              <Combobox
                value={newJobTitle}
                onChange={setNewJobTitle}
                options={titleOptions}
                placeholder="Type or pick, e.g. Software Engineer"
              />
            </label>
            <label>
              Location
              <Combobox
                value={newLocation}
                onChange={setNewLocation}
                options={locationOptions}
                placeholder="Search places, e.g. Boston or Remote"
                customLabel={customLocationLabel}
                onCommit={(text) => setNewLocation(normalizeLocation(text).location)}
              />
              <LocationHint value={newLocation} />
            </label>
            <div className="form-pair">
              <label>
                Date posted
                <input type="date" value={newPosted} onChange={(e) => setNewPosted(e.target.value)} />
              </label>
              <label>
                Deadline
                <input type="date" value={newDeadline} onChange={(e) => setNewDeadline(e.target.value)} />
              </label>
            </div>
            <div className="checkbox-row">
              <label>
                <input
                  type="checkbox"
                  checked={newCoverLetter}
                  onChange={(e) => setNewCoverLetter(e.target.checked)}
                />
                Cover letter
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={newReference}
                  onChange={(e) => setNewReference(e.target.checked)}
                />
                Reference
              </label>
            </div>
            <DetailsFields
              details={newDetails}
              onChange={setNewDetails}
              sourceOptions={sourceOptions}
              today={today}
              showInterviews={false}
            />
            <label>
              Status
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ApplicationStatus)}
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-actions">
              <button className="secondary-button" onClick={() => setIsAddOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-button"
                onClick={handleAddApplication}
                disabled={!newCompanyName.trim() || !isValidEmail(newDetails.contact.email)}
              >
                Add application
              </button>
            </div>
          </section>
        </div>
      )}

      {editingId !== null && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setEditingId(null)}
          aria-modal="true"
          role="dialog"
          aria-labelledby="edit-modal-title"
        >
          <section className="modal modal--wide" onMouseDown={(e) => e.stopPropagation()}>
            <h2 id="edit-modal-title">Edit application</h2>
            <label>
              Job link
              <input
                type="text"
                value={editLink}
                onChange={(e) => setEditLink(e.target.value)}
              />
            </label>
            <label>
              Company name
              <input
                type="text"
                value={editCompanyName}
                onChange={(e) => setEditCompanyName(e.target.value)}
                autoFocus
              />
            </label>
            <label>
              Company website
              <input
                type="text"
                value={editWebsite}
                onChange={(e) => setEditWebsite(e.target.value)}
                placeholder="Optional, for the logo, e.g. stripe.com"
              />
              <WebsiteHint website={editWebsite} link={editLink} companyName={editCompanyName} />
            </label>
            <label>
              Job title
              <Combobox
                value={editJobTitle}
                onChange={setEditJobTitle}
                options={titleOptions}
                placeholder="Type or pick, e.g. Software Engineer"
              />
            </label>
            <label>
              Location
              <Combobox
                value={editLocation}
                onChange={setEditLocation}
                options={locationOptions}
                placeholder="Search places, e.g. Boston or Remote"
                customLabel={customLocationLabel}
                onCommit={(text) => setEditLocation(normalizeLocation(text).location)}
              />
              <LocationHint value={editLocation} />
            </label>
            <div className="form-pair">
              <label>
                Date posted
                <input type="date" value={editPosted} onChange={(e) => setEditPosted(e.target.value)} />
              </label>
              <label>
                Deadline
                <input type="date" value={editDeadline} onChange={(e) => setEditDeadline(e.target.value)} />
              </label>
            </div>
            {editingApp?.status === NOT_INTERESTED && (
              <label>
                Why not interested
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Optional, e.g. too senior"
                />
              </label>
            )}
            {editingApp &&
              (editingApp.status === NOT_INTERESTED ? restoredStatus(editingApp) : editingApp.status) !== "Saved" && (
              <label>
                Date applied
                <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
              </label>
            )}
            {editingApp && (
              <span className="field-hint date-history">
                Added {shortDate(editingApp.dateAdded || editingApp.dateApplied)}
                {editingApp.statusDate && ` · ${editingApp.status} since ${shortDate(editingApp.statusDate)}`}
              </span>
            )}
            <div className="checkbox-row">
              <label>
                <input
                  type="checkbox"
                  checked={editCoverLetter}
                  onChange={(e) => setEditCoverLetter(e.target.checked)}
                />
                Cover letter
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={editReference}
                  onChange={(e) => setEditReference(e.target.checked)}
                />
                Reference
              </label>
            </div>
            <DetailsFields
              details={editDetails}
              onChange={setEditDetails}
              sourceOptions={sourceOptions}
              today={today}
            />
            {editingId !== null && (peopleByApplication.get(editingId)?.length ?? 0) > 0 && (
              <fieldset className="field-group">
                <legend>People</legend>
                <div className="linked-people">
                  {peopleByApplication.get(editingId)!.map((p) => (
                    <span key={p.id} className="chip" title={[p.title, p.email].filter(Boolean).join(", ") || undefined}>
                      {p.relationship ? `${p.name} (${p.relationship})` : p.name}
                    </span>
                  ))}
                </div>
                <span className="field-hint">Link or unlink people in Networking.</span>
              </fieldset>
            )}
            <div className="modal-actions">
              <button className="secondary-button" onClick={() => setEditingId(null)}>
                Cancel
              </button>
              <button
                className="primary-button"
                onClick={handleSaveEdit}
                disabled={!editCompanyName.trim() || !editDate || !isValidEmail(editDetails.contact.email)}
              >
                Save changes
              </button>
            </div>
          </section>
        </div>
      )}

      {isSettingsOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={closeSettings}
          aria-modal="true"
          role="dialog"
          aria-labelledby="settings-modal-title"
        >
          <section className="modal settings-modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="settings-head">
              <h2 id="settings-modal-title">Settings</h2>
              <button className="icon-button icon-button--plain" onClick={closeSettings} aria-label="Close" title="Close">
                <X size={18} strokeWidth={2.4} />
              </button>
            </div>
            <nav className="settings-tabs" role="tablist" aria-label="Settings sections">
              {SETTINGS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={settingsTab === tab.id}
                  className={`settings-tab${settingsTab === tab.id ? " active" : ""}`}
                  onClick={() => setSettingsTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            <div className="settings-body">
              {/* Every tab stays mounted, so unsaved search edits survive a tab switch. */}
              <div hidden={settingsTab !== "search"}>
                <SearchRulesPanel onDirtyChange={handleSearchDirty} />
              </div>
              <div className="settings-general" hidden={settingsTab !== "general"}>
                <p className="settings-copy">
                  Your applications and job search rules are saved on this computer, in the
                  .job-application-tracker folder in your home folder. The skills use the same files. A
                  backup is made automatically before every change.
                </p>
                <label className="setting-toggle">
                  <input
                    type="checkbox"
                    checked={showLogos}
                    onChange={(e) => handleToggleLogos(e.target.checked)}
                  />
                  <span>
                    <strong>Show company logos</strong>
                    <span className="setting-toggle-note">
                      Gets each company's icon from Google's icon service by its website name, like
                      stripe.com, and keeps a copy on this computer. Nothing else is sent.
                    </span>
                  </span>
                </label>
                <div className="settings-action-list">
                  <button onClick={handleExportBackup}>
                    <Save size={16} />
                    Export backup
                  </button>
                  <button onClick={handleImportBackup}>
                    <Upload size={16} />
                    Import backup
                  </button>
                  <button onClick={handleRestoreLatestBackup}>
                    <RotateCcw size={16} />
                    Restore latest automatic backup
                  </button>
                  <button onClick={handleOpenBackupFolder}>
                    <FolderOpen size={16} />
                    Open backup folder
                  </button>
                  <button onClick={handleClearOldBackups}>
                    <Trash2 size={16} />
                    Clear old backups
                  </button>
                </div>
                <div className="modal-actions split-actions">
                  <button className="danger-button" onClick={handleResetApplications}>
                    Reset applications
                  </button>
                  <button className="secondary-button" onClick={closeSettings}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

export default App;