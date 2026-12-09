/* Écran de veille météo (08/12/2026) : module PUR de l'onglet qui remplace le Live. Aucun stockage, aucun réseau, aucune horloge
 * lue : l'heure est toujours fournie. Il ne calcule AUCUN risque : niveaux, gel et chaussée viennent tels quels du moteur Météo
 * (WeatherWatch.snapshot, tripRisk, tripRoadState). Il ne fait que traduire ces données en scène de ciel, en barres de pluie à 2 h,
 * en libellé de fraîcheur ; Veille 2.0 (09/12/2026) : anneau de pluie 2 h, conseil de départ tiré du nowcast, feux de départ,
 * stations mesurées autour (relais) et ruban de 12 heures. */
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
  // ===== Veille 2.0 (09/12/2026) : horloge-pluie, conseil de départ, feux, stations mesurées, ruban du temps. =====
  const hh = ts => String(ts || '').slice(11, 16);
  const wetP = P => fin(P) && P >= 0.1;
  // Arc de cercle (0° = midi, sens horaire) pour l'anneau de l'horloge-pluie.
  function arc(cx, cy, r, a0, a1) {
    const p = a => { const t = (a - 90) * Math.PI / 180; return (cx + r * Math.cos(t)).toFixed(1) + ' ' + (cy + r * Math.sin(t)).toFixed(1); };
    return 'M' + p(a0) + ' A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + p(a1);
  }
  // Anneau : les 8 quarts d'heure du nowcast (2 h, résolution réelle du modèle : aucun pas inventé), en 8 arcs de 45°.
  // Le départ (« AAAA-MM-JJTHH:MM », heure locale) est placé à son angle s'il tombe dans la fenêtre ; « now » aussi.
  function ring(nc, nowStr, dep) {
    const slots = nc && Array.isArray(nc.slots) ? nc.slots.slice(0, 8) : [];
    if (!slots.length) return { available: false, segs: [], dep: null, now: null };
    const t0 = minOf(slots[0].ts), span = slots.length * 15, ang = t => fin(t0) && fin(t) && t >= t0 && t < t0 + span ? (t - t0) / span * 360 : null;
    const segs = slots.map((s, i) => ({ ts: s.ts, hh: hh(s.ts), P: fin(s.P) ? s.P : null, wet: wetP(s.P), snow: fin(s.S) && s.S > 0, a0: i * 45 + 3, a1: i * 45 + 42 }));
    return { available: true, segs, now: ang(minOf(nowStr)), dep: dep ? ang(minOf(dep)) : null };
  }
  // Même anneau pour une heure future du ruban : la prévision HORAIRE (timeline) répétée sur ses 4 quarts d'heure.
  function hourRing(timeline, i) {
    const rows = Array.isArray(timeline) ? timeline : [], segs = [];
    for (let q = 0; q < 8; q++) { const r = rows[i + Math.floor(q / 4)]; if (!r) break; const P = fin(r.P) ? r.P : null;
      segs.push({ ts: r.t, hh: hh(r.t), P, wet: wetP(P), snow: false, a0: q * 45 + 3, a1: q * 45 + 42 }); }
    return { available: segs.length === 8, segs, now: null, dep: null };
  }
  // Conseil de départ tiré du nowcast SEUL : quand la pluie commence ou cesse autour de l'heure de départ. Rien si le départ est
  // hors des 2 h couvertes ou si la donnée du quart d'heure du départ manque (aucun conseil inventé).
  function departAdvice(nc, dep) {
    const slots = nc && Array.isArray(nc.slots) ? nc.slots.slice(0, 8) : [], d = minOf(dep);
    if (!slots.length || !fin(d)) return null;
    const t0 = minOf(slots[0].ts); if (!fin(t0) || d < t0 || d >= t0 + slots.length * 15) return null;
    const k = Math.floor((d - t0) / 15); if (!fin(slots[k].P)) return null;
    const what = nc.snow ? 'neige' : 'pluie', What = nc.snow ? 'Neige' : 'Pluie';
    if (wetP(slots[k].P)) {
      let j = k; while (j > 0 && wetP(slots[j - 1].P)) j--;
      if (j > 0 && fin(slots[j - 1].P)) return { kind: 'early', at: hh(slots[j].ts), text: 'Pour rester au sec, pars avant ' + hh(slots[j].ts) + ' : la ' + what + ' arrive à ce moment-là.' };
      let e = k; while (e < slots.length && wetP(slots[e].P)) e++;
      if (e < slots.length && fin(slots[e].P)) return { kind: 'later', at: hh(slots[e].ts), text: What + ' à ton départ ; elle cesse vers ' + hh(slots[e].ts) + ' si tu peux attendre.' };
      return { kind: 'wet', at: null, text: What + ' à ton départ, sans accalmie dans les 2 prochaines heures.' };
    }
    const n = slots.findIndex((s, i) => i > k && wetP(s.P));
    return n > 0 ? { kind: 'dry', at: hh(slots[n].ts), text: 'Sec à ton départ ; ' + what + ' attendue vers ' + hh(slots[n].ts) + '.' } : { kind: 'dry', at: null, text: 'Sec à ton départ.' };
  }
  // Grille de départ : 5 feux, un de plus toutes les 10 min dans les 50 dernières minutes ; tous allumés une fois en route.
  function lights(minLeft, active) {
    if (active) return 5; if (!fin(minLeft) || minLeft > 50) return 0;
    return Math.max(0, Math.min(5, 5 - Math.floor(Math.max(0, minLeft) / 10)));
  }
  // Stations mesurées autour (obs.json du relais) : même règle que le recalage du moteur (35 km, mesure de moins de 100 min).
  function stations(list, loc, nowMs, max) {
    if (!loc || !fin(loc.lat) || !fin(loc.lon) || !fin(nowMs)) return [];
    const R = Math.PI / 180, km = s => { const a = Math.sin((s.lat - loc.lat) * R / 2) ** 2 + Math.cos(loc.lat * R) * Math.cos(s.lat * R) * Math.sin((s.lon - loc.lon) * R / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(a)); };
    return Object.values(list || {}).filter(s => s && fin(s.lat) && fin(s.lon) && s.last && fin(s.last.T) && fin(Date.parse(s.last.t))).map(s => ({ id: s.id, name: String(s.name || s.id || 'Station'), km: km(s), ageMin: Math.round((nowMs - Date.parse(s.last.t)) / 60000), T: s.last.T }))
      .filter(s => s.km <= 35 && s.ageMin >= -10 && s.ageMin <= 100).sort((a, b) => a.km - b.km).slice(0, max || 3);
  }
  // Phrase du moment : le conseil actionnable d'abord, puis le départ (niveau du moteur), puis le gel s'il alerte.
  function sentence({ rn, advice, trip, frost }) {
    const parts = [];
    if (advice) parts.push(advice.text);
    else if (rn && rn.available) parts.push(/aucune$/.test(rn.title) ? (/^Neige/.test(rn.title) ? 'Pas de neige' : 'Pas de pluie') + ' dans les 2 prochaines heures.' : rn.title.replace(' · ', ', ') + '.');
    if (trip) parts.push('Départ ' + trip.hh + ' : ' + trip.name.toLowerCase() + (trip.why ? ', ' + trip.why : '') + '.');
    if (frost && !(trip && trip.why && /chaussée|gel/.test(trip.why))) parts.push(frost);
    return parts.join(' ') || 'Rien de particulier à signaler pour le moment.';
  }
  // Même phrase pour une heure future du ruban (prévision horaire : température, temps, pluie, niveau du moteur).
  function hourSentence(row, wxName, lvName) {
    if (!row) return '';
    return 'À ' + hh(row.t).replace(':00', ' h').replace(/^0/, '') + ' : ' + (fin(row.T) ? fr1(row.T) + ' °C' : 'température inconnue') + (wxName ? ', ' + wxName.toLowerCase() : '') +
      (wetP(row.P) ? ', ' + fr1(row.P) + ' mm/h' : '') + (lvName ? '. Route : ' + lvName.toLowerCase() + '.' : '.');
  }
  // Prévision du trajet (09/12/2026) : points du parcours dans l'ordre ({ t, T, P, code, wx }, prévision horaire au passage) et
  // résumé du moteur (summarize : Tmin, TrMin, Pmax, visMin). Aucun nom de lieu : heures et valeurs seulement.
  function tripForecast(pts, sum, dep, arr) {
    const list = (Array.isArray(pts) ? pts : []).filter(x => x && (fin(x.T) || fin(x.P)));
    if (!list.length) return null;
    const line = (lab, at, x) => lab + (at ? ' (' + at + ')' : '') + ' : ' + (fin(x.T) ? fr1(x.T) + ' °C' : 'température inconnue') + (x.wx ? ', ' + String(x.wx).toLowerCase() : '') + (wetP(x.P) ? ', ' + fr1(x.P) + ' mm/h' : '');
    const a = list[0], b = list[list.length - 1], rows = list.length > 1 ? [line('Au départ', hh(dep) || hh(a.t), a), line('À l’arrivée', hh(arr) || hh(b.t), b)] : [line('Sur le trajet', hh(dep) || hh(a.t), a)];
    const v = sum || {}, parts = [];
    if (fin(v.Tmin)) parts.push('mini ' + fr1(v.Tmin) + ' °C');
    if (fin(v.TrMin)) parts.push('chaussée ' + fr1(v.TrMin) + ' °C');
    if (wetP(v.Pmax)) parts.push('pluie jusqu’à ' + fr1(v.Pmax) + ' mm/h');
    if (fin(v.visMin) && v.visMin < 1000) parts.push('brouillard ' + Math.round(v.visMin) + ' m');
    return { rows, route: parts.length ? 'Sur le parcours : ' + parts.join(' · ') : '' };
  }
  // Ruban du temps : 12 heures (la première = maintenant), barre de pluie proportionnelle, niveau du moteur par heure.
  function ribbon(timeline) {
    const rows = (Array.isArray(timeline) ? timeline : []).slice(0, 12), max = Math.max(2.5, ...rows.map(r => fin(r.P) ? r.P : 0));
    return rows.map((r, i) => ({ i, t: r.t, label: i ? String(r.hh || hh(r.t)).slice(0, 2).replace(/^0/, '') + ' h' : 'Maint.', T: fin(r.T) ? r.T : null, P: fin(r.P) ? r.P : null,
      bar: wetP(r.P) ? Math.max(0.12, Math.min(1, r.P / max)) : 0, lv: Number.isInteger(r.lv) ? Math.max(0, Math.min(3, r.lv)) : null, code: fin(r.code) ? r.code : null }));
  }
  return Object.freeze({ phase, scene, rain, freshness, arc, ring, hourRing, departAdvice, lights, stations, sentence, hourSentence, tripForecast, ribbon, fr1 });
})();
