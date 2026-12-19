// Relais « voiture du jour » entre le widget iPhone et Race Control : logique PURE (aucun réseau, aucune horloge lue, aucun hasard).
// Une seule information circule : quelle voiture, pour quel jour, choisie à quelle heure. Jamais de lieu, d'adresse, de trajet, de météo, de nom ni de réglage.
// Deux rôles par liaison : 'widget' et 'app'. Chacun a son propre identifiant tiré au hasard, gardé ici sous forme d'empreinte SHA-256.
// Le relais est le SEUL à départager deux choix : pour un même jour, le plus récent gagne, quel que soit l'ordre d'arrivée.
// Le magasin est l'interface synchrone d'un Durable Object (get, put, delete, list) : une requête est traitée d'un bloc, sans entrelacement.
export const CARS = Object.freeze(['i20n', '308', 'none']);   // 'none' : choix retiré, ou autre voiture choisie dans l'app
export const LIMITS = Object.freeze({
  BODY: 256,                 // octets : le plus grand message valide en fait moins de 80
  CODE_MS: 10 * 60e3,        // code d'association : 10 minutes, éteint dès que l'app s'en est servie
  KEEP_DAYS: 2,              // un choix est effacé deux jours après son jour
  AHEAD_DAYS: 7,             // un choix porte au plus sur les 7 jours à venir
  AGO_S: 48 * 3600,          // âge maximal d'un choix envoyé en retard (hors connexion)
  IDLE_MS: 120 * 864e5,      // liaison sans aucun échange pendant 120 jours : effacée
  LINKS: 200, PENDING: 60,   // liaisons au total, dont en attente de leur code
  WINDOW_MS: 10 * 60e3, PAIR_IP: 8, PAIR_ALL: 120, CODE_IP: 10, CODE_ALL: 150   // demandes et codes refusés par fenêtre de 10 minutes
});
const DAY_MS = 864e5, dayMs = d => Date.parse(d + 'T00:00:00Z');
export const validDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayMs(d)) && new Date(dayMs(d)).toISOString().slice(0, 10) === d;
const reply = (status, body) => ({ status, body });
const fail = (status, error) => reply(status, { error });
const onlyKeys = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));

// Compteur en mémoire (jamais écrit) : freine l'essai de codes au hasard et la création en masse de liaisons.
function allowed(mem, key, max, now, count = true) {
  const r = mem.get(key), live = r && now - r.from < LIMITS.WINDOW_MS ? r : { from: now, n: 0 };
  if (live.n >= max) return false;
  if (count) { live.n++; mem.set(key, live); if (mem.size > 5000) for (const [k, v] of mem) if (now - v.from >= LIMITS.WINDOW_MS) mem.delete(k); }
  return true;
}
function find(store, who) {
  const ref = who ? store.get('id:' + who) : null, link = ref ? store.get('link:' + ref.n) : null;
  return link && link[ref.role] === who ? { link, role: ref.role } : null;
}
// Association terminée : l'app a reçu son identifiant ET s'en est servie une première fois (le code est alors éteint).
const done = link => !!link.app && !link.code;
function drop(store, link) {
  for (const k of ['link:' + link.n, 'id:' + link.widget, link.app && 'id:' + link.app, link.code && 'code:' + link.code]) if (k) store.delete(k);
}
function cleanDays(link, now) {
  for (const d of Object.keys(link.days)) if (dayMs(d) + (LIMITS.KEEP_DAYS + 1) * DAY_MS <= now) delete link.days[d];
  return link;
}
// Effacement de tout ce qui a expiré : codes, associations jamais terminées, jours passés, liaisons abandonnées.
export function purge(store, now) {
  let left = 0, waiting = 0;
  for (const link of store.list('link:')) {
    const pending = !done(link);
    if (pending ? link.exp <= now : now - link.used > LIMITS.IDLE_MS) { drop(store, link); continue; }
    const before = Object.keys(link.days).length; cleanDays(link, now);
    if (Object.keys(link.days).length !== before) store.put('link:' + link.n, link);
    left++; if (pending) waiting++;
  }
  return { left, waiting };
}
// Ce que chaque côté peut lire : ses propres choix, rien d'autre.
function view(link, role, now, extra) {
  return reply(200, { v: 1, role, linked: role === 'app' || done(link), now, days: Object.keys(cleanDays(link, now).days).sort().map(day => ({ day, ...link.days[day] })), ...extra });
}
function touch(store, link, now) { if (now - link.used > DAY_MS / 2) { link.used = now; store.put('link:' + link.n, link); } }

