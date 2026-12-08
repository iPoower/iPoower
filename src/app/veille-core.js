/* Écran de veille météo (08/12/2026) : module PUR de l'onglet qui remplace le Live. Aucun stockage, aucun réseau, aucune horloge
 * lue : l'heure est toujours fournie. Il ne calcule AUCUN risque : niveaux, gel et chaussée viennent tels quels du moteur Météo
 * (WeatherWatch.snapshot, tripRisk, tripRoadState). Il ne fait que traduire ces données en scène de ciel, en barres de pluie à 2 h,
 * en libellé de fraîcheur et en points de courbe sur 12 h. */
const VeillePure = (() => {
  const fin = v => typeof v === 'number' && Number.isFinite(v);
  const minOf = ts => typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(ts) ? Date.parse(ts.slice(0, 16) + ':00Z') / 60000 : NaN;
  const pad = n => String(n).padStart(2, '0');
  const hm = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const fr1 = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',').replace(/^-/, '−');
  // Codes WMO (Open-Meteo) : neige 71-77 et 85-86, pluie 51-67, 80-82 et orages 95-99, brouillard 45-48.
  const SNOW = new Set([71, 73, 75, 77, 85, 86]), RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]), FOG = new Set([45, 48]);
  // Moment de la journée à l'heure locale du lieu (« AAAA-MM-JJTHH:MM »), d'après le lever et le coucher du jour même.
  // Sans lever ni coucher connus : repères fixes 7 h / 18 h. Aube et crépuscule : 45 min de part et d'autre.
  function phase(now, sunrise, sunset) {
    const t = minOf(now); if (!fin(t)) return 'day';
    const day = now.slice(0, 10), rise = minOf(sunrise) || minOf(day + 'T07:00'), set = minOf(sunset) || minOf(day + 'T18:00');
    if (Math.abs(t - rise) <= 45) return 'dawn';
    if (Math.abs(t - set) <= 45) return 'dusk';
    return t > rise && t < set ? 'day' : 'night';
  }
  // Scène du ciel : ce qui tombe ou masque (neige, pluie, brouillard) l'emporte sur la couverture nuageuse.
  // clouds : part du ciel couverte (0 à 1), qui fixe le nombre de nuages dessinés.
  function scene(x) {
    const v = x || {}, code = fin(v.code) ? v.code : null, cloud = fin(v.cloud) ? Math.max(0, Math.min(100, v.cloud)) / 100 : code == null ? 0.3 : code <= 1 ? 0.1 : code === 2 ? 0.45 : 0.8;
    const kind = SNOW.has(code) || fin(v.snow) && v.snow > 0 ? 'snow' : RAIN.has(code) || fin(v.P) && v.P >= 0.1 ? 'rain'
      : FOG.has(code) || fin(v.vis) && v.vis < 1000 ? 'fog' : cloud >= 0.6 ? 'cloudy' : 'clear';
    return { kind, clouds: kind === 'rain' || kind === 'snow' ? Math.max(cloud, 0.7) : cloud };
  }
  // Pluie des 2 prochaines heures (8 pas de 15 min) à partir du nowcast du moteur ({ slots, nowWet, startIn, stopAt, snow }).
  function rain(nc) {
    if (!nc || !Array.isArray(nc.slots) || !nc.slots.length) return { available: false, title: 'Pluie dans les 2 prochaines heures : donnée indisponible', bars: [] };
    const slots = nc.slots.slice(0, 8), what = nc.snow ? 'Neige' : 'Pluie', max = Math.max(2.5, ...slots.map(s => fin(s.P) ? s.P : 0));
    const bars = slots.map(s => { const P = fin(s.P) ? s.P : null; return { ts: s.ts, hh: String(s.ts).slice(11, 16), P, dry: P == null || P < 0.1, h: P == null ? 0 : Math.max(0.05, Math.min(1, P / max)) }; });
    const peak = Math.max(...bars.map(b => b.P || 0));
    const title = nc.nowWet ? what + ' en cours' + (nc.stopAt ? ' · jusqu’à ' + nc.stopAt : ' pendant les 2 prochaines heures')
      : fin(nc.startIn) ? what + ' dans ' + nc.startIn + ' min · jusqu’à ' + fr1(peak) + ' mm/h' : what + ' dans les 2 prochaines heures : aucune';
    return { available: true, title, bars, wet: !!nc.nowWet || fin(nc.startIn) };
  }
  // Fraîcheur : l'app relance la météo d'elle-même toutes les « everyMs » quand la page est visible (lifecycle, AUTO_MS).
  // fetchedAt et nowMs en millisecondes ; mode = mode du snapshot (LIVE, CACHE, HORS LIGNE, EXPIRÉ / INDISPONIBLE, DÉMO).
  function freshness({ fetchedAt, nowMs, everyMs, mode, fresh }) {
    if (!fin(fetchedAt) || !fin(nowMs)) return { late: true, frac: 1, text: 'Aucune donnée météo reçue · nouvel essai automatique' };
    const age = Math.max(0, nowMs - fetchedAt), ageMin = Math.floor(age / 60000), every = fin(everyMs) && everyMs > 0 ? everyMs : 5 * 60e3;
    if (/DÉMO/.test(mode || '')) return { late: false, frac: 1, text: 'Données de démonstration' };
    if (/HORS LIGNE/.test(mode || '')) return { late: true, frac: 1, text: 'Hors ligne · données de ' + hm(fetchedAt) + ' (il y a ' + ageMin + ' min)' };
    if (!fresh) return { late: true, frac: 1, text: 'Données de ' + hm(fetchedAt) + ' (il y a ' + ageMin + ' min) · nouvel essai automatique' };
    const left = Math.max(0, Math.ceil((every - age) / 60000));
    return { late: false, frac: Math.max(0, Math.min(1, age / every)), text: 'Mis à jour à ' + hm(fetchedAt) + (left ? ' · prochaine vers ' + hm(fetchedAt + every) : ' · actualisation en cours') };
  }
  // Courbe des 12 prochaines heures (timeline du snapshot : { t, hh, T, P, pp }) dans un cadre W × H.
  // Les trous (T absente) coupent la courbe ; aucune valeur n'est inventée.
  function curve(timeline, W, H) {
    const rows = (Array.isArray(timeline) ? timeline : []).slice(0, 13), ts = rows.filter(r => fin(r.T)).map(r => r.T);
    if (!ts.length || !(W > 0) || !(H > 0)) return null;
    const L = 14, R = 14, T = 24, B = 50, lo = Math.min(...ts) - 1, hi = Math.max(...ts) + 1, n = rows.length;
    const x = i => L + (W - L - R) * (n > 1 ? i / (n - 1) : 0.5), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    let d = '', gap = true;
    rows.forEach((r, i) => { if (!fin(r.T)) { gap = true; return; } d += (gap ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(r.T).toFixed(1) + ' '; gap = false; });
    const step = W < 520 ? 3 : 2;
    const points = rows.map((r, i) => ({ x: x(i), y: fin(r.T) ? y(r.T) : null, T: fin(r.T) ? r.T : null, label: i % step === 0, hh: i ? String(r.hh || String(r.t).slice(11, 16)).slice(0, 2) + 'h' : 'maint.',
      P: fin(r.P) ? r.P : null, bar: fin(r.P) && r.P >= 0.1 ? Math.min(28, 6 + r.P * 12) : 0 }));
    return { d: d.trim(), points, zero: lo < 0 && hi > 0 ? y(0) : null, base: H - 20, W, H };
  }
  return Object.freeze({ phase, scene, rain, freshness, curve, fr1 });
})();
