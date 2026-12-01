#!/usr/bin/env node
// Relais : test de bout en bout du vrai relay.js, sur une configuration, un agenda et une géographie 100 % fictifs (aucun secret).
// Scénarios : matin de trajet avec brouillard (alerte attendue), même matin un quart d'heure plus tard (pas de doublon),
// jour de télétravail (aucune alerte du matin), et agenda chiffré lisible avec ses tracés.
// Séparation des clés : deux clés de test distinctes (APP_KEY_TEST, RC_KEY_TEST) ; chaque clé n'ouvre que ses fichiers,
// une mauvaise clé de relais bloque la configuration, une APP_KEY absente bloque l'agenda (aucun repli sur RC_KEY).
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), CI = path.join(ROOT, '.ci-relay'), FAKE = path.join(CI, 'fake'), H = path.join(CI, 'h');
const { APP_KEY_TEST, RC_KEY_TEST } = require('./lib/test-keys');   // clés publiques de test : ne protègent que des données fictives
fs.rmSync(CI, { recursive: true, force: true }); [FAKE, H].forEach(d => fs.mkdirSync(d, { recursive: true }));
const cp = (a, b) => fs.copyFileSync(path.join(ROOT, a), b);
cp('tests/fixtures/preset.fake.json', path.join(FAKE, 'preset.json')); cp('tests/fixtures/relay-config.fake.json', path.join(FAKE, 'relay-config.json'));
fs.writeFileSync(path.join(FAKE, '.passphrase'), APP_KEY_TEST); fs.writeFileSync(path.join(FAKE, '.rc_key'), RC_KEY_TEST);
const b = spawnSync(process.execPath, [path.join(ROOT, 'tools/build.js')], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RC_PRIVATE: '.ci-relay/fake', RC_OUT: '.ci-relay/dist', RC_ENCRYPTED: '.ci-relay/enc' } });
if (b.status !== 0) { console.error('Build de test en échec'); process.exit(1); }
['relay.js', 'engine.js', 'demo.js', 'evidence.js'].forEach(f => cp('src/' + f, path.join(H, f)));
fs.readdirSync(path.join(ROOT, 'tests/relay-harness')).forEach(f => cp('tests/relay-harness/' + f, path.join(H, f)));
// Programme dense entièrement fictif : 15 rappels sans lieu + 15 #pasdetrajet avant
// 27 rendez-vous localisés. Les rappels sans lieu doivent être éliminés sans
// cacher un déplacement ni tronquer sa chaîne ; seuls les événements hors fenêtre sont exclus.
const densePrefix = 'PRIVE_AGENDA_DENSE', noTripLocation = 'NEVER_GEOCODE_DENSE';
const denseEvent = (uid, day, start, end, title, location, mode) => ['BEGIN:VEVENT', 'UID:' + uid,
  'DTSTART;TZID=Europe/Paris:' + day + 'T' + start + '00', 'DTEND;TZID=Europe/Paris:' + day + 'T' + end + '00',
  'SUMMARY:' + title, ...(location ? ['LOCATION:' + location] : []), ...(mode ? ['DESCRIPTION:' + mode] : []), 'END:VEVENT'].join('\r\n');
const denseBefore = Array.from({ length: 30 }, (_, i) => denseEvent('dense-local-' + i, '20261005',
  '06' + String(i * 2).padStart(2, '0'), '06' + String(i * 2 + 1).padStart(2, '0'), densePrefix + ' local ' + i,
  i % 2 ? noTripLocation : '', i % 2 ? '#pasdetrajet' : ''));
const denseRoutable = Array.from({ length: 27 }, (_, i) => denseEvent('dense-trip-' + String(i).padStart(2, '0'),
  '2026100' + (5 + Math.floor(i / 9)), String(10 + i % 9) + '00', String(10 + i % 9) + '30', densePrefix + ' trajet ' + i, i % 2 ? 'Amiens' : 'Lille')
  // R2-03 : « Occupé » explicite (OPAQUE) sur un trajet existant : rien ne change.
  .replace('END:VEVENT', i === 4 ? 'TRANSP:OPAQUE\r\nEND:VEVENT' : 'END:VEVENT'));
