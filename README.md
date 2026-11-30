# IronLogs
personal workout logs

## Features
- Log workouts (sets, reps, weight or bodyweight), daily bodyweight goals and cardio
- History, session volume trends, volume by muscle group and personal records
- **Last time hints**: each exercise shows what you did the last time you logged it; the weight/reps boxes are pre-hinted with those numbers, and **Use last** copies all of last time's sets
- **Rest timer**: starts automatically when you tick a set as done (or tap **Start**), with 1:00 / 1:30 / 2:00 / 3:00 presets, ±15s, a boxing-bell "ding-ding-ding" and a vibration when rest is over
- **Works offline / installable**: after the first visit the app loads with no internet connection and can be added to your home screen
- All data is stored in your browser; use **Export** for backups

## Using it on your phone
Offline mode needs the app served over `https://` (it won't work by opening `index.html` as a file). The free way is GitHub Pages:

1. In the repo on GitHub go to **Settings → Pages**
2. Under **Build and deployment**, pick **Deploy from a branch**, branch `main`, folder `/ (root)`, and save
3. Open `https://<your-username>.github.io/IronLogs/` on your phone once while online
4. Add it to your home screen (iPhone: Share → *Add to Home Screen*; Android/Chrome: menu → *Install app*)

## Releasing a change
When you change the app's files, bump the version number in **two** places (use the same number in both):

- `VERSION` at the top of `sw.js`
- `APP_VERSION` near the top of the `<script>` in `index.html`

Phones pick the new version up the next time the app is opened or brought back to the foreground (a short "Updated — reloading" message appears, and a workout in progress is kept). The version you're running is shown in small text at the bottom of the page (e.g. "IronLog v4").
