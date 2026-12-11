# Job Application Tracker

Keep track of every job you apply to just by telling your AI assistant. Say "I applied to Stripe for Backend Engineer" and it's logged. Ask "how's my job search going?" and you get a summary.

There's also an optional desktop app that shows the same data in a window. Everything stays on your computer.

![Main](Screenshots/Main.png)

The project has two parts, and you can use either or both:

- **The skill** (`skill/job-application-tracker`): lets an AI assistant such as [Claude Code](https://claude.com/claude-code) log and update applications for you.
- **The desktop app** (Electron): a window where you can browse, add and edit applications yourself.

Both read and write the same file, so a change made in one shows up in the other straight away.

## Use it with your AI assistant (the skill)

You need an assistant that can use skills and run commands on your computer, and [Node.js](https://nodejs.org) 18 or newer.

Copy the skill folder into your assistant's skills folder. For Claude Code:

```bash
cp -r skill/job-application-tracker ~/.claude/skills/
```

That's it. The skill needs no `npm install`. Then just talk normally:

- "I applied to Stripe for Backend Engineer, remote, with a cover letter."
- "Datadog rejected me."
- "Save this job for later: https://example.com/jobs/123"
- "Find me backend jobs in Boston and save the ones I pick."
- "How's my job search going this month?"
- "Mark anything I haven't heard back from in 30 days as ghosted."
- "Check my email and log any applications I forgot to add." (only if your assistant can read your email)

Each application has a status: **Saved**, **Applied**, **Accepted**, **Rejected** or **Ghosted**.

## Use the desktop app

You need [Node.js](https://nodejs.org) **22.12 or newer** (check with `node -v`).

There are two ways to run it. Pick one.

### Option A: install it like a normal app (most people)

```bash
git clone https://github.com/matolks/job-application-tracker.git
cd job-application-tracker
npm install
npm run dist:mac    # on a Mac
npm run dist:win    # on Windows
```

These commands only build an installer. They don't open the app. When they finish:

- **Mac:** open the `.dmg` file in the `release/` folder, drag **Job Application Tracker** into Applications, then open it from Applications or Spotlight.
- **Windows:** run `Job Application Tracker Setup 1.2.0.exe` from the `release/` folder (the number matches the version). It adds a desktop and Start menu shortcut.

The app isn't signed with a developer certificate. An installer you built yourself opens normally. If you copy it to another computer, macOS may say it can't check the app: right-click it and choose **Open**, or allow it under **System Settings > Privacy & Security**. Windows may show a SmartScreen warning: click **More info**, then **Run anyway**.

To update later, run `git pull`, `npm install` and the same `dist` command again, then reinstall.

### Option B: run it from the project folder (for development)

```bash
npm install
npm run desktop
```

This starts a local dev server on port 5173 and opens the app window when it's ready. Changes to the code in `src/` show up in the window as you save. Quit the app (Cmd+Q on a Mac) to stop it.

The first time, it also downloads Electron, about 100 MB, so give it a minute or two.

To update, run `git pull` and `npm install`, then `npm run desktop` again.

### App icons

The installers use the icon files in the `build/` folder:

- `build/icon.icns` for the Mac app
- `build/icon.ico` for the Windows app and installer
- `build/icon.png` for the window on Windows and Linux

If they're missing, the app gets Electron's default icon.

### Troubleshooting

- **"Missing packages… Run npm install":** you haven't run `npm install` in this folder yet. Run it after every fresh clone.
- **"You're running Node X, and the desktop app needs Node 22.12 or newer":** install the current LTS from [nodejs.org](https://nodejs.org), then run `rm -rf node_modules && npm install`.
- **"Electron could not be downloaded":** check your internet connection, then run `rm -rf node_modules/electron && npm install`.
- **"Port 5173 is already in use":** another dev server is running, probably from another project. Stop it and run `npm run desktop` again.
- **The app seems to start but no window appears:** look in the Dock or taskbar for an app called Electron. In development, the app runs under that name.

## Your data

Your applications are saved in `~/.job-application-tracker/applications.json`, which is in your home folder. The skill and the desktop app both use this file.

A backup goes into `~/.job-application-tracker/backups/` before every change. To undo a mistake, ask your assistant to "restore my last backup", or use **Settings** in the desktop app.

To keep the data somewhere else, such as a synced folder, set the `JOB_TRACKER_DIR` environment variable to that folder. The skill and `npm run desktop` pick it up from your terminal. An app opened from Applications or the Start menu doesn't see terminal settings, so it always uses the default folder.

Used the desktop app before version 1.2? Your old data is moved over automatically the first time you open the new version.

## Removing everything

Your data lives outside the project folder, so deleting the folder or the app doesn't delete your applications. To remove everything:

- **Your data and backups:** `rm -rf ~/.job-application-tracker` (or the folder you set in `JOB_TRACKER_DIR`).
- **The installed app:** on a Mac, drag **Job Application Tracker** out of Applications. On Windows, uninstall it from **Settings > Apps**.
- **The app's leftover files:** on a Mac, `~/Library/Application Support/Job Application Tracker`. On Windows, `%APPDATA%\Job Application Tracker` or `%APPDATA%\job-application-tracker`. If you used a version before 1.2, this folder also holds the old SQLite database. If you ran `npm run desktop`, also delete the `job-application-tracker` folder next to it.
- **The skill:** `rm -rf ~/.claude/skills/job-application-tracker` (for Claude Code).

## For developers

```bash
npm install
npm test            # run the tests
npm run lint        # check the code style
npm run build       # type-check and build the app into dist/
npm run desktop     # run the app in development
```

All the saving and loading code is in `core/store.js`, and both the skill and the app use it. After you change it, run `npm run build:skill` so the skill gets the updated copy. `npm run build` fails if you forget.

## License

MIT
