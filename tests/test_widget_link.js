// Widget iPhone ↔ app, voiture du jour : cœur pur (validation, décision), puis VRAI code de liaison de l'app (widget-link-view.js) face
// au VRAI relais (tools/widget-relay), réseau en mémoire avec pannes tirées au sort. Données fictives (« Voiture A », « Voiture B »).
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { relay, BASE } = require('./lib/widget-relay-local'), W = require('../src/app/widget-link-core.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), SRC = read('src/app/widget-link-core.js') + read('src/app/widget-link-view.js');
const real = Date.now; let T = Date.parse('2026-12-21T05:05:00Z'); Date.now = () => T;
let n = 0; const check = async (label, fn) => { await fn(); n++; console.log('✅ ' + label); };
const CARS = [{ id: 'carA', name: 'Voiture A i20 N', short: 'A' }, { id: 'carB', name: 'Voiture B 308', short: 'B' }, { id: 'carC', name: 'Voiture C', short: 'C' }];
const MAP = { i20n: 'carA', 308: 'carB' }, DAY = '2026-12-21', ID = 'a'.repeat(64), ids = CARS.map(c => c.id);
const row = (car, o = {}) => ({ day: DAY, car, at: T, by: 'widget', seq: 3, ack: null, ...o }), L = (o = {}) => W.clean({ v: 1, id: ID, cars: MAP, ...o }, CARS);
const dec = (days, o = {}) => W.decide({ days, link: L(), today: DAY, activeId: 'carA', tripOn: false, ids, ...o });

// L'app : mêmes noms globaux que src/app.js, réduits au strict nécessaire. net(url, init) décide du sort de chaque requête.
function app(r, net = {}) {
  const store = new Map(), el = new Map(), ctx = { console, Date, JSON, Math, Object, Array, Set, Number, String, Error, Promise, AbortController, setTimeout, clearTimeout, Request, Response };
  const A = { store, el, ctx, active: 'carA', trip: null, locked: false, offline: false, degraded: false, renders: 0, changes: [], net, calls: [] };
  Object.assign(ctx, { window: { TWRC_WIDGET_RELAY: BASE, addEventListener() {} }, document: { hidden: false, addEventListener() {}, getElementById: id => el.get(id) || null }, S: { cars: CARS }, DEMO: { on: false }, LIVE: { phase: 'idle' },
    esc: s => String(s), lsGet: k => A.locked ? null : store.get(k) ?? null, lsSet: (k, v) => { if (!A.locked) store.set(k, v); }, APP_STORAGE: { removeItem: k => store.delete(k) }, LOCKED: () => A.locked, offlineNow: () => A.offline,
    placeToday: () => new Date(T + 3600e3).toISOString().slice(0, 10), renderSettings() {}, renderDayContext() { A.renders++; }, USER_STORE: { durability: () => ({ status: A.degraded ? 'degraded' : 'durable' }) }, appAction: fn => fn(),
    fetch: async (url, init) => {
      const call = init.method + ' ' + url.slice(BASE.length); A.calls.push({ call, body: init.body, auth: init.headers.authorization, init });
      const fate = A.net.next ? A.net.next(call) : 'ok'; if (fate === 'lost') throw new TypeError('réseau');
      const res = await r.call(init.method, url.slice(BASE.length), { id: (init.headers.authorization || '').slice(7) || undefined, raw: init.body, from: r.ORIGIN });
      if (fate === 'reply-lost') throw new TypeError('réponse perdue'); if (typeof fate === 'function') await fate(); return fate && fate.body ? new Response(fate.body, { status: fate.status || 200 }) : res;
    } });
  Object.defineProperty(ctx, 'TRIPSTART', { get: () => A.trip });
  const day = { get activeCarId() { return A.active; }, set activeCarId(v) { A.active = v; A.changes.push(v); } }; ctx.appDay = () => day;
  vm.createContext(ctx); vm.runInContext(SRC + `;function appSetCar(id) { if (!S.cars.some(c => c.id === id)) return false; appAction(() => { appDay().activeCarId = id; }); widgetLinkCarChanged(); }
    this.X = { sync: widgetLinkSync, run: widgetLinkRun, set: appSetCar, act: widgetLinkAction, pair: widgetLinkPair, bar: widgetLinkBarHtml, settings: widgetLinkSettingsHtml, link: widgetLinkRead, ui: WIDGET_LINK, status: () => widgetLinkStatus(widgetLinkRead()) };`, ctx);
  A.X = ctx.X;
  A.idle = async () => { for (let i = 0, calm = 0; i < 400 && calm < 4; i++) { await new Promise(s => setTimeout(s, 0)); calm = A.X.ui.busy || A.X.ui.again ? 0 : calm + 1; } assert(!A.X.ui.busy, 'liaison bloquée'); };
  A.sync = async () => { A.X.sync(true); await A.idle(); };
  return A;
}
async function linked(net) {
  const r = await relay(), p = await r.ask('POST', 'pair'), A = app(r, net); for (const [k, v] of [['wlCode', p.body.code], ['wlCar-i20n', 'carA'], ['wlCar-308', 'carB']]) A.el.set(k, { value: v, focus() {} });
  await A.X.pair(); await A.idle(); assert(A.X.link(), A.X.status()); A.calls.length = 0;
  const w = (method, p2, body) => r.ask(method, p2, { id: p.body.id, body });
  return { r, A, w, pick: (car, day = DAY, ago = 0) => w('PUT', 'choice', { day, car, ago }), seen: async (day = DAY) => (await w('GET', 'state')).body.days.find(d => d.day === day) };
}
(async () => {
  await check('cœur : adresse, code, voitures proposées seulement sans ambiguïté, état abîmé = non relié', () => {
    for (const ok of ['https://relais-voiture.example/']) assert.equal(W.base(ok), ok); for (const bad of ['', undefined, 'http://a.example/', 'https://a.example', 'https://a.example/x/', 'https://u@a.example/', 'https://a.example/?x=1']) assert.equal(W.base(bad), null);
    assert.equal(W.code(' 1234 5678'), '12345678'); for (const bad of ['1234567', '123456789', 'abcdefgh', null]) assert.equal(W.code(bad), null);
    assert.deepEqual(W.guess(CARS), { i20n: 'carA', 308: 'carB' }); assert.deepEqual(W.guess([...CARS, { id: 'x', name: 'autre 308' }]), { i20n: 'carA', 308: null }); assert.deepEqual(W.guess([{ id: 'y', name: 'Modèle 3080' }]), { i20n: null, 308: null });
    assert.deepEqual(W.cars({ i20n: 'carA', 308: 'carA' }, CARS), { i20n: null, 308: null }); assert.equal(W.toCode(MAP, 'carC'), 'none'); assert.equal(W.toCode({ i20n: null, 308: null }, null), 'none');
    for (const bad of [null, [], { v: 2, id: ID }, { v: 1, id: 'court' }]) assert.equal(W.clean(bad, CARS), null);
    const c = L({ applied: { day: DAY, seq: 1, from: 'carA', to: 'carB', at: -1 }, out: { day: DAY, car: '208', at: T }, done: { day: 'hier', seq: 1 } }); assert.deepEqual([c.applied, c.out, c.done], [null, null, null]);
  });
  await check('cœur : réponse du relais refusée en entier au moindre écart', () => {
    const good = { v: 1, role: 'app', linked: true, now: T, days: [row('308')] }; assert.equal(W.reply(good).days.length, 1);
    for (const bad of [null, { ...good, v: 2 }, { ...good, role: 'widget' }, { ...good, linked: false }, { ...good, days: {} }, ...[{ car: '208' }, { by: 'autre' }, { seq: 0 }, { day: '2026-13-01' }, { at: '1' }, { ack: 'oui' }].map(x => ({ ...good, days: [row('308', x)] })), { ...good, days: [row('308'), row('i20n')] }]) assert.equal(W.reply(bad), null);
    assert.equal(W.ago(T - 90e3, T), 90); assert.equal(W.ago(T + 5e3, T), 0, 'horloge en avance'); assert.equal(W.ago(T - 49 * 3600e3, T), null);
  });
  await check('cœur : appliquer, déjà fait, déjà traité, jour passé, jour à venir, trajet en cours, voiture inconnue, retrait', () => {
    assert.deepEqual([dec([row('308')]).act, dec([row('308')]).to], ['apply', 'carB']); assert.equal(dec([row('i20n')]).act, 'same'); assert.equal(dec([row('308', { by: 'app' })]).act, 'none');
    assert.equal(dec([row('308')], { link: L({ done: { day: DAY, seq: 3 } }) }).act, 'none'); assert.equal(dec([row('308')], { link: L({ done: { day: '2026-12-20', seq: 9 } }) }).act, 'apply', 'le numéro d’un autre jour ne masque rien');
    assert.equal(dec([row('308', { day: '2026-12-20' })]).act, 'none'); assert.equal(dec([row('308', { day: '2026-12-22' })]).act, 'wait'); assert.equal(dec([row('308')], { tripOn: true }).act, 'hold'); assert.equal(dec([row('308')], { link: L({ held: { day: DAY, seq: 3 } }) }).act, 'hold', 'question gardée après le trajet');
    assert.equal(dec([row('308')], { link: L({ cars: {} }) }).act, 'unmapped'); assert.equal(dec([row('none')]).act, 'same');
    const applied = { day: DAY, seq: 2, from: 'carC', to: 'carA', at: T }; assert.deepEqual([dec([row('none')], { link: L({ applied }) }).act, dec([row('none')], { link: L({ applied }) }).to], ['undo', 'carC']); assert.equal(dec([row('none')], { link: L({ applied }), activeId: 'carB' }).act, 'same', 'voiture changée depuis : rien à défaire');
  });
  await check('widget → app : 308 choisie, voiture active changée, bandeau avec l’heure et « Annuler », widget confirmé ; une seule fois', async () => {
    const { A, pick, seen } = await linked(); await pick('308'); await A.sync();
    assert.equal(A.active, 'carB'); assert.match(A.X.bar(), /<b>B<\/b> · choisie depuis le widget à 06:05.*Annuler/); assert.equal((await seen()).ack, T);
    await A.sync(); await A.sync(); assert.deepEqual(A.changes, ['carB']); A.X.act('undo'); await A.idle(); assert.equal(A.active, 'carA'); assert.deepEqual([(await seen()).car, (await seen()).by], ['none', 'app']); assert.equal(A.X.bar(), '');
    await A.sync(); assert.equal(A.active, 'carA');
  });
  await check('app → widget : choix dans l’app affiché par le widget ; troisième voiture = aucun des deux ; jamais renvoyé en boucle', async () => {
    const { A, seen } = await linked(); A.X.set('carB'); await A.idle(); assert.deepEqual([(await seen()).car, (await seen()).by], ['308', 'app']); T += 60e3; A.X.set('carC'); await A.idle(); assert.equal((await seen()).car, 'none');
    const before = A.calls.length; await A.sync(); assert.deepEqual(A.calls.slice(before).map(c => c.call), ['GET state']); assert.equal(A.active, 'carC');
  });
  await check('même jour, deux choix : le plus récent gagne, même si l’app était hors connexion', async () => {
    const { A, pick, seen } = await linked(); A.offline = true; A.X.set('carA'); await A.idle(); T += 60e3; await pick('308'); T += 60e3; A.offline = false; await A.sync(); assert.equal(A.active, 'carB', 'widget plus récent');
    T += 60e3; A.offline = true; A.X.set('carA'); T += 60e3; A.offline = false; await A.sync(); assert.equal(A.active, 'carA', 'app plus récente'); assert.equal((await seen()).car, 'i20n');
  });
  await check('retrait sur le widget : voiture précédente remise et annoncée ; rien si la voiture a changé entre-temps', async () => {
    const { A, pick } = await linked(); await pick('308'); await A.sync(); T += 9e3; await pick('none'); await A.sync(); assert.equal(A.active, 'carA'); assert.match(A.X.bar(), /Choix retiré sur le widget/);
    T += 9e3; await pick('308'); await A.sync(); T += 9e3; A.X.set('carC'); await A.idle(); T += 9e3; await pick('none'); await A.sync(); assert.equal(A.active, 'carC');
  });
  await check('trajet en cours : rien ne change, l’app demande ; garder ou prendre ; question conservée après l’arrivée et au rechargement', async () => {
    const { r, A, pick, seen } = await linked(); A.trip = { key: 'fictif' }; await pick('308'); await A.sync(); assert.equal(A.active, 'carA'); assert.match(A.X.bar(), /Trajet en cours avec A : rien n’a changé.*Prendre B.*Garder A/); assert.equal((await seen()).ack, null);
    A.trip = null; await A.sync(); assert.equal(A.active, 'carA', 'jamais changée seule à l’arrivée'); const B = app(r); B.store.set('twrc.drive.widget', A.store.get('twrc.drive.widget')); await B.sync(); assert.match(B.X.bar(), /Trajet fait avec A/);
    T += 9e3; A.X.act('keep'); await A.idle(); assert.equal((await seen()).car, 'i20n'); assert.equal(A.X.bar(), ''); T += 9e3; A.trip = { key: 'fictif' }; await pick('308'); await A.sync(); A.X.act('take'); await A.idle(); assert.equal(A.active, 'carB'); assert((await seen()).ack);
  });
  await check('jour à venir : annoncé, appliqué ce jour-là seulement ; jour passé : jamais appliqué', async () => {
    const t0 = T, { A, pick } = await linked(); await pick('308', '2026-12-22'); await A.sync(); assert.equal(A.active, 'carA'); assert.match(A.X.status(), /Choix reçu pour le 22\/12 : 308/);
    T = Date.parse('2026-12-22T05:10:00Z'); await A.sync(); assert.equal(A.active, 'carB'); T += 10e3; await pick('i20n', '2026-12-22'); T = Date.parse('2026-12-23T07:00:00Z'); await A.sync(); assert.equal(A.active, 'carB'); T = t0;
  });
  await check('panne : requête ou réponse perdue, réponse piégée, stockage refusé : rien de faux, reprise sans doublon', async () => {
    const fates = [], { A, pick, seen } = await linked({ next: () => fates.shift() || 'ok' }); await pick('308'); fates.push('lost'); await A.sync(); assert.equal(A.active, 'carA'); assert.match(A.X.status(), /Échec à .* injoignable/);
    for (const body of ['<html>', '{"v":1}', JSON.stringify({ v: 1, role: 'app', linked: true, now: T, days: [row('208')] }), 'x'.repeat(9000)]) { fates.push({ body }); await A.sync(); assert.equal(A.active, 'carA'); assert.match(A.X.status(), /réponse inattendue/); }
    A.degraded = true; await A.sync(); assert.equal((await seen()).ack, null, 'jamais confirmé sans enregistrement sûr'); A.degraded = false; A.active = 'carA';
    fates.push('ok', 'lost'); await A.sync(); assert.equal(A.active, 'carB'); assert.equal((await seen()).ack, null); await A.sync(); assert((await seen()).ack, 'confirmation renvoyée'); assert.match(A.X.status(), /Relié/);
    T += 9e3; fates.push('reply-lost'); A.X.set('carA'); await A.idle(); const s1 = (await seen()).seq; await A.sync(); assert.equal((await seen()).seq, s1, 'renvoi reconnu'); assert.equal(A.active, 'carA');
  });
  await check('voiture changée dans l’app PENDANT la lecture : le choix du widget, plus ancien, n’écrase rien', async () => {
    const fates = [], x = await linked({ next: () => fates.shift() || 'ok' }); await x.pick('308'); T += 5e3; fates.push(async () => { x.A.X.set('carC'); }); await x.A.sync(); assert.equal(x.A.active, 'carC'); assert.deepEqual([(await x.seen()).car, (await x.seen()).by], ['none', 'app']);
  });
  await check('silence complet : app non reliée, verrouillée, en démo, hors connexion, relais non configuré ; délier des deux côtés', async () => {
    const r = await relay(), A = app(r); await A.sync(); A.X.set('carB'); await A.idle(); assert.equal(A.calls.length, 0); assert.equal(A.store.size, 0); assert.match(A.X.settings(), /Pas encore relié : aucune donnée envoyée/);
    const x = await linked(); for (const k of ['locked', 'offline']) { x.A[k] = true; await x.A.sync(); x.A.X.set('carB'); await x.A.idle(); x.A[k] = false; } x.A.ctx.DEMO.on = true; await x.A.sync(); assert.equal(x.A.calls.length, 0); x.A.ctx.DEMO.on = false;
    await x.w('POST', 'unlink', {}); await x.A.sync(); assert.equal(x.A.X.link(), null); assert.match(x.A.X.status(), /n’est plus relié/);
    const fates = ['reply-lost'], z = await relay(), p = await z.ask('POST', 'pair'), Z = app(z, { next: () => fates.shift() || 'ok' }); for (const [k, v] of [['wlCode', p.body.code], ['wlCar-i20n', 'carA'], ['wlCar-308', 'carB']]) Z.el.set(k, { value: v, focus() {} });
    await Z.X.pair(); await Z.idle(); assert.equal(Z.X.link(), null); assert.match(Z.X.status(), /Association impossible/); await Z.X.pair(); await Z.idle(); assert(Z.X.link(), 'même code renvoyé après une réponse perdue');
    const y = await linked(); y.A.X.act('unlink'); await y.A.idle(); assert.equal((await y.w('GET', 'state')).status, 401); assert.equal(y.A.active, 'carA');
    const off = vm.createContext({ window: { addEventListener() {} }, document: { addEventListener() {} }, module: undefined }); vm.runInContext(SRC + ';this.h=widgetLinkSettingsHtml();', off); assert.equal(off.h, '');
  });
  await check('confidentialité : seuls voiture, date et âge partent ; identifiant en en-tête, jamais dans l’adresse ni à l’écran', async () => {
    const { A, pick } = await linked(); await pick('308'); await A.sync(); A.X.set('carA'); await A.idle(); const id = A.X.link().id;
    for (const c of A.calls) { assert(!c.call.includes(id) && !/[?#]/.test(c.call)); assert.equal(c.auth, 'Bearer ' + id); assert.equal(c.init.credentials, 'omit'); assert.equal(c.init.redirect, 'error'); if (c.body) assert(Object.keys(JSON.parse(c.body)).every(k => ['day', 'car', 'ago', 'seq'].includes(k)), c.body); }
    assert(![A.X.settings(), A.X.bar(), A.X.status()].join().includes(id)); assert(!/carA|carB|Voiture/.test(A.calls.map(c => c.body).join()));
  });
  await check('400 journées tirées au sort (choix des deux côtés, pannes, hors connexion) : le dernier choix gagne toujours, des deux côtés', async () => {
    let seed = 20261219; const rnd = k => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % k; };
    let chaos = false, lost = 0, w2a = 0, a2w = 0; const x = await linked({ next: () => { if (!chaos) return 'ok'; const k = rnd(10); if (k < 3) { lost++; return k < 2 ? 'lost' : 'reply-lost'; } return 'ok'; } }), codes = ['i20n', '308'];
    const t0 = T;
    for (let d = 0; d < 400; d++) {
      const base = t0 + d * 864e5, day = new Date(base + 3600e3).toISOString().slice(0, 10); T = base; let last = null; chaos = true;
      for (let k = 0, m = 2 + rnd(5); k < m; k++) {
        T += 7e3 + rnd(900) * 1e3; const car = codes[rnd(2)];
        if (rnd(2)) { assert.equal((await x.pick(car, day)).status, 200); last = car; w2a++; } else { x.A.offline = rnd(4) === 0; x.A.X.set(MAP[car]); await x.A.idle(); last = car; a2w++; }
        if (rnd(2)) { x.A.offline = false; await x.A.sync(); }
      }
      x.A.offline = false; chaos = false; T += 30e3; await x.A.sync(); await x.A.sync();
      const s = await x.seen(day); assert.equal(x.A.active, MAP[last], day + ' app'); assert.equal(s.car, last, day + ' widget'); assert(s.by === 'app' || s.ack, day + ' confirmé');
    }
    assert(lost > 200 && w2a > 400 && a2w > 400, JSON.stringify({ lost, w2a, a2w })); T = t0; console.log(`   ${w2a} choix du widget, ${a2w} choix de l’app, ${lost} échanges perdus`);
  });
  console.log(`${n}/${n} contrôles OK`);
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); process.exit(1); }).finally(() => { Date.now = real; });
