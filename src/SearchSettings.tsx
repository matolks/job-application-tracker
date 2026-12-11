// The Job search and Resumes tabs in Settings. Both edit files the
// job-search skill reads: search-profile.json and the resumes folder, next
// to the applications file. See core/search-files.js.

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, FileText, FolderOpen, Plus, RotateCcw, Trash2, Upload, X } from "lucide-react";
import type { Resume, SearchProfileForm, SearchProfileState, WatchedBoard } from "./types";

// Splits pasted or typed text into entries. Commas and new lines separate
// them, except a comma before a US state code, as in "Austin, TX".
function splitEntries(text: string): string[] {
  return text
    .split(/\n|,(?!\s*[A-Z]{2}\b)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function addEntries(list: string[], text: string): string[] {
  const next = [...list];
  for (const entry of splitEntries(text)) {
    if (!next.some((v) => v.toLowerCase() === entry.toLowerCase())) next.push(entry);
  }
  return next;
}

type ChipListProps = {
  label: string;
  hint?: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
};

function ChipList({ label, hint, values, onChange, placeholder }: ChipListProps) {
  const [text, setText] = useState("");

  function commit() {
    if (!text.trim()) return;
    onChange(addEntries(values, text));
    setText("");
  }

  return (
    <div className="chip-field">
      <span className="chip-field-label">{label}</span>
      <div className="chip-box">
        {values.map((value) => (
          <span key={value.toLowerCase()} className="chip">
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((v) => v !== value))}
              aria-label={`Remove ${value}`}
              title="Remove"
            >
              <X size={12} strokeWidth={2.8} />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={text}
          aria-label={label}
          placeholder={values.length ? "Add…" : placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text");
            if (!/[\n,]/.test(pasted)) return;
            e.preventDefault();
            onChange(addEntries(values, text + pasted));
            setText("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Backspace" && !text && values.length) {
              onChange(values.slice(0, -1));
            }
          }}
        />
      </div>
      {hint && <span className="chip-field-hint">{hint}</span>}
    </div>
  );
}

function sameForm(a: SearchProfileForm | null, b: SearchProfileForm | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

type SearchRulesPanelProps = {
  onDirtyChange: (dirty: boolean) => void;
};

export function SearchRulesPanel({ onDirtyChange }: SearchRulesPanelProps) {
  const [loaded, setLoaded] = useState<SearchProfileState | null>(null);
  const [draft, setDraft] = useState<SearchProfileForm | null>(null);
  const [yearsText, setYearsText] = useState("0");
  const [daysText, setDaysText] = useState("30");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirtyRef = useRef(false);
  const versionRef = useRef<string | null>(null);

  const dirty =
    Boolean(loaded?.form && draft) &&
    (!sameForm(loaded!.form, draft) ||
      yearsText !== String(loaded!.form!.experience.years) ||
      daysText !== String(loaded!.form!.maxAgeDays));

  useEffect(() => {
    dirtyRef.current = dirty;
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const show = useCallback((state: SearchProfileState) => {
    versionRef.current = state.version;
    setLoaded(state);
    setDraft(state.form ? structuredClone(state.form) : null);
    setYearsText(String(state.form?.experience.years ?? 0));
    setDaysText(String(state.form?.maxAgeDays ?? 30));
  }, []);

  const say = useCallback((text: string, error = false) => {
    setMessage(text);
    setIsError(error);
  }, []);

  useEffect(() => {
    window.appStorage.search
      .getProfile()
      .then(show)
      .catch((error) => {
        console.error(error);
        say("Could not read the search profile.", true);
      });
  }, [show, say]);

  // The skill changed the file. Show the new version unless there are
  // unsaved edits here; saving those will then say the file changed.
  useEffect(() => {
    return window.appStorage.search.onProfileChange(async () => {
      if (dirtyRef.current) return;
      const state = await window.appStorage.search.getProfile();
      if (state.version === versionRef.current) return;
      show(state);
      say("Updated by the job search skill.");
    });
  }, [show, say]);

  const set = (change: (form: SearchProfileForm) => void) => {
    setDraft((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      change(next);
      return next;
    });
  };

  async function handleSave() {
    if (!draft || !loaded) return;
    const years = Number(yearsText);
    const days = Number(daysText);
    if (!yearsText.trim() || !Number.isFinite(years) || years < 0 || years > 50) {
      say("Years of experience needs a number from 0 to 50.", true);
      return;
    }
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      say("Posting age needs a whole number of days from 1 to 365.", true);
      return;
    }
    setBusy(true);
    try {
      const form = { ...draft, experience: { years }, maxAgeDays: days };
      const result = await window.appStorage.search.saveProfile(form, loaded.version);
      if (result.ok) {
        show(result.profile);
        say("Search rules saved.");
      } else if (result.code === "CONFLICT") {
        say(
          "The job search skill changed your search rules while you were editing. Discard to see its version, then make your change again.",
          true,
        );
      } else {
        say(result.message, true);
      }
    } catch (error) {
      console.error(error);
      say("Could not save the search rules.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscard() {
    show(await window.appStorage.search.getProfile());
    say("");
  }

  async function handleCreate() {
    const result = await window.appStorage.search.createProfile();
    if (result.ok) {
      show(result.profile);
      say("Started an empty search profile. Add titles, skills and places, then save.");
    } else {
      say(result.code === "CONFLICT" ? "A search profile was just created by the skill. It's shown now." : result.message, true);
      if (result.code === "CONFLICT") show(await window.appStorage.search.getProfile());
    }
  }

  async function handleImport() {
    if (dirty && !window.confirm("Importing replaces your unsaved changes. Go ahead?")) return;
    const result = await window.appStorage.search.importProfile();
    if (!result.ok) {
      say(result.message, true);
    } else if (result.profile) {
      show(result.profile);
      say("Search profile imported. The one it replaced can be restored below.");
    }
  }

  async function handleRestorePrevious() {
    if (
      !window.confirm(
        "Put back the search rules from before the last change? The current ones can be restored the same way.",
      )
    ) {
      return;
    }
    const result = await window.appStorage.search.restorePreviousProfile();
    if (!result.ok) {
      say(result.message, true);
      return;
    }
    show(result.profile);
    say(result.restored ? "Previous search rules restored." : "There's no previous version to restore.", !result.restored);
  }

  const notice = message && (
    <p className={`panel-message${isError ? " panel-message--error" : ""}`} role="status">
      {message}
    </p>
  );

  if (!loaded) return <p className="settings-copy">Loading…</p>;

  if (!loaded.form || !draft) {
    return (
      <div className="search-panel">
        <div className="empty-panel">
          <strong>{loaded.broken ? "Your search profile can't be read" : "No search profile yet"}</strong>
          <p>
            {loaded.broken
              ? "The file isn't valid JSON, so the job search can't use it. Restore the previous version or import a good copy."
              : "The job search skill builds one from your resume when you ask it to find jobs. You can also import a profile file you already have, or start an empty one and fill it in here."}
          </p>
          <div className="empty-panel-actions">
            <button className="secondary-button" onClick={handleImport}>
              <Upload size={16} />
              Import profile file…
            </button>
            {loaded.broken && loaded.previousExists && (
              <button className="secondary-button" onClick={handleRestorePrevious}>
                <RotateCcw size={16} />
                Restore previous version
              </button>
            )}
            {!loaded.exists && (
              <button className="secondary-button" onClick={handleCreate}>
                <Plus size={16} />
                Start an empty one
              </button>
            )}
          </div>
        </div>
        {notice}
      </div>
    );
  }

  const watch = draft.companies.watch;
  const removeBoard = (board: WatchedBoard) =>
    set((f) => {
      f.companies.watch = f.companies.watch.filter((w) => !(w.ats === board.ats && w.slug === board.slug));
    });

  return (
    <div className="search-panel">
      <p className="settings-copy">
        What the job search skill looks for. Changes you ask the skill for land here too. Press
        Enter or use commas to add several at once.
      </p>

      <fieldset className="settings-group">
        <legend>Roles</legend>
        <ChipList
          label="Job titles"
          values={draft.roles.titles}
          onChange={(v) => set((f) => (f.roles.titles = v))}
          placeholder="e.g. Software Engineer"
        />
        <ChipList
          label="Title words"
          hint="A title with any of these words counts, like backend or embedded."
          values={draft.roles.keywords}
          onChange={(v) => set((f) => (f.roles.keywords = v))}
          placeholder="e.g. backend"
        />
        <ChipList
          label="Skip titles with"
          values={draft.roles.excludeTitles}
          onChange={(v) => set((f) => (f.roles.excludeTitles = v))}
          placeholder="e.g. sales"
        />
      </fieldset>

      <fieldset className="settings-group">
        <legend>Skills</legend>
        <ChipList
          label="Skills"
          hint="Only what your resume shows. Postings that mention these rank higher."
          values={draft.skills}
          onChange={(v) => set((f) => (f.skills = v))}
          placeholder="e.g. Python"
        />
      </fieldset>

      <fieldset className="settings-group">
        <legend>Locations</legend>
        <ChipList
          label="Preferred"
          hint="A city (New York, NY), a state (Florida), a region (East Coast) or Remote."
          values={draft.locations.preferred}
          onChange={(v) => set((f) => (f.locations.preferred = v))}
          placeholder="e.g. New York, NY"
        />
        <ChipList
          label="Also fine"
          values={draft.locations.acceptable}
          onChange={(v) => set((f) => (f.locations.acceptable = v))}
          placeholder="e.g. East Coast"
        />
      </fieldset>

      <fieldset className="settings-group">
        <legend>Companies</legend>
        <ChipList
          label="Companies you want"
          hint="Rank higher and get their own search."
          values={draft.companies.include}
          onChange={(v) => set((f) => (f.companies.include = v))}
          placeholder="e.g. Formlabs"
        />
        <ChipList
          label="Never show"
          values={draft.companies.skip}
          onChange={(v) => set((f) => (f.companies.skip = v))}
          placeholder="e.g. a company to skip"
        />
        <div className="chip-field">
          <span className="chip-field-label">Job boards read directly</span>
          {watch.length ? (
            <div className="chip-box chip-box--static">
              {watch.map((board) => (
                <span key={`${board.ats}/${board.slug}`} className="chip">
                  {board.name} ({board.ats})
                  <button
                    type="button"
                    onClick={() => removeBoard(board)}
                    aria-label={`Stop reading ${board.name}'s board`}
                    title="Remove"
                  >
                    <X size={12} strokeWidth={2.8} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <span className="chip-field-hint">
            {watch.length ? "" : "None yet. "}To add one, ask the skill to watch a company's board, so it
            can check the address first.
          </span>
        </div>
      </fieldset>

      <fieldset className="settings-group">
        <legend>Other</legend>
        <div className="number-row">
          <label>
            Years of experience
            <input
              type="text"
              inputMode="decimal"
              value={yearsText}
              onChange={(e) => setYearsText(e.target.value)}
            />
          </label>
          <label>
            Rank down postings older than (days)
            <input
              type="text"
              inputMode="numeric"
              value={daysText}
              onChange={(e) => setDaysText(e.target.value)}
            />
          </label>
        </div>
        <span className="chip-field-hint">
          Full-time years after graduating. Postings asking 2 more show as a stretch, 3 or 4 more as
          a reach.
        </span>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={draft.includeInternships}
            onChange={(e) => set((f) => (f.includeInternships = e.target.checked))}
          />
          Include internships
        </label>
      </fieldset>

      {notice}

      <div className="panel-footer">
        <div className="panel-footer-left">
          <button className="text-button" onClick={handleImport}>
            <Upload size={14} />
            Import file
          </button>
          {loaded.previousExists && (
            <button className="text-button" onClick={handleRestorePrevious}>
              <RotateCcw size={14} />
              Restore previous
            </button>
          )}
        </div>
        <div className="panel-footer-right">
          {dirty && (
            <button className="secondary-button" onClick={handleDiscard} disabled={busy}>
              Discard
            </button>
          )}
          <button className="primary-button" onClick={handleSave} disabled={!dirty || busy}>
            Save search rules
          </button>
        </div>
      </div>
    </div>
  );
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function addedOn(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function ResumeLabel({ resume, onRename }: { resume: Resume; onRename: (label: string) => void }) {
  const [text, setText] = useState(resume.label);
  const commit = () => {
    if (text.trim() !== resume.label) onRename(text);
  };
  return (
    <input
      type="text"
      className="resume-label"
      value={text}
      aria-label={`Name for ${resume.file}`}
      title="What this resume is for, like Applied AI"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          setText(resume.label);
        }
      }}
    />
  );
}

export function ResumesPanel() {
  const [resumes, setResumes] = useState<Resume[] | null>(null);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const say = (text: string, error = false) => {
    setMessage(text);
    setIsError(error);
  };

  useEffect(() => {
    window.appStorage.search
      .listResumes()
      .then(setResumes)
      .catch((error) => {
        console.error(error);
        setResumes([]);
        setMessage("Could not read the resumes folder.");
        setIsError(true);
      });
  }, []);

  async function handleAdd() {
    const result = await window.appStorage.search.addResumes();
    setResumes(result.resumes);
    if (result.errors.length) say(result.errors.join(" "), true);
    else if (result.added.length) say(`Added ${result.added.join(", ")}.`);
  }

  async function run(call: Promise<{ ok: true; resumes: Resume[] } | { ok: false; message: string }>, done?: string) {
    const result = await call;
    if (result.ok) {
      setResumes(result.resumes);
      say(done ?? "");
    } else {
      say(result.message, true);
      setResumes(await window.appStorage.search.listResumes());
    }
  }

  async function handleRemove(resume: Resume) {
    if (
      !window.confirm(
        `Remove ${resume.label}? This deletes the copy in the resumes folder. The file you added it from isn't touched.`,
      )
    ) {
      return;
    }
    await run(window.appStorage.search.removeResume(resume.id), `Removed ${resume.label}.`);
  }

  async function handleOpen(resume: Resume) {
    const result = await window.appStorage.search.openResume(resume.id);
    if (!result.ok) say(result.message, true);
    else if (!result.opened) say(result.error ?? "Could not open the resume.", true);
  }

  async function handleOpenFolder() {
    const result = await window.appStorage.search.openResumesFolder();
    if (!result.opened) say(result.error ?? "Could not open the resumes folder.", true);
  }

  if (!resumes) return <p className="settings-copy">Loading…</p>;

  return (
    <div className="search-panel">
      <p className="settings-copy">
        Copies of your resumes, kept with your search settings. The job search skill builds your
        search rules from the default one, or from whichever you name, like "use my AI resume".
        Name each one for the roles it targets.
      </p>

      {resumes.length ? (
        <ul className="resume-list">
          {resumes.map((resume) => (
            <li key={resume.id} className={`resume-row${resume.isDefault ? " resume-row--default" : ""}`}>
              <input
                type="radio"
                name="default-resume"
                checked={resume.isDefault}
                onChange={() =>
                  run(window.appStorage.search.setDefaultResume(resume.id), `${resume.label} is now the default.`)
                }
                aria-label={`Use ${resume.label} as the default`}
                title="Default"
              />
              <div className="resume-main">
                <ResumeLabel
                  key={resume.label}
                  resume={resume}
                  onRename={(label) => run(window.appStorage.search.renameResume(resume.id, label))}
                />
                <span className="resume-meta">
                  <FileText size={12} aria-hidden />
                  {resume.file} · {fileSize(resume.size)}
                  {addedOn(resume.addedAt) && ` · added ${addedOn(resume.addedAt)}`}
                  {resume.isDefault && <span className="default-tag">Default</span>}
                </span>
              </div>
              <div className="resume-actions">
                <button onClick={() => handleOpen(resume)} aria-label={`Open ${resume.label}`} title="Open">
                  <ExternalLink size={15} />
                </button>
                <button
                  className="danger"
                  onClick={() => handleRemove(resume)}
                  aria-label={`Remove ${resume.label}`}
                  title="Remove"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty-panel">
          <strong>No resumes yet</strong>
          <p>Add a PDF or Word file. You can keep several, like one for AI roles and one for systems roles.</p>
        </div>
      )}

      {message && (
        <p className={`panel-message${isError ? " panel-message--error" : ""}`} role="status">
          {message}
        </p>
      )}

      <div className="panel-footer">
        <div className="panel-footer-left">
          <button className="text-button" onClick={handleOpenFolder}>
            <FolderOpen size={14} />
            Open resumes folder
          </button>
        </div>
        <div className="panel-footer-right">
          <button className="primary-button" onClick={handleAdd}>
            <Plus size={16} />
            Add resumes…
          </button>
        </div>
      </div>
    </div>
  );
}
