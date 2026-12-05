// Vues 3D de l'onglet Live (Embarquée, Hélico, Ensemble) · calculs purs, sans DOM ni horloge ni réseau.
// Repère : x vers l'est, z vers le sud (même sens que le plan 2D, nord en haut), y vers le haut, 1 unité = 1 mètre.
// Le tracé et les distances viennent de l'itinéraire réel (LiveBroadcast.circuit) ; le décor (arbres, villages,
// champs) est fictif et tiré d'un générateur pseudo-aléatoire initialisé par le tracé : même trajet, même décor.
const Live3DPure = (() => {
  const finite = Number.isFinite, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  // Tracé rééchantillonné tous les `step` mètres : position, fraction de distance de l'itinéraire, tangente unitaire.
  function path(c, step) {
    if (!c || !Array.isArray(c.xy) || c.xy.length < 2 || !Array.isArray(c.f)) return null;
    const st = finite(step) && step > 0 ? step : 10, pts = [];
    let carry = 0;
    for (let i = 1; i < c.xy.length; i++) {
      const a = c.xy[i - 1], b = c.xy[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(len > 0)) continue;
      for (let s = carry; s < len; s += st) {
        const u = s / len;
        pts.push({ x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, f: c.f[i - 1] + (c.f[i] - c.f[i - 1]) * u });
      }
      carry = (carry - len) % st; if (carry < 0) carry += st;
    }
    const z = c.xy[c.xy.length - 1]; pts.push({ x: z[0], z: z[1], f: 1 });
    if (pts.length < 2) return null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      pts[i].tx = (b.x - a.x) / l; pts[i].tz = (b.z - a.z) / l;
    }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    return { pts, step: st, box: [x0, z0, x1, z1] };
  }
  // Indice du point du tracé à la fraction de distance f (recherche dichotomique, f croissant).
  function indexAt(P, f) {
    const t = clamp(finite(f) ? f : 0, 0, 1); let lo = 0, hi = P.pts.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.pts[m].f <= t) lo = m; else hi = m; }
    return lo;
  }
  // Position de la voiture et cap lissé (moyenne de la tangente sur `look` mètres devant) : la caméra ne tremble pas.
  function frameAt(P, f, look) {
    if (!P) return null;
    const i = indexAt(P, f), a = P.pts[i], b = P.pts[Math.min(P.pts.length - 1, i + 1)], span = b.f - a.f, u = span > 0 ? clamp((f - a.f) / span, 0, 1) : 0;
    const n = Math.max(1, Math.round((finite(look) ? look : 60) / P.step));
    let hx = 0, hz = 0; for (let k = i; k <= Math.min(P.pts.length - 1, i + n); k++) { hx += P.pts[k].tx; hz += P.pts[k].tz; }
    const l = Math.hypot(hx, hz) || 1;
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, tx: a.tx, tz: a.tz, hx: hx / l, hz: hz / l, index: i };
  }
  // Caméras : position et point visé. az = rotation ajoutée par l'utilisateur (glisser), en radians autour de la cible.
  // Ensemble : vue plongeante (30° de la verticale) dont la distance est calculée pour que tout le tracé tienne dans la zone
  // libre de l'écran (fit.frac = part de la hauteur non couverte par les encarts, fit.aspect = largeur / hauteur, fit.fov en degrés).
  function camera(mode, fr, box, az, fit, pts) {
    const r = finite(az) ? az : 0, rot = (x, z) => [x * Math.cos(r) - z * Math.sin(r), x * Math.sin(r) + z * Math.cos(r)];
    if (mode === 'ens' || !fr) {
      const [x0, z0, x1, z1] = box, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, o = fit || {}, tan = Math.tan((finite(o.fov) ? o.fov : 50) * Math.PI / 360);
      // Étendue du tracé vue depuis la caméra tournée de az (repère écran : u horizontal, v vers le haut de l'écran).
      let hu = 200, hv = 200; const list = pts && pts.length ? pts : [{ x: x0, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }, { x: x1, z: z0 }];
      for (let i = 0, k = Math.max(1, Math.floor(list.length / 240)); i < list.length; i += k) { const dx = list[i].x - cx, dz = list[i].z - cz; hu = Math.max(hu, Math.abs(dx * Math.cos(r) + dz * Math.sin(r))); hv = Math.max(hv, Math.abs(-dx * Math.sin(r) + dz * Math.cos(r))); }
      const tilt = 30 * Math.PI / 180, frac = clamp(finite(o.frac) ? o.frac : 1, .3, 1), asp = clamp(finite(o.aspect) ? o.aspect : 1, .3, 4);
      const dist = 1.1 * Math.max(hv * Math.cos(tilt) / (tan * frac), hu / (tan * asp)) + hv * Math.sin(tilt);
      const [dx, dz] = rot(0, dist * Math.sin(tilt));
      return { pos: [cx + dx, dist * Math.cos(tilt), cz + dz], look: [cx, 0, cz], near: Math.max(5, dist / 200), far: dist * 4 + 4000, dist };
    }
    if (mode === 'heli') {
      const [dx, dz] = rot(-fr.hx * 110, -fr.hz * 110);
      return { pos: [fr.x + dx, 70, fr.z + dz], look: [fr.x + fr.hx * 40, 0, fr.z + fr.hz * 40], near: 2, far: 9000 };
    }
    // Embarquée : au-dessus et derrière le toit, regard loin devant dans l'axe lissé de la route.
    const [dx, dz] = rot(-fr.hx * 9.5, -fr.hz * 9.5);
    return { pos: [fr.x + dx, 3.4, fr.z + dz], look: [fr.x + fr.hx * 60, 1, fr.z + fr.hz * 60], near: 1, far: 6000 };
  }
  // Grille d'accès rapide aux points du tracé (cellule `cell` mètres) et distance minimale à la route.
  function grid(P, cell) {
    const g = new Map(), c = cell || 60;
    P.pts.forEach(p => { const k = Math.floor(p.x / c) + ',' + Math.floor(p.z / c); if (!g.has(k)) g.set(k, []); g.get(k).push(p); });
    return { g, c };
  }
  function nearRoad(G, x, z, d) {
    const r = Math.ceil(d / G.c), cx = Math.floor(x / G.c), cz = Math.floor(z / G.c);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const L = G.g.get((cx + i) + ',' + (cz + j)); if (!L) continue;
      for (const p of L) if (Math.hypot(p.x - x, p.z - z) < d) return true;
    }
    return false;
  }
  // Générateur reproductible (mulberry32) et empreinte d'une chaîne (FNV-1a).
  function seed(text) { let h = 2166136261; for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function prng(s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // Arbres fictifs : bosquets le long du tracé (bande de 25 à 600 m), jamais sur la route ni dans les villages.
  function trees(P, G, rnd, n, avoid) {
    const out = [], villages = avoid || [];
    for (let k = 0, tries = 0; out.length < n && tries < n * 8; tries++) {
      const p = P.pts[Math.floor(rnd() * P.pts.length)], side = rnd() < .5 ? -1 : 1, off = 25 + rnd() * rnd() * 575;
      const x = p.x - p.tz * off * side + (rnd() - .5) * 40, z = p.z + p.tx * off * side + (rnd() - .5) * 40;
      if (nearRoad(G, x, z, 16) || villages.some(v => Math.hypot(v.x - x, v.z - z) < v.r)) continue;
      out.push({ x, z, s: .75 + rnd() * .6, kind: rnd() < .35 ? 1 : 0 }); k++;
    }
    return out;
  }
  // Maisons fictives autour du départ et de l'arrivée : rangées le long de la route, à 14–60 m du bord, orientées vers elle.
  function houses(P, G, rnd, at, n) {
    const out = [], i0 = indexAt(P, at), span = Math.round(700 / P.step);
    for (let tries = 0; out.length < n && tries < n * 10; tries++) {
      const i = clamp(i0 + Math.round((rnd() - .5) * 2 * span), 0, P.pts.length - 1), p = P.pts[i], side = rnd() < .5 ? -1 : 1, off = 14 + rnd() * 46;
      const x = p.x - p.tz * off * side, z = p.z + p.tx * off * side;
      if (nearRoad(G, x, z, 11) || out.some(h => Math.hypot(h.x - x, h.z - z) < 13)) continue;
      out.push({ x, z, a: Math.atan2(p.tx, p.tz), w: 7 + rnd() * 5, d: 8 + rnd() * 4, h: 5 + rnd() * 3 });
    }
    return out;
  }
  // Hauteur du soleil (degrés) à l'instant UTC donné, au lieu (lat, lon) : formules NOAA simplifiées (≈ 0,5° près).
  function sunElevation(utcMs, lat, lon) {
    if (!finite(utcMs) || !finite(lat) || !finite(lon)) return null;
    const d = utcMs / 86400000 + 2440587.5 - 2451545, g = (357.529 + .98560028 * d) * Math.PI / 180, q = 280.459 + .98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * Math.PI / 180, e = (23.439 - .00000036 * d) * Math.PI / 180;
    const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = ((gmst * 15 + lon) * Math.PI / 180) - ra, la = lat * Math.PI / 180;
    return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) * 180 / Math.PI;
  }
  // Ambiance du ciel d'après la hauteur du soleil : nuit (< −6°), aube/crépuscule, jour ; inconnue = crépuscule neutre.
  function sky(el) {
    const k = el == null ? .45 : clamp((el + 6) / 14, 0, 1);
    const mix = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
    return { k, top: mix([14, 22, 48], [86, 146, 214]), horizon: mix([46, 56, 84], [196, 214, 230]), ground: mix([44, 60, 46], [92, 128, 70]), sun: clamp((el == null ? 5 : el) / 30, 0, 1) };
  }
  return Object.freeze({ path, indexAt, frameAt, camera, grid, nearRoad, seed, prng, trees, houses, sunElevation, sky });
})();
