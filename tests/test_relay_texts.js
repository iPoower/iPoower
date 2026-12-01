// Textes des notifications du relais (retour du 01/12/2026, notification réelle « i20 N (été) : DANGER » alors que la monte
// hiver était posée, « brouillard 160 m » juxtaposé à « visibilité 4900 m »). Vrai code de src/relay.js (section des fonctions
// pures) et vrai moteur (libellés), verdicts simulés, données FICTIVES. Contre-tests : chaque régression volontaire est rejetée.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const relay0 = fs.readFileSync(path.join(__dirname, '../src/relay.js'), 'utf8'), engine = fs.readFileSync(path.join(__dirname, '../src/engine.js'), 'utf8');
const slice = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i >= 0 && j > i, 'section introuvable : ' + a); return src.slice(i, j); };
function load(relay) {
  const ctx = { console: { log() {} }, Math, Date, Intl, Map, Set, JSON }; vm.createContext(ctx);
  vm.runInContext(engine + ';this.E0={LV,ICE_LV,TYPE_LABEL,f1,f0,addMin,distKm,wxFr};', ctx);
  vm.runInContext(slice(relay, '// ---- textes des notifications', '// ---- fin des textes') + ';this.T={relayMountDue,carLines,TYRE_NOTE,nearStation,stationLine,visTrend,fogTxt};', ctx);
  // verdict simulé : été au froid = DANGER 28/100, hiver = PRUDENCE 55/100
  const E = { ...ctx.E0, windowAssess: c => c.tire.type === 'winter' ? { level: 2, score: 55 } : { level: 3, score: 28 } };
  return { E, T: ctx.T, LV: ctx.E0.LV };
}
const car = (plan, tire = {}) => ({ short: 'Voiture A', tire: { type: 'summer', brand: 'Marque É', model: 'Modèle Été', ...tire }, plan: plan === null ? undefined : { on: 1, brand: 'Marque H', model: 'Modèle Hiver', date: '2026-11-26', appointmentConfirmed: 0, appointmentDate: '', ...plan } });
const iso = s => new Date(s).toISOString();
const st = (id, lat, lon, hist) => ({ id, name: 'Station ' + id, lat, lon, last: hist[0] || null, hist });
let n = 0, fail = 0;
function check(label, fn) { try { fn(); n++; console.log('✅ ' + label); } catch (e) { fail++; console.log('❌ ' + label + ' · ' + e.message); } }
function suite({ E, T, LV }) {
  const res = c => [{ c, w: E.windowAssess(c) }];
  check('monte : date prévue passée et fiche été → à confirmer, deux verdicts', () => {
    const [l] = T.carLines(E, res(car({})), [], '2026-12-01', true);
    assert.strictEqual(l, `Voiture A : monte à confirmer (pose hiver prévue le 26/11) · été ${LV[3].name} 28/100 · hiver ${LV[2].name} 55/100`);
  });
  check('monte : rendez-vous confirmé prioritaire, jour J et date à venir → fiche affichée telle quelle', () => {
    assert.strictEqual(T.relayMountDue(car({ appointmentConfirmed: 1, appointmentDate: '2026-12-03' }), '2026-12-01'), null);
    assert.strictEqual(T.relayMountDue(car({ date: '2026-12-01' }), '2026-12-01'), null);
    assert.strictEqual(T.relayMountDue(car({ appointmentConfirmed: 1, appointmentDate: '2026-11-28', date: '2026-12-09' }), '2026-12-01'), '2026-11-28');
  });
  check('monte : sans plan, plan désactivé ou fiche déjà hiver → ligne classique avec le type', () => {
    assert.strictEqual(T.carLines(E, res(car(null)), [], '2026-12-01', true)[0], `Voiture A (été) : ${LV[3].name} 28/100`);
    assert.strictEqual(T.relayMountDue(car({ on: 0 }), '2026-12-01'), null);
    assert.strictEqual(T.relayMountDue(car({}, { type: 'winter' }), '2026-12-01'), null);
    assert.strictEqual(T.carLines(E, res(car(null)), [], '2026-12-01', false)[0], `Voiture A : ${LV[3].name} 28/100`);
  });
  check('monte : rappel « l’app fait foi » présent', () => assert(/fiche du relais/.test(T.TYRE_NOTE) && /app fait foi/.test(T.TYRE_NOTE)));
  check('brouillard : minimum prévu sur le trajet nommé comme tel', () => {
    assert.strictEqual(T.fogTxt(E, { visMin: 160 }, true), ' · brouillard jusqu’à 160 m prévu sur le trajet');
    assert.strictEqual(T.fogTxt(E, { visMin: 160 }, false), '');
  });
  const H = [ // heures UTC, affichées à Paris (+1 h)
    { t: iso('2026-12-01T04:30:00Z'), T: 3, vis: 4300, wx: 'BR' }, { t: iso('2026-12-01T04:00:00Z'), T: 3, vis: 4900, wx: 'BR' },
    { t: iso('2026-12-01T03:30:00Z'), T: 3, vis: 900, wx: 'FG' }, { t: iso('2026-12-01T02:30:00Z'), T: 3, vis: 600, wx: 'FG' }];
  check('station : heure de mesure (Paris), nappes des 90 dernières minutes, ni nom ni distance', () => {
    const l = T.stationLine(E, st('ZZZZ', 50, 2, H));
    assert(/^Mesuré station proche à 05:30 : 3,0 °C, visibilité 4300 m · /.test(l), l);
    assert(/nappes : 900 m à 04:30, visibilité variable$/.test(l), l);
    assert(!/Station ZZZZ|ZZZZ|km/.test(l), l);
  });
  check('station : pas de « nappes » si la visibilité précédente dépassait 1 km ou si l’amélioration est faible', () => {
    assert(!/nappes/.test(T.stationLine(E, st('ZZZZ', 50, 2, [H[0], { ...H[2], vis: 1200 }]))));
    assert(!/nappes/.test(T.stationLine(E, st('ZZZZ', 50, 2, [{ ...H[0], vis: 1500 }, H[2]]))));
    assert(!/nappes/.test(T.stationLine(E, st('ZZZZ', 50, 2, [H[0], H[3]].map((o, i) => i ? { ...o, t: iso('2026-12-01T02:00:00Z') } : o)))), 'au-delà de 90 min : ignorée');
  });
  check('station : la plus proche du départ parmi les mesures récentes (≤ 100 min)', () => {
    const now = Date.parse('2026-12-01T04:40:00Z'), o = { lat: 50, lon: 2 };
    const far = st('LOIN', 50.5, 2, [H[0]]), near = st('PRES', 50.05, 2, [H[0]]), stale = st('VIEUX', 50.01, 2, [{ ...H[0], t: iso('2026-12-01T02:00:00Z') }]), mute = st('MUET', 50.0, 2, []);
    assert.strictEqual(T.nearStation(E, { far, stale, near, mute }, o, now).id, 'PRES');
    assert.strictEqual(T.nearStation(E, { far }, null, now), null);
  });
  check('visibilité prévue au départ : départ, +1 h, +2 h, minimum des points de départ', () => {
    const mk = vals => ({ byTime: new Map(['2026-12-01T06:00', '2026-12-01T07:00', '2026-12-01T08:00'].map((t, i) => [t, i])), hs: vals.map(v => ({ vis: v })) });
    assert.strictEqual(T.visTrend(E, [mk([900, 660, 2000]), mk([260, 1500, 1760])], '2026-12-01T06:30'), 'Visibilité prévue au départ : 06:00 260 m · 07:00 660 m · 08:00 1,8 km');
    assert.strictEqual(T.visTrend(E, [mk([null, null, 500])], '2026-12-01T06:30'), null);
  });
}
suite(load(relay0));
// Contre-tests : chaque mutation doit faire échouer au moins un contrôle.
const mutants = [
  ['jour J traité comme dépassé', s => s.replace("&& d < today ? d : null", "&& d <= today ? d : null")],
  ['estimation prioritaire sur le rendez-vous confirmé', s => s.replace("const d = p.appointmentConfirmed && p.appointmentDate ? p.appointmentDate : p.date;", "const d = p.date || p.appointmentDate;")],
  ['nom de la station dans la notification publique', s => s.replace("let txt = `Mesuré station proche à", "let txt = `${st.name} à")],
  ['première station au lieu de la plus proche', s => s.replace("if (!best || d < best.d) best = { s, d };", "if (!best) best = { s, d };")],
  ['minimum du trajet présenté comme une mesure', s => s.replace("m prévu sur le trajet'", "m'")]
];
for (const [label, mut] of mutants) {
  const m = mut(relay0); assert(m !== relay0, 'mutation sans effet : ' + label);
  const before = fail, nb = n, log = console.log; console.log = () => {};
  try { suite(load(m)); } catch (e) { fail++; } finally { console.log = log; }
  const caught = fail > before; fail = before; n = nb;
  check('contre-test rejeté : ' + label, () => assert(caught));
}
console.log(`\n${n} contrôles · ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
