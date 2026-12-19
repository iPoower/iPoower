/* Liaison avec le widget iPhone (19/12/2026) : la voiture choisie sur l'écran d'accueil devient la voiture active de l'app, et inversement.
 * Module PUR : aucun stockage, aucun réseau, aucune horloge lue. Le relais (tools/widget-relay) ne connaît qu'une voiture et un jour.
 * La vérité reste UNIQUE : appDay().activeCarId. Ce module dit seulement s'il faut y reporter un choix, jamais autre chose.
 * Jamais de devinette : code de voiture inconnu, réponse mal formée, jour passé ou à venir, trajet en cours → rien n'est changé. */
const WidgetLink = (() => {
  const CODES = Object.freeze(['i20n', '308']), LABEL = Object.freeze({ i20n: 'i20 N', 308: '308' });
  const AGO_MAX_S = 48 * 3600, REPLY_MAX = 4000;
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v, max) => typeof v === 'string' && !!v && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
  const hexId = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  const num = v => Number.isSafeInteger(v) && v >= 0;
  const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z'));
  // Adresse du relais fixée à la construction : HTTPS, terminée par « / », sans requête, sans identifiant.
  const base = v => typeof v === 'string' && /^https:\/\/[a-z0-9.-]+\/$/.test(v) ? v : null;
  // Code lu sur le widget : 8 chiffres, espaces et tirets tolérés à la saisie.
  const code = v => { const s = String(v == null ? '' : v).replace(/[\s\u00a0\u202f-]/g, ''); return /^\d{8}$/.test(s) ? s : null; };
  const norm = v => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Proposition de départ dans les Réglages : seulement si UNE seule voiture correspond. Le propriétaire confirme toujours.
  function guess(cars) {
    const list = Array.isArray(cars) ? cars : [], out = {};
    for (const [c, re] of [['i20n', /\bi ?20\b/], ['308', /\b308\b/]]) {
      const hit = list.filter(x => x && re.test(norm([x.name, x.short, x.spec].filter(Boolean).join(' '))));
      out[c] = hit.length === 1 ? hit[0].id : null;
    }
    return out;
  }
  function cars(v, list) {
    const ids = new Set((Array.isArray(list) ? list : []).map(c => c && c.id)), out = {};
    for (const c of CODES) out[c] = obj(v) && text(v[c], 120) && ids.has(v[c]) ? v[c] : null;
    if (out.i20n && out.i20n === out['308']) out.i20n = out['308'] = null;   // deux codes pour une même voiture : ambigu
    return out;
  }
  const toCode = (map, id) => CODES.find(c => map && map[c] && map[c] === id) || 'none';
  // État de liaison de CET appareil (clé twrc.drive.widget), relu avec méfiance : une valeur abîmée vaut « non relié ».
  function clean(v, list) {
    if (!obj(v) || v.v !== 1 || !hexId(v.id)) return null;
    const a = v.applied, o = v.out, mark = k => obj(k) && day(k.day) && num(k.seq) && k.seq > 0 ? { day: k.day, seq: k.seq } : null;
    // done : dernier choix du widget déjà traité · held : choix soumis au propriétaire pendant un trajet · ack : confirmation à envoyer.
    return { v: 1, id: v.id, cars: cars(v.cars, list), okAt: num(v.okAt) ? v.okAt : 0, done: mark(v.done), held: mark(v.held), ack: mark(v.ack),
      applied: obj(a) && day(a.day) && num(a.seq) && text(a.to, 120) && (a.from === null || text(a.from, 120)) && num(a.at) ? { day: a.day, seq: a.seq, from: a.from, to: a.to, at: a.at } : null,
      out: obj(o) && day(o.day) && (CODES.includes(o.car) || o.car === 'none') && num(o.at) ? { day: o.day, car: o.car, at: o.at } : null };
  }
  // Réponse du relais : liste fermée, une ligne par jour. Le moindre écart refuse TOUTE la réponse.
  function reply(v) {
    if (!obj(v) || v.v !== 1 || v.role !== 'app' || v.linked !== true || !num(v.now) || !Array.isArray(v.days) || v.days.length > 12) return null;
    const days = [];
    for (const r of v.days) {
      if (!obj(r) || !day(r.day) || !(CODES.includes(r.car) || r.car === 'none') || !num(r.at) || !num(r.seq) || r.seq < 1 || !['widget', 'app'].includes(r.by) || !(r.ack === null || num(r.ack))) return null;
      if (days.some(x => x.day === r.day)) return null;
      days.push({ day: r.day, car: r.car, at: r.at, seq: r.seq, by: r.by, ack: r.ack });
    }
    return { now: v.now, kept: v.kept === true, days };
  }
  // Âge du choix en secondes : le relais compte avec SA propre horloge, un téléphone mal réglé ne fausse donc pas l'ordre des choix.
  function ago(at, now) { const s = Math.round((now - at) / 1000); return s < 0 ? 0 : s > AGO_MAX_S ? null : s; }
  /* Que faire de la réponse ? { act, row, to } :
   *  none  rien de nouveau (ou choix venu de l'app elle-même)      same  l'app a déjà cette voiture : simple confirmation
   *  apply reporter la voiture `to`                                 undo  choix retiré sur le widget : remettre la voiture précédente `to`
   *  hold  trajet en cours : demander, ne rien changer, et garder la question tant qu'elle n'a pas de réponse (même trajet fini)
   *  wait  choix pour un jour à venir : gardé, appliqué ce jour-là
   *  unmapped  aucune voiture de l'app ne correspond à ce code */
  function decide({ days, link, today, activeId, tripOn, ids }) {
    const row = days.find(r => r.day === today) || null, same = (k, r) => !!k && k.day === r.day && r.seq <= k.seq;
    if (!row || row.by !== 'widget' || same(link.done, row)) {
      const next = days.filter(r => r.day > today && r.by === 'widget' && r.car !== 'none').sort((a, b) => a.day < b.day ? -1 : 1)[0];
      return next ? { act: 'wait', row: next, to: link.cars[next.car] || null } : { act: 'none', row };
    }
    const ask = tripOn || same(link.held, row);
    if (row.car === 'none') {
      const a = link.applied;
      if (!a || a.day !== today || a.to !== activeId || a.from !== null && !ids.includes(a.from)) return { act: 'same', row, to: null };
      return { act: ask ? 'hold' : 'undo', row, to: a.from };
    }
    const to = link.cars[row.car];
    if (!to || !ids.includes(to)) return { act: 'unmapped', row, to: null };
    if (to === activeId) return { act: 'same', row, to };
    return { act: ask ? 'hold' : 'apply', row, to };
  }
  return { CODES, LABEL, REPLY_MAX, base, code, guess, cars, toCode, clean, reply, ago, decide };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = WidgetLink;