// R2-03 : « Disponible » (TRANSPARENT) horaire sans #trajet, horaire avec #trajet, et toute la journée (lieux déjà géocodés).
const transparent = ev => ev.replace('END:VEVENT', 'TRANSP:TRANSPARENT\r\nEND:VEVENT');
const denseFree = [transparent(denseEvent('dense-free', '20261008', '1000', '1030', densePrefix + ' disponible horaire', 'Lille')),
  transparent(denseEvent('dense-free-trip', '20261008', '1200', '1230', densePrefix + ' disponible trajet', 'Amiens', '#trajet')),
  transparent(['BEGIN:VEVENT', 'UID:dense-free-day', 'DTSTART;VALUE=DATE:20261009', 'SUMMARY:' + densePrefix + ' disponible journée', 'LOCATION:Lille', 'END:VEVENT'].join('\r\n'))];
fs.writeFileSync(path.join(H, 'dense-calendar.ics'), ['BEGIN:VCALENDAR',
  denseEvent('dense-out-before', '20261004', '1000', '1030', densePrefix + ' hors fenêtre avant', 'Lille'),
  ...denseBefore, ...denseRoutable, ...denseFree,
  denseEvent('dense-out-after', '20261014', '1000', '1030', densePrefix + ' hors fenêtre après', 'Amiens'), 'END:VCALENDAR'].join('\r\n'));
// Observer uniquement les appels fictifs de géocodage, sans modifier le harnais partagé.
fs.appendFileSync(path.join(H, 'mock_tt.js'), `
const fetchForGeoCheck = global.fetch, geoRequests = [];
global.fetch = (u, o) => {
  const url = String(u);
  if (url.includes('api.open-meteo.com/v1/forecast')) {
    if (process.env.SCN === 'http-failure') return Promise.resolve({ ok: false, status: 503 });
    if (process.env.SCN === 'network-failure') return Promise.reject(new Error('PRIVATE_NETWORK_DETAIL ' + url));
    if (process.env.SCN === 'json-failure') return Promise.resolve({ ok: true, status: 200,
      json: async () => { throw new SyntaxError('PRIVATE_JSON_DETAIL ' + url); } });
  }
  if (process.env.DENSE_CALENDAR === '1' && url.includes('calendar.google')) return Promise.resolve({ ok: true, status: 200,
    text: async () => fs.readFileSync(path.join(__dirname, 'dense-calendar.ics'), 'utf8') });
  if (url.includes('geocodage/search') || url.includes('geocoding-api')) geoRequests.push(url);
  return fetchForGeoCheck(u, o);
};
process.on('exit', () => fs.writeFileSync(path.join(__dirname, 'geocodes.json'), JSON.stringify(geoRequests)));
`);
fs.copyFileSync(path.join(CI, 'dist/relay-config.sealed.json'), path.join(H, 'relay-config.sealed.json'));
const KEYS = { APP_KEY: APP_KEY_TEST, RC_KEY: RC_KEY_TEST };
const run = (fake, scn, keys = KEYS, dense = false) => { const env = { PATH: process.env.PATH, FAKE: fake, SCN: scn, GCAL_ICS: 'https://calendar.google.com/test.ics', ...(dense ? { DENSE_CALENDAR: '1' } : {}) };
  Object.entries(keys).forEach(([k, v]) => { if (v) env[k] = v; });
  const r = spawnSync(process.execPath, ['-r', './mock_tt.js', 'relay.js'], { cwd: H, encoding: 'utf8', timeout: 180e3, env });
  let obs = null; try { obs = JSON.parse(fs.readFileSync(path.join(H, 'obs.json'), 'utf8')); } catch (e) { /* absent */ }
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), obs }; };
const { tryUnseal, seal } = require('../tools/keys');
const readJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const rows = []; let fail = 0;
const check = (name, ok, detail) => { rows.push(`${ok ? '✅' : '❌'} ${name}${detail ? ' · ' + detail : ''}`); if (!ok) fail++; };
const morningPushes = out => (out.match(/>>> PUSH [^\n]*trajet du matin/g) || []).length;
// 1. lundi (jour de trajet), brouillard et gel avant le départ
const a = run('2026-10-05T05:35:00+02:00', 'fog');
check('le relais termine sans erreur', a.code === 0 && /Terminé/.test(a.out), 'code ' + a.code);
check('configuration chiffrée lue', a.obs && a.obs.relay && a.obs.relay.cfg === 'ok');
check('agenda synchronisé', a.obs && a.obs.relay.cal === 'ok' && a.obs.relay.calLegs > 0, a.obs && `${a.obs.relay.calLegs} trajets`);
check('tous les trajets routés', a.obs && a.obs.relay.calRouted === a.obs.relay.calLegs);
check('alerte du matin envoyée (jour de trajet, brouillard)', morningPushes(a.out) === 1 && a.obs.morning.sent === 1);
{ const push = (a.out.match(/>>> PUSH [^\n]*trajet du matin[^\n]*/) || [''])[0];
  // 01/12/2026 : minimum de visibilité nommé « prévu sur le trajet », rappel que la fiche pneus du relais ne suit pas l'app,
  // station muette signalée (le METAR simulé est vide) au lieu de passer inaperçue
  check('notification du matin : brouillard « prévu sur le trajet », rappel « l’app fait foi », stations muettes signalées',
    /prévu sur le trajet/.test(push) && /app fait foi/.test(push) && JSON.stringify(a.obs.relay.silent) === '["LFAQ","LFOB"]', push.slice(0, 400) + ' · ' + JSON.stringify(a.obs.relay.silent)); }
{ const v2 = a.obs && a.obs.morning && a.obs.morning.v2, keys = v2 ? Object.keys(v2).sort().join(',') : '';
  check('mode fantôme v2 : verdict brouillard enregistré (niveaux seuls, aucun lieu), notification inchangée', !!v2 && v2.fog >= 2 && keys === 'at,contra,fog,trust,v1fog' && a.obs.morning.v2max >= 2 && morningPushes(a.out) === 1 && /Fantôme v2 : brouillard/.test(a.out), JSON.stringify(v2)); }
