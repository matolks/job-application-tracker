import { Plus, X } from "lucide-react";
import { normalizeSource } from "../core/catalog.js";
import { Combobox } from "./Combobox";
import { isValidEmail, newInterview, type Details } from "./details";
import type { Contact, Interview } from "./types";

type DetailsFieldsProps = {
  details: Details;
  onChange: (details: Details) => void;
  sourceOptions: string[];
  today: string;
  showInterviews?: boolean;
};

function customSourceLabel(text: string): string {
  return `Use "${normalizeSource(text)}"`;
}

export function DetailsFields({
  details,
  onChange,
  sourceOptions,
  today,
  showInterviews = true,
}: DetailsFieldsProps) {
  const set = (changes: Partial<Details>) => onChange({ ...details, ...changes });
  const setContact = (changes: Partial<Contact>) =>
    set({ contact: { ...details.contact, ...changes } });
  const setInterview = (id: number, changes: Partial<Interview>) =>
    set({ interviews: details.interviews.map((i) => (i.id === id ? { ...i, ...changes } : i)) });

  return (
    <>
      <label>
        Source
        <Combobox
          value={details.source}
          onChange={(source) => set({ source })}
          options={sourceOptions}
          placeholder="How you found it, e.g. LinkedIn or Referral"
          customLabel={customSourceLabel}
          onCommit={(text) => set({ source: normalizeSource(text) })}
        />
      </label>

      <fieldset className="field-group">
        <legend>Contact</legend>
        <div className="contact-grid">
          <input
            type="text"
            value={details.contact.name}
            onChange={(e) => setContact({ name: e.target.value })}
            placeholder="Name"
            aria-label="Contact name"
          />
          <input
            type="text"
            value={details.contact.title}
            onChange={(e) => setContact({ title: e.target.value })}
            placeholder="Title, e.g. Recruiter"
            aria-label="Contact title"
          />
          <input
            type="text"
            className="contact-email"
            value={details.contact.email}
            onChange={(e) => setContact({ email: e.target.value })}
            placeholder="Email"
            aria-label="Contact email"
          />
        </div>
        {!isValidEmail(details.contact.email) && (
          <span className="field-hint field-hint--warning">Enter an email like name@company.com.</span>
        )}
      </fieldset>

      {showInterviews && (
        <fieldset className="field-group">
          <legend>Interviews</legend>
          {details.interviews.length === 0 ? (
            <p className="field-empty">None yet. Adding one moves the application to Interviewing.</p>
          ) : (
            <div className="interview-list">
              {details.interviews.map((interview) => {
                const owed =
                  interview.date && interview.date <= today && !interview.thankYouSent;
                return (
                  <div className="interview-card" key={interview.id}>
                    <div className="interview-row">
                      <input
                        type="date"
                        value={interview.date}
                        onChange={(e) => setInterview(interview.id, { date: e.target.value })}
                        aria-label="Interview date"
                      />
                      <input
                        type="text"
                        value={interview.interviewer}
                        onChange={(e) => setInterview(interview.id, { interviewer: e.target.value })}
                        placeholder="Interviewer, e.g. Sam Lee, Eng Manager"
                        aria-label="Interviewer"
                      />
                      <button
                        type="button"
                        className="remove-interview"
                        onClick={() =>
                          set({ interviews: details.interviews.filter((i) => i.id !== interview.id) })
                        }
                        aria-label="Remove interview"
                        title="Remove interview"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="interview-row interview-row--thanks">
                      <label className="inline-check">
                        <input
                          type="checkbox"
                          checked={Boolean(interview.thankYouSent)}
                          onChange={(e) =>
                            setInterview(interview.id, { thankYouSent: e.target.checked ? today : "" })
                          }
                        />
                        Thank-you sent
                      </label>
                      {interview.thankYouSent ? (
                        <input
                          type="date"
                          value={interview.thankYouSent}
                          onChange={(e) =>
                            setInterview(interview.id, { thankYouSent: e.target.value })
                          }
                          aria-label="Date the thank-you was sent"
                        />
                      ) : (
                        owed && <span className="owed-chip">Thank-you owed</span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={interview.notes}
                      onChange={(e) => setInterview(interview.id, { notes: e.target.value })}
                      placeholder="Notes, e.g. 45 min technical, on Zoom"
                      aria-label="Interview notes"
                    />
                  </div>
                );
              })}
            </div>
          )}
          <button
            type="button"
            className="add-row-button"
            onClick={() => set({ interviews: [...details.interviews, newInterview(details.interviews)] })}
          >
            <Plus size={14} strokeWidth={2.6} /> Add interview
          </button>
        </fieldset>
      )}

      <label>
        Notes
        <textarea
          value={details.notes}
          onChange={(e) => set({ notes: e.target.value })}
          placeholder="Anything worth remembering"
          rows={3}
        />
      </label>
    </>
  );
}
