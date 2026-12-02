# AGENTS.md — workout-log (public)

Shared instructions for any AI agent working in this repo (Claude, Gemini/Antigravity, etc.).
CLAUDE.md only points here. This file is the single source of truth for the project.

Last updated: 2026-12-02

## Overview
This repo (Shanedwyer312/workout-log) holds Shane's personal workout tracker, a rebuild of the old BodySpace app he misses.
The app is called **SetRep** (written with a capital R). It was previously called Iron Log.
Shane's training goals live in the private repo Shanedwyer312/workout-data (`goals.md`), not here.

### Name vs. app ID
- Visible app name: **SetRep**. This can be changed any time without affecting data.
- Android app ID: **`com.shanedwyer.workoutlog`**. This is permanent. Never change it: a different ID makes
  Android treat it as a new app, so updates won't install over the old one and data is lost.
- The repo name `workout-log` is neutral on purpose so the visible name can change later.

## Working rules
- Keep explanations plain.
- Push changes straight to this repo. Don't hand over files to copy and paste.
- Test changes in a real browser before pushing (pushes go live on his phone right away).
- Bump `APP_VERSION` in `index.html` on every push (shown at the bottom of the Backup screen) so Shane can
  confirm his phone has the latest version.
- This repo is public: never commit personal data, backups, photos, or training numbers.
- Shane isn't an app developer and works on a Windows PC. Prefer setups where he doesn't install or run build tools himself.

## Current state
### What it does today
- Workout logging and saved routines
- Body stats
- Progress photos (with side-by-side compare, auto line-up, and share)
- Machine swap mid-workout, and a shareable "Workout done" summary card
- A weekly muscle map, colored by effective sets per muscle (weighted by how heavy each set was)

### Current stage: web app first
- The repo is public and served by GitHub Pages (main branch, root folder) at
  https://shanedwyer312.github.io/workout-log/ — every push updates it within a minute or two.
- Shane uses it on his phone via Chrome → "Add to Home screen".

## How it's built
- Files: `index.html` (the whole app), `sw.js` (offline copy; bump `CACHE` name when adding files to it),
  `manifest.webmanifest` (home-screen install), `icons/` (`icon-source.png` is the 1254px master: Shane's ChatGPT fist-and-dumbbell, traced by `tools/retrace-icon.py` onto ultraviolet #4f2bd0 with the wrist slit filled and the art shrunk to fit Android's circle crop; resize it for the PNGs. Chrome 144+ only picks up a new home-screen icon when the icon FILE NAME changes, so bump the -vN suffix in the names (manifest, sw.js, index.html) whenever the icon changes), `fonts/` (bundled so it works offline).
- Data lives in the browser's IndexedDB database `setrep` (stores: meta, workouts, stats, photos, blobs).
  A small `Local` layer in `index.html` stands in for the old Claude storage API.
- Backup button (top right) exports one JSON file with everything, photos included, and imports it back
  (import replaces all data). This is how data moves from the web version into the Android app later.
- The repo is public: never commit personal data, backups or photos.
- Coach (in `index.html`): double progression per exercise. `exSet()` = rep range + weight jump (defaults 8–12,
  +5 lb upper / +10 lb lower), editable per exercise from the exercise history sheet. `coachFor()` = target,
  `setMark()` = PR / REP / ▲ = ▼ per set, `summarize()` = the "Workout done" screen.
- Exercise order (2026-12-02): `orderCtx()` marks an exercise "after" when something logged earlier in the same workout
  shares a primary muscle (flat after incline). Earlier = `item.at` (time the first set was logged, set by `stampAt()`),
  else list order for older workouts. `coachFor(ex,w,idx)` compares like with like (fresh vs fresh, after vs after); with no
  matching history it falls back to the latest and sets `adj`, which hides ▼ marks. Stall check only uses same-order sessions.
  Sync payload has `afterSameMuscle` per exercise.
- Logging boxes show LAST TIME's numbers (same-order session) as faint placeholders, not the target. The target lives
  only in the 🎯 coach line ("Fill target" copies it in). Shane found targets inside the boxes confusing.
- Sync: Backup screen → "Sync for weekly report". The upload key is stored only in IndexedDB meta `sync` (never in
  backups/exports). After workouts/stats/routine changes the app PUTs `data/setrep-data.json` (numbers only, no
  photos) to the PRIVATE repo Shanedwyer312/workout-data and reads `reports/latest.md` back to show on the Week tab.
  The weekly report itself is written by a scheduled Claude task following workout-data's AGENTS.md.
