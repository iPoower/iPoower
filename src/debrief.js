/* Débrief local : prévision figée au départ, arrivée unique, retour conducteur.
 * Fonctions pures ; aucune coordonnée, trace GPS, requête ni température mesurée.
 * Les états thermiques 0–4 et la confiance faible/moyenne viennent de tyreLab.
 */
const Debrief = (() => {
  const LIMIT = 60, FORECAST_MAX_MIN = 60; // LIMIT concerne seulement l’affichage.
  const CONDITIONS = ['wet', 'rain', 'fog', 'snow', 'ice'];
  const LABELS = { wet: 'Chaussée humide', rain: 'Pluie', fog: 'Brume / brouillard', snow: 'Neige', ice: 'Verglas' };
  const obj = x => x && typeof x === 'object' && !Array.isArray(x);
  const text = (x, max = 180) => typeof x === 'string' ? x.slice(0, max) : '';
  const key = x => typeof x === 'string' && x.length > 0 && x.length <= 1200 ? x : null;
  const time = (x, now) => Number.isFinite(x) && x > 0 && x <= now + 60000;
  const finite = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi ? x : null;
  const conditions = xs => CONDITIONS.filter(k => Array.isArray(xs) && xs.includes(k));
  function thermal(v) {
    if (!obj(v) || !Number.isInteger(v.s) || v.s < 0 || v.s > 4 || !['faible', 'moyenne'].includes(v.conf)) return null;
    const range = Array.isArray(v.range) && v.range.length === 2 && v.range.every(x => finite(x, -80, 160) != null) && v.range[0] <= v.range[1] ? v.range.slice() : null;
    return range ? { s: v.s, range, conf: v.conf } : null;
  }
  function prediction(v, now) {
    if (!obj(v)) return null;
    return { known: v.known === true, conditions: conditions(v.conditions),
      fetchedAt: time(v.fetchedAt, now) ? v.fetchedAt : null, offline: v.offline === true,
      verdict: text(v.verdict), thermal: thermal(v.thermal),
      evidence: obj(v.evidence) && Number.isInteger(v.evidence.fogLevel) && v.evidence.fogLevel >= 0 && v.evidence.fogLevel <= 3 ? {
        fogLevel: v.evidence.fogLevel, trust: ['faible', 'moyenne', 'élevée'].includes(v.evidence.trust) ? v.evidence.trust : null,
        proofs: Array.isArray(v.evidence.proofs) ? v.evidence.proofs.slice(0, 4).map(s => text(s, 240)) : [], contradiction: v.evidence.contradiction === true } : null };
  }
  function start(v, now) {
    if (!obj(v) || !key(v.key) || !time(v.at, now) || now - v.at >= 12 * 3600e3) return null;
    return { key: v.key, at: v.at, name: text(v.name), from: text(v.from), to: text(v.to),
      carId: text(v.carId, 120), car: text(v.car), prediction: prediction(v.prediction, v.at) };
  }
  // Relevé terrain du GPS (21/11/2026, gel des fonctions GPS) : rempli après le trajet par le passager. Compteurs de 0 à 99,
  // batterie en % de 0 à 100 ; tout champ absent ou hors bornes reste inconnu (null), jamais 0. Aucun lieu ni position.
  const count = x => Number.isInteger(x) && x >= 0 && x <= 99 ? x : null;
  const pct = x => Number.isInteger(x) && x >= 0 && x <= 100 ? x : null;
  function field(v) {
    if (!obj(v)) return null;
    const f = { wrong: count(v.wrong), late: count(v.late), loss: count(v.loss), batStart: pct(v.batStart), batEnd: pct(v.batEnd) };
    return Object.values(f).some(x => x != null) ? f : null;
  }
  // Consommation (%/h) d'après le relevé et la durée réelle (départ → arrivée) ; null si incalculable (recharge, < 10 min).
  function batteryRate(e) {
    const f = e && e.feedback && e.feedback.field, s = e && e.start;
    if (!f || f.batStart == null || f.batEnd == null || !s || !Number.isFinite(s.at) || !Number.isFinite(e.at)) return null;
    const h = (e.at - s.at) / 3600e3; if (!(h >= 1 / 6) || f.batEnd > f.batStart) return null;
    return Math.round((f.batStart - f.batEnd) / h * 10) / 10;
  }
  function feedback(v, now) {
    if (!obj(v) || !time(v.at, now) || !Array.isArray(v.conditions) || v.conditions.some(k => !CONDITIONS.includes(k))) return null;
    const fd = field(v.field);
    return { at: v.at, conditions: conditions(v.conditions),
      grip: ['normal', 'reduced', 'slip', 'unknown'].includes(v.grip) ? v.grip : 'unknown',
      ...(/^[0-9a-f]{32}$/.test(v.id || '') ? { id: v.id } : {}), ...(fd ? { field: fd } : {}) };
  }
  function entry(v, now) {
    if (!obj(v) || !key(v.key) || !time(v.at, now) || !['auto', 'confirmé'].includes(v.how)) return null;
    const s = obj(v.start) && time(v.start.at, now) && v.start.at <= v.at ? start(v.start, v.at) : null;
    const end = obj(v.end) ? { thermal: thermal(v.end.thermal), km: finite(v.end.km, 0, 20000),
      kmSrc: ['route', 'estimate', 'time'].includes(v.end.kmSrc) ? v.end.kmSrc : null } : null;
    const f = feedback(v.feedback, now);
    return { key: v.key, at: v.at, how: v.how, name: text(v.name), from: text(v.from), to: text(v.to),
      start: s && s.key === v.key ? s : null, end, feedback: f && f.at >= v.at ? f : null, deferred: v.deferred === true, ...(time(v.cancelledAt, now) && v.cancelledAt >= v.at ? { cancelledAt: v.cancelledAt } : {}) };
  }
  function clean(v, now = Date.now()) {
    const archive = JournalArchive.collect(v), groups = new Map();
    for (const raw of archive.records) {
      const e = entry(JSON.parse(raw), now); if (!e) continue;
      const rows = groups.get(e.key) || []; rows.push(e); groups.set(e.key, rows);
    }
    const rank = e => [Math.max(e.at, e.feedback ? e.feedback.at : -1, e.cancelledAt || -1), e.at];
    const compare = (a, b) => rank(b)[0] - rank(a)[0] || rank(b)[1] - rank(a)[1] || Number(!!b.cancelledAt) - Number(!!a.cancelledAt) ||
      Number(!!b.feedback) - Number(!!a.feedback) || Number(b.deferred) - Number(a.deferred) ||
      (JournalArchive.encode(a) < JournalArchive.encode(b) ? -1 : JournalArchive.encode(a) > JournalArchive.encode(b) ? 1 : 0);
    const entries = [...groups.values()].map(rows => {
      rows.sort(compare);
      // Même trajet confirmé une seconde fois (autre appareil pas encore synchronisé) : l'arrivée débriefée reste affichée, comme
      // sur un seul appareil où close() garde la première. Une arrivée annulée ne revient jamais ; l'archive garde tout.
      const undone = new Set(rows.filter(e => e.cancelledAt).map(e => e.at));
      const told = rows[0].cancelledAt || rows[0].feedback ? null : rows.find(e => e.feedback && !undone.has(e.at));
      const chosen = { ...(told || rows[0]) };
      // La projection peut choisir un retour plus récent sans effacer la
      // prévision d'un autre instantané. Toutes les sources restent archivées.
      if (!chosen.start) chosen.start = rows.find(e => e.at === chosen.at && e.start)?.start || null;
      if (!chosen.end) chosen.end = rows.find(e => e.at === chosen.at && e.end)?.end || null;
      // Relevé terrain : jamais perdu si une copie du même retour (même instant) le porte et que la version choisie ne l'a pas
      // (copie réécrite par une version de l'app antérieure au relevé, sur un autre appareil).
      if (chosen.feedback && !chosen.feedback.field) {
        const r = rows.find(e => e.feedback && e.feedback.at === chosen.feedback.at && e.feedback.field);
        if (r) chosen.feedback = { ...chosen.feedback, field: r.feedback.field };
      }
      return chosen;
    }).sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    // Silence facultatif, uniquement jusqu'à la fin d'une journée locale ; aucune suppression d'historique.
    const quietUntil = obj(v) && Number.isFinite(v.quietUntil) && v.quietUntil > now && v.quietUntil <= now + 48 * 3600e3 ? v.quietUntil : null;
    return { active: start(v && v.active, now), entries, quietUntil, archive };
  }
  function begin(v, value, now = Date.now()) {
    const state = clean(v, now), s = start(value, now);
    if (s && (!state.active || state.active.key !== s.key || state.active.at !== s.at)) state.active = s;
    return state;
  }
  function close(v, value, now = Date.now()) {
    const state = clean(v, now);
    if (!obj(value) || !key(value.key) || !['auto', 'confirmé'].includes(value.how)) return state;
    const s = state.active && state.active.key === value.key && state.active.at <= now ? state.active : null;
    if (!state.entries.some(e => e.key === value.key && !e.cancelledAt)) {
      const e = entry({ ...value, at: now, start: s, feedback: null, deferred: false }, now);
      if (e) state.entries.unshift(e);
    }
    if (s) state.active = null;
    return clean(state, now);
  }
  function reply(v, tripKey, value, now = Date.now()) {
    const state = clean(v, now), e = state.entries.find(e => e.key === tripKey), f = feedback({ ...value, at: now }, now);
    if (e && f) { e.feedback = f; e.deferred = false; }
    return clean(state, now);
  }
  // Dernier débrief d'une arrivée annulée de ce trajet : sert à préremplir le formulaire, jamais à répondre à la place du conducteur.
  function undoneFeedback(v, tripKey, now = Date.now()) {
    const rows = JournalArchive.collect(v).records.map(raw => entry(JSON.parse(raw), now)).filter(e => e && e.key === tripKey && e.cancelledAt && e.feedback);
    return rows.length ? rows.reduce((a, b) => b.feedback.at > a.feedback.at ? b : a).feedback : null;
  }
  function defer(v, tripKey, now = Date.now()) {
    const state = clean(v, now), e = state.entries.find(e => e.key === tripKey);
    if (e && !e.feedback) e.deferred = true;
    return state;
  }
  function snooze(v, until, now = Date.now()) {
    const state = clean(v, now);
    if (Number.isFinite(until) && until > now && until <= now + 48 * 3600e3) state.quietUntil = until;
    return state;
  }
  // Diagnostic seulement : des clés différentes ne justifient jamais d'effacer un trajet réel.
  function possibleDuplicates(v, now = Date.now()) {
    const rows = clean(v, now).entries, suspect = new Set();
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j];
      if (Math.abs(a.at - b.at) > 20 * 60e3 || !a.name || !a.from || !a.to ||
        a.name !== b.name || a.from !== b.from || a.to !== b.to) continue;
      suspect.add(a.key); suspect.add(b.key);
    }
    return [...suspect];
  }
  function undo(v, tripKey, now = Date.now()) {
    const state = clean(v, now); // Annuler l'arrivée conserve son historique.
    const e = state.entries.find(e => e.key === tripKey); if (e) e.cancelledAt = now;
    if (state.active && state.active.key === tripKey) state.active = null;
    return clean(state, now);
  }
  function compare(e) {
    const p = e && e.start && e.start.prediction, f = e && e.feedback;
    if (!f) return { kind: 'pending', missed: [], unused: [] };
    const age = p && Number.isFinite(p.fetchedAt) ? (e.start.at - p.fetchedAt) / 60000 : NaN;
    if (!p || !p.known || !p.fetchedAt || !Number.isFinite(age) || age < -1 || age > FORECAST_MAX_MIN) return { kind: 'unknown', missed: [], unused: [] };
    // Pluie et chaussée humide décrivent la même famille ; brume, neige et
    // verglas restent séparés pour ne pas masquer un phénomène non annoncé.
    const family = xs => [...new Set(xs.map(k => ['wet', 'rain'].includes(k) ? 'wet' : k))];
    const predicted = family(p.conditions), observed = family(f.conditions);
    const missed = observed.filter(k => !predicted.includes(k)), unused = predicted.filter(k => !observed.includes(k));
    return { kind: missed.length && unused.length ? 'mixed' : missed.length ? 'missed' : unused.length ? 'unused' : 'match', missed, unused };
  }
  function stats(v, now = Date.now()) {
    const entries = clean(v, now).entries, counts = { match: 0, missed: 0, unused: 0, mixed: 0, unknown: 0, pending: 0 };
    entries.forEach(e => counts[compare(e).kind]++);
    return { total: entries.length, answered: entries.filter(e => e.feedback).length,
      comparable: counts.match + counts.missed + counts.unused + counts.mixed, counts };
  }
  return { LIMIT, CONDITIONS, LABELS, thermal, field, batteryRate, clean, begin, close, reply, undoneFeedback, defer, snooze, possibleDuplicates, undo, compare, stats };
})();
