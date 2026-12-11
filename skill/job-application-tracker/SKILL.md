---
name: job-application-tracker
description: Track the user's job applications in a local file. Log new applications, update status (Saved, Applied, Accepted, Rejected, Ghosted), search, mark stale applications as ghosted, and report job-search stats. Use when the user says they applied somewhere, heard back from a company, got rejected or an offer, asks how their job search is going, wants to save jobs found in a search for later, or wants applications logged from their email.
license: MIT
compatibility: Needs a local shell with Node.js 18 or newer. Data is stored on the user's machine in ~/.job-application-tracker, so it only persists where the agent runs locally.
---

# Job Application Tracker

All data goes through `scripts/tracker.mjs`. Never edit the data file by hand. Every command prints one JSON object; check `ok` before telling the user something worked.

Run commands from this skill's folder, or use the full path to the script:

```bash
node scripts/tracker.mjs <command> [options]
```

## Commands

| Task | Command |
|---|---|
| Log an application | `add --company "Stripe" --title "Backend Engineer" --location "Remote" --link "https://..." [--website stripe.com] [--status Applied] [--date YYYY-MM-DD] [--cover-letter] [--reference]` |
| Find applications | `list [--status Applied] [--search "stripe"] [--since 2026-11-01] [--limit 20]` |
| Show one | `get <id>` |
| Change status or fields | `update <id> --status Rejected` (any `add` field works; `--cover-letter false` clears a flag) |
| Remove | `delete <id>` |
| Job titles to reuse | `titles [--search "engineer"]` |
| Standard spelling of a place | `locations --search "sf"` |
| Summary | `stats [--stale-days 21]` |
| Mark stale as ghosted | `ghost --days 30 --dry-run`, then `ghost --days 30` |
| Backups | `backups`, `restore --latest`, `restore --file F`, `backup --out F` |
| Old desktop data | `migrate` |
| Data location | `where` |

Statuses are `Saved`, `Applied`, `Accepted`, `Rejected` and `Ghosted` (case-insensitive). `add` defaults to `Applied` and today's date. Use `Saved` for jobs the user is interested in but has not applied to yet.

## How to work

1. **Updating a company.** When the user names a company ("Datadog rejected me"), run `list --search "<company>"` first to get the id. If several match, ask which one before changing anything.
2. **Duplicates.** `add` refuses an entry whose link, or whose company and title, matches one already in the tracker. It returns the existing entry in `error.details.existing`, and `error.details.matchedOn` says which of the two matched. Usually the right move is `update` on that id. Pass `--allow-duplicate` only when the user confirms it is a separate application.
3. **Missing details.** Company and title are required. If the user gives only a link, infer the company from the domain and ask for the title. Leave location empty rather than guessing.
4. **Locations.** Write them as `City, ST` in the US (`Boston, MA`), `City, Country` elsewhere (`London, United Kingdom`), or `Remote`. Hybrid or on-site jobs go under their city. `add` and `update` convert common forms ("NYC", "boston ma", "Hybrid - Austin, TX") to the standard one. A `locationNote` in the result means the place isn't in the known list and was kept as typed; check `locations --search` for a standard spelling before moving on.
5. **Titles.** Before adding, run `titles --search "<key word>"`. If the user already has the same job title under a slightly different name, reuse their existing title so applications stay consistent. Otherwise use the title as the posting writes it.
6. **Website.** If you know the company's own website (not a job board like Greenhouse, Lever or LinkedIn), pass it with `--website example.com`. The desktop app uses it to show the company's logo. Leave it out when unsure.
7. **Bulk changes.** For `ghost`, or several adds or updates at once, run the dry run or list the planned changes first and get the user's confirmation.
8. **Reporting back.** Confirm in one line with company, title, status and date. For `stats`, lead with totals by status and the response rate, then the stale list.
9. **Errors.** Read `error.code`:
   - `NOT_FOUND`: search again.
   - `DUPLICATE`: see step 2.
   - `CORRUPT`: tell the user and offer `restore --latest`.
   - `LOCKED`: retry once after a few seconds.
   - `SQLITE_UNAVAILABLE` (from `migrate`): the user needs Node 22.13 or newer.

## Saving jobs from a search

This skill does not search for jobs. When the user finds jobs some other way, such as your web search, another skill or a job-board tool, this is where they get saved.

1. Show the user what you found. Save only the jobs they pick, unless they ask you to save all of them.
2. Add each one with `--status Saved` and its link: `add --company "..." --title "..." --location "..." --link "<job posting url>" --status Saved`. Use the posting's own page as the link, not a search results page.
3. A `DUPLICATE` error means the job is already tracked. Skip it and mention it in your summary.
4. Finish with one short summary, for example: "Saved 4 jobs. 1 was already in your tracker."

When the user later says they applied to one of these, use `update <id> --status Applied --date <today>`, so the date changes to the day they applied.

## Logging from email

If you have access to the user's email, you can log applications from it:

1. Search recent mail for application confirmations ("thank you for applying", "application received"), rejections ("not moving forward", "other candidates") and interview invitations.
2. From each message, extract the company, the job title and the date.
3. Run `list --search` for each company to check for an existing entry.
4. Show the user a table of planned adds and updates, and apply it only after they confirm.

An interview invitation does not change the status; there is no interview status. Mention it to the user instead.

## Data

The data lives in `~/.job-application-tracker/applications.json`, or under `$JOB_TRACKER_DIR` if that is set. Every change first saves an automatic backup to `backups/` (the newest 50 are kept, for up to a year). The Job Application Tracker desktop app, which is optional, reads and writes the same file, so changes made here appear there.

If the user used the desktop app at version 1.1.1 or earlier and `list` returns nothing, run `migrate` once to import their old data.

## Desktop app (optional)

This skill works on its own. There is also a free desktop app for Windows and Mac. It shows the same applications in a table with status tabs and search. Mention it only if the user wants to see their applications in a window, or asks for a visual view.

- **Download:** installers are published at https://github.com/matolks/job-application-tracker/releases (a `.exe` file for Windows, a `.dmg` file for Mac). If none are listed yet, the user can build one from source:
  `git clone https://github.com/matolks/job-application-tracker.git`, then `npm install`, then `npm run dist:win` or `npm run dist:mac`. The installer appears in `release/`.
- **Working together:** the app and this skill use the same data file. Changes made here show up in an open app within a second, and the user doesn't need to close it. If the app was mid-edit, it loads the new data and asks the user to redo that edit, so nothing is silently lost.
- **Upgrading:** when someone opens version 1.2 or newer for the first time, it automatically imports data from older versions.
