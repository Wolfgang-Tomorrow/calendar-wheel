#!/usr/bin/env python3
"""Generate a circular line-drawing calendar for one year.

The wheel is drawn by Python as SVG in "wheel units" (rim radius 1000, centre at
0,0). Day 1 of the year sits at the bottom; dates run clockwise. Rings from the
outside in: day ticks, ISO weeks, month marks, month segments, seasons, hub.

Usage:
    python3 calendar_wheel.py --app --api /api -o site/index.html   # the live app
    python3 calendar_wheel.py --app -o preview.html                 # no events backend
    python3 calendar_wheel.py --variant clock   -o trial-a-clock.html
    python3 calendar_wheel.py --variant horizon -o trial-b-horizon.html
    python3 calendar_wheel.py --variant side    -o trial-c-side.html
    python3 calendar_wheel.py --svg -o wheel-2027.svg       # static wheel only

The interactive pages are self-contained HTML (SVG + JavaScript) so they run on
an iPhone or a Mac browser with no install.
"""
from __future__ import annotations

import argparse
import base64
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from astro import moon_phases, season_start, sun_times

HERE = Path(__file__).resolve().parent

# Place used for sunrise/sunset and local times (guess: Lisbon; change freely).
PLACE = {"name": "Lisbon", "lat": 38.7223, "lon": -9.1393, "tz": "Europe/Lisbon"}

# Ring radii in wheel units
R_RIM = 1000
R_DAY_IN = 900
R_WEEK_IN = 800
R_MMARK_IN = 740
R_MONTH_IN = 560
R_SEASON_IN = 380

MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday",
            "Saturday", "Sunday"]


