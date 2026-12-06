"""Astronomy helpers for the calendar wheel: seasons, moon phases, sunrise/sunset.

Algorithms: Jean Meeus, "Astronomical Algorithms" (ch. 27 equinoxes/solstices,
ch. 49 moon phases) and the NOAA sunrise equation. Accuracy is about a minute
for seasons, a few minutes for moon phases and about a minute for sun times.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone, date

J2000 = 2451545.0
UNIX_JD = 2440587.5
DELTA_T_SECONDS = 69.0  # TT - UT, close enough for 2020s


def jd_to_utc(jde: float) -> datetime:
    """Convert a Julian Ephemeris Day (TT) to a UTC datetime."""
    secs = (jde - UNIX_JD) * 86400.0 - DELTA_T_SECONDS
    return datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=secs)


def _sin(d):
    return math.sin(math.radians(d))


def _cos(d):
    return math.cos(math.radians(d))


# ---------------------------------------------------------------- seasons
_SEASON_TERMS = [
    (485, 324.96, 1934.136), (203, 337.23, 32964.467), (199, 342.08, 20.186),
    (182, 27.85, 445267.112), (156, 73.14, 45036.886), (136, 171.52, 22518.443),
    (77, 222.54, 65928.934), (74, 296.72, 3034.906), (70, 243.58, 9037.513),
    (58, 119.81, 33718.147), (52, 297.17, 150.678), (50, 21.02, 2281.226),
    (45, 247.54, 29929.562), (44, 325.15, 31555.956), (29, 60.93, 4443.417),
    (18, 155.12, 67555.328), (17, 288.79, 4562.452), (16, 198.04, 62894.029),
    (14, 199.76, 31436.921), (12, 95.39, 14577.848), (12, 287.11, 31931.756),
    (12, 320.81, 34777.259), (9, 227.73, 1222.114), (8, 15.45, 16859.074),
]

_SEASON_POLY = {
    "march": (2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057),
    "june": (2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030),
    "september": (2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078),
    "december": (2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032),
}


def season_start(year: int, which: str) -> datetime:
    """UTC moment of the equinox/solstice ('march','june','september','december')."""
    a, b, c, d, e = _SEASON_POLY[which]
    y = (year - 2000) / 1000.0
    jde0 = a + b * y + c * y**2 + d * y**3 + e * y**4
    t = (jde0 - J2000) / 36525.0
    w = 35999.373 * t - 2.47
    dl = 1 + 0.0334 * _cos(w) + 0.0007 * _cos(2 * w)
    s = sum(A * _cos(B + C * t) for A, B, C in _SEASON_TERMS)
    return jd_to_utc(jde0 + 0.00001 * s / dl)


# ---------------------------------------------------------------- moon phases
def _moon_phase_jde(k: float) -> float:
    t = k / 1236.85
    jde = (2451550.09766 + 29.530588861 * k + 0.00015437 * t**2
           - 0.000000150 * t**3 + 0.00000000073 * t**4)
    e = 1 - 0.002516 * t - 0.0000074 * t**2
    m = 2.5534 + 29.10535670 * k - 0.0000014 * t**2
    mp = 201.5643 + 385.81693528 * k + 0.0107582 * t**2
    f = 160.7108 + 390.67050284 * k - 0.0016118 * t**2
    om = 124.7746 - 1.56375588 * k + 0.0020672 * t**2
    frac = round((k - math.floor(k)) * 4) / 4.0
    if frac in (0.0, 0.5):
        if frac == 0.0:
            c = (-0.40720 * _sin(mp) + 0.17241 * e * _sin(m) + 0.01608 * _sin(2 * mp)
                 + 0.01039 * _sin(2 * f) + 0.00739 * e * _sin(mp - m)
                 - 0.00514 * e * _sin(mp + m) + 0.00208 * e * e * _sin(2 * m))
        else:
            c = (-0.40614 * _sin(mp) + 0.17302 * e * _sin(m) + 0.01614 * _sin(2 * mp)
                 + 0.01043 * _sin(2 * f) + 0.00734 * e * _sin(mp - m)
                 - 0.00515 * e * _sin(mp + m) + 0.00209 * e * e * _sin(2 * m))
        c += (-0.00111 * _sin(mp - 2 * f) - 0.00057 * _sin(mp + 2 * f)
              + 0.00056 * e * _sin(2 * mp + m) - 0.00042 * _sin(3 * mp)
              + 0.00042 * e * _sin(m + 2 * f) + 0.00038 * e * _sin(m - 2 * f)
              - 0.00024 * e * _sin(2 * mp - m) - 0.00017 * _sin(om))
    else:
        c = (-0.62801 * _sin(mp) + 0.17172 * e * _sin(m) - 0.01183 * e * _sin(mp + m)
             + 0.00862 * _sin(2 * mp) + 0.00804 * _sin(2 * f) + 0.00454 * e * _sin(mp - m)
             + 0.00204 * e * e * _sin(2 * m) - 0.00180 * _sin(mp - 2 * f)
             - 0.00070 * _sin(mp + 2 * f) - 0.00040 * _sin(3 * mp)
             - 0.00034 * e * _sin(2 * mp - m) + 0.00032 * e * _sin(m + 2 * f)
             + 0.00032 * e * _sin(m - 2 * f) - 0.00017 * _sin(om))
        w = (0.00306 - 0.00038 * e * _cos(m) + 0.00026 * _cos(mp)
             - 0.00002 * _cos(mp - m) + 0.00002 * _cos(mp + m) + 0.00002 * _cos(2 * f))
        c += w if frac == 0.25 else -w
    return jde + c


def moon_phases(start: datetime, end: datetime):
    """List of (utc datetime, phase index 0=new 1=first quarter 2=full 3=last)."""
    years = start.year + (start.timetuple().tm_yday / 365.25)
    k = math.floor((years - 2000) * 12.3685) - 2
    out = []
    while True:
        for q in range(4):
            when = jd_to_utc(_moon_phase_jde(k + q / 4.0))
            if when > end:
                return out
            if when >= start:
                out.append((when, q))
        k += 1


# ---------------------------------------------------------------- sunrise / sunset
def sun_times(d: date, lat: float, lon: float):
    """(sunrise_utc, sunset_utc) as datetimes, NOAA algorithm, zenith 90.833."""
    jd = (datetime(d.year, d.month, d.day, 12, tzinfo=timezone.utc).timestamp() / 86400.0
          + UNIX_JD)

    def solar(jd_):
        t = (jd_ - J2000) / 36525.0
        l0 = (280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360
        m = 357.52911 + t * (35999.05029 - 0.0001537 * t)
        e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
        c = (_sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t))
             + _sin(2 * m) * (0.019993 - 0.000101 * t) + _sin(3 * m) * 0.000289)
        true_long = l0 + c
        omega = 125.04 - 1934.136 * t
        app_long = true_long - 0.00569 - 0.00478 * _sin(omega)
        eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
        eps = eps0 + 0.00256 * _cos(omega)
        decl = math.degrees(math.asin(_sin(eps) * _sin(app_long)))
        y = math.tan(math.radians(eps / 2)) ** 2
        eqt = 4 * math.degrees(
            y * _sin(2 * l0) - 2 * e * _sin(m) + 4 * e * y * _sin(m) * _cos(2 * l0)
            - 0.5 * y * y * _sin(4 * l0) - 1.25 * e * e * _sin(2 * m))
        return decl, eqt

    decl, eqt = solar(jd)
    cos_ha = (_cos(90.833) / (_cos(lat) * _cos(decl)) - math.tan(math.radians(lat))
              * math.tan(math.radians(decl)))
    ha = math.degrees(math.acos(max(-1, min(1, cos_ha))))
    noon_min = 720 - 4 * lon - eqt
    base = datetime(d.year, d.month, d.day, tzinfo=timezone.utc)
    return (base + timedelta(minutes=noon_min - 4 * ha),
            base + timedelta(minutes=noon_min + 4 * ha))
