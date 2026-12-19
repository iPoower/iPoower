// Relais « voiture du jour » (tools/widget-relay) : association, rôles, plus récent gagnant, confirmation, refus, expiration, confidentialité.
// Vrai code du Worker, stockage simulé, horloge simulée, aucun réseau. Identifiants tirés au hasard pendant le test, jamais affichés.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { relay, ORIGIN } = require('./lib/widget-relay-local');
const real = Date.now; let T = Date.parse('2026-12-21T05:05:00Z'); Date.now = () => T;
let n = 0; const check = async (label, fn) => { await fn(); n++; console.log('✅ ' + label); };
const DAY = '2026-12-21', put = (day, car, ago = 0) => ({ body: { day, car, ago } });
async function paired(r) {
  const p = await r.ask('POST', 'pair'), l = await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN });
  assert.equal(l.status, 200); assert.equal((await r.ask('GET', 'state', { id: l.body.id, from: ORIGIN })).status, 200); return { w: p.body.id, a: l.body.id };
}
(async () => {
  await check('association : code à 8 chiffres et identifiant pour le widget, puis identifiant distinct pour l’app ; un seul usage', async () => {
    const r = await relay(), p = await r.ask('POST', 'pair');
    assert.equal(p.status, 201); assert.match(p.body.code, /^\d{8}$/); assert.match(p.body.id, /^[0-9a-f]{64}$/); assert.equal(p.body.ttl, 600);
    assert.deepEqual((await r.ask('GET', 'state', { id: p.body.id })).body.linked, false);
    const l = await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN });
    assert.equal(l.status, 200); assert.match(l.body.id, /^[0-9a-f]{64}$/); assert.notEqual(l.body.id, p.body.id); assert.deepEqual(l.body.days, []); assert(!('fresh' in l.body) && !('code' in l.body));
    assert.equal((await r.ask('GET', 'state', { id: p.body.id })).body.linked, false, 'pas encore servi : pas encore relié');
    const again = await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN }); assert.equal(again.status, 200, 'réponse perdue : même code accepté tant que l’app ne s’est pas servie de son identifiant');
    assert.equal((await r.ask('GET', 'state', { id: l.body.id, from: ORIGIN })).status, 401, 'un seul identifiant d’app à la fois'); assert.equal((await r.ask('GET', 'state', { id: again.body.id, from: ORIGIN })).status, 200);
    assert.equal((await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN })).status, 404, 'code éteint dès le premier échange');
    assert.equal((await r.ask('GET', 'state', { id: p.body.id })).body.linked, true);
    assert.equal((await r.ask('POST', 'pair', { id: p.body.id })).status, 409, 'widget déjà relié : aucun nouveau code');
  });
  await check('code : expiré après 10 minutes ; nouveau code pour le même widget, l’ancien ne marche plus', async () => {
    const r = await relay(), p = await r.ask('POST', 'pair'); T += 601e3;
    assert.equal((await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN })).status, 404);
    const q = await r.ask('POST', 'pair', { id: p.body.id }); assert.equal(q.status, 200); assert(!('id' in q.body), 'identifiant conservé, jamais renvoyé');
    assert.equal((await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN })).status, 404);
    const lost = await r.ask('POST', 'link', { body: { code: q.body.code }, from: ORIGIN }); assert.equal(lost.status, 200);
    const z = await r.ask('POST', 'pair', { id: p.body.id }); assert.equal(z.status, 200, 'association restée en chemin : le widget peut toujours redemander un code'); assert.equal((await r.ask('GET', 'state', { id: lost.body.id, from: ORIGIN })).status, 401);
  });
  await check('choix du widget lu par l’app, confirmé, confirmation visible sur le widget ; lecture sans effet', async () => {
    const r = await relay(), { w, a } = await paired(r);
    const c = await r.ask('PUT', 'choice', { id: w, ...put(DAY, '308') }); assert.deepEqual(c.body.days, [{ day: DAY, car: '308', at: T, by: 'widget', seq: 1, ack: null }]);
    const before = JSON.stringify([...r.data]); for (let i = 0; i < 3; i++) await r.ask('GET', 'state', { id: a, from: ORIGIN }); assert.equal(JSON.stringify([...r.data]), before);
    assert.equal((await r.ask('POST', 'ack', { id: w, body: { day: DAY, seq: 1 } })).status, 403, 'le widget ne confirme pas pour l’app');
    T += 2000; await r.ask('POST', 'ack', { id: a, from: ORIGIN, body: { day: DAY, seq: 1 } });
    assert.equal((await r.ask('GET', 'state', { id: w })).body.days[0].ack, T);
    await r.ask('PUT', 'choice', { id: w, ...put(DAY, 'none') }); await r.ask('POST', 'ack', { id: a, from: ORIGIN, body: { day: DAY, seq: 1 } });
    assert.equal((await r.ask('GET', 'state', { id: w })).body.days[0].ack, null, 'une confirmation périmée ne vaut pas pour le nouveau choix');
  });
  await check('le plus récent gagne, quel que soit l’ordre d’arrivée ; un renvoi ne compte pas deux fois ; chaque jour est indépendant', async () => {
    const r = await relay(), { w, a } = await paired(r);
    await r.ask('PUT', 'choice', { id: w, ...put(DAY, '308') });
    let late = await r.ask('PUT', 'choice', { id: a, from: ORIGIN, ...put(DAY, 'i20n', 120) }); assert.equal(late.body.kept, true); assert.equal(late.body.days[0].car, '308');
    T += 5000; late = await r.ask('PUT', 'choice', { id: a, from: ORIGIN, ...put(DAY, 'i20n', 2) }); assert.equal(late.body.kept, false); assert.deepEqual([late.body.days[0].car, late.body.days[0].by, late.body.days[0].seq], ['i20n', 'app', 2]);
    T += 3000; const again = await r.ask('PUT', 'choice', { id: a, from: ORIGIN, ...put(DAY, 'i20n', 5) }); assert.equal(again.body.days[0].seq, 2, 'renvoi après réponse perdue');
    await r.ask('PUT', 'choice', { id: w, ...put('2026-12-22', '308') });
    const s = (await r.ask('GET', 'state', { id: a, from: ORIGIN })).body.days; assert.deepEqual(s.map(x => [x.day, x.car]), [[DAY, 'i20n'], ['2026-12-22', '308']]);
  });
  await check('refus : origine, adresse, identifiant, champ, voiture, jour, âge, taille, JSON, choix avant association', async () => {
    const r = await relay(), p = await r.ask('POST', 'pair'); assert.equal((await r.ask('PUT', 'choice', { id: p.body.id, ...put(DAY, '308') })).status, 409);
    const { w, a } = await paired(r), bad = async (want, ...q) => assert.equal((await r.ask(...q)).status, want, JSON.stringify(q.slice(0, 2)) + want);
    await bad(403, 'GET', 'state', { id: a, from: 'https://ailleurs.example' }); await bad(403, 'GET', '', { from: 'null' });
    await bad(401, 'GET', 'state'); await bad(401, 'GET', 'state', { id: 'f'.repeat(64) }); await bad(404, 'GET', 'state?id=' + w); await bad(404, 'DELETE', 'state', { id: w }); await bad(404, 'GET', 'liste', { id: w });
    for (const body of [{ day: DAY, car: '208', ago: 0 }, { day: '2026-02-30', car: '308', ago: 0 }, { day: DAY, car: '308', ago: -1 }, { day: DAY, car: '308', ago: 1.5 }, { day: DAY, car: '308', ago: 48 * 3600 + 1 }, { day: DAY, car: '308' },
      { day: DAY, car: '308', ago: 0, lieu: 'Lieu A' }, { day: '2026-12-18', car: '308', ago: 0 }, { day: '2026-12-29', car: '308', ago: 0 }, [], null]) await bad(400, 'PUT', 'choice', { id: w, body: body === null ? undefined : body, raw: body === null ? 'null' : undefined });
    await bad(400, 'PUT', 'choice', { id: w, raw: '{' }); await bad(413, 'PUT', 'choice', { id: w, raw: ' '.repeat(300) });
    assert.deepEqual((await r.ask('GET', 'state', { id: w })).body.days, [], 'aucun refus n’a laissé de trace');
    await bad(403, 'POST', 'link', { id: w, body: { code: '12345678' } }); await bad(403, 'POST', 'pair', { id: a }); await bad(400, 'POST', 'link', { body: { code: '1234' }, from: ORIGIN });
  });
  await check('en-têtes : app seule autorisée, préflight, jamais de cache, santé sans donnée', async () => {
    const r = await relay(), h = await r.ask('GET', '', { from: ORIGIN }); assert.deepEqual(h.body, { ok: true, service: 'race-control-widget-relay', v: 1 });
    assert.equal(h.headers.get('access-control-allow-origin'), ORIGIN); assert.equal(h.headers.get('cache-control'), 'no-store'); assert.equal((await r.ask('GET', '')).headers.get('access-control-allow-origin'), null);
    const o = await r.call('OPTIONS', 'choice', { from: ORIGIN }); assert.equal(o.status, 204); assert.equal(o.headers.get('access-control-allow-headers'), 'authorization, content-type'); assert.equal((await r.call('OPTIONS', 'choice', { from: 'https://ailleurs.example' })).status, 403);
  });
  await check('codes au hasard : freinés par adresse puis au total, sans gêner une liaison existante', async () => {
    const r = await relay(), { w } = await paired(r); let slow = 0;
    for (let i = 0; i < 14; i++) if ((await r.ask('POST', 'link', { body: { code: String(10000000 + i) }, from: ORIGIN, ip: '198.51.100.7' })).status === 429) slow++; assert.equal(slow, 4);
    for (let i = 0; i < 300; i++) await r.ask('POST', 'link', { body: { code: String(20000000 + i) }, from: ORIGIN, ip: '203.0.113.' + i % 250 });
    assert.equal((await r.ask('POST', 'link', { body: { code: '30000000' }, from: ORIGIN, ip: '203.0.113.251' })).status, 429);
    assert.equal((await r.ask('PUT', 'choice', { id: w, ...put(DAY, '308') })).status, 200);
    for (let i = 0; i < 12; i++) await r.ask('POST', 'pair', { ip: '198.51.100.8' }); assert.equal((await r.ask('POST', 'pair', { ip: '198.51.100.8' })).status, 429);
    T += 601e3; assert.equal((await r.ask('POST', 'pair', { ip: '198.51.100.8' })).status, 201, 'fenêtre de 10 minutes');
  });
  await check('délier : un côté suffit, l’autre l’apprend, plus rien n’est gardé ; nouvelle association = ancienne effacée', async () => {
    const r = await relay(), one = await paired(r); await r.ask('PUT', 'choice', { id: one.w, ...put(DAY, '308') });
    await r.ask('POST', 'unlink', { id: one.w }); assert.equal((await r.ask('GET', 'state', { id: one.a, from: ORIGIN })).status, 401); assert.deepEqual([...r.data.keys()], ['next']);
    const two = await paired(r), p = await r.ask('POST', 'pair'), l = await r.ask('POST', 'link', { id: two.a, body: { code: p.body.code }, from: ORIGIN });
    assert.equal(l.status, 200); assert.equal((await r.ask('GET', 'state', { id: two.w })).status, 401);
  });
  await check('durées : choix effacé après 2 jours, association jamais finie et liaison muette 120 jours effacées, ménage quotidien', async () => {
    const r = await relay(), { w, a } = await paired(r); await r.ask('PUT', 'choice', { id: w, ...put(DAY, '308') }); await r.ask('POST', 'pair'); assert(r.storage.alarm > T, 'ménage programmé');
    T += 86400e3; r.restart(); await r.alarm(); assert.equal([...r.data.keys()].filter(k => k.startsWith('link:')).length, 1); assert.equal((await r.ask('GET', 'state', { id: a, from: ORIGIN })).body.days.length, 1, 'stockage conservé après un redémarrage');
    T = Date.parse('2026-12-24T00:00:01Z'); await r.alarm(); assert(![...r.data.values()].some(v => v.days && Object.keys(v.days).length)); assert.equal((await r.ask('GET', 'state', { id: w })).status, 200);
    T += 121 * 86400e3; r.storage.alarm = null; await r.alarm(); assert.deepEqual([...r.data.keys()], ['next']); assert.equal(r.storage.alarm, null, 'plus de ménage sans liaison');
  });
  await check('confidentialité : ni identifiant, ni code, ni adresse réseau en clair dans le stockage ; aucun journal ; aucun secret dans la configuration', async () => {
    const r = await relay(), p = await r.ask('POST', 'pair', { ip: '198.51.100.99' }), l = await r.ask('POST', 'link', { body: { code: p.body.code }, from: ORIGIN, ip: '198.51.100.99' }); await r.ask('GET', 'state', { id: l.body.id, from: ORIGIN }); await r.ask('PUT', 'choice', { id: p.body.id, ...put('2027-04-25', '308') });
    const all = JSON.stringify([...r.data]); for (const secret of [p.body.id, l.body.id, p.body.code, '198.51.100.99']) assert(!all.includes(secret));
    const dir = path.join(__dirname, '../tools/widget-relay'), src = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n'); assert(!/console\./.test(src)); assert(/\[observability\]\nenabled = false/.test(src));
    assert(/APP_ORIGINS = "https:\/\/race-control-ipoower\.pages\.dev"/.test(src) && /new_sqlite_classes = \["CarLinks"\]/.test(src)); assert.deepEqual(Object.keys(r.W).sort(), ['CarLinks', 'default'], 'workerd refuse tout autre export');
  });
  console.log(`${n}/${n} contrôles OK`);
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); process.exit(1); }).finally(() => { Date.now = real; });