- Bodyweight: a set with no weight entered is a bodyweight set (stored as null, shown as "BW" via `fmtW()`/`isBW()`).
- Muscle map scoring (`setIntensity()` / `muscleLoad()`): each set = role (primary 1, secondary 0.5) × intensity.
  Intensity compares the set to Shane's top weight on that exercise over the 8 weeks up to that day:
  90%+ = 1.0, 70–90% = 0.8, lighter = 0.5; bodyweight = 0.7; ×0.8 for 1–3 reps. Deliberately NOT raw pounds
  (hard sets build muscle similarly across loads; raw pounds would make legs always outscore arms).
  The sync payload (version 2) sends `bodyweight` and `intensity` per set so the weekly report matches.
- Exercise library: `LIB` in `index.html` (primary vs. secondary muscles feed the scoring above).
  To promote one of Shane's custom exercises into `LIB`, add the entry plus its name(s) to `LIB_ALIASES`;
  `mergeCustomIntoLib()` moves his matching custom exercise (workouts, routines, settings) over on next app start
  and on import, so history stays attached and nothing double counts.
  The library has ~160 exercises (heavy on machines/cables, lats and legs). Picker search uses `exMatch()`:
  every word must match and gym shorthand works (`EX_SYN`: db, bb, hs, rdl, ohp, lpd…).
  Bodyweight lifts (no weight) are tracked by reps: the coach's stall check uses total reps for them.
- Machine swap (⇄ on an exercise): `swapCandidates()` ranks stand-ins by shared main muscles, same movement
  (`MOVES` word groups: press/row/curl…), and whether Shane has logged it (`lastDone()`). Sets already finished
  stay on the original exercise and the rest move to the new one, so each machine's history stays accurate.
- Summary card: `makeCard()` draws the "Workout done" numbers on a 1080×1350 PNG; `shareFile()` uses Android's
  share menu (`navigator.share` with files), falling back to a download. Also reachable from a saved workout
  ("Summary & share card"). In the Capacitor app this will need the Share plugin.
