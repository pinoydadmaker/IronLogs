# IronLogs
personal workout logs

## Features
- Log workouts (sets, reps, weight or bodyweight), daily bodyweight goals and cardio
- **Daily bodyweight goals**: +10 / +20 / +25 / Add collect reps as *pending* (shown in amber on each goal, kept even if the app is closed); tap the amber **Log** button to add them to today. Pending reps left from an earlier day are logged to that day automatically
- History, session volume trends, volume by muscle group and personal records
- **Last time hints**: each exercise shows what you did the last time you logged it; the weight/reps boxes are pre-hinted with those numbers, and **Use last** copies all of last time's sets
- **Rest timer**: each exercise has its own rest time — pick 1:00 / 1:30 / 2:00 / 3:00 right under the exercise name, or tap **Start** there. With "Auto-start when a set is checked" (in Session Details) on, ticking a set starts that exercise's rest. The time you pick is remembered per exercise for your next workout. ±15s, a boxing-bell "ding-ding-ding" and a vibration when rest is over (vibration on Android)
- **Bell over your music**: the rest bell plays over your music without pausing it. It can't be heard when your phone is on silent; the red REST OVER banner still shows (tap it to stop a ringing bell). The app shows the same note under the rest timer settings
- **Rest-over notification** (Session Details, off until you turn it on): when a rest ends while you're in another app or the phone is locked, you get a notification with the phone's notification sound (not on silent). iOS pauses web apps in the background, so the app tells its small push service (`push/`) how long the rest has left, and the service sends the notification at that moment; it's called off when you skip the rest or are back in the app as it ends (the bell rings there instead). Coming back after the notification went off shows REST OVER without ringing the bell again. Turning the switch off also removes the phone's push address. Needs the Home Screen app on iOS 16.4 or newer. Only the time left and the phone's push address are sent, no workout data; the service deletes them a day after the last rest
- **Keep screen on during rests** (Session Details, on by default): the phone doesn't auto-lock while a rest counts down or REST OVER is showing, since iOS pauses web apps while the phone is locked (pressing the lock button still locks it)
- **Works offline / installable**: after the first visit the app loads with no internet connection and can be added to your home screen
- All data is stored in your browser; use **Export** for backups. A workout you're in the middle of is saved as you go, so it survives the app being closed
- **New app icon on iPhone**: iOS never updates the icon of an app already on the Home Screen, so older installs show a one-time card in the Log tab explaining how to get it (Export → remove the app → add it again from Safari → Import). New installs never see it
- Fast and private: everything (styles, font, charts, icons) is served from this site — no CDNs or third-party requests

## Using it on your phone
Offline mode needs the app served over `https://` (it won't work by opening `index.html` as a file). The free way is GitHub Pages:

1. In the repo on GitHub go to **Settings → Pages**
2. Under **Build and deployment**, pick **Deploy from a branch**, branch `main`, folder `/ (root)`, and save
3. Open `https://<your-username>.github.io/IronLogs/` on your phone once while online
4. Add it to your home screen (iPhone: Share → *Add to Home Screen*; Android/Chrome: menu → *Install app*)

## Releasing a change
When you change the app's files, bump the version number in **two** places (use the same number in both):

- `VERSION` at the top of `sw.js`
- the `?v=` number on the `styles.css` link in the `<head>` of `index.html` (e.g. `styles.css?v=15`); the page reads its version from there

Phones pick the new version up the next time the app is opened or brought back to the foreground (a short "Updated — reloading" message appears, and a workout in progress is kept). The version you're running is shown in small text at the bottom of the page (e.g. "IronLogs v15").

## Changing styles (Tailwind)
The page is styled with [Tailwind CSS](https://tailwindcss.com) classes, but there is no Tailwind script in the page any more: the CSS is pre-built into `styles.css` (much faster on a phone). `styles.css` only contains the classes that appear in `index.html`, so **if you add a Tailwind class that isn't used anywhere yet, rebuild it** (needs [Node.js](https://nodejs.org)):

```
npx tailwindcss@3.4.17 -i src/input.css -o styles.css --minify
```

(or `npm run build:css`). Commit the updated `styles.css` together with your `index.html` change and bump the version as described above. Editing text, logic or reusing classes that already appear in `index.html` needs no rebuild.

## Files
- `index.html` — the whole app (markup + script)
- `sw.js` — service worker (offline + updates)
- `styles.css` — generated from `src/input.css` + `tailwind.config.js`; don't edit by hand
- `fonts/` — Inter variable font (Latin), SIL Open Font License (`fonts/LICENSE-Inter-OFL.txt`)
- `vendor/chart.umd.js` — Chart.js 4.4.1 (MIT, `vendor/LICENSE-chart.js.md`), loaded only when the Volume & PRs tab is opened
- `push/` — the push service for the rest-over notification: a Cloudflare Worker (`push/src/worker.js`, Web Push sending in `push/src/webpush.js`, no libraries). Deploy from that folder with `npx wrangler@4 deploy`; its private signing key is the Worker secret `VAPID_PRIVATE_JWK` (never in the repo), and its public key is in `push/wrangler.toml` and in `index.html` (`PUSH_PUBLIC_KEY`). It runs at `https://ironlogs-push.ironlogs.workers.dev` (`PUSH_URL` in `index.html`, also in its Content-Security-Policy) and allows 30 requests a minute per IP address. Not part of the app files (not in `APP_SHELL`)
- Icons are inlined SVGs from [Lucide](https://lucide.dev) 0.460.0 (ISC, `vendor/LICENSE-lucide-icons.txt`)
