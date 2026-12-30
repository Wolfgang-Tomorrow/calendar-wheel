# Calendar Wheel

A circular line-drawing calendar. The year is a wheel: day ticks on the rim, then ISO weeks,
month marks, month segments, seasons, and a hub that shows the selected date. Jan 1 sits at the
bottom. The interactive page turns through any year; Python also draws a static wheel for print.

Try it at https://calendar-wheel.wolfgang-tomorrow.workers.dev. The story behind it, and how it was
built with Claude in a Sunday: [The Wheel of Time, Sort Of](https://wolfgangtomorrow.substack.com/p/the-wheel-of-time-sort-of)
on Wolfgang Tomorrow.

![The Calendar Wheel on a laptop at year zoom: the year as rings of days, months and seasons, multi-day events as colored arcs on the rim, and the detail panel docked on the right](docs/screenshots/wheel-laptop-year.png)

## Use (iPhone or Mac)

![The phone at month zoom in light mode, and one zoom level out in dark mode](docs/screenshots/wheel-phone-month-and-dark.png)

Screenshots use sample events.

- **Spin through time:** drag the wheel round with one finger, or with the mouse on a Mac. Keep circling to spin forward or back. Flick and it keeps turning, slowing like a real dial; touch to stop. It always settles on a whole day and the hub follows as you go.
  One circle is 14 days at Day zoom, 49 at Week, 120 at Month, 240 at Season and a year at Year.
  Trackpad: two-finger sideways scroll turns it the same way (30 px per day at Day zoom, faster when zoomed out); keys ← →.
- **Zoom:** with one finger, as in Apple Maps: double-tap anywhere on the wheel or the panel, keep the finger down on the second tap and slide up to zoom in or down to zoom out, one level per 48 px. Or pinch: every 35% spread or squeeze snaps one level (Day, Week, Fortnight, Month, Two months,
  Season, Year; the phone starts at Week). On a Mac, pinch on the trackpad or scroll up and down; keys ↑ ↓. Zooming never pans or turns the wheel.
- **Add an event (+):** title, all day or start and end time, starting on the selected day, calendar if more than one is visible and editable, and up to two alerts. Dates are picked on two dials, month and day, with a Today button; times on hour and minute dials in quarter hours, with Now; double-tap a time to type it, to the minute. It is saved to iCloud, so it shows up in Apple Calendar too. Times are in the zone of the chosen place. The button sits at the wheel's top right and appears once an iCloud account is connected; Google and iCal links are read-only.
- **Event popup:** tap an event for all its details: calendar, repeat, place, link, alerts, invitees and notes. The small calendar icon at the top left opens it in your calendar app. Web links open in a new browser tab; from the iPhone's Home Screen that is always Safari, as a web page can't pick the default browser there. Scroll up or down on it to roll to the previous or next event: a short scroll springs back, a longer one tips over, and the wheel turns along. Keys ↑ ↓ do the same.
- **Edit and delete:** *Edit* in the popup changes the title, time, alerts, calendar, place and notes; *Delete event* is at the bottom of that form and asks first. For repeating events you choose this one or all (or, deleting, this and all later ones). Moving a series to another day, or changing its repeat rule, is done in Apple Calendar. Events in read-only calendars, Google and iCal links show details only.
- **Alerts:** saved on the event in iCloud, so the iPhone, iPad and Mac show them even when the wheel is closed. Choices run from the start to a week before; all-day events get theirs at 9:00. Alerts set in Apple Calendar show in the form too, and stay unless you change them.
- **Detail panel:** the same at every zoom: week, month, season and year on top; sunrise, sunset, daylight and moon; official high and low water times from the Instituto Hidrográfico for the nearest station to the chosen place (Tavira uses Vila Real de Santo António), fetched through the site's public `/tides`; then the days around the selected one with their events; the selected day is bold in a red box, and the panel follows as you spin.
- **Header above the wheel:** at Season zoom on the phone the week, month, season, sun, moon and tides sit above the wheel, and only the day list scrolls inside it.
- **Multi-day events in the day list:** each runs down the right of the list as a bar in its calendar's color, from its first to its last day, the name along the bar and kept in view while you scroll. Tap it for its details, hold it to open it in your calendar app. Two bars fit side by side on the phone, three on wide screens; any further overlapping event is listed on each of its days instead. At Two months and Season zoom on the phone the bars stand further in and run almost to the wheel at top and bottom.
- **Two months zoom on the phone:** the half of the wheel with the coming months is squeezed to 80% of its width (`SQUEEZE` in app.js), so every month name on that side is on screen. The outer event bar runs up beside the header where there is room.
- **Duplicates:** an event that is in several calendars (same start, and same title or event ID) shows once, from the *Primary calendar* chosen in settings, or else from the first calendar that has it.
- **Past events:** on today or a later day, the wheel's arcs go back 30 days; turn to yesterday or earlier and all past events show.
- **Buttons:** ◎ (lower left) jumps to today, ⚙ (lower right) opens settings. The detail panel is always open;
  tap an event in it for details, hold it to open it in your calendar app. Events that last more than a day show as coloured arcs in the outermost ring, outside the days. Season names slide along their slice to stay on screen. Single taps on the wheel do nothing. The panel takes the same gestures; a tap there waits 0.3 s in case a second one follows.

## Build
```sh
python3 calendar_wheel.py --app --api /api -o site/index.html   # the site (with iCloud events)
python3 calendar_wheel.py --app -o preview.html                 # standalone preview, no events
python3 calendar_wheel.py --svg --year 2027 -o wheel-2027.svg   # static wheel, start of the print version
python3 calendar_wheel.py --variant clock|horizon|side -o x.html # round-1 trial designs
```
`app/` holds the page (index.html, style.css, astro.js, app.js); `calendar_wheel.py` inlines them into
one file. `astro.py` / `app/astro.js` compute seasons and moon phases (Meeus) and sunrise/sunset (NOAA).

## Hosting on Cloudflare (Worker)
Live at https://calendar-wheel.wolfgang-tomorrow.workers.dev. The Worker (`worker/index.js`,
`wrangler.jsonc`) serves the page from `site/` and the calendar API under `/api`. Cloudflare Workers
Builds deploys every push to `main`.

