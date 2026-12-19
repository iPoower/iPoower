// Point d'entrée Cloudflare Workers du relais « voiture du jour » : adresses, en-têtes, tailles et hasard. Toute la règle vit dans relay.mjs.
// Exports : le point d'entrée par défaut et la classe du Durable Object (stockage SQLite, inclus dans l'offre gratuite), rien d'autre.
// Aucun journal : ni console, ni observabilité. L'identifiant voyage dans l'en-tête Authorization, jamais dans une adresse.
import { handle, purge, LIMITS } from './relay.mjs';

const ROUTES = { 'POST /pair': 'pair', 'POST /link': 'link', 'GET /state': 'state', 'PUT /choice': 'choice', 'POST /ack': 'ack', 'POST /unlink': 'unlink' };
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = text => crypto.subtle.digest('SHA-256', new TextEncoder().encode('rc-voiture-v1|' + text)).then(hex);
// Code à 8 chiffres sans biais : les tirages au-delà du dernier multiple de 10^8 sont refaits.
function newCode() { const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= 4200000000); return String(a[0] % 1e8).padStart(8, '0'); }
const newId = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const origins = env => String(env && env.APP_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
function send(status, body, origin) {
  const h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', vary: 'Origin' };
  if (origin) h['access-control-allow-origin'] = origin;
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: h });
}
async function smallText(request) {
  if (Number(request.headers.get('content-length')) > LIMITS.BODY) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length; if (size > LIMITS.BODY) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  return new TextDecoder().decode(all);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    // Un navigateur envoie toujours Origin : seule l'app est acceptée. Le widget n'est pas un navigateur, il n'en envoie pas.
    if (origin !== null && !origins(env).includes(origin)) return send(403, { error: 'origin' });
    if (request.method === 'OPTIONS') {
      const r = send(204, null, origin);
      r.headers.set('access-control-allow-methods', 'GET, POST, PUT'); r.headers.set('access-control-allow-headers', 'authorization, content-type'); r.headers.set('access-control-max-age', '86400');
      return r;
    }
    if (request.method === 'GET' && url.pathname === '/') return send(200, { ok: true, service: 'race-control-widget-relay', v: 1 }, origin);
    const op = url.search ? null : ROUTES[request.method + ' ' + url.pathname];
    if (!op) return send(404, { error: 'route' }, origin);
    let body = null;
    if (request.method !== 'GET') {
      const text = await smallText(request); if (text === null) return send(413, { error: 'size' }, origin);
      try { body = text ? JSON.parse(text) : {}; } catch { return send(400, { error: 'format' }, origin); }
    }
    const auth = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
    const making = op === 'pair' || op === 'link', id = making ? newId() : null, code = op === 'pair' ? newCode() : null;
    const call = { op, body, who: auth ? await sha('id|' + auth[1]) : null, ip: making ? await sha('ip|' + (request.headers.get('CF-Connecting-IP') || '')) : null,
      fresh: making ? { id: await sha('id|' + id), code: code && await sha('code|' + code) } : null,
      code: op === 'link' && body && typeof body.code === 'string' ? await sha('code|' + body.code.slice(0, 16)) : null };
    try {
      const stub = env.LINKS.get(env.LINKS.idFromName('v1'));
      const r = await (await stub.fetch('https://links/', { method: 'POST', body: JSON.stringify(call) })).json();
      // Les valeurs tirées au hasard ne sont rendues qu'ici, une seule fois, à celui qui les a demandées.
      const out = r.status < 300 && making ? { ...r.body, ...(r.body.fresh ? { id } : {}), ...(code ? { code } : {}) } : r.body;
      if (making && out) delete out.fresh;
      return send(r.status, out, origin);
    } catch { return send(503, { error: 'retry' }, origin); }
  }
};

export class CarLinks {
  constructor(state) {
    this.state = state; this.mem = new Map();
    const kv = state.storage.kv;
    this.store = { get: k => kv.get(k), put: (k, v) => kv.put(k, v), delete: k => kv.delete(k), list: prefix => [...kv.list({ prefix })].map(([, v]) => v) };
  }
  async fetch(request) {
    const call = await request.json(), r = handle(this.store, this.mem, call, Date.now());
    if (call.op !== 'state' && r.status < 300 && await this.state.storage.getAlarm() === null) await this.state.storage.setAlarm(Date.now() + 864e5);
    return Response.json(r);
  }
  // Ménage quotidien, tant qu'il reste une liaison : rien ne survit à sa durée de vie, même si plus personne n'appelle.
  async alarm() { if (purge(this.store, Date.now()).left) await this.state.storage.setAlarm(Date.now() + 864e5); }
}
