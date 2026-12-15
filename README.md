<p align="center">
  <img src="build/icon.png" width="96" alt="" />
</p>

<h1 align="center">Job Application Tracker</h1>

<p align="center">
  Track your job search by talking to your AI assistant, or in a simple desktop app.<br />
  Everything stays on your computer.
</p>

<p align="center">
  <img src="Screenshots/Main.png" width="840" alt="The desktop app showing interviews, sources and thank-yous owed, grouped by location" />
</p>

## What it is

Two parts that share one file of applications, so a change in one shows up in the other straight away. Use either or both.

| | What it does | Needs |
|---|---|---|
| **Skill** | Your AI assistant (such as [Claude Code](https://claude.com/claude-code)) logs and updates applications when you mention them. | Node.js 18+ |
| **Desktop app** | A window to browse, search, add and edit applications yourself. | Node.js 22.12+ |

To add a file of jobs in one step (from a job search, say), run `npm run import-daily` in this folder. It picks the newest dated `.json` in your Downloads folder, or pass a path: `npm run import-daily -- path/to/file.json`. It skips jobs you already have and changes nothing else.

Each application has a status: **Saved**, **Applied**, **Interviewing**, **Accepted**, **Rejected**, **Ghosted** or **Not interested**. Not interested is for jobs you passed on: they stay out of the main list, you can bring one back, and the job search never adds them again.

## Quick start

**Desktop app**

```bash
git clone https://github.com/matolks/job-application-tracker.git
cd job-application-tracker
npm install
npm start
```

**Skill** (for Claude Code; other assistants have their own skills folder)

```bash
cp -r skill/job-application-tracker ~/.claude/skills/
```

## The desktop app

`npm start` opens the app. The first time, it also downloads Electron (about 100 MB), so give it a minute. Quit the app (Cmd+Q on a Mac) to get your terminal back.

After that, open it again with `npm start` from the project folder. To update, run `git pull`, then `npm install`, then `npm start`.

<p align="center">
  <img src="Screenshots/Add-Application.png" width="410" alt="The Add application dialog" />
  &nbsp;
  <img src="Screenshots/Database-Settings.png" width="410" alt="The Settings dialog" />
</p>

- **Location** is picked from a list of about 380 places, written as "Boston, MA", "London, United Kingdom" or "Remote", so the same place always groups together. Typing "nyc" or "Hybrid - Boston" finds the right one. A place that isn't listed can still be added, and is marked Custom.
- **Job title** suggests titles you've used before and common ones, but you can type anything.
- **Company logos** come from the company's website, taken from the job link or from the optional website field. Job boards like LinkedIn or Greenhouse don't count as the company's site. With no website, the app shows the company's initials.
- **Location filter** above the table shows one place at a time.
- **Interviews** are logged per application, each with a date, the interviewer and when you sent a thank-you. Adding one moves the application to Interviewing. A row shows "Thank-you owed" once an interview has passed without one, or the date of the next interview.
- **Source, contact and notes:** where you found the job (LinkedIn, Handshake, a referral and so on), one person to follow up with, and anything else worth remembering. Search looks in all three.
- **Networking** (the people button in the header) keeps the people in your search: name, company, title, how you know them, email, phone, LinkedIn, how you met, when you last talked, when to follow up, and notes. Link someone to the applications they're part of, like a referral; they show up on that application too. **Log** records a conversation, which moves the last-talked date and adds a dated note. Follow-ups that are due are marked, and the filter can show just those.
- **Job search** in Settings shows the job search skill's rules: titles, skills, places, companies, years of experience, internships and co-ops. Edit them there or by asking your assistant; both change the same file. **Restore previous** undoes the last change, and **Import file** loads a profile you saved somewhere else. Your assistant builds the rules from your resume; the app doesn't read resumes.

Changes your assistant makes show up in the open window, with a short "Updated outside the app" note in the header.

> **About logos and privacy:** to get a logo, the app sends the company's website name (like `stripe.com`) to Google's public icon service, then keeps a copy in `~/.job-application-tracker/logos/` so it asks only once. Nothing else leaves your computer. Turn off **Show company logos** in Settings to stop it.

> **Prefer an app you open from the Dock or Start menu?** Run `npm run dist:mac` or `npm run dist:win` once, then install the file it puts in `release/`.

## The skill

Copy the skill folder into your assistant's skills folder, as in the quick start. It needs no `npm install`. Then just talk normally:

- "I applied to Stripe for Backend Engineer, remote, with a cover letter."
- "Datadog rejected me."
- "I have a phone screen with Formlabs on Tuesday with Sam Lee, the engineering manager."
- "Which thank-you notes do I still owe?"
- "Which sources are actually getting me replies?"
- "Save this job for later: https://example.com/jobs/123"
- "Find me backend jobs in Boston and save the ones I pick."
- "How's my job search going this month?"
- "Mark anything I haven't heard back from in 30 days as ghosted."
- "Add Jo Park, a recruiter at Stripe, and remind me to follow up next Friday."
- "I had coffee with Jo today. Who else do I owe a follow-up?"
- "Check my email and fill in my interviews and recruiter contacts." (only if your assistant can read your email)

If your assistant has a mail connector, such as Gmail, the skill can look up application confirmations, interview invites, recruiter contacts, thank-yous you sent and rejections. It shows you the changes it found and makes them only after you say yes. It never sends mail, and the tracker itself never connects to your email.

## The job search skill

A second skill, `skill/job-search`, finds jobs and adds the ones you pick to the tracker as **Saved**. It doesn't apply for you.

```bash
cp -r skill/job-search ~/.claude/skills/
```

- **A search profile** says what to look for: titles, skills, years of experience, cities and companies. Ask your assistant to build it from your resume ("set up my job search from ~/Documents/resume.pdf"). It's saved as `~/.job-application-tracker/search-profile.json`, and `skill/job-search/profile.example.json` shows the format. You can add your LinkedIn profile too: on your profile page choose **More > Save to PDF** and give your assistant the file. It merges the two and asks you about anything they disagree on.
- **Change it any time** by asking in plain words: "also look for data engineer roles", "add Boston", "skip Amazon", "drop remote". Your assistant shows the change before saving it, and the previous version is kept as `search-profile.previous.json`. Or edit it in the app under **Settings > Job search**.
- **Companies you want** rank higher and get a search of their own, but jobs at other companies still show. Only companies on your skip list are left out. Co-ops are included unless you turn them off.
- **Several resumes:** ask your assistant to keep a copy of each ("save this as my systems resume"). It uses the default one unless you say "use my systems resume".
- **The same places every time:** company job boards on Greenhouse, Lever, Ashby and Workday, plus Built In and Wellfound, through web searches. Companies you list can be read straight from their public Greenhouse, Lever or Ashby boards. LinkedIn, Indeed and Handshake block automated browsing, so set up job alerts there and the skill reads the alert emails, if your assistant can read your email.
- **Experience is a soft filter.** A job asking for 2 years is shown as a stretch worth applying to, 3 or 4 years as a reach that's kept only when everything else fits, and 5 or more is dropped. Years listed only as "preferred" count one step easier.
- **Every match comes with a line on why,** and nothing is saved until you pick. Jobs already in your tracker are skipped.

Try "find me embedded and systems jobs in New York or Philly and show me the best ones."

## Your data

| What | Where |
|---|---|
| Applications | `~/.job-application-tracker/applications.json` |
| Automatic backups (one before every change) | `~/.job-application-tracker/backups/` |
| Saved company logos | `~/.job-application-tracker/logos/` |
| Networking contacts | `~/.job-application-tracker/contacts.json` |
| Job search rules | `~/.job-application-tracker/search-profile.json` (the one before the last change is `search-profile.previous.json`) |
| Resumes | `~/.job-application-tracker/resumes/` |

To undo a mistake, ask your assistant to "restore my last backup", or use **Settings** in the app. **Reset applications** only clears applications; your search rules and resumes stay.

To keep your data somewhere else, such as a synced folder, set `JOB_TRACKER_DIR` to that folder. The skill and `npm start` read it from your terminal. An installed app opened from the Dock or Start menu doesn't, so it always uses the default folder.

Used the app before version 1.2? Your old data moves over automatically the first time you open the new version.

Version 1.3 adds interviews, notes, a source and a contact to each application. Your existing data loads as it is. Once it's saved by 1.3, update every copy of the skill too (copy the folder again), since older copies would drop the new details. From 1.3 on, the app and the skill won't save over a file written by a newer version.

Each job also keeps the date it was posted, a deadline to apply, the day it was added and the day its status last changed. Older entries load fine and get these filled in from the date they already have. Copy the skill folders again after updating, since older copies drop the new dates when they save.

## Troubleshooting

| Message or problem | What to do |
|---|---|
| "Missing packages… Run npm install" | Run `npm install` in the project folder. You need to after every fresh clone. |
| "You're running Node X, and the desktop app needs Node 22.12 or newer" | Install the current LTS from [nodejs.org](https://nodejs.org), then run `rm -rf node_modules && npm install`. |
| "Electron could not be downloaded" | Check your internet connection, then run `rm -rf node_modules/electron && npm install`. |
| "Port 5173 is already in use" | Only happens with `npm run desktop`. Stop the other dev server, or use `npm start`, which doesn't need the port. |
| The app starts but no window appears | Look in the Dock or taskbar. Started from the terminal, the app's menu is named Electron. |

## Removing everything

Your data lives outside the project folder, so deleting the folder or the app keeps your applications.

- **Data and backups:** `rm -rf ~/.job-application-tracker` (or your `JOB_TRACKER_DIR` folder).
- **Installed app, if you made one:** drag it out of Applications (Mac), or uninstall it from **Settings > Apps** (Windows).
- **The app's own leftover files:** `~/Library/Application Support/Job Application Tracker` and `~/Library/Application Support/job-application-tracker` on a Mac, or the same two names under `%APPDATA%` on Windows. Before version 1.2, these also held the old SQLite database.
- **The skills:** `rm -rf ~/.claude/skills/job-application-tracker ~/.claude/skills/job-search`. The search profile and resumes are in the data folder above.

## For developers

```bash
npm test            # run the tests
npm run lint        # check the code style
npm run build       # type-check and build the app into dist/
npm run desktop     # run the app with live reload while you edit src/
```

- Saving and loading lives in `core/store.js`, and the list of places and job titles in `core/catalog.js`. The skills and the app share both. The search profile and resumes are handled in `core/search-files.js`, shared by the app and the job search skill. Networking contacts are in `core/contacts.js`, shared by the app and the tracker skill. After changing any of these, run `npm run build:skill` to update the copies in the skill folders. `npm run build` fails if you forget.
- The job search skill's matching and scoring is in `skill/job-search/scripts/lib.mjs`.
- The app's colours are CSS variables at the top of `src/App.css`.
- The app icon is in `build/` as `icon.png`, `icon.icns` (Mac) and `icon.ico` (Windows).

## License

MIT
