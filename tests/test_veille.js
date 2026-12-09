// Écran de veille météo (08/12/2026) : cœur pur VeillePure. Moment de la journée, scène du ciel, pluie à 2 h (nowcast du moteur),
// libellé de fraîcheur ; Veille 2.0 : anneau, conseil de départ, feux, stations, phrases et ruban du temps. Aucune donnée réelle : heures et valeurs fictives.
'use strict';
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
let n = 0; const check = (label, fn) => { fn(); n++; console.log('✅ ' + label); };
const ctx = { Object, Array, String, Number, Date, Math, Set, JSON }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../src/app/veille-core.js'), 'utf8') + ';this.V=VeillePure;', ctx);
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));   // objets créés dans un autre contexte (vm)
const V = ctx.V, SR = '2026-12-08T08:30', SS = '2026-12-08T16:55';

check('moment de la journée : nuit, aube, jour, crépuscule autour du lever et du coucher', () => {
  assert.equal(V.phase('2026-12-08T05:00', SR, SS), 'night');
  assert.equal(V.phase('2026-12-08T08:00', SR, SS), 'dawn');
  assert.equal(V.phase('2026-12-08T12:00', SR, SS), 'day');
  assert.equal(V.phase('2026-12-08T17:20', SR, SS), 'dusk');
  assert.equal(V.phase('2026-12-08T22:00', SR, SS), 'night');
  assert.equal(V.phase('2026-12-08T12:00', null, null), 'day');   // repères fixes 7 h / 18 h
  assert.equal(V.phase('heure illisible', SR, SS), 'day');
});
check('scène : neige et pluie avant brouillard, brouillard avant nuages, jamais inventée', () => {
  assert.equal(V.scene({ code: 0, cloud: 5 }).kind, 'clear');
  assert.equal(V.scene({ code: 3, cloud: 90 }).kind, 'cloudy');
  assert.equal(V.scene({ code: 61, cloud: 100 }).kind, 'rain');
  assert.equal(V.scene({ code: 3, cloud: 100, P: 0.4 }).kind, 'rain');
  assert.equal(V.scene({ code: 73 }).kind, 'snow');
  assert.equal(V.scene({ code: 45, cloud: 100 }).kind, 'fog');
  assert.equal(V.scene({ code: 1, cloud: 10, vis: 400 }).kind, 'fog');
  assert.equal(V.scene({ code: 71, vis: 300 }).kind, 'snow');
  assert.ok(V.scene({ code: 61, cloud: 20 }).clouds >= 0.7);
  assert.equal(V.scene(null).kind, 'clear');
});
const slots = Ps => Ps.map((P, i) => { const m = 6 * 60 + 15 + i * 15; return { ts: '2026-12-08T' + String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), P }; });
check('pluie à 2 h : aucune, dans N min, en cours, neige, indisponible', () => {
  const dry = V.rain({ slots: slots([0, 0, 0, 0, 0, 0, 0, 0]), nowWet: false, startIn: null, stopAt: null, snow: false });
  assert.equal(dry.title, 'Pluie dans les 2 prochaines heures : aucune'); assert.equal(dry.bars.length, 8); assert.ok(dry.bars.every(b => b.dry));
  const soon = V.rain({ slots: slots([0, 0, 0.3, 1.2, 0.8, 0, 0, 0]), nowWet: false, startIn: 30, stopAt: null, snow: false });
  assert.equal(soon.title, 'Pluie dans 30 min · jusqu’à 1,2 mm/h'); assert.equal(soon.bars.filter(b => !b.dry).length, 3); assert.ok(soon.wet);
  assert.equal(V.rain({ slots: slots([0.5, 0.4, 0, 0, 0, 0, 0, 0]), nowWet: true, stopAt: '06:45', snow: false }).title, 'Pluie en cours · jusqu’à 06:45');
  assert.equal(V.rain({ slots: slots([0.5, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4]), nowWet: true, stopAt: null, snow: true }).title, 'Neige en cours pendant les 2 prochaines heures');
  const none = V.rain(null); assert.equal(none.available, false); assert.equal(none.bars.length, 0); assert.match(none.title, /indisponible/);
  const hole = V.rain({ slots: slots([null, 0.2]), nowWet: false, startIn: 15 }); assert.equal(hole.bars[0].dry, true); assert.equal(hole.bars[0].P, null);
});
check('fraîcheur : à jour avec prochaine échéance, cache, hors ligne, aucune donnée', () => {
  const t0 = new Date(2026, 11, 8, 6, 22).getTime(), now = t0 + 2 * 60e3;
  const ok = V.freshness({ fetchedAt: t0, nowMs: now, everyMs: 5 * 60e3, mode: 'LIVE', fresh: true });
  assert.equal(ok.late, false); assert.equal(ok.text, 'Mis à jour à 06:22 · prochaine vers 06:27'); assert.ok(Math.abs(ok.frac - 0.4) < 1e-9);
  const stale = V.freshness({ fetchedAt: t0, nowMs: t0 + 40 * 60e3, everyMs: 5 * 60e3, mode: 'CACHE', fresh: false });
  assert.equal(stale.late, true); assert.equal(stale.text, 'Données de 06:22 (il y a 40 min) · nouvel essai automatique');
  assert.match(V.freshness({ fetchedAt: t0, nowMs: now, everyMs: 5 * 60e3, mode: 'HORS LIGNE', fresh: false }).text, /^Hors ligne · données de 06:22/);
  assert.equal(V.freshness({ fetchedAt: null, nowMs: now }).late, true);
  assert.equal(V.freshness({ fetchedAt: t0, nowMs: t0 + 5 * 60e3, everyMs: 5 * 60e3, mode: 'LIVE', fresh: true }).text, 'Mis à jour à 06:22 · actualisation en cours');
});
check('horloge-pluie : 8 arcs de 15 min, maintenant et départ à leur angle, rien hors fenêtre', () => {
  const nc = { slots: slots([0, 0, 0.3, 1.2, 0.8, 0, 0, 0]).map((x, i) => i === 4 ? { ...x, S: 0.2 } : x), snow: false };
  const r = V.ring(nc, '2026-12-08T06:22', '2026-12-08T07:15');
  assert.equal(r.segs.length, 8); assert.equal(r.segs.filter(x => x.wet).length, 3); assert.equal(r.segs[4].snow, true);
  assert.equal(r.segs[0].a0, 3); assert.equal(r.segs[7].a1, 357);
  assert.ok(Math.abs(r.now - 7 / 120 * 360) < 1e-9); assert.ok(Math.abs(r.dep - 60 / 120 * 360) < 1e-9);
  assert.equal(V.ring(nc, '2026-12-08T06:22', '2026-12-08T09:30').dep, null);   // départ au-delà des 2 h : pas de point
  assert.equal(V.ring(null, '2026-12-08T06:22').available, false);
  assert.match(V.arc(280, 280, 214, 0, 90), /^M280\.0 66\.0 A214 214 0 0 1 494\.0 280\.0$/);
  const tl = [0, 0.4, 2, 0].map((P, i) => ({ t: '2026-12-08T' + String(7 + i).padStart(2, '0') + ':00', P }));
  const h = V.hourRing(tl, 1); assert.equal(h.available, true); same(h.segs.map(x => x.wet), [true, true, true, true, true, true, true, true]);
  assert.equal(V.hourRing(tl, 3).available, false);   // pas d'heure suivante : anneau incomplet, signalé
});
check('conseil de départ : partir avant la pluie, attendre l’accalmie, sec, rien hors fenêtre ou sans donnée', () => {
  const nc = Ps => ({ slots: slots(Ps), snow: false });
  same(V.departAdvice(nc([0, 0, 0.3, 1.2, 0.8, 0, 0, 0]), '2026-12-08T07:00'), { kind: 'early', at: '06:45', text: 'Pour rester au sec, pars avant 06:45 : la pluie arrive à ce moment-là.' });
  assert.equal(V.departAdvice(nc([0.6, 0.8, 0.3, 0, 0, 0, 0, 0]), '2026-12-08T06:35').text, 'Pluie à ton départ ; elle cesse vers 07:00 si tu peux attendre.');
  assert.equal(V.departAdvice(nc([0.6, 0.8, 0.3, 0.3, 0.4, 0.5, 0.2, 0.3]), '2026-12-08T06:35').kind, 'wet');
  assert.equal(V.departAdvice(nc([0, 0, 0, 0, 0, 0.5, 0, 0]), '2026-12-08T06:20').text, 'Sec à ton départ ; pluie attendue vers 07:30.');
  assert.equal(V.departAdvice(nc([0, 0, 0, 0, 0, 0, 0, 0]), '2026-12-08T06:20').text, 'Sec à ton départ.');
  assert.equal(V.departAdvice({ slots: slots([0, 0, 0.5, 0, 0, 0, 0, 0]), snow: true }, '2026-12-08T06:50').text, 'Pour rester au sec, pars avant 06:45 : la neige arrive à ce moment-là.');
  assert.equal(V.departAdvice(nc([0, 0, 0, 0, 0, 0, 0, 0]), '2026-12-08T09:00'), null);
  assert.equal(V.departAdvice(nc([0, null, 0, 0, 0, 0, 0, 0]), '2026-12-08T06:35'), null);
  assert.equal(V.departAdvice(null, '2026-12-08T06:35'), null);
});
check('feux de départ : un de plus toutes les 10 min sur les 50 dernières, tous en route', () => {
  same([120, 51, 50, 45, 35, 12, 9, 0, -3].map(m => V.lights(m, false)), [0, 0, 0, 1, 2, 4, 5, 5, 5]);
  assert.equal(V.lights(null, true), 5); assert.equal(V.lights(null, false), 0);
});
check('mesuré autour : 3 stations les plus proches, < 35 km, mesure de moins de 100 min, aucune invention', () => {
  const now = Date.parse('2026-12-08T06:30:00Z'), at = m => new Date(now - m * 60e3).toISOString();
  const list = { A: { id: 'A', name: 'Station test A', lat: 48.90, lon: 2.35, last: { T: 3.2, t: at(5) } }, B: { id: 'B', name: 'Station test B', lat: 48.70, lon: 2.35, last: { T: 2.1, t: at(20) } },
    C: { id: 'C', name: 'Station test C', lat: 49.40, lon: 2.35, last: { T: 1, t: at(5) } }, D: { id: 'D', name: 'Station test D', lat: 48.86, lon: 2.36, last: { T: 4, t: at(140) } },
    E: { id: 'E', name: 'Station test E', lat: 48.85, lon: 2.40, last: { T: null, t: at(5) } }, F: { id: 'F', name: 'Station test F', lat: 48.84, lon: 2.30, last: { T: 2.6, t: at(2) } } };
  const r = V.stations(list, { lat: 48.85, lon: 2.35 }, now, 3);
  same(r.map(x => x.id), ['F', 'A', 'B']); assert.equal(r[1].ageMin, 5); assert.ok(Math.abs(r[1].km - 5.56) < 0.05);
  same(V.stations(list, null, now), []); same(V.stations(null, { lat: 48.85, lon: 2.35 }, now), []);
});
check('phrase du moment et de l’heure choisie : conseil d’abord, niveau du moteur, gel sans doublon', () => {
  const rnDry = V.rain({ slots: slots([0, 0, 0, 0, 0, 0, 0, 0]), nowWet: false, snow: false });
  assert.equal(V.sentence({ rn: rnDry }), 'Pas de pluie dans les 2 prochaines heures.');
  assert.equal(V.sentence({ rn: rnDry, advice: { text: 'Sec à ton départ.' }, trip: { hh: '07:40', name: 'VIGILANCE', why: 'chaussée 0,4 °C vers 07:40 (gel possible)' }, frost: 'Gel : chaussée proche de 0 °C' }),
    'Sec à ton départ. Départ 07:40 : vigilance, chaussée 0,4 °C vers 07:40 (gel possible).');
  assert.equal(V.sentence({ rn: V.rain(null), frost: 'Gel possible' }), 'Gel possible');
  assert.equal(V.sentence({}), 'Rien de particulier à signaler pour le moment.');
  assert.equal(V.hourSentence({ t: '2026-12-08T10:00', T: 8.1, P: 3.2 }, 'Pluie modérée', 'PRUDENCE'), 'À 10 h : 8,1 °C, pluie modérée, 3,2 mm/h. Route : prudence.');
  assert.equal(V.hourSentence({ t: '2026-12-08T09:00', T: -0.4, P: 0 }, '', ''), 'À 9 h : −0,4 °C.');
});
check('prévision du trajet : départ, arrivée, parcours ; un seul point ; rien sans donnée ; aucun lieu', () => {
  const pts = [{ t: '2026-12-08T16:00', T: 7.6, P: 0, code: 3, wx: 'Couvert' }, { t: '2026-12-08T16:00', T: 7.2, P: 0.4 }, { t: '2026-12-08T17:00', T: 6.4, P: 3.3, code: 63, wx: 'Pluie modérée' }];
  const f = V.tripForecast(pts, { Tmin: 6.1, TrMin: 5.2, Pmax: 3.3, visMin: 800 }, '2026-12-08T16:00', '2026-12-08T16:40');
  same(f.rows, ['Au départ (16:00) : 7,6 °C, couvert', 'À l’arrivée (16:40) : 6,4 °C, pluie modérée, 3,3 mm/h']);
  assert.equal(f.route, 'Sur le parcours : mini 6,1 °C · chaussée 5,2 °C · pluie jusqu’à 3,3 mm/h · brouillard 800 m');
  same(V.tripForecast([pts[0]], null, '2026-12-08T16:00').rows, ['Sur le trajet (16:00) : 7,6 °C, couvert']);
  assert.equal(V.tripForecast([pts[0]], {}, '2026-12-08T16:00').route, '');
  assert.equal(V.tripForecast([], {}, '2026-12-08T16:00'), null); assert.equal(V.tripForecast([{ t: 'x', T: null, P: null }]), null);
});
check('ruban du temps : 12 heures, « Maint. » d’abord, barre de pluie et niveau bornés, trous respectés', () => {
  const tl = [-1.4, -2, -1, 0.5, 2, null, 4, 5, 6, 6, 5, 4, 3].map((T, i) => ({ t: '2026-12-08T' + String(6 + i).padStart(2, '0') + ':00', hh: String(6 + i).padStart(2, '0') + ':00', T, P: i === 8 ? 0.6 : 0, lv: i === 1 ? 7 : i === 2 ? 2 : undefined, code: 3 }));
  const r = V.ribbon(tl);
  assert.equal(r.length, 12); assert.equal(r[0].label, 'Maint.'); assert.equal(r[3].label, '9 h'); assert.equal(r[11].label, '17 h');
  assert.equal(r[5].T, null); assert.equal(r.filter(x => x.bar > 0).length, 1); assert.equal(r[1].lv, 3); assert.equal(r[2].lv, 2); assert.equal(r[4].lv, null);
  same(V.ribbon(null), []);
});
check('nombre français : virgule et vrai signe moins', () => { assert.equal(V.fr1(-1.44), '−1,4'); assert.equal(V.fr1(3), '3,0'); });
console.log(`${n}/${n} contrôles OK`);
