# Job Application Tracker

Track job applications by talking to your AI agent, with an optional desktop app for browsing them. Data stays on your machine in a single JSON file with automatic backups.

## Editions

| Edition | What you get | Needs |
|---|---|---|
| **Agent skill** (core) | Log, update, search and summarize applications by talking to Claude Code or another agent that supports `SKILL.md` skills. Can log applications from your email if the agent has email access. | Node.js 18+, an agent that runs locally |
| **Desktop app** (optional) | A visual table with status tabs, search, grouping by location and backup tools. | Windows or macOS installer |

Both editions read and write the same file, `~/.job-application-tracker/applications.json` (override with `JOB_TRACKER_DIR`). Changes made by the agent appear in an open desktop app straight away.

## Install the skill

Copy `skill/job-application-tracker/` into your agent's skills folder. For Claude Code:

```bash
cp -r skill/job-application-tracker ~/.claude/skills/
```

Then tell Claude things like "I just applied to Stripe for Backend Engineer" or "how's my job search going?". The command-line tool can also be run directly:

```bash
node skill/job-application-tracker/scripts/tracker.mjs --help
```

**Upgrading from desktop 1.1.1 or earlier:** the desktop app imports your old SQLite data automatically on first launch. With the skill only, run `tracker.mjs migrate` (needs Node 22.13+).

## Screenshots

![Main](Screenshots/Main.png)

<table>
<tr>
<td align="center">
<img src="Screenshots/Add-Application.png" alt="Add Application" width="420">
<br>
<sub>Add Application</sub>
</td>
<td align="center">
<img src="Screenshots/Database-Settings.png" alt="Database Settings" width="420">
<br>
<sub>Database Settings</sub>
</td>
</tr>
</table>

## Features

- Add, edit, delete, and search applications
- Track status: Saved, Applied, Accepted, Rejected, Ghosted
- Search across company, title, and location
- Group applications by location
- Flag whether a cover letter or reference was used
- Export, import, and restore JSON backups

## Tech Stack

- **Language:** TypeScript
- **UI:** React
- **Desktop runtime:** Electron
- **Build tool:** Vite
- **Storage:** JSON file shared by both editions (`core/store.js`)
- **Styling:** CSS

## How to Run

Clone and install once:

```bash
git clone https://github.com/matolks/job-application-tracker.git
cd job-application-tracker
npm install
```

Then choose one:

**Run the tests**

```bash
npm test
```

`core/store.js` is the single source for the data layer. After editing it, run `npm run build:skill` to refresh the skill's copy (`npm run build` fails if it is out of date).

**Run in development**

```bash
npm run desktop
```

**Build a Windows installer**

```bash
npm run dist:win
```

Open the generated `.exe` in `release/`.

**Build a macOS installer**

```bash
npm run dist:mac
```

Open the generated `.dmg` in `release/`.

## Roadmap

- Upload and download of cover letters
- Auto-move to Ghosted after a configurable number of days
- Graph export for application history and outcomes
- Restore UX beyond toggling to the latest backup

## License

MIT
