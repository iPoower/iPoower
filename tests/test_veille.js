// Écran de veille météo (08/12/2026) : cœur pur VeillePure. Moment de la journée, scène du ciel, pluie à 2 h (nowcast du moteur),
// libellé de fraîcheur et courbe 12 h. Aucune donnée réelle : heures et valeurs fictives.
'use strict';
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
let n = 0; const check = (label, fn) => { fn(); n++; console.log('✅ ' + label); };
const ctx = { Object, Array, String, Number, Date, Math, Set, JSON }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../src/app/veille-core.js'), 'utf8') + ';this.V=VeillePure;', ctx);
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
check('courbe 12 h : trous respectés, ligne 0 °C seulement si elle est franchie, étiquettes', () => {
  const tl = [-1.4, -2, -1, 0.5, 2, null, 4, 5, 6, 6, 5, 4, 3].map((T, i) => ({ t: '2026-12-08T' + String(6 + i).padStart(2, '0') + ':00', hh: String(6 + i).padStart(2, '0') + ':00', T, P: i === 8 ? 0.6 : 0 }));
  const c = V.curve(tl, 900, 140);
  assert.equal((c.d.match(/M/g) || []).length, 2);   // coupure au trou
  assert.ok(c.zero != null); assert.equal(c.points.length, 13); assert.equal(c.points[0].hh, 'maint.'); assert.equal(c.points[2].hh, '08h');
  assert.equal(c.points.filter(p => p.bar > 0).length, 1); assert.equal(c.points[5].y, null);
  assert.equal(V.curve(tl.map(r => ({ ...r, T: r.T == null ? null : r.T + 10 })), 900, 140).zero, null);
  assert.equal(V.curve([], 900, 140), null); assert.equal(V.curve(tl, 0, 140), null);
});
check('nombre français : virgule et vrai signe moins', () => { assert.equal(V.fr1(-1.44), '−1,4'); assert.equal(V.fr1(3), '3,0'); });
console.log(`${n}/${n} contrôles OK`);
