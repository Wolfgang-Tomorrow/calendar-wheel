// Astronomy for the calendar wheel (JavaScript port of astro.py).
// Meeus, "Astronomical Algorithms": ch. 27 equinoxes/solstices, ch. 49 moon phases.
// NOAA sunrise equation. All results are UTC milliseconds.
const Astro = (() => {
  const J2000 = 2451545.0, UNIX_JD = 2440587.5, DT = 69; // TT-UT seconds
  const rd = d => d * Math.PI / 180, sin = d => Math.sin(rd(d)), cos = d => Math.cos(rd(d));
  const jdToMs = jde => ((jde - UNIX_JD) * 86400 - DT) * 1000;

  const TERMS = [[485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
    [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
    [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
    [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
    [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
    [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074]];
  const POLY = [
    [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
    [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030],
    [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
    [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032]];
  // q: 0 March equinox, 1 June solstice, 2 September equinox, 3 December solstice
  function season(year, q) {
    const [a, b, c, d, e] = POLY[q], y = (year - 2000) / 1000;
    const jde0 = a + b * y + c * y * y + d * y ** 3 + e * y ** 4, t = (jde0 - J2000) / 36525;
    const w = 35999.373 * t - 2.47, dl = 1 + 0.0334 * cos(w) + 0.0007 * cos(2 * w);
    let s = 0; for (const [A, B, C] of TERMS) s += A * cos(B + C * t);
    return jdToMs(jde0 + 0.00001 * s / dl);
  }

  function phaseJde(k) {
    const t = k / 1236.85;
    const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * t * t - 0.00000015 * t ** 3 + 0.00000000073 * t ** 4;
    const e = 1 - 0.002516 * t - 0.0000074 * t * t;
    const m = 2.5534 + 29.1053567 * k - 0.0000014 * t * t;
    const mp = 201.5643 + 385.81693528 * k + 0.0107582 * t * t;
    const f = 160.7108 + 390.67050284 * k - 0.0016118 * t * t;
    const om = 124.7746 - 1.56375588 * k + 0.0020672 * t * t;
    const q = Math.round((k - Math.floor(k)) * 4) % 4;
    let c;
    if (q === 0 || q === 2) {
      c = q === 0
        ? -0.4072 * sin(mp) + 0.17241 * e * sin(m) + 0.01608 * sin(2 * mp) + 0.01039 * sin(2 * f) + 0.00739 * e * sin(mp - m) - 0.00514 * e * sin(mp + m) + 0.00208 * e * e * sin(2 * m)
        : -0.40614 * sin(mp) + 0.17302 * e * sin(m) + 0.01614 * sin(2 * mp) + 0.01043 * sin(2 * f) + 0.00734 * e * sin(mp - m) - 0.00515 * e * sin(mp + m) + 0.00209 * e * e * sin(2 * m);
      c += -0.00111 * sin(mp - 2 * f) - 0.00057 * sin(mp + 2 * f) + 0.00056 * e * sin(2 * mp + m) - 0.00042 * sin(3 * mp)
        + 0.00042 * e * sin(m + 2 * f) + 0.00038 * e * sin(m - 2 * f) - 0.00024 * e * sin(2 * mp - m) - 0.00017 * sin(om);
    } else {
      c = -0.62801 * sin(mp) + 0.17172 * e * sin(m) - 0.01183 * e * sin(mp + m) + 0.00862 * sin(2 * mp) + 0.00804 * sin(2 * f)
        + 0.00454 * e * sin(mp - m) + 0.00204 * e * e * sin(2 * m) - 0.0018 * sin(mp - 2 * f) - 0.0007 * sin(mp + 2 * f)
        - 0.0004 * sin(3 * mp) - 0.00034 * e * sin(2 * mp - m) + 0.00032 * e * sin(m + 2 * f) + 0.00032 * e * sin(m - 2 * f) - 0.00017 * sin(om);
      const w = 0.00306 - 0.00038 * e * cos(m) + 0.00026 * cos(mp) - 0.00002 * cos(mp - m) + 0.00002 * cos(mp + m) + 0.00002 * cos(2 * f);
      c += q === 1 ? w : -w;
    }
    return jde + c;
  }
  // [{ms, q}] q: 0 new, 1 first quarter, 2 full, 3 last quarter, between two UTC ms
  function phases(fromMs, toMs) {
    const yrs = 1970 + fromMs / 31557600000;
    let k = Math.floor((yrs - 2000) * 12.3685) - 2;
    const out = [];
    for (;;) {
      for (let q = 0; q < 4; q++) {
        const ms = jdToMs(phaseJde(k + q / 4));
        if (ms > toMs) return out;
        if (ms >= fromMs) out.push({ ms, q });
      }
      k++;
    }
  }

  // sunrise/sunset UTC ms for the UTC calendar date of dayMs (00:00 UTC), zenith 90.833
  function sun(dayMs, lat, lon) {
    const jd = (dayMs + 43200000) / 86400000 + UNIX_JD, t = (jd - J2000) / 36525;
    const l0 = ((280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360 + 360) % 360;
    const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const c = sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + sin(2 * m) * (0.019993 - 0.000101 * t) + sin(3 * m) * 0.000289;
    const omega = 125.04 - 1934.136 * t, app = l0 + c - 0.00569 - 0.00478 * sin(omega);
    const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * cos(omega);
    const decl = Math.asin(sin(eps) * sin(app)) * 180 / Math.PI;
    const y = Math.tan(rd(eps / 2)) ** 2;
    const eqt = 4 * 180 / Math.PI * (y * sin(2 * l0) - 2 * e * sin(m) + 4 * e * y * sin(m) * cos(2 * l0) - 0.5 * y * y * sin(4 * l0) - 1.25 * e * e * sin(2 * m));
    const cosHa = cos(90.833) / (cos(lat) * cos(decl)) - Math.tan(rd(lat)) * Math.tan(rd(decl));
    const ha = Math.acos(Math.max(-1, Math.min(1, cosHa))) * 180 / Math.PI;
    const noon = 720 - 4 * lon - eqt;
    return { rise: dayMs + (noon - 4 * ha) * 60000, set: dayMs + (noon + 4 * ha) * 60000 };
  }
  return { season, phases, sun };
})();