const inv = run('2026-10-05T05:50:00+02:00', 'invalide');
check('prévision invalide : erreur visible dans obs.json, jamais « sans alerte » silencieux', inv.code === 0 && !!inv.obs && /prévision invalide/.test(inv.obs.relay.err || '') && morningPushes(inv.out) === 0 && !/Conditions sans alerte/.test(inv.out), inv.obs && inv.obs.relay.err);
// Les logs GitHub et obs.json sont publics : une panne ne doit révéler ni URL de trajet ni extrait du fournisseur.
for (const scenario of ['http-failure', 'network-failure', 'json-failure']) {
  fs.rmSync(path.join(H, 'obs.json'), { force: true });
  const failure = run('2026-10-05T05:50:00+02:00', scenario);
  const publicOutput = failure.out + JSON.stringify(failure.obs);
  check(scenario + ' : erreur visible, aucune notification ni faux verdict sans alerte', failure.code === 0 &&
    !!failure.obs?.relay?.err && morningPushes(failure.out) === 0 && !/Conditions sans alerte/.test(failure.out));
  check(scenario + ' : aucun paramètre privé ni erreur brute dans les logs et observations',
    !/latitude=|longitude=|PRIVATE_NETWORK_DETAIL|PRIVATE_JSON_DETAIL/.test(publicOutput) &&
    !publicOutput.includes(APP_KEY_TEST) && !publicOutput.includes(RC_KEY_TEST));
  check(scenario + ' : fournisseur et type de panne restent diagnostiquables',
    /api\.open-meteo\.com/.test(failure.obs?.relay?.err || '') &&
    (scenario === 'http-failure' ? /503/.test(failure.obs.relay.err) : scenario === 'json-failure' ? /JSON/.test(failure.obs.relay.err) : /réseau|délai/i.test(failure.obs.relay.err)));
}
fs.rmSync(path.join(H, 'obs.json'), { force: true });
const recovery = run('2026-10-05T05:35:00+02:00', 'fog');
check('retour du fournisseur après panne : alerte normale rétablie une seule fois', recovery.code === 0 &&
  morningPushes(recovery.out) === 1 && recovery.obs?.morning?.sent === 1 && !recovery.obs?.relay?.err);
