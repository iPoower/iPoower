// Vrai relais « voiture du jour » (tools/widget-relay/worker.mjs) exécuté dans Node : seul le stockage du Durable Object est simulé
// (mêmes contrats : clés triées, valeurs copiées à la lecture et à l'écriture). Aucun réseau. Horloge : Date.now() du processus.
'use strict';
const path = require('node:path'), { AsyncLocalStorage } = require('node:async_hooks');
// Heure propre au relais, limitée à l'appel en cours : l'horloge du processus (dont se sert Playwright) n'est jamais décalée.
const CLOCK = new AsyncLocalStorage();
function atTime(t, fn) {
  if (!atTime.real) { const real = atTime.real = Date.now; Date.now = () => { const v = CLOCK.getStore(); return v === undefined ? real() : v; }; }
  return CLOCK.run(t, fn);
}
const ORIGIN = 'https://race-control-ipoower.pages.dev', BASE = 'https://relais-voiture.example/';
async function relay(origin = ORIGIN) {
  const W = await import(path.join(__dirname, '../../tools/widget-relay/worker.mjs')), R = await import(path.join(__dirname, '../../tools/widget-relay/relay.mjs'));
  const data = new Map(), copy = v => structuredClone(v), storage = { alarm: null,
    kv: { get: k => data.has(k) ? copy(data.get(k)) : undefined, put: (k, v) => { data.set(k, copy(v)); }, delete: k => data.delete(k),
      list: ({ prefix }) => [...data].filter(([k]) => k.startsWith(prefix)).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => [k, copy(v)]) },
    async getAlarm() { return this.alarm; }, async setAlarm(t) { this.alarm = t; } };
  let object = new W.CarLinks({ storage });
  const env = { APP_ORIGINS: origin, LINKS: { idFromName: n => n, get: () => ({ fetch: (u, i) => object.fetch(new Request(u, i)) }) } };
  const call = (method, p, { id, body, from = null, ip = '192.0.2.1', raw } = {}) => W.default.fetch(new Request(BASE + p, { method,
    headers: { 'CF-Connecting-IP': ip, ...(id ? { Authorization: 'Bearer ' + id } : {}), ...(from ? { Origin: from } : {}) }, ...(method === 'GET' || method === 'OPTIONS' ? {} : { body: raw ?? JSON.stringify(body ?? {}) }) }), env);
  // ask : réponse lue ; restart : objet rechargé (mémoire perdue, stockage conservé), comme après une mise en veille chez Cloudflare.
  const ask = async (...a) => { const r = await call(...a), t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null, headers: r.headers }; };
  return { W, R, env, data, storage, call, ask, alarm: () => object.alarm(), restart: () => { object = new W.CarLinks({ storage }); }, ORIGIN: origin, BASE };
}
module.exports = { relay, atTime, ORIGIN, BASE };