# ------------------------------------------------------------------ calendar data
def easter(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return date(year, month, day)


def portugal_holidays(year: int) -> dict[date, tuple[str, str, bool]]:
    """National holidays of Portugal: date -> (Portuguese, English, official)."""
    e = easter(year)
    hol = {
        date(year, 1, 1): ("Ano Novo", "New Year's Day", True),
        e - timedelta(days=47): ("Carnaval", "Carnival (optional, usually observed)", False),
        e - timedelta(days=2): ("Sexta-feira Santa", "Good Friday", True),
        e: ("Páscoa", "Easter Sunday", True),
        date(year, 4, 25): ("Dia da Liberdade", "Freedom Day", True),
        date(year, 5, 1): ("Dia do Trabalhador", "Labour Day", True),
        e + timedelta(days=60): ("Corpo de Deus", "Corpus Christi", True),
        date(year, 6, 10): ("Dia de Portugal", "Portugal Day", True),
        date(year, 8, 15): ("Assunção de Nossa Senhora", "Assumption", True),
        date(year, 10, 5): ("Implantação da República", "Republic Day", True),
        date(year, 11, 1): ("Dia de Todos-os-Santos", "All Saints' Day", True),
        date(year, 12, 1): ("Restauração da Independência", "Restoration of Independence", True),
        date(year, 12, 8): ("Imaculada Conceição", "Immaculate Conception", True),
        date(year, 12, 25): ("Natal", "Christmas Day", True),
    }
    return dict(sorted(hol.items()))


def build_data(year: int) -> dict:
    tz = ZoneInfo(PLACE["tz"])
    first = date(year, 1, 1)
    n_days = (date(year + 1, 1, 1) - first).days
    hol = portugal_holidays(year)

    def doy_of(d: date) -> float:
        return (d - first).days

    def frac_of(dt: datetime) -> float:
        """Fractional day index of a moment, in local time."""
        loc = dt.astimezone(tz)
        return (loc.date() - first).days + (loc.hour * 3600 + loc.minute * 60 + loc.second) / 86400

    # Seasons (astronomical, northern hemisphere)
    marks = [
        ("Winter", season_start(year - 1, "december")),
        ("Spring", season_start(year, "march")),
        ("Summer", season_start(year, "june")),
        ("Autumn", season_start(year, "september")),
        ("Winter", season_start(year, "december")),
        ("Spring", season_start(year + 1, "march")),
    ]
    seasons = []  # full seasons with real start/end
    for (name, start), (_, end) in zip(marks, marks[1:]):
        seasons.append({
            "name": name,
            "start": start.astimezone(tz).isoformat(timespec="minutes"),
            "end": end.astimezone(tz).isoformat(timespec="minutes"),
            "s": max(0.0, frac_of(start)),
            "e": min(float(n_days), frac_of(end)),
            "s_real": frac_of(start), "e_real": frac_of(end),
        })
    # Segment the wheel; winter at both ends is two segments of the year
    season_segments = [s for s in seasons if s["e"] > 0 and s["s"] < n_days]

    # Moon phases
    phases = moon_phases(datetime(year, 1, 1, tzinfo=tz) - timedelta(days=40),
                         datetime(year + 1, 1, 1, tzinfo=tz) + timedelta(days=40))
    phase_names = ["New moon", "First quarter", "Full moon", "Last quarter"]
    news = [t for t, q in phases if q == 0]

    def moon_of(d: date):
        noon = datetime(d.year, d.month, d.day, 12, tzinfo=tz).astimezone(timezone.utc)
        prev = max(t for t in news if t <= noon)
        nxt = min(t for t in news if t > noon)
        age = (noon - prev) / (nxt - prev)
        illum = (1 - math.cos(2 * math.pi * age)) / 2
        return round(age, 4), round(illum * 100)

    events = {}
    for t, q in phases:
        loc = t.astimezone(tz)
        if loc.year == year:
            events[loc.date()] = (q, phase_names[q], loc.strftime("%H:%M"))

    days = []
    for i in range(n_days):
        d = first + timedelta(days=i)
        iy, iw, iwd = d.isocalendar()
        rise, sset = sun_times(d, PLACE["lat"], PLACE["lon"])
        rise_l, set_l = rise.astimezone(tz), sset.astimezone(tz)
        age, illum = moon_of(d)
        h = hol.get(d)
        ev = events.get(d)
        utc_off = int(datetime(d.year, d.month, d.day, 12, tzinfo=tz).utcoffset().total_seconds() // 3600)
        days.append({
            "iso": d.isoformat(), "d": d.day, "m": d.month - 1, "wd": d.weekday(),
            "iy": iy, "iw": iw,
            "rise": rise_l.strftime("%H:%M"), "set": set_l.strftime("%H:%M"),
            "len": round((sset - rise).total_seconds() / 60),
            "moon": age, "illum": illum,
            "phase": [ev[0], ev[1], ev[2]] if ev else None,
            "hol": [h[0], h[1], h[2]] if h else None,
            "utc": utc_off,
        })
    # DST change notes
    for i in range(1, n_days):
        if days[i]["utc"] != days[i - 1]["utc"]:
            # the change happens early on day i (last Sunday of Mar/Oct, 01:00 UTC)
            days[i]["dst"] = ("Clocks go forward one hour (summer time starts)"
                              if days[i]["utc"] > days[i - 1]["utc"]
                              else "Clocks go back one hour (summer time ends)")

    # ISO weeks clipped to the year
    weeks = []
    i = 0
    while i < n_days:
        iy, iw = days[i]["iy"], days[i]["iw"]
        j = i
        while j < n_days and days[j]["iw"] == iw and days[j]["iy"] == iy:
            j += 1
        mon = first + timedelta(days=i) - timedelta(days=days[i]["wd"])
        weeks.append({"iy": iy, "iw": iw, "s": i, "e": j,
                      "mon": mon.isoformat(), "sun": (mon + timedelta(days=6)).isoformat()})
        i = j

    months = []
    for m in range(12):
        s = doy_of(date(year, m + 1, 1))
        e = doy_of(date(year + (m == 11), (m + 1) % 12 + 1, 1))
        months.append({"name": MONTHS[m], "s": s, "e": e})

    return {
        "year": year, "n": n_days, "place": PLACE["name"],
        "days": days, "weeks": weeks, "months": months, "seasons": season_segments,
        "seasonsAll": seasons,
    }


# ------------------------------------------------------------------ SVG geometry
DIRECTION = 1  # 1 = dates run clockwise, -1 = anticlockwise (set per variant)


def ang(data, day_index: float) -> float:
    """Angle in degrees (0 = bottom, positive = clockwise on screen) of a fractional day index."""
    return DIRECTION * day_index / data["n"] * 360.0


def pt(r: float, a: float) -> tuple[float, float]:
    t = math.radians(a)
    return (-r * math.sin(t), r * math.cos(t))


def f(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".") if abs(v) < 1e5 else str(v)


def sector(r0, r1, a0, a1) -> str:
    if a1 < a0:
        a0, a1 = a1, a0
    large = 1 if (a1 - a0) > 180 else 0
    p1, p2, p3, p4 = pt(r1, a0), pt(r1, a1), pt(r0, a1), pt(r0, a0)
    return (f"M{f(p1[0])},{f(p1[1])}A{r1},{r1} 0 {large} 1 {f(p2[0])},{f(p2[1])}"
            f"L{f(p3[0])},{f(p3[1])}A{r0},{r0} 0 {large} 0 {f(p4[0])},{f(p4[1])}Z")


def radial(r0, r1, a) -> str:
    p, q = pt(r0, a), pt(r1, a)
    return f"M{f(p[0])},{f(p[1])}L{f(q[0])},{f(q[1])}"


def label(text, r, a, cls, psi, size=None, extra="") -> str:
    """Text at (r, a), rotated so it reads upright when its angle is turned to psi."""
    x, y = pt(r, a)
    rot = (a - psi) % 360
    sz = f' font-size="{size}"' if size else ""
    return (f'<text class="{cls}" x="{f(x)}" y="{f(y)}" data-a="{f(a)}" data-r="{f(rot)}"'
            f' transform="rotate({f(rot)} {f(x)} {f(y)})"{sz}{extra}>{text}</text>')


def build_svg(data: dict, psi: float, radial_labels: bool = False) -> str:
    """The wheel as SVG elements (no outer <svg>), centred at 0,0."""
    n = data["n"]
    days, weeks, months, seasons = data["days"], data["weeks"], data["months"], data["seasons"]
    out = []

    # weekend shading and holiday tint (fills are the only non-line elements)
    fills = []
    for i, d in enumerate(days):
        if d["wd"] >= 5:
            fills.append(sector(R_DAY_IN, R_RIM, ang(data, i), ang(data, i + 1)))
    out.append(f'<path class="wkend" d="{"".join(fills)}"/>')
    hol = "".join(sector(R_DAY_IN, R_RIM, ang(data, i), ang(data, i + 1))
                  for i, d in enumerate(days) if d["hol"])
    out.append(f'<path class="holfill" d="{hol}"/>')

    # month segment alternate tint, season tint
    for k, m in enumerate(months):
        out.append(f'<path class="mseg m{k} {"odd" if k % 2 else "even"}" '
                   f'd="{sector(R_MONTH_IN, R_MMARK_IN, ang(data, m["s"]), ang(data, m["e"]))}"/>')
    for s in seasons:
        out.append(f'<path class="sseg s-{s["name"].lower()}" '
                   f'd="{sector(R_SEASON_IN, R_MONTH_IN, ang(data, s["s"]), ang(data, s["e"]))}"/>')

    # rings
    rings = "".join(f'<circle r="{r}"/>' for r in (R_DAY_IN, R_WEEK_IN, R_MMARK_IN, R_MONTH_IN, R_SEASON_IN))
    out.append(f'<g class="ring">{rings}</g><circle class="rim" r="{R_RIM}"/>')

    # day ticks: every day short, Mondays longer
    short, mon = [], []
    for i, d in enumerate(days):
        a = ang(data, i)
        if d["d"] == 1:
            continue
        (mon if d["wd"] == 0 else short).append(radial(R_RIM - (40 if d["wd"] == 0 else 22), R_RIM, a))
    out.append(f'<path class="tick" d="{"".join(short)}"/>')
    out.append(f'<path class="tick mon" d="{"".join(mon)}"/>')

    # week boundaries through the week ring
    wb = "".join(radial(R_WEEK_IN, R_DAY_IN, ang(data, w["s"])) for w in weeks)
    out.append(f'<path class="wline" d="{wb}"/>')
    # month boundaries from rim to month-segment inner edge
    mb = "".join(radial(R_MONTH_IN, R_RIM, ang(data, m["s"])) for m in months)
    out.append(f'<path class="mline" d="{mb}"/>')
    # season boundaries (exact moment)
    sb = "".join(radial(R_SEASON_IN, R_MONTH_IN, ang(data, s["s"])) for s in seasons if s["s"] > 0)
    out.append(f'<path class="sline" d="{sb}"/>')
    # year start
    out.append(f'<path class="ystart" d="{radial(R_SEASON_IN, R_RIM + 30, 0)}"/>')

    # moon markers on the rim (outside): full = hollow, new = filled
    moons = []
    for i, d in enumerate(days):
        if d["phase"] and d["phase"][0] in (0, 2):
            x, y = pt(R_RIM + 22, ang(data, i + 0.5))
            moons.append(f'<circle class="moon {"full" if d["phase"][0] == 2 else "new"}" '
                         f'cx="{f(x)}" cy="{f(y)}" r="7"/>')
    out.append(f'<g class="moons">{"".join(moons)}</g>')

    # labels -------------------------------------------------------------
    lab = []
    for i, d in enumerate(days):
        a = ang(data, i + 0.5)
        cls = "dnum" + (" we" if d["wd"] >= 5 else "") + (" hol" if d["hol"] else "")
        lab.append(label(str(d["d"]), 948, a, cls, psi))
        lab.append(label("MTWTFSS"[d["wd"]], 916, a, "dwd" + (" we" if d["wd"] >= 5 else ""), psi))
    out.append(f'<g class="lod-day">{"".join(lab)}</g>')

    lab = []
    for w in weeks:
        a = ang(data, (w["s"] + w["e"]) / 2)
        if w["e"] - w["s"] >= 3:
            lab.append(label(f'W{w["iw"]}', 850, a, "wlab", psi))
    out.append(f'<g class="lod-week">{"".join(lab)}</g>')

    lab = []
    for m in months:
        a = ang(data, m["s"] + 0.5)
        lab.append(label(f'1 {m["name"][:3]}', 770, ang(data, m["s"] + 1.6), "mmark", psi))
    out.append(f'<g class="lod-mmark">{"".join(lab)}</g>')

    lab = []
    for m in months:
        a = ang(data, (m["s"] + m["e"]) / 2)
        lab.append(label(m["name"] if radial_labels else m["name"], 650, a, "mlab", psi))
    for s in seasons:
        if s["e"] - s["s"] < 20:
            continue
        a = ang(data, (s["s"] + s["e"]) / 2)
        lab.append(label(s["name"], 470, a, "slab", psi))
    out.append(f'<g class="lod-big">{"".join(lab)}</g>')
    return "\n".join(out)


# ------------------------------------------------------------------ variants
VARIANTS = {
    "clock": {
        "title": "Wheel 2027 · A Clock",
        "psi": 0,                 # reading window at the bottom (where Jan 1 sits)
        "dir": -1,                # anticlockwise, so dates read left to right in the window
        "snap": "same",           # release snaps to the unit of the zoom level
        "sheet": "top",
        "theme": "clock",
    },
    "horizon": {
        "title": "Wheel 2027 · B Horizon",
        "psi": 180,               # reading window at the top; wheel rises like a horizon
        "dir": 1,
        "snap": "finer",          # release snaps to the next finer unit (days in week view)
        "sheet": "bottom",
        "theme": "horizon",
    },
    "side": {
        "title": "Wheel 2027 · C Side wheel",
        "psi": 270,               # reading window on the right; swipe up/down like a wheel
        "dir": 1,
        "snap": "same",
        "sheet": "left",
        "theme": "side",
    },
}


def build_html(variant: str, year: int) -> str:
    global DIRECTION
    v = VARIANTS[variant]
    DIRECTION = v["dir"]
    data = build_data(year)
    svg = build_svg(data, v["psi"])
    cfg = {"psi": v["psi"], "dir": v["dir"], "snap": v["snap"], "sheet": v["sheet"], "variant": variant,
           "radii": {"rim": R_RIM, "dayIn": R_DAY_IN, "weekIn": R_WEEK_IN,
                     "mmarkIn": R_MMARK_IN, "monthIn": R_MONTH_IN, "seasonIn": R_SEASON_IN}}
    tpl = (HERE / "trials" / "wheel_template.html").read_text()
    css = (HERE / "trials" / f"theme_{v['theme']}.css").read_text()
    js = (HERE / "trials" / "wheel.js").read_text()
    return (tpl.replace("__TITLE__", v["title"])
               .replace("__THEME_CSS__", css)
               .replace("__SVG__", svg)
               .replace("__YEAR__", str(year))
               .replace("__VARIANT__", variant)
               .replace("__DATA__", json.dumps(data, ensure_ascii=False, separators=(",", ":")))
               .replace("__CFG__", json.dumps(cfg))
               .replace("__JS__", js))


def build_static_svg(year: int) -> str:
    global DIRECTION
    DIRECTION = 1
    data = build_data(year)
    body = build_svg(data, 0)
    css = (HERE / "trials" / "theme_clock.css").read_text()
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1060 -1060 2120 2120">'
            f'<style>{css}</style><g class="wheel lod-all">{body}'
            f'<text class="hubyear" x="0" y="40" text-anchor="middle">{year}</text></g></svg>')


def build_app(api: str | None) -> str:
    """The interactive wheel (Clock design) as one self-contained HTML page.

    The page draws the wheel itself in the browser so it can turn through any
    year and show live calendar events; `api` is the events endpoint (None in
    a preview with no backend).
    """
    app = HERE / "app"
    page = (app / "index.html").read_text()
    lib = HERE / "functions" / "_lib"
    shared = "\n".join((lib / f).read_text().replace("export function", "function") for f in ("ics.js", "dups.js"))
    js = "\n".join([(app / "astro.js").read_text(), shared, (app / "embed.js").read_text(), (app / "app.js").read_text()])
    png = lambda f: "data:image/png;base64," + base64.b64encode((app / f).read_bytes()).decode()
    return (page.replace("/*__MOON_NEW__*/", png("moon-new.png")).replace("/*__MOON_FULL__*/", png("moon-full.png"))
                .replace("/*__CSS__*/", (app / "style.css").read_text())
                .replace("/*__CFG__*/", "window.WHEEL_CFG=" + json.dumps({"api": api}) + ";")
                .replace("/*__JS__*/", js))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--variant", choices=sorted(VARIANTS), default="clock")
    ap.add_argument("--year", type=int, default=2027)
    ap.add_argument("--svg", action="store_true", help="write the static wheel as SVG")
    ap.add_argument("--app", action="store_true", help="write the interactive Clock page")
    ap.add_argument("--api", default=None, help="events endpoint for --app, e.g. /api")
    ap.add_argument("-o", "--out", required=True)
    args = ap.parse_args()
    if args.app:
        text = build_app(args.api)
    elif args.svg:
        text = build_static_svg(args.year)
    else:
        text = build_html(args.variant, args.year)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(text, encoding="utf-8")
    print(f"wrote {args.out} ({len(text) // 1024} KB)")


if __name__ == "__main__":
    main()