const calS = readJ(path.join(H, 'calendar.sealed.json')), cal = tryUnseal(calS, APP_KEY_TEST);
const legs = cal ? cal.events.flatMap(e => e.legs || []) : [];
check('agenda chiffré lisible avec APP_KEY, tracés présents', legs.length > 0 && legs.every(l => Array.isArray(l.g) && l.g.length > 1), `${legs.length} trajets`);
const calendarIds = cal ? cal.events.map(e => e.id) : [];
check('occurrences agenda avec identifiants opaques distincts', calendarIds.length > 0 && calendarIds.every(id => /^event-[0-9a-f]{32}$/.test(id)) && new Set(calendarIds).size === calendarIds.length);
check('UID brut absent de l’agenda transmis', !!cal && cal.events.every(e => !Object.prototype.hasOwnProperty.call(e, 'uid') && !Object.prototype.hasOwnProperty.call(e, 'UID')));
check('identifiants agenda absents d’obs.json et des diagnostics', !!a.obs && calendarIds.length > 0 && calendarIds.every(id => !JSON.stringify(a.obs).includes(id) && !a.out.includes(id)));
check('agenda refusé avec RC_KEY', !!calS && !tryUnseal(calS, RC_KEY_TEST));
const relS = readJ(path.join(H, 'relay-config.sealed.json')), preS = (readJ(path.join(CI, 'enc/preset.sealed.json')) || {}).sealed;
check('config du relais : s’ouvre avec RC_KEY, refusée avec APP_KEY', !!tryUnseal(relS, RC_KEY_TEST) && !tryUnseal(relS, APP_KEY_TEST));
check('préréglage de l’app : s’ouvre avec APP_KEY, refusé avec RC_KEY', !!tryUnseal(preS, APP_KEY_TEST) && !tryUnseal(preS, RC_KEY_TEST));
check('obs.json sans trajet ni tracé (fichier public)', a.obs && !JSON.stringify(a.obs).includes('"g":') && !JSON.stringify(a.obs).includes('legs'));
// 2. même matin, 15 minutes plus tard : la situation ne s'aggrave pas, aucune nouvelle alerte
const b2 = run('2026-10-05T05:50:00+02:00', 'fog');
check('pas de doublon 15 min plus tard', b2.code === 0 && morningPushes(b2.out) === 0 && b2.obs.morning.sent === 1);
// 3. jeudi (télétravail) : aucune alerte du matin, l'agenda reste actif
fs.rmSync(path.join(H, 'obs.json'), { force: true });
const c = run('2026-10-01T05:35:00+02:00', 'fog');
check('jour de télétravail : aucune alerte du matin', c.code === 0 && morningPushes(c.out) === 0 && c.obs.morning.sent === 0);
const calWithUnknownS = readJ(path.join(H, 'calendar.sealed.json')), calWithUnknown = tryUnseal(calWithUnknownS, APP_KEY_TEST);
const unknown = calWithUnknown && calWithUnknown.events.find(ev => ev.t === 'Appel sans lieu' && ev.s === '2026-10-04T11:00');
check('rappel sans adresse exclu de l’agenda trajet', !unknown && c.obs.relay.calNoPlace >= 1);
const geoRequests = readJ(path.join(H, 'geocodes.json'));
check('aucun géocodage sans localisation exploitable', Array.isArray(geoRequests) && geoRequests.length > 0 && geoRequests.every(url => {
  const q = new URL(url).searchParams, location = q.get('q') || q.get('name') || '';
  return location.trim().length > 2 && location !== 'undefined' && location !== 'null';
}));
check('titre sans adresse absent du programme chiffré et des sorties publiques', !!calWithUnknown && !calWithUnknown.events.some(ev => ev.t === 'Appel sans lieu') && !JSON.stringify(c.obs).includes('Appel sans lieu') && !c.out.includes('Appel sans lieu'));
// 3b. Le programme complet des huit jours remplace le plafond global de 25.
fs.rmSync(path.join(H, 'obs.json'), { force: true });
const dense = run('2026-10-05T05:35:00+02:00', 'doux', KEYS, true);
const denseS = readJ(path.join(H, 'calendar.sealed.json')), denseCal = tryUnseal(denseS, APP_KEY_TEST), denseEvents = denseCal && denseCal.events || [];
const denseLocal = denseEvents.filter(ev => ev.t.startsWith(densePrefix + ' local ')), denseTrips = denseEvents.filter(ev => ev.t.startsWith(densePrefix + ' trajet '));
check('agenda dense : rappels sans lieu éliminés, #pasdetrajet conservés', dense.code === 0 && denseEvents.length === 45 && denseLocal.length === 15 && dense.obs.relay.calN === 45 && dense.obs.relay.calSkip === 15 && dense.obs.relay.calNoPlace === 15);
check('agenda dense : 27 rendez-vous localisés après le rang 25 restent tous routés', denseTrips.length === 27 && denseTrips.every(ev => ev.lat !== null && (ev.legs || []).some(l => l.k === 'go' && l.routed)) && dense.obs.relay.calGeo === 29);
const freeOf = name => denseEvents.find(ev => ev.t === densePrefix + ' disponible ' + name) || {};
check('R2-03 · « Disponible » horaire : publié free: true, lieu gardé, ni géocodage ni route', freeOf('horaire').free === true && freeOf('horaire').loc === 'Lille' && freeOf('horaire').lat === null && !(freeOf('horaire').legs || []).length);
check('R2-03 · « Disponible » + #trajet : routé comme un trajet', freeOf('trajet').free === true && freeOf('trajet').mode === 'trajet' && (freeOf('trajet').legs || []).some(l => l.k === 'go' && l.routed));
check('R2-03 · « Disponible » toute la journée : trajet conservé', freeOf('journée').free === true && freeOf('journée').allDay === true && (freeOf('journée').legs || []).some(l => l.k === 'go'));
check('R2-03 · « Occupé » (OPAQUE) et statut absent : aucun champ free', denseTrips.every(ev => !Object.prototype.hasOwnProperty.call(ev, 'free')));
const denseFirst = denseTrips.find(ev => ev.t === densePrefix + ' trajet 0'), denseSecond = denseTrips.find(ev => ev.t === densePrefix + ' trajet 1');
const denseFirstGo = denseFirst && (denseFirst.legs || []).find(l => l.k === 'go'), denseSecondGo = denseSecond && (denseSecond.legs || []).find(l => l.k === 'go');
check('agenda dense : premier déplacement depuis domicile puis chaîne depuis le vrai lieu précédent', !!denseFirstGo && denseFirstGo.fromKind === 'home' && denseFirstGo.from.lat === 48.85 && denseFirstGo.from.lon === 2.35 &&
  !!denseSecondGo && denseSecondGo.fromKind === 'prev' && denseSecondGo.from.lat === denseFirst.lat && denseSecondGo.from.lon === denseFirst.lon && !(denseFirst.legs || []).some(l => l.k === 'ret'));
