<p align="center">
  <img src="build/icon.png" width="96" alt="" />
</p>

<h1 align="center">Job Application Tracker</h1>

<p align="center">
  Track your job search by talking to your AI assistant, or in a simple desktop app.<br />
  Everything stays on your computer.
</p>

<p align="center">
  <img src="Screenshots/Main.png" width="840" alt="The desktop app showing applications grouped by location" />
</p>

## What it is

Two parts that share one file of applications, so a change in one shows up in the other straight away. Use either or both.

| | What it does | Needs |
|---|---|---|
| **Skill** | Your AI assistant (such as [Claude Code](https://claude.com/claude-code)) logs and updates applications when you mention them. | Node.js 18+ |
| **Desktop app** | A window to browse, search, add and edit applications yourself. | Node.js 22.12+ |

Each application has a status: **Saved**, **Applied**, **Accepted**, **Rejected** or **Ghosted**.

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
  <img src="Screenshots/Database-Settings.png" width="410" alt="The Data and backups dialog" />
</p>

Changes your assistant makes show up in the open window, with a short "Updated outside the app" note in the header.

> **Prefer an app you open from the Dock or Start menu?** Run `npm run dist:mac` or `npm run dist:win` once, then install the file it puts in `release/`.

## The skill

Copy the skill folder into your assistant's skills folder, as in the quick start. It needs no `npm install`. Then just talk normally:

- "I applied to Stripe for Backend Engineer, remote, with a cover letter."
- "Datadog rejected me."
- "Save this job for later: https://example.com/jobs/123"
- "Find me backend jobs in Boston and save the ones I pick."
- "How's my job search going this month?"
- "Mark anything I haven't heard back from in 30 days as ghosted."
- "Check my email and log any applications I forgot to add." (only if your assistant can read your email)

## Your data

| What | Where |
|---|---|
| Applications | `~/.job-application-tracker/applications.json` |
| Automatic backups (one before every change) | `~/.job-application-tracker/backups/` |

To undo a mistake, ask your assistant to "restore my last backup", or use **Settings** in the app.

To keep your data somewhere else, such as a synced folder, set `JOB_TRACKER_DIR` to that folder. The skill and `npm start` read it from your terminal. An installed app opened from the Dock or Start menu doesn't, so it always uses the default folder.

Used the app before version 1.2? Your old data moves over automatically the first time you open the new version.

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
- **The skill:** `rm -rf ~/.claude/skills/job-application-tracker`.

## For developers

```bash
npm test            # run the tests
npm run lint        # check the code style
npm run build       # type-check and build the app into dist/
npm run desktop     # run the app with live reload while you edit src/
```

- Saving and loading lives in `core/store.js`, shared by the skill and the app. After changing it, run `npm run build:skill` to update the skill's copy. `npm run build` fails if you forget.
- The app's colours are CSS variables at the top of `src/App.css`.
- The app icon is in `build/` as `icon.png`, `icon.icns` (Mac) and `icon.ico` (Windows).

## License

MIT