`site/index.html` is generated and committed, so the deploy needs no Python. After changing
anything in `app/` or `functions/_lib/ics.js` or `dups.js`, rebuild it before committing:
`python3 calendar_wheel.py --app --api /api -o site/index.html`

The wheel is public. Calendar data is private: anyone can sign in (Cloudflare Access, email code)
and connect their own calendars, which only they can see. One-time setup in the dashboard:

1. **Storage.** Storage & Databases → KV → Create namespace `calendar-wheel-connections`. Copy its ID
   into `wrangler.jsonc` as `"kv_namespaces": [{ "binding": "CONNECTIONS", "id": "<ID>" }]` (or send
   the ID to Claude). The ID is not a secret.
2. **Sign-in.** Zero Trust → Integrations → Identity providers → Add new identity provider →
   *One-time PIN* (new Zero Trust accounts no longer have it by default; the built-in Cloudflare login
   only admits members of your Cloudflare account, so other people need the email PIN).
   Then Zero Trust → Access → Applications → Add an application → Self-hosted:
   - Public hostname `calendar-wheel.wolfgang-tomorrow.workers.dev`, **path `api`** (only the API is
     protected; the wheel stays public).
   - Login methods: tick *One-time PIN* (and Cloudflare if you like).
   - Policy: Action *Allow*, Include *Everyone* (anyone who proves their email). Use *Emails* to invite only certain people.
   - Save, then copy the application's **Application Audience (AUD) tag** and note your team domain
     (Zero Trust → Settings → Custom Pages, `<team>.cloudflareaccess.com`).
   - Do **not** use the Worker's own "Enable Cloudflare Access" switch: that would hide the whole wheel.