const denseGeocodes = readJ(path.join(H, 'geocodes.json'));
check('agenda dense : inconnus sans route, aucun géocodage #pasdetrajet, lieux répétés mutualisés', denseLocal.every(ev => ev.lat === null && ev.lon === null && !(ev.legs || []).length) &&
  Array.isArray(denseGeocodes) && denseGeocodes.length === 4 && denseGeocodes.every(url => !url.includes(noTripLocation)));
check('agenda dense : ordre chronologique, événements hors fenêtre/sans lieu exclus et identifiants opaques distincts', denseEvents.every((ev, i) => !i || denseEvents[i - 1].s <= ev.s) &&
  !denseEvents.some(ev => ev.t.includes('hors fenêtre')) && !denseEvents.some(ev => ev.t.endsWith(' local 0') || ev.t.endsWith(' local 2')) &&
  denseEvents.every(ev => /^event-[0-9a-f]{32}$/.test(ev.id)) && new Set(denseEvents.map(ev => ev.id)).size === 45);
check('agenda dense : aucun titre, UID ou trajet ajouté aux sorties publiques', !JSON.stringify(denseS).includes(densePrefix) && !JSON.stringify(dense.obs).includes(densePrefix) && !dense.out.includes(densePrefix) &&
  !JSON.stringify(dense.obs).includes('dense-trip-') && denseEvents.every(ev => !Object.prototype.hasOwnProperty.call(ev, 'uid')) && !JSON.stringify(dense.obs).includes('"g":'));
