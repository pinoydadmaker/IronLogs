# IronLogs — working rules

## Code quality loop (required for all finished code)
When a change is finished, run two subagents in a loop before anything is pushed live:
1. **Code inspector** — analyzes and tests the change (bugs, security, regressions, performance), read-only.
2. **Code fixer/optimizer** — fixes everything the inspector found and optimizes.
3. The inspector re-checks the result. Repeat inspect → fix → re-inspect until the inspector reports
   no critical, high or medium issues and all tests pass. Run at most 2 rounds, then hand off to the
   Gemini "game time" check below (report anything still open in the hand-off).

## Gemini "game time" check (required before every merge)
After the inspector/fixer loop (max 2 rounds), share the code to Gemini for the "game time" double-check:
making sure the code is error-free and running as efficiently as possible. Before merging:
1. Update the Gemini review page (the Claude artifact "IronLogs Gemini Review",
   https://claude.ai/artifact/PtgBVpp7PgFCnYGkfWn8wq) with the exact branch HEAD code (index.html, sw.js,
   manifest.webmanifest) and a "game time" prompt describing what changed and asking Gemini to confirm the
   code is error-free and as efficient as possible (bugs, regressions, security, performance); replace
   everything on it.
2. Ask the user to paste it into Gemini and bring the report back.
3. Have the inspector verify each Gemini finding against the real code; the fixer fixes the real ones; the
   inspector re-checks. If fixes were made, share the fixed code with Gemini again.
4. Merge only once Gemini's game-time check is resolved and the user approves.

Never push to `main` or merge a pull request until the user approves.

## Project notes
- Static site served by GitHub Pages from `main` (https://pinoydadmaker.github.io/IronLogs/), used as an iPhone home-screen app.
- Releasing a change: bump `VERSION` in `sw.js` and the `?v=` number on the `styles.css` link in `index.html` (`APP_VERSION` is read from it) to the same number. `styles.css` and `vendor/chart.umd.js` are requested with `?v=<version>`; the font URL is unversioned (rename the file if the font ever changes).
- New Tailwind classes: `npx tailwindcss@3.4.17 -i src/input.css -o styles.css --minify` and commit `styles.css`.
- New asset files must be added to `APP_SHELL` in `sw.js`.
- User data lives in localStorage (`ironlog_*` keys); never change keys or formats in a way that loses existing data.