- Weekly summary document: Week tab → "Weekly summary" button (any week you're viewing) draws a tall paper-style PNG
  (`weekDocData()` numbers → `makeWeekDoc()` canvas; body maps drawn from `BODY_VIEWS` via `bodyDocSVG()`), shown in a sheet
  with Share (`shareFile()`) and Save image. Built fully on the phone, no network. `maybeSundayDoc()` opens it once
  automatically the first time the app is opened on a Sunday (meta key `wkdocAuto` remembers the week). A web app can't run
  in the background, so "Sunday" means "first open on Sunday". It is separate from Claude's written weekly report (Week tab card).
  `summarize()`/`coachFor()` skip the workout in `S.edit?.id`, so `weekDocData()` sets `S.edit={id}` per workout while computing.
- Saved weekly summaries: every generated summary's NUMBERS (not the picture, ~1-2 KB/week) are saved in IndexedDB meta as
  `wkdoc:<monday ymd>` (`saveWkdoc()`, `loadWkdocs()`, `S.wkdocs`). The image is redrawn from the saved numbers, so old weeks
  stay as they were even if workouts are edited later. They ride along with Backup/Export/Import (meta). `backfillWkdocs()`
  runs after app start and fills in every completed past week that has none (and finalizes ones saved while "in progress").
  Week tab → "Past summaries" lists them; tap one to open it, pick two → Compare (`sheetWkCmp()`: totals, both body maps,
  per-muscle bars). Not saved: anything for weeks with no sets.
- Photo quality: `shrink()` keeps photos ≤2560px (JPEG/PNG/WebP) byte-for-byte; bigger ones are scaled to 2560px
  once at 92% JPEG. Never re-save stored photos.
- Photo line-up: `vendor/mediapipe-pose/` (MediaPipe Pose, Apache-2.0, ~22 MB in repo, ~16 MB actually loaded)
  is loaded only when two photos are compared. `detectPose()` saves nose/shoulder/hip positions on the photo record
  as `align`; `alignMath()` moves/scales/tilts the newer photo ON SCREEN (CSS, `cqw` units) to match the older one,
  by shoulder-mid→hip-mid, or nose→shoulder-mid when hips aren't reliable. Shoulder width is never used (it grows).
  Tilt correction is capped at 12°. Nothing in the photo files changes. "Share side-by-side" draws a new JPEG.
  `sw.js` keeps vendor/ in its own cache (`VENDOR_CACHE`) so app updates don't force a re-download.
- Muscle map: the body shapes come from `tools/muscle-map/source.png`, a color-coded chart (one flat color per
  muscle group, made with ChatGPT). `tools/muscle-map/trace.py source.png out.js` traces it into the
  `BODY_VIEWS` block in `index.html` (front/back: outline, skin areas, muscle regions, detail lines).
  To change the body, make a new chart with the same colors and re-run the tracer. The dark "sculpted"
  look (shading, glow, heat colors) is all CSS/SVG styling in `index.html`, separate from the shapes.
- Look (2026-11-29): dark theme has a purple glow + faint grain on the page, lit-edge cards, glowing buttons, frosted tab/top bars.
  All driven by CSS variables (`--page-bg`, `--card-bg`, `--card-hi`, `--btn-bg`, `--btn-glow`, `--inset`, `--grain`, `--frost`)
  set in the two dark blocks; the light theme leaves them plain. Keep effects faint (gym lighting, battery, offline size).
- Exercise thumbnails: `exThumb(id)` crops the muscle map (`THUMB_VIEW` picks front/back + crop per main muscle) with primary
  muscle lit red, secondary orange. Used in the picker, swap list, logging card and the History/detail sheet.
- Exercise demo photos: `EX_PHOTOS` (exercise id → photo count) + files `exercises/<id>/0.jpg`, `1.jpg` (start/end position).
  170 of 162 LIB exercises have photos, sourced from free-exercise-db (licensed). 500px wide, JPEG quality 80, ~11 MB total.
  `exPhotoHTML(id)` renders a tap-to-flip photo in the detail/history sheet. `sw.js` caches them in `EX_CACHE` (cache-first,
  download-once, separate from app updates). 11 exercises have no photo match (Captain's Chair, Hammer Strength machines,
  Low-to-High Cable Fly, Nordic, Pendlay Row, Pendulum Squat, Side Plank, Chest-Supported DB Row).

## Decisions & why
- **Web app first, Android app later.** No build step: every push reaches his phone in a minute or two. Data moves over later with Export → Import.
- **Name SetRep, repo name neutral, app ID permanent.** See "Name vs. app ID" above.
- **Muscle map scored by relative intensity, not raw pounds.** Hard sets build muscle similarly across loads; raw pounds would make legs always outscore arms. Details in "How it's built".
- **A set with no weight = bodyweight set** (shown as "BW"), tracked by reps.
- **Logging boxes show last time's numbers, not the target.** Shane found targets inside the boxes confusing; the target lives in the coach line.
- **Weekly report via a private data repo.** The app syncs numbers to workout-data, a scheduled task writes the report there, and the app shows it on the Week tab.
- **Photo tools never degrade photo quality.** Line-up is done on screen only; stored photos are never re-saved.

## Ruled out
- **Rest timer** — Shane doesn't want one in the app.
- **Scoring muscles by raw pounds lifted** — see Decisions; it overweights leg work.
- **Targets shown inside the logging boxes** — confusing; replaced by last time's numbers.
- **In-app social (sharing photos with friends/groups)** — not now; his own photo line-up came first.

## Open questions / next up
- Progress-photo ghost overlay (planned after auto line-up).

### The plan (Android app, later)
- Android only. The goal is a standalone app installed on his phone, ideally as a downloadable APK.
- An AI agent should be able to keep making updates easily, the same way the setlist app works:
  the agent edits this repo and pushes, and the phone picks up the new version.
- No build tools on Shane's PC (for example, GitHub Actions builds the APK on each push). Explain choices plainly.
- Capacitor app shell around the web app.
- GitHub Actions builds the APK on every push and publishes it on the repo's Releases page, where Shane installs it.
- One permanent signing key, so each update installs over the old version without losing data.
  The repo is public, so the key must live only in GitHub Actions secrets, never in the repo.
- All data stored on the phone (IndexedDB), photos included, with Export / Import backup buttons.
- Fully offline.

- When converting: the backup export currently downloads through the browser; inside the Android app it will
  need Capacitor's Filesystem/Share plugins instead. Shane moves his data over with Export → Import.

## History
`index.html` started as a Claude artifact that saved through Claude's artifact runtime. That was replaced with
on-device storage (IndexedDB) plus Export/Import, and it now works fully offline.
