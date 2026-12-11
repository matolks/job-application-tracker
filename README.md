# Job Application Tracker

Keep track of every job you apply to just by telling your AI assistant. Say "I applied to Stripe for Backend Engineer" and it's logged. Ask "how's my job search going?" and you get a summary.

Everything stays on your computer.

![Main](Screenshots/Main.png)

## What you need

- An AI assistant that can use skills and run on your computer, such as [Claude Code](https://claude.com/claude-code)
- [Node.js](https://nodejs.org) 18 or newer

## Install

Copy the `skill/job-application-tracker` folder into your assistant's skills folder. For Claude Code, that's:

```bash
cp -r skill/job-application-tracker ~/.claude/skills/
```

## Use it

Just talk normally. For example:

- "I applied to Stripe for Backend Engineer, remote, with a cover letter."
- "Datadog rejected me."
- "Save this job for later: https://example.com/jobs/123"
- "How's my job search going this month?"
- "Mark anything I haven't heard back from in 30 days as ghosted."
- "Check my email and log any applications I forgot to add." (only if your assistant can read your email)

Each application has a status: **Saved**, **Applied**, **Accepted**, **Rejected** or **Ghosted**.

## Your data

Your applications are saved in a folder called `.job-application-tracker` in your home folder. A backup is made automatically before every change, so if something goes wrong you can say "restore my last backup."

## Optional: desktop app

If you'd rather see your applications in a window, there's also a desktop app. It uses the same data, so anything your assistant logs shows up there straight away.

To build it, install Node.js and run:

```bash
npm install
npm run dist:win   # Windows: the installer appears in release/
npm run dist:mac   # Mac: the installer appears in release/
```

Used the desktop app before version 1.2? Your old data is moved over automatically the first time you open the new version.

## For developers

```bash
npm install
npm test          # run the tests
npm run desktop   # run the desktop app in development
```

All the saving and loading code is in `core/store.js`, and both the skill and the app use it. After you change it, run `npm run build:skill` so the skill gets the updated copy.

## License

MIT