const relaySource = fs.readFileSync(path.join(ROOT, 'src/relay.js'), 'utf8');
const expandOnly = require('vm').runInNewContext(relaySource.slice(relaySource.indexOf('function expand('), relaySource.indexOf('async function geocodeLoc(')) + ';expand;', { Date, Set });
const simultaneous = ['tie-b', 'tie-a'].map(uid => ({ uid, start: { s: '2026-10-05T12:00' }, end: { s: '2026-10-05T12:30' }, exdate: [] }));
const tieOrder = input => expandOnly(input, '2026-10-05T00:00', '2026-10-13T00:00').map(ev => ev.uid).join('|');
check('agenda dense : heures simultanées classées par UID indépendamment de l’ordre d’export', tieOrder(simultaneous) === 'tie-a|tie-b' && tieOrder([...simultaneous].reverse()) === 'tie-a|tie-b');
// 4. séparation des clés côté relais
// 4a. RC_KEY = code de l'app (ancienne configuration) : la configuration du relais doit rester fermée, aucune alerte
fs.rmSync(path.join(H, 'obs.json'), { force: true });
const d = run('2026-10-05T05:35:00+02:00', 'fog', { APP_KEY: APP_KEY_TEST, RC_KEY: APP_KEY_TEST });
check('RC_KEY erronée : configuration refusée, aucune alerte', d.code === 0 && d.obs && d.obs.relay.cfg === 'illisible' && morningPushes(d.out) === 0);
// 4b. APP_KEY absente : l'agenda n'est PAS chiffré avec RC_KEY (aucun repli), la configuration reste lue
fs.rmSync(path.join(H, 'obs.json'), { force: true }); fs.rmSync(path.join(H, 'calendar.sealed.json'), { force: true });
const e = run('2026-10-05T05:35:00+02:00', 'fog', { RC_KEY: RC_KEY_TEST });
check('APP_KEY absente : agenda non écrit (pas de repli sur RC_KEY)', e.code === 0 && e.obs && e.obs.relay.cal === 'sans clé' && !fs.existsSync(path.join(H, 'calendar.sealed.json')) && e.obs.relay.cfg === 'ok');
// 5. outil de contrôle des clés (utilisé par la CI avec les vrais secrets) : vert avec les bonnes clés, rouge sinon
run('2026-10-05T05:35:00+02:00', 'fog');   // agenda rechiffré avec APP_KEY
const ck = keys => spawnSync(process.execPath, [path.join(ROOT, 'tools/check-keys.js'), '--enc', path.join(CI, 'enc'), '--prod', H], { encoding: 'utf8', env: { PATH: process.env.PATH, ...keys } });
const k1 = ck(KEYS), k2 = ck({ APP_KEY: RC_KEY_TEST, RC_KEY: APP_KEY_TEST }), k3 = ck({ APP_KEY: APP_KEY_TEST, RC_KEY: APP_KEY_TEST }), k4 = ck({ RC_KEY: RC_KEY_TEST });
check('check-keys : vert avec les deux bonnes clés', k1.status === 0 && !/❌|⚪/.test(k1.stdout), (k1.stdout.match(/✅/g) || []).length + ' contrôles');
check('check-keys : rouge si clés inversées, identiques ou APP_KEY absente', k2.status === 1 && k3.status === 1 && k4.status === 1);
check('check-keys : aucune clé affichée', ![k1, k2, k3, k4].some(k => (k.stdout + k.stderr).includes(APP_KEY_TEST) || (k.stdout + k.stderr).includes(RC_KEY_TEST)));
// 6. garde-fou permanent : une clé du relais égale au code de l'app est refusée, même si elle ouvrirait la config
const plainCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/relay-config.fake.json'), 'utf8'));
const legacy = seal(plainCfg, APP_KEY_TEST);   // config chiffrée avec le code de l'app (état d'avant la séparation)
const cfgWith = (S, keys) => { fs.writeFileSync(path.join(H, 'relay-config.sealed.json'), JSON.stringify(S)); fs.rmSync(path.join(H, 'obs.json'), { force: true });
  const x = run('2026-10-05T05:35:00+02:00', 'fog', keys); return x.code === 0 && x.obs ? x.obs.relay.cfg : 'erreur'; };
const g1 = cfgWith(legacy, { APP_KEY: APP_KEY_TEST, RC_KEY: APP_KEY_TEST }), g2 = cfgWith(legacy, { APP_KEY: APP_KEY_TEST });
check('garde-fou : RC_KEY égale à APP_KEY refusée ; APP_KEY seule n’ouvre jamais la config', g1 === 'illisible' && g2 === 'absent', [g1, g2].join('/'));
console.log(rows.join('\n') + `\n\n${fail ? `❌ ${fail} contrôle(s) en échec` : `✅ ${rows.length} contrôles du relais au vert`}`);
if (fail && process.env.GITHUB_ACTIONS) console.log(`::error title=relay-smoke::${rows.filter(r => r.startsWith('❌')).join(' / ')}`);
process.exit(fail ? 1 : 0);
