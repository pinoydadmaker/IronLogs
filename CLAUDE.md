# IronLogs — working rules

## Code quality pass (required for all finished code)
When a change is finished, run two subagents ONCE before anything is pushed live:
1. **Code inspector** — analyzes and tests the change (bugs, security, regressions, performance), read-only.
2. **Code fixer/optimizer** — fixes everything the inspector found and optimizes.
One pass only (inspect → fix, no re-inspect round); then hand off to the Gemini "game time" check below,
listing anything still open.

## Gemini "game time" check (required before every merge)
After that one pass, Gemini is the inspector and Claude (the main session) is the finisher. The goal: the
code is error-free and running as efficiently as possible.
1. Update the Gemini review page (the Claude artifact "IronLogs Gemini Review",
   https://claude.ai/artifact/PtgBVpp7PgFCnYGkfWn8wq) with the exact branch HEAD code (index.html, sw.js,
   manifest.webmanifest) and a "game time" prompt describing what changed and asking Gemini to confirm the
   code is error-free and as efficient as possible (bugs, regressions, security, performance); replace
   everything on it.
2. Ask the user to paste it into a NEW Gemini chat and bring the report back (a report that quotes code
   no longer in HEAD is a stale/duplicate reply: ask for a fresh run instead of acting on it).
3. Claude, as finisher, verifies each Gemini finding against the real code, fixes the real ones (with
   tests), and explains any finding that is not real.
4. If fixes were made, update the page with the fixed code and send it back to Gemini to re-inspect;
   repeat until Gemini reports clean.
5. Merge only once Gemini's check is clean and the user approves.

Never push to `main` or merge a pull request until the user approves.

## Project notes
- Static site served by GitHub Pages from `main` (https://pinoydadmaker.github.io/IronLogs/), used as an iPhone home-screen app.
- Releasing a change: bump `VERSION` in `sw.js` and the `?v=` number on the `styles.css` link in `index.html` (`APP_VERSION` is read from it) to the same number. `styles.css` and `vendor/chart.umd.js` are requested with `?v=<version>`; the font URL is unversioned (rename the file if the font ever changes).
- New Tailwind classes: `npx tailwindcss@3.4.17 -i src/input.css -o styles.css --minify` and commit `styles.css`.
- New asset files must be added to `APP_SHELL` in `sw.js`.
- User data lives in localStorage (`ironlog_*` keys); never change keys or formats in a way that loses existing data.
