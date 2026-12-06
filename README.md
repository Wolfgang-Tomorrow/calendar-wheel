# Calendar Wheel

A circular line-drawing calendar. The year is a wheel: day ticks on the rim, then ISO weeks,
month marks, month segments, seasons, and a hub that shows the selected date. Jan 1 sits at the
bottom. The interactive page turns through any year; Python also draws a static wheel for print.

## Use (iPhone or Mac)
- **Swipe sideways** (trackpad: two-finger sideways scroll, keys ← →): move through time, always in
  whole days at every zoom level. The red cursor rests on the selected day.
- **Swipe up / down** (trackpad: two-finger vertical scroll, keys ↑ ↓): zoom out / in. Zoom levels are
  Day, Week, Month, Season and Year. Zooming never pans or turns the wheel.
- **Tap** a day, week, month or season on the wheel to jump to it; tap the hub for the year.
- **◎** (lower left) jumps to today. **+** (lower right) shows the detail panel, which follows the
  zoom level and takes the same swipes. **⚙** (upper left) opens settings.

## Build
```sh
python3 calendar_wheel.py --app --api /api -o site/index.html   # the site (with iCloud events)
python3 calendar_wheel.py --app -o preview.html                 # standalone preview, no events
python3 calendar_wheel.py --svg --year 2027 -o wheel-2027.svg   # static wheel, start of the print version
python3 calendar_wheel.py --variant clock|horizon|side -o x.html # round-1 trial designs
```
`app/` holds the page (index.html, style.css, astro.js, app.js); `calendar_wheel.py` inlines them into
one file. `astro.py` / `app/astro.js` compute seasons and moon phases (Meeus) and sunrise/sunset (NOAA).

## Hosting on Cloudflare Pages
1. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick this repository.
2. Build command: `python3 calendar_wheel.py --app --api /api -o site/index.html` · Output directory: `site`.
3. Settings → Variables and secrets → add **secrets** `ICLOUD_USER` (Apple ID email) and
   `ICLOUD_APP_PASSWORD` (create an app-specific password at account.apple.com → Sign-In and Security).
4. Zero Trust → Access → Applications → add a self-hosted app for the site's domain, allowing only your
   email. `functions/api/events.js` refuses to serve events without Access in front.

Every push to `main` redeploys.

## iCloud sync
iCloud can't push changes to a web page, so the page asks `/api/events` when it opens, every hour
(15 minutes or manual in settings) and when you tap **Refresh now**. The function reads all your
calendars over CalDAV, expands repeating events, and caches the answer for 10 minutes.
