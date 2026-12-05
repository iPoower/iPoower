// Bulletin pour l'assistant (05/12/2026) : cœur pur (champs fermés, validité, garde-fou lieux), état de chaussée (roadWet du moteur,
// sans seuil propre) et écriture Drive de la session (un seul dossier étiqueté, un seul Google Doc, jeton jamais exposé).
// Données fictives uniquement (« Lieu A », « Lieu B », « Voiture fictive »), Google simulé : aucun appel réseau.
'use strict';
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), { webcrypto } = require('node:crypto');
const read = f => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
let n = 0; const ok = label => { n++; console.log('✅ ' + label); };

// ---------- 1. Cœur pur ----------
const core = { Object, Array, String, Number, Date, Math, Error, JSON }; vm.createContext(core);
vm.runInContext(read('src/app/bulletin-core.js') + ';this.B=BulletinPure;', core);
const B = core.B, FORBID = ['Lieu A', 'Lieu B', 'Rendez-vous fictif'];
const base = { genAt: '2026-12-05T19:05', car: { name: 'Voiture fictive', mount: 'winter' }, odo: { km: 45210, d: '2026-12-03' },
  trip: { dep: '2026-12-06T06:30', level: 'VIGILANCE', road: 'humide', roadTempC: 1.6 } };
{
  const b = B.build(base, FORBID), L = b.text.trim().split('\n');
  assert.equal(L[1], 'Calculé le samedi 05/12/2026 à 19:05');
  assert.ok(L.includes('Véhicule actif : Voiture fictive') && L.includes('Pneus montés : hiver') && L.includes('Kilométrage : 45 210 km (relevé du 03/12/2026)'));
  assert.ok(L.includes('Prochain départ prévu : le dimanche 06/12/2026 à 06:30') && L.includes('Niveau : VIGILANCE') && L.includes('État de la chaussée : humide'));
  assert.ok(L.includes('Température de chaussée estimée : 2 °C (minimum prévu pendant le trajet)'));
  assert.equal(L[L.length - 1], 'Valable jusqu’à 06:30 le dimanche 06/12/2026. Au-delà, ouvre Race Control.');
  for (const [mount, label] of [['summer', 'été'], ['winter', 'hiver'], ['allseason', '4 saisons']]) assert.ok(B.build({ ...base, car: { name: 'Voiture fictive', mount } }).text.includes('Pneus montés : ' + label + '\n'));
  ok('texte : « Calculé le … à … », voiture, monte (été / hiver / 4 saisons), compteur, départ, niveau, chaussée, validité');
}
{
  assert.equal(B.validUntil('2026-12-05T19:05', '2026-12-06T07:04'), '2026-12-06T07:04', 'départ à 11 h 59 : heure du départ');
  assert.equal(B.validUntil('2026-12-05T19:05', '2026-12-06T07:05'), '2026-12-05T21:05', 'départ à 12 h pile : 2 h après le calcul');
  assert.equal(B.validUntil('2026-12-05T19:05', '2026-12-07T07:30'), '2026-12-05T21:05');
  assert.equal(B.validUntil('2026-12-05T19:05', '2026-12-05T18:00'), '2026-12-05T21:05', 'départ passé : 2 h après le calcul');
  assert.equal(B.validUntil('2026-12-05T23:30', null), '2026-12-06T01:30', 'aucun départ : 2 h après, passage de minuit');
  const none = B.build({ ...base, trip: null }).text;
  assert.ok(/Prochain départ prévu : aucun\n/.test(none) && /Valable jusqu’à 21:05 le samedi 05\/12\/2026\./.test(none));
  ok('validité : heure du départ si calculé moins de 12 h avant, sinon calcul + 2 h');
}
{
  for (const bad of [{ ...base, genAt: 'demain' }, { ...base, car: { name: 'X', mount: 'slick' } }, { ...base, trip: { ...base.trip, level: 'OK' } },
    { ...base, trip: { ...base.trip, road: 'mouillée' } }, { ...base, odo: { km: -1 } }, { ...base, car: { name: 'a\nb', mount: 'winter' } }, { ...base, trip: { ...base.trip, roadTempC: NaN } }])
    assert.throws(() => B.build(bad), e => e.code === 'bulletin-field');
  // Champs hors liste : jamais écrits (liste fermée), même s'ils sont fournis.
  const extra = B.build({ ...base, from: 'Lieu A', to: 'Lieu B', address: '12 rue Fictive', lat: 48.85, journal: 'note privée', token: 'ya29.fictif',
    trip: { ...base.trip, name: 'Rendez-vous fictif', route: 'Lieu A → Lieu B' }, car: { ...base.car, plate: 'AA-000-AA', id: 'car_fictif' } }, FORBID).text;
  for (const w of ['Lieu', 'rue', '48.85', 'note privée', 'ya29', 'Rendez-vous', '→', 'AA-000-AA', 'car_fictif']) assert.ok(!extra.includes(w), w);
  ok('champs fermés : valeur hors liste refusée, champ inconnu (lieu, adresse, journal, jeton, identifiant) jamais écrit');
}
{
  // Un lieu ou un itinéraire qui atteindrait le texte (ici par le nom de la voiture) fait échouer le bulletin entier.
  const leaks = [['Lieu A', 'nom de lieu ou de trajet'], ['Voiture rue Fictive', 'adresse'], ['V 48.85012', 'coordonnées'], ['Lieu A → Lieu B', 'itinéraire'],
    ['Voiture 75001', 'code postal'], ['https x.example.com', 'lien'], ['moi@exemple', 'adresse électronique'], ['ya29.abc', 'jeton ou identifiant'],
    ['Voiture du domicile', 'adresse'], ['Rendez-vous fictif', 'nom de lieu ou de trajet'], ['LIEU B', 'nom de lieu ou de trajet']];
  for (const [name, why] of leaks) assert.throws(() => B.build({ ...base, car: { name, mount: 'winter' } }, FORBID), e => e.code === 'bulletin-privacy' && e.found.includes(why), name);
  assert.deepEqual([...B.check(B.build(base, FORBID).text, FORBID)], []);
  ok('garde-fou : un lieu, une adresse, des coordonnées, un itinéraire, un lien ou un jeton dans le texte = bulletin refusé');
}

