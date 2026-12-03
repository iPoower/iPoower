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
console.log(n+'/'+n+' scénarios LIVE ROUTE validés');
