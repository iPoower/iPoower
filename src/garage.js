/* Garage : projection PURE des voitures déjà enregistrées.
 * Une source de vérité : S.cars + tyreState() ; aucune donnée mécanique inventée,
 * ni stockage hors de la fiche, ni diagnostic OBD. Les dates sont celles déclarées.
 */
'use strict';
const Garage = (() => {
  const str = x => typeof x === 'string' ? x.trim() : '';
  const val = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
  const validDate = x => /^\d{4}-\d{2}-\d{2}$/.test(str(x));
  // Relevés du compteur EN VIGUEUR : un relevé corrigé ou annulé n'est jamais effacé ; un marqueur { d, km, void: 1 }
  // l'annule. La synchronisation fusionne les relevés par union : le marqueur se propage comme un relevé, sans perte.
  const odoKey = o => o.d + '|' + o.km;
  function odoLive(list) {
    const a = Array.isArray(list) ? list : [], voided = new Set(a.filter(o => o && o.void).map(odoKey));
    return a.filter(o => o && !o.void && !voided.has(odoKey(o)));
  }
  // Remplace le relevé EN VIGUEUR d'un jour (correction, saisie du jour) : l'ancien est annulé par marqueur, jamais retiré.
  // km null = annulation seule. Retourne une nouvelle liste triée ; la liste reçue n'est jamais modifiée.
  function odoReplace(list, day, km) {
    const a = Array.isArray(list) ? list.slice() : [];
    const live = odoLive(a).filter(o => o.d === day), keep = km != null && live.some(o => o.km === km);
    live.filter(o => km == null || o.km !== km).forEach(o => a.push({ d: o.d, km: o.km, void: 1 }));
    if (km != null && !keep) a.push({ d: day, km });
    return a.sort((x, y) => String(x.d).localeCompare(String(y.d)) || (x.void ? 1 : 0) - (y.void ? 1 : 0));
  }
  function overview(cars, activeId, stateFor) {
    if (!Array.isArray(cars)) return [];
    const used = new Set();
    return cars.filter(car => car && typeof car === 'object').map((car, index) => {
      const key = str(car.id) || 'car-' + index;
      if (used.has(key)) return null;
      used.add(key);
      const t = car.tire || {}, p = car.plan || {};
      const state = typeof stateFor === 'function' ? stateFor(car) : null;
      const readings = odoLive(car.odo)
        .filter(x => x && val(x.km) != null && validDate(x.d))
        .slice().sort((a, b) => String(a.d).localeCompare(String(b.d)));
      const last = readings.length ? readings[readings.length - 1] : null;
      const mounted = state && state.active;
      const lastPressure = state && state.pressure && state.pressure.check;
      const plan = !!p.on && t.type !== 'winter' ? {
        model: [str(p.brand), str(p.model)].filter(Boolean).join(' ') || null,
        size: str(p.size) || null,
        eta: validDate(p.etaFrom) ? p.etaFrom : null,
        etaTo: validDate(p.etaTo) ? p.etaTo : null,
        appointment: validDate(p.appointmentDate) ? p.appointmentDate : null,
        estimate: validDate(p.date) ? p.date : null,
        ordered: validDate(p.ordered) ? p.ordered : null,
        confirmed: !!p.appointmentConfirmed
      } : null;
      return {
        id: key, name: str(car.name) || str(car.short) || 'Voiture ' + (index + 1),
        short: str(car.short) || str(car.name) || 'Voiture ' + (index + 1),
        spec: str(car.spec), active: key === activeId,
        silhouette: silhouette(car),
        quality: state && Array.isArray(state.quality) ? state.quality.filter(q => q && ['Modèle exact', 'DOT', 'Profondeur', 'Pression'].includes(q.k)).map(q => ({ label: str(q.k), text: str(q.txt) })) : [],
        odo: last ? { km: last.km, date: last.d, source: 'USER_ENTERED' } : null,
        tyre: mounted ? {
          type: mounted.label,
          model: state.model && [str(state.model.brand), str(state.model.model)].filter(Boolean).join(' ') || null,
          size: str(t.size) || null,
          tread: state.tread && val(state.tread.mm) != null ? { mm: state.tread.mm, estimated: !!state.tread.est, date: state.tread.date || null } : null,
          pressure: state.pressure && val(state.pressure.target) != null ? { bar: state.pressure.target, checked: lastPressure && lastPressure.date || null,
            measured: lastPressure && (val(lastPressure.av) != null || val(lastPressure.ar) != null) ? { av: val(lastPressure.av), ar: val(lastPressure.ar) } : null,
            axles: state.pressure.axles && { ...state.pressure.axles } } : null,
          dot: state.dot && state.dot.txt || null,
          mount: state.mount && state.mount.date || null,
          kmSinceMount: state.mount && val(state.mount.kmSince) != null ? state.mount.kmSince : null,
          stored: state.stored || []
        } : null,
        notices: state && Array.isArray(state.maint) ? state.maint.map(m => ({ level: m.lv, text: str(m.text) })).filter(m => m.text) : [],
        winterPlan: plan
      };
    }).filter(Boolean);
  }
  // Aucune voiture codée en dur : la silhouette dépend seulement du libellé enregistré.
  function silhouette(car) {
    const name = [str(car.name), str(car.short)].join(' ').toLowerCase();
    return /\bi20\s*n\b/.test(name) ? 'sport' : /\b308\b/.test(name) ? 'touring' : 'generic';
  }
  const stamp = x => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str(x)) ? x.slice(0, 16) : null;
  function daylight(at, days) {
    const day = (days || []).find(d => d && d.date === (at || '').slice(0, 10));
    const rise = day && stamp(day.sunrise), set = day && stamp(day.sunset);
    return !at || !rise || !set ? 'unknown' : at >= rise && at < set ? 'day' : 'night';
  }
  // Projection de la séquence canonique. Les positions dans le dessin ne sont
  // jamais des coordonnées, des distances, ni une progression GPS.
  function preview(trip, { sourceFor = () => null, offline = false, now = Date.now(), freshness = () => 'STALE', frostFor = null } = {}) {
    if (!trip) return { available: false, samples: [], status: 'INDISPONIBLE', complete: false };
    const seq = Array.isArray(trip.seq) ? trip.seq : [];
    const points = seq.map(q => {
      const h = q && q.hs && q.hs[q.i], source = q && sourceFor(q);
      if (!h) return null;
      const at = stamp(q.t) || stamp(h.t), received = source && source.at;
      const known = Number.isFinite(received) && received > 0 && received <= now + 60000;
      const age = known ? Math.max(0, (now - received) / 60000) : null;
      const fresh = known ? freshness(age) : 'UNKNOWN';
      const rain = Number.isFinite(h.rain) && h.rain > 0 || Number.isFinite(h.Pl) && h.Pl > 0 || [51,53,55,56,57,61,63,65,66,67,80,81,82].includes(h.code);
      const snow = Number.isFinite(h.snow) && h.snow > 0 || [71,73,75,77,85,86].includes(h.code);
      // Une visibilité réduite peut venir de la pluie : seul un code de
      // brouillard documenté justifie le voile. La visibilité reste affichée.
      const fog = [45,48].includes(h.code);
      const wind = Number.isFinite(h.wind) && h.wind > 0 || Number.isFinite(h.gust) && h.gust > 0;
      const direction = Number.isFinite(h.dir) && h.dir >= 0 && h.dir <= 360 ? h.dir : null;
      const place = str(q.name) || str(q.loc);
      // Gel au point de passage : règle unique de l'app (frostHour, option A) injectée par l'appelant ; jamais un seuil propre.
      const fh = typeof frostFor === 'function' ? frostFor(q) : null;
      const frost = fh && Number.isInteger(fh.level) && fh.level >= 1 ? { level: fh.level, key: str(fh.key), road: fh.basis === 'road' ? val(fh.ref) : null } : null;
      const passage = stamp(q.t) || (place === str(trip.from) ? stamp(trip.dep) : place === str(trip.to) ? stamp(trip.arr) : null);
      // B3 (constat du 14/11) : rôle du point dans le trajet. Un trajet court évalue chaque heure aux DEUX extrémités : le lieu
      // d'arrivée à l'heure du départ (ou l'inverse) est une lecture de prudence, nommée comme telle, jamais « l'arrivée à 06:00 ».
      const role = place && place === str(trip.from) ? 'from' : place && place === str(trip.to) ? 'to' : 'mid';
      const hourOf = v => v ? String(v).slice(0, 13) : null, hAt = hourOf(at);
      const prudence = !!hAt && (role === 'to' && trip.arr && hAt < hourOf(trip.arr) || role === 'from' && trip.dep && hAt > hourOf(trip.dep));
      return { at, passage, place, role, prudence, f: Number.isFinite(q.f) ? q.f : null, temperature: Number.isFinite(h.T) ? h.T : null,
        rain: !!rain, snow: !!snow, fog: !!fog, frost, visibility: val(h.vis), sun: h.code === 0 || h.code === 1,
        wind: !!wind, windDirection: direction, windSpeed: val(h.wind), gust: val(h.gust),
        phase: daylight(passage, source && source.days), received: known ? received : null,
        fresh, demo: !!source && source.mode === 'demo', cache: offline || !!source && source.mode === 'cache',
        complete: known && source.mode !== 'demo' && fresh !== 'STALE' && ['T', 'Tr', 'P', 'RH', 'vis', 'gust'].every(k => Number.isFinite(h[k])) };
    });
    // Ordre du parcours : départ, points de passage, arrivée, puis l'heure. Jusqu'à 6 points, TOUS sont affichés (B3 : le point
    // 3/4 manquait, seuls [premier, milieu, dernier] étaient retenus) ; au-delà, premier, milieu et dernier.
    const RANK = { from: 0, mid: 1, to: 2 };
    const rows = points.filter(Boolean).map((p, k) => ({ p, k })).sort((a, b) => RANK[a.p.role] - RANK[b.p.role] || (a.p.f ?? 0) - (b.p.f ?? 0) || String(a.p.at).localeCompare(String(b.p.at)) || a.k - b.k).map(x => x.p);
    const indexes = rows.length <= 6 ? rows.map((_, i) => i) : [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])];
    const complete = !!points.length && points.every(p => p && p.complete);
    const cached = rows.some(p => p.cache), stale = rows.some(p => p.fresh === 'STALE'), aging = rows.some(p => p.fresh === 'AGING'), demo = rows.some(p => p.demo);
    return { available: true, from: str(trip.from) || 'Départ à confirmer', to: str(trip.to) || 'Destination à confirmer',
      departure: stamp(trip.dep), arrival: stamp(trip.arr), samples: indexes.map(i => ({ ...rows[i], index: i + 1 })), count: rows.length,
      complete, demo, status: demo ? 'DÉMO · SIMULATION' : offline ? 'HORS LIGNE' : !rows.length ? 'MÉTÉO INDISPONIBLE' : stale ? 'CACHE ANCIEN' : cached ? 'CACHE' : !complete || aging ? 'À CONFIRMER' : 'PRÉVISION',
      // Une source manquante ou ancienne ne justifie pas une ambiance animée.
      animate: complete && !offline && !cached,
      hasNight: rows.some(p => p.phase === 'night'),
      phase: !rows.length ? 'unknown' : rows.every(p => p.phase === rows[0].phase) ? rows[0].phase : 'mixed' };
  }
  function comparison(cars, trip, scene) {
    return (cars || []).map(car => {
      const r = trip && Array.isArray(trip.res) && trip.res.find(x => x && x.c && x.c.id === car.id);
      const w = r && r.w, evaluated = !!(scene && scene.complete && car.tyre && w && Number.isInteger(w.level) && w.level >= 0 && w.level <= 3);
      const t = car.tyre;
      const valid = evaluated && !!(t.model && t.size && t.tread && !t.tread.estimated && t.tread.date && t.pressure && t.pressure.checked);
      const parts = evaluated && w.worst && w.worst.parts || [];
      return { id: car.id, level: valid ? w.level : null,
        label: !valid ? 'DONNÉES INSUFFISANTES' : ['RAS', 'VIGILANCE', 'PRUDENCE', 'DANGER'][w.level],
        reasons: parts.filter(p => p && str(p.label)).slice(0, 3).map(p => str(p.label)),
        missing: [!car.tyre && 'Monte non confirmée', car.tyre && !car.tyre.model && 'Modèle exact absent', car.tyre && !car.tyre.size && 'Dimensions absentes',
          (!car.tyre || !car.tyre.tread) && 'Profondeur absente', car.tyre && car.tyre.tread && car.tyre.tread.estimated && 'Profondeur estimée à mesurer',
          (!car.tyre || !car.tyre.pressure || !car.tyre.pressure.checked) && 'Contrôle de pression non daté', !valid && 'Évaluation du trajet indisponible ou incomplète'].filter(Boolean) };
    });
  }
  // Entretien déclaré : révision, contrôle technique et relevé du compteur. Les échéances viennent uniquement des
  // dates, kilométrages et intervalles saisis (aucun intervalle constructeur inventé) ; le CT suit la règle des 2 ans
  // sauf date limite déclarée. Le rythme km/jour n'est utilisé que s'il est calculable à partir des relevés.
  const SOON_DAYS = 30, SOON_KM = 1500, CT_MONTHS = 24;
  const pos = x => val(x) != null && x > 0 ? x : null;
  const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  function addMonths(d, months) {
    const [y, m, day] = d.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + months, 1));
    t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
    return t.toISOString().slice(0, 10);
  }
  const status = (days, km) => days == null && km == null ? 'unknown'
    : (days != null && days < 0) || (km != null && km <= 0) ? 'late'
    : (days != null && days <= SOON_DAYS) || (km != null && km <= SOON_KM) ? 'soon' : 'ok';
  // Rythme km/jour : seulement entre DEUX relevés réels (km > 0, dates valides) espacés d'au moins 7 jours, et
  // physiquement plausible (≤ MAX_KM_PER_DAY). Sinon null = « rythme inconnu » : jamais compteur total ÷ jours.
  const MAX_KM_PER_DAY = 1500;
  // Série de relevés fiable (règle unique du Garage) : un relevé par jour (le dernier saisi), ordre chronologique, compteur
  // qui ne recule pas et rythme ≤ MAX_KM_PER_DAY entre deux relevés consécutifs. Si UN seul relevé, une fois retiré, rend la
  // série plausible, il est « suspect » : écarté des calculs, jamais effacé de la fiche. Sinon la série est « incohérente »
  // (calculs suspendus, les deux relevés en cause nommés).
  function odoSeries(odo) {
    const byDay = new Map();
    // Deux relevés le même jour (ex. compteur du matin et ticket de plein du soir) : le plus élevé est retenu, quel que soit
    // l'ordre d'enregistrement ou de synchronisation (un compteur ne recule pas dans la journée).
    odoLive(odo).forEach(x => { if (validDate(x.d) && val(x.km) != null && !(byDay.get(str(x.d)) >= x.km)) byDay.set(str(x.d), x.km); });
    const all = [...byDay].map(([d, km]) => ({ d, km })).sort((a, b) => a.d.localeCompare(b.d));
    const perDay = (a, b) => (b.km - a.km) / Math.max(1, dayDiff(a.d, b.d));
    const firstBad = list => { for (let i = 1; i < list.length; i++) if (list[i].km < list[i - 1].km || perDay(list[i - 1], list[i]) > MAX_KM_PER_DAY) return i; return -1; };
    const k = firstBad(all);
    if (k < 0) return { readings: all, all, suspect: null, incoherent: false, pair: null };
    const pair = { from: all[k - 1], to: all[k], kmPerDay: Math.round(perDay(all[k - 1], all[k])) };
    const fixes = [k - 1, k].filter(i => firstBad(all.filter((_, j) => j !== i)) < 0);
    if (fixes.length === 1) return { readings: all.filter((_, j) => j !== fixes[0]), all, suspect: all[fixes[0]], incoherent: false, pair };
    return { readings: all, all, suspect: null, incoherent: true, pair };
  }
  // Rythme km/jour : seulement entre DEUX relevés réels (km > 0, dates valides) de la série fiable, espacés d'au moins
  // 7 jours, et physiquement plausible (≤ MAX_KM_PER_DAY). Sinon null = « rythme inconnu » : jamais compteur total ÷ jours.
  function kmPerDay(odo) {
    const s = odoSeries(odo);
    if (s.incoherent) return null;
    const o = s.readings.filter(x => x.km > 0);
    if (o.length < 2) return null;
    const a = o[0], b = o[o.length - 1], days = dayDiff(a.d, b.d), km = b.km - a.km;
    if (days < 7 || km < 0) return null;
    const rate = km / days;
    return rate <= MAX_KM_PER_DAY ? rate : null;
  }
  // Nouveau relevé (jour, km) comparé aux relevés fiables voisins : saut invraisemblable (> MAX_KM_PER_DAY) signalé
  // avant l'enregistrement. Le recul du compteur reste traité par la chronologie unique (RcInbox.kmConflict).
  function kmJump(car, day, km) {
    if (!validDate(day) || val(km) == null) return null;
    const r = odoSeries(car && car.odo).readings.filter(x => x.d !== day);
    const prev = r.filter(x => x.d < day).pop(), next = r.find(x => x.d > day);
    const rate = (a, b) => (b.km - a.km) / Math.max(1, dayDiff(a.d, b.d));
    if (prev && km >= prev.km && rate(prev, { d: day, km }) > MAX_KM_PER_DAY) return { d: prev.d, km: prev.km, kmPerDay: Math.round(rate(prev, { d: day, km })) };
    if (next && next.km >= km && rate({ d: day, km }, next) > MAX_KM_PER_DAY) return { d: next.d, km: next.km, kmPerDay: Math.round(rate({ d: day, km }, next)) };
    return null;
  }
  function maintenance(car, { today, kmPerDay = null, odoEveryDays = 7 } = {}) {
    if (!validDate(today)) throw new Error('date du jour requise');
    const m = car && car.maint || {}, r = m.rev || {}, ct = m.ct || {};
    const readings = odoLive(car && car.odo).filter(x => x && val(x.km) != null && validDate(x.d))
      .slice().sort((a, b) => String(a.d).localeCompare(String(b.d)));
    const last = readings.length ? readings[readings.length - 1] : null, rate = pos(kmPerDay);
    const odoAge = last ? dayDiff(last.d, today) : null;
    const odo = { last: last ? { d: last.d, km: last.km } : null, ageDays: odoAge, everyDays: odoEveryDays, due: !last || odoAge >= odoEveryDays, kmPerDay: rate };
    const revLast = validDate(r.d) ? { d: str(r.d), km: val(r.km) } : null, everyKm = pos(r.everyKm), everyMonths = pos(r.everyMonths);
    const dueDate = revLast && everyMonths ? addMonths(revLast.d, everyMonths) : null;
    const dueKm = revLast && revLast.km != null && everyKm ? revLast.km + everyKm : null;
    const kmLeft = dueKm != null && last ? dueKm - last.km : null;
    const kmDate = kmLeft != null && kmLeft > 0 && rate ? addDays(last.d, Math.round(kmLeft / rate)) : null;
    const days = [dueDate, kmDate].filter(Boolean).map(d => dayDiff(today, d));
    const revision = { last: revLast, everyKm, everyMonths, dueDate, dueKm, kmLeft, kmDate, dateDaysLeft: dueDate ? dayDiff(today, dueDate) : null,
      daysLeft: days.length ? Math.min(...days) : null, status: revLast ? status(days.length ? Math.min(...days) : null, kmLeft) : 'unknown',
      missing: !revLast ? 'last' : !everyKm && !everyMonths ? 'interval' : null };
    const ctNext = validDate(ct.next) ? str(ct.next) : validDate(ct.d) ? addMonths(str(ct.d), CT_MONTHS) : null;
    const ctDays = ctNext ? dayDiff(today, ctNext) : null;
    const control = { last: validDate(ct.d) ? str(ct.d) : null, next: ctNext, source: validDate(ct.next) ? 'declared' : ctNext ? 'two-years' : null,
      daysLeft: ctDays, status: status(ctDays, null) };
    return { revision, ct: control, odo };
  }
  // Évolution du kilométrage et objectif de la voiture (choix du propriétaire, enregistré dans la fiche : car.odoGoal).
  // Objectif accepté : { km: entier 1…2 000 000 } (kilométrage cible) ou { life: 1 } (gardée à vie, sans limite) ; rien d'autre.
  // Projection PURE des relevés réels : aucun relevé inventé, rythme = même règle que l'entretien (kmPerDay), date
  // d'objectif seulement si ce rythme est calculable ; les 12 derniers mois seulement si l'historique les couvre.
  const GOAL_MAX_KM = 2000000;
  function odoGoal(g) {
    if (!g || typeof g !== 'object') return null;
    if (g.life === 1 || g.life === true) return { life: true };
    const km = val(g.km);
    return km != null && Number.isInteger(km) && km > 0 && km <= GOAL_MAX_KM ? { km } : null;
  }
  function odoTrend(car, { today } = {}) {
    if (!validDate(today)) throw new Error('date du jour requise');
    const series = odoSeries(car && car.odo), readings = series.readings;
    const first = readings[0] || null, last = readings[readings.length - 1] || null;
    const nonMonotonic = series.incoherent;   // calculs suspendus : aucune correction unique ne rend la série plausible
    const rate = kmPerDay(readings), goal = odoGoal(car && car.odoGoal);
    let last12 = null;
    if (first && last && !nonMonotonic && dayDiff(first.d, last.d) >= 365) {
      const from = addDays(last.d, -365), i = readings.findIndex(r => r.d >= from), b = readings[i], a = readings[i - 1];
      const kmAt = !a || b.d === from ? b.km : a.km + (b.km - a.km) * dayDiff(a.d, from) / dayDiff(a.d, b.d);
      last12 = Math.max(0, Math.round(last.km - kmAt));
    }
    let target = null;
    if (goal && goal.km) {
      const remaining = last ? goal.km - last.km : null, reached = remaining != null && remaining <= 0;
      const hit = reached ? readings.find(r => r.km >= goal.km) : null;
      const eta = !reached && remaining != null && rate ? addDays(last.d, Math.ceil(remaining / rate)) : null;
      target = { km: goal.km, remaining, reached, reachedOn: hit ? hit.d : null, eta,
        pct: last ? Math.min(100, Math.max(0, last.km / goal.km * 100)) : null, daysLeft: eta ? dayDiff(today, eta) : null };
    }
    return { readings, first, last, count: readings.length, totalKm: first && last && !nonMonotonic ? last.km - first.km : null,
      spanDays: first && last ? dayDiff(first.d, last.d) : null, kmPerDay: rate, kmPerYear: rate ? rate * 365.25 : null,
      last12, goal, target, nonMonotonic, suspect: series.suspect, pair: series.pair };
  }
  return { overview, silhouette, preview, comparison, daylight, maintenance, kmPerDay, MAX_KM_PER_DAY, odoGoal, odoTrend, odoSeries, kmJump, odoLive, odoReplace, GOAL_MAX_KM };
})();