// call : { op, who (empreinte de l'identifiant reçu ou null), body (objet ou null), ip (empreinte, mémoire seulement), fresh: { id, code } (empreintes) }.
export function handle(store, mem, call, now) {
  const me = find(store, call.who), b = call.body;
  if (call.op === 'pair') {   // widget : demande un code à recopier dans l'app
    if (!onlyKeys(b, [])) return fail(400, 'format');
    if (me && me.role === 'app') return fail(403, 'role');
    if (me && done(me.link)) return fail(409, 'linked');
    if (!allowed(mem, 'pair:' + call.ip, LIMITS.PAIR_IP, now) || !allowed(mem, 'pair', LIMITS.PAIR_ALL, now)) return fail(429, 'slow');
    if (store.get('code:' + call.fresh.code)) return fail(503, 'retry');
    if (me) {   // même widget, code périmé ou association restée en chemin : nouveau code, même identifiant
      store.delete('code:' + me.link.code); if (me.link.app) store.delete('id:' + me.link.app);
      Object.assign(me.link, { app: null, code: call.fresh.code, exp: now + LIMITS.CODE_MS, used: now });
      store.put('link:' + me.link.n, me.link); store.put('code:' + call.fresh.code, me.link.n);
      return reply(200, { v: 1, fresh: false, ttl: LIMITS.CODE_MS / 1000 });
    }
    const { left, waiting } = purge(store, now);
    if (left >= LIMITS.LINKS || waiting >= LIMITS.PENDING) return fail(503, 'full');
    const n = (store.get('next') || 0) + 1;
    store.put('next', n); store.put('id:' + call.fresh.id, { n, role: 'widget' }); store.put('code:' + call.fresh.code, n);
    store.put('link:' + n, { n, widget: call.fresh.id, app: null, code: call.fresh.code, exp: now + LIMITS.CODE_MS, used: now, seq: 0, days: {} });
    return reply(201, { v: 1, fresh: true, ttl: LIMITS.CODE_MS / 1000 });
  }
  if (call.op === 'link') {   // app : envoie le code lu sur le widget
    if (!onlyKeys(b, ['code']) || typeof b.code !== 'string' || !/^\d{8}$/.test(b.code)) return fail(400, 'format');
    if (me && me.role === 'widget') return fail(403, 'role');
    if (!allowed(mem, 'code:' + call.ip, LIMITS.CODE_IP, now, false) || !allowed(mem, 'code', LIMITS.CODE_ALL, now, false)) return fail(429, 'slow');
    const n = store.get('code:' + call.code), link = n ? store.get('link:' + n) : null;
    if (!link || link.code !== call.code || link.exp <= now) {
      allowed(mem, 'code:' + call.ip, LIMITS.CODE_IP, now); allowed(mem, 'code', LIMITS.CODE_ALL, now);
      return fail(404, 'code');
    }
    if (me) drop(store, me.link);   // l'app ne suit qu'un widget : l'ancienne liaison disparaît
    // Réponse perdue en route : le même code peut être renvoyé tant que l'app ne s'est pas servie de son identifiant (voir plus bas).
    if (link.app) store.delete('id:' + link.app);
    Object.assign(link, { app: call.fresh.id, used: now });
    store.put('id:' + call.fresh.id, { n, role: 'app' }); store.put('link:' + n, link);
    return view(link, 'app', now, { fresh: true });
  }
  if (!me) return fail(401, 'unknown');   // identifiant inconnu, ou liaison effacée par l'autre côté
  const { link, role } = me;
  if (role === 'app' && link.code) {   // première demande de l'app : association terminée, le code ne vaut plus rien
    store.delete('code:' + link.code); Object.assign(link, { code: null, exp: 0, used: now }); store.put('link:' + link.n, link);
  }
  if (call.op === 'state') { touch(store, link, now); return view(link, role, now); }
  if (call.op === 'unlink') { if (!onlyKeys(b, [])) return fail(400, 'format'); drop(store, link); return reply(200, { v: 1, linked: false }); }
  if (call.op === 'choice') {
    if (!onlyKeys(b, ['day', 'car', 'ago']) || !validDay(b.day) || !CARS.includes(b.car) || !Number.isSafeInteger(b.ago) || b.ago < 0 || b.ago > LIMITS.AGO_S) return fail(400, 'format');
    if (!done(link)) return fail(409, 'unlinked');
    const gap = (dayMs(b.day) - dayMs(new Date(now).toISOString().slice(0, 10))) / DAY_MS;
    if (gap < -LIMITS.KEEP_DAYS || gap > LIMITS.AHEAD_DAYS) return fail(400, 'day');
    cleanDays(link, now);
    const at = now - b.ago * 1000, old = link.days[b.day];
    // Renvoi du même choix (réponse perdue en route) : rien de nouveau, même numéro.
    if (old && old.by === role && old.car === b.car && Math.abs(old.at - at) <= 5000) return view(link, role, now, { kept: false });
    // Arrivé en retard : un choix plus récent existe déjà pour ce jour, il reste.
    if (old && old.at > at) return view(link, role, now, { kept: true });
    link.seq++; link.used = now; link.days[b.day] = { car: b.car, at, by: role, seq: link.seq, ack: null };
    store.put('link:' + link.n, link);
    return view(link, role, now, { kept: false });
  }
  if (call.op === 'ack') {   // app : « ce choix-là est appliqué »
    if (!onlyKeys(b, ['day', 'seq']) || !validDay(b.day) || !Number.isSafeInteger(b.seq) || b.seq < 1) return fail(400, 'format');
    if (role !== 'app') return fail(403, 'role');
    const row = cleanDays(link, now).days[b.day];
    if (row && row.seq === b.seq && row.by === 'widget' && !row.ack) { row.ack = now; link.used = now; store.put('link:' + link.n, link); }
    return view(link, role, now);
  }
  return fail(404, 'route');
}