// ---------- 2. État de chaussée : roadWet() du moteur, point par point ----------
const engine = read('src/engine.js'), app = read('src/app.js');
const pick = (src, re) => { const m = src.match(re); assert.ok(m, String(re)); return m[0]; };
const helper = pick(app, /function tripRoadState\(t\) \{[\s\S]*?\n\}\n/);
assert.ok(/roadWet\(s\.hs, s\.i\)/.test(helper) && !/0\.1|0\.2|0\.3|ROAD_POLICY|\.pp\b/.test(helper), 'aucun seuil propre : roadWet seulement');
const road = { Number, Array }; vm.createContext(road);
vm.runInContext([pick(engine, /const ROAD_POLICY = [^\n]+\n/), pick(engine, /function recentPrecip\(hs, i, n\) \{[\s\S]*?\n\}\n/), pick(engine, /function roadWet\(hs, i\) \{[\s\S]*?\n\}\n/), helper,
  'this.state = tripRoadState; this.wet = roadWet;'].join('\n'), road);
{
  const seq = (...P) => ({ seq: P.map((p, i) => ({ hs: [{ P: 0 }, { P: 0 }, p === undefined ? {} : p === null ? null : { P: p }], i: 2 })) });
  assert.equal(road.state(seq(0, 0, 0)), 'sèche', 'prévision sans pluie : sèche, jamais inconnue');
  assert.equal(road.state(seq(0, 0.1)), 'humide');
  assert.equal(road.state(seq(0, undefined)), 'inconnue', 'pluie absente de la prévision : inconnue');
  assert.equal(road.state(seq(null, 0)), 'inconnue', 'point sans prévision : inconnue');
  assert.equal(road.state(seq(undefined, 0.5)), 'humide', 'un point humide l’emporte sur une donnée manquante');
  assert.equal(road.state({ seq: [] }), 'inconnue'); assert.equal(road.state(null), 'inconnue');
  assert.equal(road.state({ seq: [{ hs: [{ P: 0.2 }, { P: 0.1 }, { P: 0.05 }], i: 2 }] }), 'humide', 'cumul 3 h ≥ 0,3 mm : humide (roadWet)');
  // Équivalence exhaustive avec roadWet sur des séries fictives aléatoires (graine fixe).
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 2000; k++) {
    const t = { seq: Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => ({ hs: Array.from({ length: 4 }, () => ({ P: rnd() < 0.6 ? 0 : +(rnd() * 0.4).toFixed(2) })), i: 3 })) };
    const expected = t.seq.some(s => road.wet(s.hs, s.i)) ? 'humide' : 'sèche';
    assert.equal(road.state(t), expected);
  }
  ok('chaussée : roadWet() du moteur point par point ; « inconnue » seulement si la donnée manque ; sèche quand la prévision dit sans pluie');
  // Le briefing affiche la même valeur, calculée par la même fonction.
  assert.ok(/\$\{tripRiskHtml\(tripRisk\(t\), 'brf-global'\)\}\n {4}<p class="brf-why" data-road-state="\$\{tripRoadState\(t\)\}">Chaussée prévue sur le trajet : \$\{tripRoadState\(t\)\}<\/p>/.test(app));
  const view = read('src/app/bulletin-view.js');
  assert.ok(/level: r \? riskName\(r\) : 'NON CALCULÉ', road: tripRoadState\(t\)/.test(view) && /const r = t \? tripRisk\(t\) : null/.test(view), 'bulletin : riskName(tripRisk(t)) et tripRoadState(t)');
  ok('même source que l’écran : niveau = riskName(tripRisk(t)), chaussée = tripRoadState(t), affichée dans le briefing');
}