3. **Variables.** Workers & Pages → calendar-wheel → Settings → Variables and Secrets:
   - `ACCESS_TEAM_DOMAIN` (text) = `<team>.cloudflareaccess.com`
   - `ACCESS_AUD` (text) = the AUD tag (can be left out when the Worker's own Access switch protects the whole site)
   - `ENCRYPTION_KEY` (**secret**) = a long random string, e.g. from `openssl rand -base64 48`. Keep a
     copy: if it changes, everyone has to reconnect their calendars.
   `wrangler.jsonc` has `keep_vars`, so deploys don't wipe these.
4. Open the site → ⚙ → Your calendars → Sign in.

The same code also runs on Cloudflare Pages (`functions/` is a Pages Functions folder): build command
as above, output directory `site`, KV binding `CONNECTIONS`.

## Calendars and privacy
- Each person adds an **iCloud account** (Apple ID + an app-specific password from account.apple.com)
  or any **iCal link** (.ics / webcal, e.g. a Google or Outlook "secret address").
- Connections are stored in KV encrypted with AES-GCM, using a key derived from `ENCRYPTION_KEY` and
  the person's email; the KV key is an HMAC of the email. The API checks the Access token's signature
  on every request and only ever opens the signed-in person's own record. Passwords and links are
  never sent back to the browser.
- Whoever holds `ENCRYPTION_KEY` and the KV data (the site owner) could in principle decrypt them, so
  tell people to use app-specific passwords, which they can revoke at any time.
- **Events live on the device.** The page keeps every event in the browser's storage (IndexedDB),
  shows them the moment it opens, and works out repeating events itself, so turning to another year
  needs no network.
- **Sync sends only changes.** The phone tells the server what it already has (per calendar: iCloud's
  change tag and sync token; per iCal link: its ETag and a hash). For iCloud an unchanged calendar
  costs one request; changed ones return only new, edited and deleted events (CalDAV
  sync-collection). An iCal link is downloaded again only when it has changed.
- iCloud can't push changes to a web page, so the page syncs when it opens, every 15 minutes (or
  hourly, or only by hand, in settings) and on **Refresh now**. Nothing about events is stored on
  the server.
- **New, changed and deleted events** go through the server to iCloud and are not kept there. The API only
  writes to calendars that iCloud lists for the person's own account. An edit reads the event fresh, changes only
  what was edited, and is refused if someone else changed it at that moment (`functions/_lib/editevent.js`).
  The page shows the result at once, checks with iCloud straight away and again half a minute later, and until then
  keeps its own version if a sync still answers with the older one.

## Claude and Duet
The Worker is also a connector for Claude at `/mcp`, so Claude and Duet can show the wheel in the chat, list
events, add events with alerts to iCloud calendars ("remind me" becomes an alert that rings on the iPhone), and set
the alerts of events already there. They can't delete events or change anything else about them.

- **Connect:** in Claude, Customize › Connectors › Add custom connector, address
  `https://calendar-wheel.wolfgang-tomorrow.workers.dev/mcp`. Sign in as on the wheel, then press Allow.
- **Disconnect:** the wheel's settings › Connected assistants, or remove the connector in Claude.
- **Privacy:** each person's Claude reaches only that person's calendars. The Worker is its own OAuth server
  (`functions/_lib/oauth.js`): the consent page is under `/api`, behind Cloudflare Access; only Claude's own
  callback addresses are accepted; tokens are sealed with a key derived from `ENCRYPTION_KEY`, and KV holds one
  small record per connection. Events pass through to Claude when asked for and are not stored here.
- The page saves its display settings (primary and hidden calendars, place, seasons) encrypted on the server,
  so Claude shows the same wheel. `app/embed.js` runs the page inside the chat.
- `/?date=2027-03-14&zoom=season` opens the wheel at a date and zoom.

No extra Cloudflare setup is needed: `/mcp`, `/oauth/*` and `/.well-known/*` must stay outside Access.

## API (functions/)
`GET /api/me` · `POST /api/connections` (iCloud, Google secret iCal address, or any iCal link) · `DELETE /api/connections/:id` · `POST /api/sync` ·
`POST`, `PUT`, `DELETE /api/events` (add, change, delete an event in an iCloud calendar) ·
`GET /api/login` · `GET /api/logout` · `PUT /api/prefs` · `/api/assistants` · `/api/oauth/authorize`.
For Claude: `/mcp`, `/oauth/register`, `/oauth/token`, `/.well-known/oauth-*`.
Public, no sign-in: `GET /tides?port=21&start=YYYY-MM-DD` (one week of official tide times, cached a week).
`functions/_lib/ics.js` reads iCalendar data and expands repeating events (RRULE, EXDATE, moved instances);
the build also puts it in the page, which does the expanding on the device.

## License
MIT. See [LICENSE](LICENSE). The moon pictures (`app/moon-*.png`) are made by `tools/make_moons.py` from the
lunar map in [CesiumJS](https://github.com/CesiumGS/cesium) (Apache License 2.0, © CesiumJS Contributors), modified.
