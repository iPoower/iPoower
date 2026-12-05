'use strict';
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), assert = require('node:assert/strict');
const context = {}; vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/app/live-route-core.js'), 'utf8') + ';this.api=LiveRoute;', context);
const L = context.api, now = Date.parse('2026-10-20T06:00:00Z');
const trip = { key: 'fixture', dep: '2026-10-20T08:00', arr: '2026-10-20T08:30',
  l: { routed: true, km: 8, min: 30, g: [[48,2],[48.02,2],[48.02,2.06]] } };
const route = L.route(trip), fix = {lat:48.01,lon:2,acc:10,ts:now};
const base = { route, fix, now, enabled:true, active:true };
let n = 0; const test = (label, run) => { run(); n++; console.log('✅ ' + label); };
test('aucun tracé absent, estimé, invalide ou en attente ne devient une route réelle', () => {
  for (const t of [null, {...trip,destinationPending:true}, {...trip,originPending:true}, {...trip,l:{...trip.l,originPending:true}},
    {...trip,l:{...trip.l,routed:false}}, {...trip,l:{...trip.l,g:[[48,2],[NaN,3]]}}, {...trip,l:{...trip.l,g:[[48,2],[48,2]]}}])
    assert.equal(L.route(t),null);
  assert.equal(L.route({key:'a'},{pts:trip.l.g,est:true}),null);
  assert(L.route({key:'a'},{pts:trip.l.g,est:false}));
});
test('privilégie le tracé prévu complet et ne modifie jamais la source canonique', () => {
  const t = {...trip, planL:trip.l, l:{...trip.l,g:[[48.02,2],[48.02,2.06]]}}, before=JSON.stringify(t);
  assert.equal(L.route(t).total,route.total); L.at(route,.5); L.gps(base); L.metrics(route,.5);
  assert.equal(JSON.stringify(t),before);
});
test('interpolation par distance, orientations et bornes de la chronologie', () => {
  assert.equal(L.at(route,0).point[0],48); assert.equal(L.at(route,1).point[0],48.02);
  assert(Math.abs(L.at(route,1).point[1]-2.06)<1e-9);
  assert.equal(L.at(route,-1).fraction,0);assert.equal(L.at(route,2).fraction,1);
  assert.equal(L.at(route,.05).bearing,0); assert.equal(L.at(route,.9).bearing,90);
});
test('fix GPS précis : projection sur le vrai segment, jamais progression par horloge', () => {
  const p=L.gps(base); assert(p.valid); assert(p.fraction>0&&p.fraction<.5); assert(p.gap<1);
  const later=L.gps({...base,now:now+14000}); assert.equal(later.fraction,p.fraction);
  assert.equal(L.gps({...base,now:now+15001}).valid,false);
});
test('refuse précision, dates, suspension, démo, désactivation et confirmations en attente', () => {
  for (const more of [{enabled:false},{active:false},{held:true},{hidden:true},{locked:true},{demo:true},
    {floor:now+1},{fix:null},{fix:{...fix,acc:61}},{fix:{...fix,acc:-1}},{fix:{...fix,ts:now+2000}},
    {fix:{...fix,ts:now-15001}},{fix:{...fix,lat:NaN}}]) assert.equal(L.gps({...base,...more}).valid,false,JSON.stringify(more));
});
test('hors route, téléportation et réponse ancienne ne déplacent pas le véhicule', () => {
  const previous=L.gps(base);
  assert.equal(L.gps({...base,fix:{...fix,lon:2.1}}).valid,false);
  assert.equal(L.gps({...base,previous,now:now+1000,fix:{...fix,lat:48.02,lon:2.04,ts:now+1000}}).valid,false);
  assert.equal(L.gps({...base,previous,fix:{...fix,ts:now-1}}).valid,false);
});
test('croisement ambigu sans position précédente ne devient pas une arrivée', () => {
  const loop=L.route({...trip,l:{...trip.l,g:[[48,2],[48.02,2],[48.02,2.06],[48,2]]}});
  assert.match(L.gps({...base,route:loop,fix:{...fix,lat:48}}).reason,/ambiguë/);
});
test('distance, durée simulée et secteurs ne créent pas de télémétrie', () => {
  const m=L.metrics(route,.5,{simulated:true}); assert.equal(m.remaining,4);assert.equal(m.elapsed,15);assert.equal(m.sector,2);
  const real=L.metrics(route,.5,{now,startedAt:now-600000});assert.equal(real.elapsed,10);
  assert.equal(L.metrics(route,null).percent,null);assert.equal(L.metrics(route,.5).elapsed,null);
  assert.equal(L.metrics(route,1).remaining,0);assert.equal(L.metrics(route,1).sector,3);
  assert.equal(L.metrics({...route,min:null},.5,{simulated:true}).elapsed,null);
});
test('météo ponctuelle : uniquement les phénomènes documentés et encore devant', () => {
  const points=[{fraction:.2,rain:1,position:'Position documentée par itinéraire'},
    {fraction:.4,rain:2,position:'Position locale estimée'},{fraction:.8,snow:true,position:'Position documentée par itinéraire'}];
  assert.equal(L.weather(points,.3),points[2]);assert.equal(L.weather(points,.9),null);assert.equal(L.weather(points,null),null);
});
test('points météo réels reprojetés sur le tracé affiché, sans réutiliser une fraction d’un autre tracé', () => {
  const points=[{lat:48.02,lon:2.02,fraction:.1,rain:2},{lat:40,lon:1,rain:2},{lat:null,lon:null,rain:2}],before=JSON.stringify(points);
  const projected=L.forecasts(route,points);assert.equal(projected.length,1);assert(projected[0].fraction>.4);
  assert.equal(projected[0].routePoint[0],48.02);assert.equal(projected[0].routePoint[1],2.02);
  assert.equal(L.weather(projected,.2).rain,2);assert.equal(JSON.stringify(points),before);
});
// Profil fictif : 8 km en 30 min, lent au départ et à l'arrivée (points OSRM : f = fraction de TEMPS, km cumulés).
const osrmLeg = { ...trip.l, byTime: true, pts: [{ f: .25, km: 1 }, { f: .5, km: 4 }, { f: .75, km: 7 }] };
const shaped = L.route({ ...trip, l: osrmLeg }), close = (a, b, e = 1e-9) => assert(Math.abs(a - b) < e, a + ' ≠ ' + b);
test('profil OSRM : vitesse prévue par tronçon, secteurs et réciprocité temps ↔ distance', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(shaped.profile)), [[0, 0], [.25, .125], [.5, .5], [.75, .875], [1, 1]]);
  close(L.distanceAt(shaped, .25), .125); close(L.distanceAt(shaped, .375), .3125); close(L.distanceAt(shaped, 2), 1);
  for (const t of [0, .1, .3, .5, .62, .9, 1]) close(L.timeAt(shaped, L.distanceAt(shaped, t)), t);
  close(L.speedAt(shaped, .1, 30), 8); close(L.speedAt(shaped, .3, 30), 24); close(L.speedAt(shaped, .25, 30), 24); close(L.speedAt(shaped, 1, 30), 8);
  const sec = L.sectors(shaped, 30); close(sec.reduce((a, b) => a + b), 30); assert(sec[1] < sec[0] && sec[1] < sec[2]);
  assert.equal(L.speedAt(shaped, .5, null), null); assert.equal(L.sectors(shaped, 0), null); assert.equal(L.distanceAt(shaped, NaN), null);
});
test('sans profil exploitable : allure moyenne annoncée, jamais une vitesse inventée', () => {
  assert.equal(route.profile, null); close(L.distanceAt(route, .4), .4); close(L.speedAt(route, .4, 30), 16);
  for (const pts of [[], [{ f: NaN, km: 2 }], [{ f: .5, km: 9 }], [{ f: 1, km: 4 }], [{ f: 0, km: 0 }]])
    assert.equal(L.route({ ...trip, l: { ...osrmLeg, pts } }).profile, null, JSON.stringify(pts));
  assert.equal(L.route({ ...trip, l: { ...osrmLeg, byTime: false } }).profile, null);
  // Point en recul (distance décroissante) écarté : le profil reste monotone.
  const back = L.route({ ...trip, l: { ...osrmLeg, pts: [{ f: .3, km: 4 }, { f: .6, km: 3 }, { f: .8, km: 7 }] } }).profile;
  assert.deepEqual(JSON.parse(JSON.stringify(back)), [[0, 0], [.3, .5], [.8, .875], [1, 1]]);
});
test('position estimée : compte à rebours, cinq feux, en route puis arrivée, heure toujours fournie', () => {
  const dep = Date.parse('2026-10-20T08:00:00Z'), at = s => L.estimate(shaped, { dep, minutes: 30, now: dep + s * 1000 });
  assert.deepEqual([-301, -300, -241, -240, -181, -180, -121, -120, -61, -60, -1].map(s => at(s).lights), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  const pre = at(-150); assert.equal(pre.phase, 'pre'); assert.equal(pre.countdown, 150); assert.equal(pre.fraction, 0); assert.equal(pre.speed, 0);
  assert.equal(pre.point[0], 48); assert.equal(pre.source, 'osrm'); assert.equal(pre.reason, 'POSITION ESTIMÉE');
  const run = at(450); assert.equal(run.phase, 'run'); assert.equal(run.lights, 0); close(run.fraction, .125); close(run.pk, 1); close(run.speed, 24); close(run.elapsed, 7.5);
  const mid = at(900); close(mid.pk, 4); assert.equal(mid.index, 2); assert.equal(mid.bearing, L.at(shaped, .5).bearing);
  const done = at(1800); assert.equal(done.phase, 'done'); assert.equal(done.fraction, 1); assert.equal(done.speed, 0); close(done.elapsed, 30);
  assert.deepEqual(JSON.parse(JSON.stringify(at(450))), JSON.parse(JSON.stringify(at(450))));
  assert.equal(L.estimate(route, { dep, minutes: 30, now: dep + 450000 }).source, 'uniform');
  for (const [r, o] of [[null, { dep, minutes: 30, now: dep }], [shaped, { dep, minutes: 30 }], [shaped, { dep: NaN, minutes: 30, now: dep }],
    [shaped, { dep, minutes: 0, now: dep }], [shaped, {}]]) { const e = L.estimate(r, o); assert.equal(e.valid, false); assert.equal(e.point, null); }
});
test('le mode GPS reste une projection de fix : le profil ne le fait jamais avancer avec l’horloge', () => {
  const b = { ...base, route: shaped }, p = L.gps(b); assert(p.valid);
  assert.equal(L.gps({ ...b, now: now + 14000 }).fraction, p.fraction);
  const m = L.metrics(shaped, .5, { simulated: true }); assert.equal(m.elapsed, 15); assert.equal(m.remainingMin, 15);
  const timed = L.metrics(shaped, L.distanceAt(shaped, .25), { simulated: true, time: .25 }); close(timed.elapsed, 7.5); close(timed.remainingMin, 22.5); close(timed.remaining, 7);
  const t = { ...trip, l: osrmLeg }, before = JSON.stringify(t);
  L.estimate(L.route(t), { dep: 0, minutes: 30, now: 60000 }); L.sectors(L.route(t), 30); assert.equal(JSON.stringify(t), before);
});
test('la projection est une fonction pure sans accès navigateur, horloge active ou stockage', () => {
  const code=fs.readFileSync(path.join(__dirname,'../src/app/live-route-core.js'),'utf8');
  assert.doesNotMatch(code,/\b(?:fetch|localStorage|sessionStorage|indexedDB|navigator|setInterval|setTimeout|requestAnimationFrame)\b/);
});
// RETRANSMISSION (04/12/2026) : lectures pures de l'onglet Live (circuit, secteurs, grille, pluie, radio, direction de course, feux).
const bcx = {}; vm.createContext(bcx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/app/live-broadcast-core.js'), 'utf8') + ';this.api=LiveBroadcast;', bcx);
const B = bcx.api, same = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
test('retransmission : circuit du tracé réel, nord en haut, points et tranches par distance', () => {
  const c = B.circuit(route); assert(c); assert.equal(c.xy.length, route.pts.length); assert.equal(c.f[0], 0); assert.equal(c.f[c.f.length - 1], 1);
  assert(c.xy[1][1] < c.xy[0][1], 'le nord est vers le haut (y décroît)'); assert(c.xy[2][0] > c.xy[1][0], "l'est est à droite");
  const p0 = B.pointAt(c, 0), p1 = B.pointAt(c, 1), mid = B.pointAt(c, .5);
  same([p0.x, p0.y], c.xy[0]); assert(Math.abs(p1.x - c.xy[2][0]) < 1e-6);
  assert(mid.y < c.xy[0][1]); assert.equal(B.pointAt(c, NaN), null); assert.equal(B.circuit(null), null);
  const part = B.slice(c, 0, 2 / 3); assert(part.length >= 3); same(part[0], c.xy[0]);
});
test('retransmission : secteurs = pire niveau réel du tiers, point le plus proche signalé, jamais inventé', () => {
  const rows = [{ km: 1, level: 0, notes: [] }, { km: 4, level: 2, notes: ['Gel possible · estimation'], at: '07:10', road: -.4 }, { km: 4.5, level: 1, notes: ['Pluie'], road: 1 }];
  const s = B.sectorLevels(rows, 9);
  same(s.map(x => x.level), [0, 2, 1]); assert.equal(s[1].why, 'gel possible · estimation'); assert.equal(s[1].road, -.4);
  assert.equal(s[0].why, 'conditions adaptées'); assert.equal(s[2].nearest, true); assert.equal(s[0].nearest, false);
  const none = B.sectorLevels([], 9); assert(none.every(x => x.level === null && x.label === 'INDISPONIBLE'));
  assert(B.sectorLevels(rows, null).every(x => x.level === null));
});
test('retransmission : grille = règle de « Meilleur départ » (pole seulement si le niveau baisse), passés exclus, heures des trajets sans heure par point', () => {
  const g = B.grid({ options: [{ shift: -1, available: true, level: 0, rain: .4, dep: '2026-12-04T06:30' }, { shift: 0, available: true, level: 1, rain: 0, dep: '2026-12-04T07:30', cause: 'Gel' },
    { shift: 1, available: true, level: 0, rain: 0, dep: '2026-12-04T08:30' }, { shift: 2, available: false }] });
  same(g.map(r => r.shift), [1, -1, 0]); assert.equal(g[0].gap, 'POLE'); assert.equal(g[1].gap, '+0,4 mm'); assert.equal(g[2].gap, '+1 niv.');
  assert.equal(g[2].mine, true); assert.equal(g[0].at, '08:30'); same(B.grid(null), []);
  // Même niveau, moins de pluie : le départ prévu reste la pole (jamais de déplacement pour rien).
  const keep = B.grid({ options: [{ shift: -3, available: true, level: 2, rain: .4 }, { shift: 0, available: true, level: 2, rain: 1.6 }] }, { dep: '2026-12-04T08:10' });
  same(keep.map(r => [r.shift, r.gap, r.at]), [[0, 'POLE', '08:10'], [-3, '=', '05:10']]);
  // Départs passés (plus de 5 min) et départs plus tardifs d'un aller agenda exclus ; le départ prévu reste toujours listé.
  const opts = { options: [-2, -1, 0, 1, 2].map(h => ({ shift: h, available: true, level: h === 0 ? 2 : 0, rain: 0 })) };
  same(B.grid(opts, { dep: '2026-12-04T09:00', now: '2026-12-04T07:30' }).map(r => r.shift), [-1, 1, 2, 0]);
  same(B.grid(opts, { dep: '2026-12-04T09:00', now: '2026-12-04T07:30', outbound: true }).map(r => r.shift), [-1, 0]);
  same(B.grid({ options: [{ shift: 1, available: true, level: 0 }] }), []);
});
test('retransmission : course contre la pluie au point d’arrivée, à l’heure entière', () => {
  const hs = ['06', '07', '08', '09', '10'].map((h, k) => ({ t: '2026-12-04T' + h + ':00', P: k >= 3 ? 1.2 : 0 }));
  const seq = [{ i: 1, hs, f: 0 }, { i: 1, hs, f: 1 }];
  const r = B.rainRace(seq, { dep: '2026-12-04T07:20', arr: '2026-12-04T08:05' });
  assert(r.available); assert.equal(r.rainAt, '2026-12-04T09:00'); assert.equal(r.gapMin, 55); assert.equal(r.beats, true); assert.equal(r.already, false);
  const late = B.rainRace(seq, { dep: '2026-12-04T08:30', arr: '2026-12-04T09:20' }); assert.equal(late.beats, false); assert.equal(late.gapMin, -20);
  const dry = B.rainRace([{ i: 0, f: 1, hs: hs.map(h => ({ ...h, P: 0 })) }], { dep: '2026-12-04T06:10', arr: '2026-12-04T06:40' }); assert.equal(dry.rainAt, null); assert.equal(dry.beats, true);
  const wet = B.rainRace(seq, { dep: '2026-12-04T09:10', arr: '2026-12-04T09:40' }); assert.equal(wet.already, true); assert.equal(wet.beats, false);
  assert.equal(B.rainRace([], { dep: '2026-12-04T07:00', arr: '2026-12-04T08:00' }).available, false);
  assert.equal(B.rainRace(seq, { dep: 'x', arr: '2026-12-04T08:00' }).available, false);
  assert.equal(B.rainRace([{ i: 1, hs, f: .7 }], { dep: '2026-12-04T07:00', arr: '2026-12-04T08:00' }).available, false, 'dernier point qui n’est pas l’arrivée');
  assert.equal(B.rainRace([{ i: 1, f: 1, hs: hs.map(h => ({ t: h.t })) }], { dep: '2026-12-04T07:00', arr: '2026-12-04T08:00' }).available, false);
  const snow = B.rainRace([{ i: 1, f: 1, hs: hs.map(h => ({ ...h, snow: 1 })) }], { dep: '2026-12-04T07:00', arr: '2026-12-04T08:00' }); assert.equal(snow.available, false);
});
test('retransmission : radio et direction de course composées des seules lectures existantes', () => {
  const sectors = [{ index: 1, level: 0, why: 'conditions adaptées' }, { index: 2, level: 2, why: 'gel possible', at: '07:10' }, { index: 3, level: null, why: 'x', nearest: true }];
  const t = B.radio({ sectors, best: '08:30', rain: { available: true, rainAt: '2026-12-04T09:00', beats: false }, tyre: { warn: 'Monte non confirmée.' } });
  assert.match(t, /Secteur 2 vers 07:10 : gel possible/); assert.match(t, /décale à 08:30/); assert.match(t, /pluie annoncée à l’arrivée vers 09:00/); assert.match(t, /Monte non confirmée/);
  assert.match(B.radio({ sectors: [] }), /on ne conclut rien/); assert.match(B.radio({ sectors: [{ index: 1, level: 0 }] }), /Tout est au vert/);
  assert.match(B.radio({ sectors: [{ index: 3, level: 3, why: 'neige' }] }), /Drapeau rouge/);
  const m = B.raceControl({ sectors, rain: { available: true, rainAt: '2026-12-04T09:00', beats: false }, ageMin: 75, tyre: { pit: 'pression à contrôler', pitLevel: 1 } });
  same(m.map(x => x[0]), [2, 1, 2, 1]); assert.match(m[0][1], /^DOUBLE JAUNE · SECTEUR 2/); assert.match(m[2][1], /à actualiser/);
  same(B.raceControl({ sectors: [{ index: 1, level: 0 }] }), [[0, 'Piste verte · aucun phénomène prévu sur le parcours']]);
  same(B.raceControl({}), []);
});
test('retransmission : feux à la minute en temps réel, à la seconde en relecture, éteints ailleurs', () => {
  same([301, 300, 241, 240, 61, 60, 1].map(s => B.lights('pre', s, false)), [0, 1, 1, 2, 4, 5, 5]);
  same([6, 5, 4, 3, 2, 1].map(s => B.lights('pre', s, true)), [0, 1, 2, 3, 4, 5]);
  assert.equal(B.lights('run', 0, false), 0); assert.equal(B.lights('pre', NaN, false), 0);
});
test('retransmission : module pur, sans réseau, stockage, horloge ni limitation de vitesse', () => {
  const code = fs.readFileSync(path.join(__dirname, '../src/app/live-broadcast-core.js'), 'utf8');
  assert.doesNotMatch(code, /\b(?:fetch|localStorage|sessionStorage|indexedDB|navigator|setInterval|setTimeout|requestAnimationFrame|Date\.now)\b|new Date\(\s*\)/);
  assert.doesNotMatch(code, /maxspeed|limitation en vigueur|R413/i);
});
// Vues 3D (Embarquée, Hélico, Ensemble) : calculs purs du monde stylisé.
const wcx = {}; vm.createContext(wcx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/app/live-world-core.js'), 'utf8') + ';this.api=Live3DPure;', wcx);
const W3 = wcx.api;
// Tracé fictif en L : 1 000 m vers l'est puis 500 m vers le sud (repère du plan : y = sud).
const wc = { xy: [[0, 0], [1000, 0], [1000, 500]], f: [0, 1000 / 1500, 1], km: 1.5 };
test('3D : tracé rééchantillonné tous les 10 m, fractions croissantes, tangentes unitaires, boîte exacte', () => {
  const P = W3.path(wc, 10);
  assert(P.pts.length >= 150 && P.pts.length <= 152, String(P.pts.length));
  P.pts.forEach((p, i) => { assert(Math.abs(Math.hypot(p.tx, p.tz) - 1) < 1e-9); if (i) assert(p.f >= P.pts[i - 1].f); });
  assert.equal(P.pts[0].f, 0); assert.equal(P.pts[P.pts.length - 1].f, 1);
  assert.equal(JSON.stringify(P.box), '[0,0,1000,500]');
  for (let i = 1; i < P.pts.length - 1; i++) assert(Math.hypot(P.pts[i].x - P.pts[i - 1].x, P.pts[i].z - P.pts[i - 1].z) <= 10 + 1e-9);
  assert.equal(W3.path(null), null); assert.equal(W3.path({ xy: [[0, 0]], f: [0] }), null);
});
test('3D : position par fraction de distance réelle et cap lissé (virage anticipé, jamais de saut)', () => {
  const P = W3.path(wc, 10), a = W3.frameAt(P, 0.5, 0), b = W3.frameAt(P, 1000 / 1500 - 0.01, 60), z = W3.frameAt(P, 1, 0);
  assert(Math.abs(a.x - 750) < 1e-6 && Math.abs(a.z) < 1e-6);
  assert(b.hx > 0 && b.hz > 0, 'le cap tourne déjà vers le sud avant le virage');
  assert(Math.abs(z.x - 1000) < 1e-6 && Math.abs(z.z - 500) < 1e-6);
  assert.equal(W3.frameAt(P, -3, 0).x, 0); assert(Math.abs(W3.frameAt(P, 9, 0).z - 500) < 1e-6);
});
test('3D : caméras derrière la voiture (Embarquée, Hélico) et Ensemble qui cadre tout le tracé dans la zone libre', () => {
  const P = W3.path(wc, 10), fr = W3.frameAt(P, .2, 60);
  const e = W3.camera('emb', fr, P.box, 0), h = W3.camera('heli', fr, P.box, 0);
  assert(e.pos[0] < fr.x && e.look[0] > fr.x && e.pos[1] > 2 && e.pos[1] < 5);
  assert(h.pos[0] < fr.x && h.pos[1] > 40);
  const tall = W3.camera('ens', fr, P.box, 0, { fov: 50, aspect: 2.5, frac: .5 }, P.pts), wide = W3.camera('ens', fr, P.box, 0, { fov: 50, aspect: 2.5, frac: 1 }, P.pts);
  assert(tall.dist > wide.dist, 'moins de place libre = caméra plus haute');
  assert.equal(JSON.stringify(tall.look), '[500,0,250]');
  const r = W3.camera('heli', fr, P.box, Math.PI);
  assert(r.pos[0] > fr.x, 'glisser d’un demi-tour place l’hélico devant la voiture');
});
test('3D : décor fictif reproductible, jamais sur la route ni dans les villages', () => {
  const P = W3.path(wc, 10), G = W3.grid(P, 60), seed = W3.seed('trajet fictif');
  assert.equal(seed, W3.seed('trajet fictif')); assert.notEqual(seed, W3.seed('autre trajet'));
  const t1 = W3.trees(P, G, W3.prng(seed), 300, [{ x: 0, z: 0, r: 200 }]), t2 = W3.trees(P, G, W3.prng(seed), 300, [{ x: 0, z: 0, r: 200 }]);
  assert.deepEqual(t1, t2); assert(t1.length > 200);
  t1.forEach(t => { assert(!W3.nearRoad(G, t.x, t.z, 16)); assert(Math.hypot(t.x, t.z) >= 200); });
  const hs = W3.houses(P, G, W3.prng(seed), 0, 20);
  assert(hs.length > 5); hs.forEach(h => assert(!W3.nearRoad(G, h.x, h.z, 11)));
  const r = W3.prng(1); for (let i = 0; i < 1000; i++) { const v = r(); assert(v >= 0 && v < 1); }
});
test('3D : hauteur du soleil (NOAA simplifié) et ambiance jour / crépuscule / nuit', () => {
  const el = (iso, lat, lon) => W3.sunElevation(Date.parse(iso), lat, lon);
  assert(Math.abs(el('2026-06-21T11:52:00Z', 48.85, 2.35) - 64.6) < 1, 'midi solaire, solstice d’été');
  assert(Math.abs(el('2026-12-21T11:52:00Z', 48.85, 2.35) - 17.7) < 1, 'midi solaire, solstice d’hiver');
  assert(el('2026-12-21T00:00:00Z', 48.85, 2.35) < -60);
  assert(Math.abs(el('2026-10-20T06:20:00Z', 48, 2)) < 1.5, 'lever du soleil vers 08:20 heure de Paris');
  assert.equal(W3.sunElevation(NaN, 48, 2), null);
  assert.equal(W3.sky(-30).k, 0); assert.equal(W3.sky(40).k, 1); assert(W3.sky(null).k > 0 && W3.sky(null).k < 1);
});
test('3D : module pur, sans réseau, stockage, horloge ni limitation de vitesse', () => {
  const code = fs.readFileSync(path.join(__dirname, '../src/app/live-world-core.js'), 'utf8');
  assert.doesNotMatch(code, /\b(?:fetch|localStorage|sessionStorage|indexedDB|navigator|document|window|setInterval|setTimeout|requestAnimationFrame|Date\.now)\b|new Date\(\s*\)/);
  const view = fs.readFileSync(path.join(__dirname, '../src/app/live-world-view.js'), 'utf8');
  assert.doesNotMatch(code + view, /maxspeed|limitation en vigueur|R413|localStorage|sessionStorage|indexedDB/i);
  assert.match(view, /js\.integrity = 'sha384-/); assert.doesNotMatch(view, /https?:\/\//);
});
console.log(n+'/'+n+' scénarios LIVE ROUTE validés');