// ---------- 3. Écriture Drive dans la session ----------
const ctx = { URL, URLSearchParams, console, TextEncoder, TextDecoder, Uint8Array, AbortSignal, AbortController, setTimeout, clearTimeout, Date };
vm.createContext(ctx); vm.runInContext(read('src/google-drive-session.js') + ';this.G=GoogleDriveSession;', ctx);
const G = ctx.G, scope = G.SCOPE;
const config = { approved: true, clientId: ['123456', 'fake.apps.googleusercontent.com'].join('-'), apiKey: 'AIza' + 'a'.repeat(35), appId: '123456', raceOrigin: 'https://race.example.com', vaultOrigin: 'https://vault.example.com' };
const TOKEN = 'jeton_fictif_bulletin';
function fakeDrive() {
  const files = {}, calls = []; let id = 0, mode = null;
  const json = (v, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(v)) });
  const meta = f => ({ id: f.id, mimeType: f.mimeType, trashed: false, ownedByMe: f.ownedByMe !== false, parents: f.parents || [], appProperties: f.appProperties || {} });
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', auth: init.headers && init.headers.Authorization, body: typeof init.body === 'string' ? init.body : '', type: init.headers && init.headers['Content-Type'] });
    if (mode === 'throw') throw new TypeError('Failed to fetch');
    if (mode === 'slow') await new Promise(r => setTimeout(r, 50));
    if (mode === 401) return json({}, 401);
    const u = new URL(url);
    assert.equal(u.origin, 'https://www.googleapis.com');
    if (init.method === undefined && u.pathname === '/drive/v3/files') {
      const q = u.searchParams.get('q'), m = /value='([a-z0-9-]+)'/.exec(q), parent = /^'([^']+)' in parents/.exec(q);
      return json({ files: Object.values(files).filter(f => f.appProperties && Object.values(f.appProperties).includes(m[1]) && (!parent || (f.parents || []).includes(parent[1]))).map(meta) });
    }
    if (init.method === 'POST' && u.pathname === '/drive/v3/files') { const b = JSON.parse(init.body), f = { ...b, id: 'bulletin_dossier_' + (++id) }; files[f.id] = f; return json(meta(mode === 'foreign' ? { ...f, ownedByMe: false } : f)); }
    if (init.method === 'POST' && u.pathname === '/upload/drive/v3/files') {
      const metaJson = JSON.parse(/\r\n\r\n(\{[^\r]+\})\r\n/.exec(init.body)[1]), text = /text\/plain; charset=UTF-8\r\n\r\n([\s\S]*)\r\n--/.exec(init.body)[1];
      const f = { ...metaJson, id: 'bulletin_doc_' + (++id), text }; files[f.id] = f; return json(meta(f));
    }
    const pm = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (init.method === 'PATCH' && pm && files[pm[1]]) { files[pm[1]].text = init.body; return json(meta(mode === 'moved' ? { ...files[pm[1]], parents: ['autre'] } : files[pm[1]])); }
    return json({}, 404);
  };
  return { files, calls, fetch, set mode(v) { mode = v; } };
}
async function connected(drive, dedicated = []) {
  const clients = [];
  const host = { location: { origin: config.raceOrigin }, crypto: webcrypto, fetch: drive.fetch, gapi: { load(_, o) { o.callback(); } },
    google: { accounts: { oauth2: { initTokenClient(o) { clients.push(o); return { requestAccessToken() {} }; }, hasGrantedAllScopes: () => true } }, picker: { PickerBuilder: class {} } } };
  const provider = { connect() {}, disconnect() {}, folder: async () => {}, folders: async () => dedicated, account: async () => 'compte_fictif', identity: async () => ({ id: 'compte_fictif', label: 'fixture@example.invalid' }) };
  const s = G.create(config, provider, host); await s.prepare();
  const p = s.connect(); clients[0].callback({ access_token: TOKEN, scope, expires_in: 3600 }); await p;
  return s;
}
(async () => {
  const TEXT = B.build(base, FORBID).text;
  {
    const d = fakeDrive(), s = await connected(d);
    await assert.rejects(s.writeBulletin(TEXT), e => e.code === 'confirmation', 'compte non confirmé : aucune écriture');
    assert.equal(d.calls.length, 0);
    s.confirmAccount('compte_fictif');
    const r = await s.writeBulletin(TEXT, 'dossier_de_synchro', { folder: 'dossier_de_synchro' });
    assert.equal(r.written, true);
    const folder = Object.values(d.files).find(f => f.mimeType === 'application/vnd.google-apps.folder');
    assert.equal(folder.name, 'Race Control - Bulletin'); assert.deepEqual({ ...folder.appProperties }, { rc_bulletin: 'folder-v1' });
    const docs = Object.values(d.files).filter(f => f.mimeType === 'application/vnd.google-apps.document');
    assert.equal(docs.length, 1); assert.deepEqual([...docs[0].parents], [folder.id]); assert.deepEqual({ ...docs[0].appProperties }, { rc_bulletin: 'doc-v1' });
    assert.equal(docs[0].text, TEXT);
    ok('première écriture : dossier « Race Control - Bulletin » étiqueté créé, UN Google Doc converti depuis le texte, dans ce dossier');
    const before = d.calls.length;
    await s.writeBulletin(TEXT.replace('VIGILANCE', 'PRUDENCE'));
    assert.equal(Object.keys(d.files).length, 2, 'aucun nouveau fichier'); assert.ok(docs[0].text.includes('Niveau : PRUDENCE'));
    const second = d.calls.slice(before);
    assert.deepEqual(second.map(c => c.method), ['GET', 'GET', 'PATCH']); assert.ok(second[2].url.startsWith('https://www.googleapis.com/upload/drive/v3/files/' + docs[0].id + '?uploadType=media'));
    ok('écritures suivantes : le MÊME document réécrit sur place (PATCH), jamais un second fichier');
    assert.ok(d.calls.every(c => c.auth === 'Bearer ' + TOKEN && c.url.startsWith('https://www.googleapis.com/')), 'jeton uniquement en en-tête, hôte Google seulement');
    assert.ok(d.calls.every(c => !c.url.includes(TOKEN) && !c.body.includes(TOKEN)), 'jeton jamais dans une URL ni un corps');
    assert.ok(d.calls.every(c => !c.url.includes('dossier_de_synchro') && !c.body.includes('dossier_de_synchro')), 'arguments supplémentaires ignorés : aucune cible choisie par l’appelant');
    const keys = Object.getOwnPropertyNames(s).sort();
    assert.deepEqual(keys, ['chooseDedicatedFolder', 'chooseFolder', 'confirmAccount', 'confirmed', 'connect', 'connected', 'disconnect', 'identity', 'listDedicatedFolders', 'newFolder', 'prepare', 'remainingMs', 'renew', 'renewing', 'resume', 'writeBulletin']);
    assert.ok(!JSON.stringify(r).includes(TOKEN) && Object.isFrozen(s));
    ok('session : une seule fonction d’écriture ajoutée (writeBulletin, texte seul), jeton jamais exposé ni dans une URL');
  }
  {
    // Dossier de synchronisation (étiquette cv_contract ou dossier dédié connu) jamais pris pour le dossier du bulletin.
    const d = fakeDrive(), s = await connected(d, [{ id: 'dossier_synchro', name: 'Dossier fictif', createdTime: '2026-10-28T00:00:00.000Z' }]);
    s.confirmAccount('compte_fictif'); await s.listDedicatedFolders();
    d.files.dossier_synchro = { id: 'dossier_synchro', mimeType: 'application/vnd.google-apps.folder', appProperties: { rc_bulletin: 'folder-v1', cv_contract: 'rc-folder-v1' } };
    d.files.piege = { id: 'piege', mimeType: 'application/vnd.google-apps.folder', appProperties: { rc_bulletin: 'folder-v1' }, ownedByMe: false };
    d.files.doc_ailleurs = { id: 'doc_ailleurs', mimeType: 'application/vnd.google-apps.document', parents: ['dossier_synchro'], appProperties: { rc_bulletin: 'doc-v1' } };
    await s.writeBulletin(TEXT);
    const writes = d.calls.filter(c => c.method !== 'GET');
    assert.ok(writes.every(c => !c.url.includes('dossier_synchro') && !c.body.includes('dossier_synchro') && !c.url.includes('doc_ailleurs') && !c.url.includes('piege') && !c.body.includes('piege')));
    assert.ok(!d.files.doc_ailleurs.text, 'document hors du dossier du bulletin jamais réécrit');
    const doc = Object.values(d.files).find(f => f.id.startsWith('bulletin_doc_')); assert.ok(doc && doc.parents[0].startsWith('bulletin_dossier_'));
    ok('dossier de synchronisation, dossier étranger et document hors dossier ignorés : écriture seulement dans le dossier du bulletin');
  }
  {
    const d = fakeDrive(), s = await connected(d); s.confirmAccount('compte_fictif');
    d.mode = 'foreign'; await assert.rejects(s.writeBulletin(TEXT), e => e.code === 'bulletin'); d.mode = null;
    assert.ok(!Object.values(d.files).some(f => f.text), 'dossier non confirmé : aucun document écrit');
    const d2 = fakeDrive(), s2 = await connected(d2); s2.confirmAccount('compte_fictif'); await s2.writeBulletin(TEXT);
    d2.mode = 'moved'; await assert.rejects(s2.writeBulletin(TEXT), e => e.code === 'bulletin', 'document sorti du dossier : échec signalé');
    for (const [mode, code] of [[401, 'auth'], ['throw', 'network']]) {
      const d3 = fakeDrive(), s3 = await connected(d3); s3.confirmAccount('compte_fictif'); d3.mode = mode;
      await assert.rejects(s3.writeBulletin(TEXT), e => e.code === code && !String(e.message).includes(TOKEN) && !String(e.stack || '').includes(TOKEN));
      d3.mode = null; await s3.writeBulletin(TEXT);   // l'échec libère l'écriture suivante
    }
    for (const bad of ['', 42, null, 'x'.repeat(4001)]) await assert.rejects(s.writeBulletin(bad), e => e.code === 'bulletin');
    ok('échecs (dossier étranger, document déplacé, 401, réseau, texte invalide) : erreur codée sans jeton, écriture suivante possible');
  }
  {
    const d = fakeDrive(), s = await connected(d); s.confirmAccount('compte_fictif'); d.mode = 'slow';
    const first = s.writeBulletin(TEXT);
    await assert.rejects(s.writeBulletin(TEXT), e => e.code === 'busy', 'une écriture à la fois');
    s.disconnect(); await assert.rejects(first, e => e.code === 'auth', 'déconnexion pendant l’écriture : résultat refusé');
    await assert.rejects(s.writeBulletin(TEXT), e => e.code === 'auth', 'déconnecté : aucune écriture');
    ok('une écriture à la fois ; déconnexion : écriture refusée');
    const src = read('src/google-drive-session.js'), fn = pick(src, /async function writeBulletin\(text\) \{[\s\S]*?\n {4}\}\n/);
    assert.ok(!/fileAccess\(\)|provider\./.test(fn), 'ni fileAccess() ni transport : la synchronisation en cours n’est pas interrompue');
    assert.ok(/setTimeout\(\(\) => ctl\.abort\(\), 15000\)/.test(fn), 'délai maximal 15 s');
    ok('écriture indépendante du transport chiffré (pas de fileAccess), délai maximal 15 s');
  }
  console.log(`\n${n} contrôle(s) bulletin conformes`);
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); process.exit(1); });
