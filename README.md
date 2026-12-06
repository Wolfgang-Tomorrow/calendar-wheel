# Calendar Wheel

A circular line-drawing calendar. The year is a wheel: day ticks on the rim, then ISO weeks,
month marks, month segments, seasons, and a hub that shows the selected date. Jan 1 sits at the
bottom. The interactive page turns through any year; Python also draws a static wheel for print.

## Use (iPhone or Mac)
- **Spin through time:** start with a sideways finger move, then keep circling to spin forward
  (clockwise) or back. Lift to stop; the wheel settles on a whole day and the hub follows as you go.
  One circle is 14 days at Day zoom, 49 at Week, 120 at Month, 240 at Season and a year at Year.
  Trackpad: two-finger sideways scroll, 30 px per day; keys ← →.
- **Zoom:** slide up to zoom out, down to zoom in; every 60 px snaps one level (Day, Week, Month,
  Season, Year). Trackpad: two-finger vertical scroll; keys ↑ ↓. Zooming never pans or turns the wheel.
- **Buttons:** ◎ (lower left) jumps to today, + (lower right) opens and closes the detail panel,
  ⚙ (upper left) opens settings. Taps on the wheel do nothing. The panel takes the same swipes.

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
