// Onglet Trajet · tour du parcours (19/11/2026), valeurs FICTIVES : une ligne par point météo réel, dans l'ordre, secteur de
// lecture identique à trackConditions, niveau du point par la même lecture, valeurs absentes à null, prévisions anciennes refusées.
'use strict';
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), assert = require('node:assert/strict');
const c = { Number, Array, Object, String, Set, Map, JSON, Date, Math, Error }; vm.createContext(c);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/f1-pure.js'), 'utf8') + ';this.F=F1Pure;', c);
const F = c.F, json = v => JSON.parse(JSON.stringify(v)); let n = 0;
const test = (name, fn) => { fn(); n++; console.log('✅ ' + name); };
const hour = (h, x) => ({ t: '2026-11-20T' + String(h).padStart(2, '0') + ':00', T: 9, Tr: 8, vis: 9000, gust: 30, P: 0, ...x });
const pt = (h, km, x, name) => ({ hs: [hour(h, x)], i: 0, t: '2026-11-20T' + String(h).padStart(2, '0') + ':10', km, name });

test('une ligne par point, dans l’ordre, avec heure de passage, km et valeurs de l’heure lue', () => {
  const r = json(F.routeTower([pt(6, 0, {}, 'Lieu A'), pt(7, 36, { P: 0.6 }, 'Point 2'), pt(8, 71, { P: 2.4, vis: 800 }, 'Lieu B')]));
  assert.deepEqual(r.map(x => x.name), ['Lieu A', 'Point 2', 'Lieu B']);
  assert.deepEqual(r.map(x => x.at), ['06:10', '07:10', '08:10']);
  assert.deepEqual(r.map(x => x.km), [0, 36, 71]);
  assert.deepEqual([r[2].rain, r[2].road, r[2].vis, r[2].gust], [2.4, 8, 800, 30]);
});
test('niveau du point = trackConditions sur ce seul point (mêmes seuils pluie, brouillard)', () => {
  const seq = [pt(6, 0, {}), pt(7, 36, { P: 0.6 }), pt(8, 71, { P: 2.4 }), pt(9, 90, { vis: 150 })];
  const r = json(F.routeTower(seq));
  assert.deepEqual(r.map(x => x.level), seq.map(q => json(F.trackConditions([q])).sectors[0].level));
  assert.deepEqual(r.map(x => x.label), ['RAS', 'VIGILANCE', 'PRUDENCE', 'DANGER']);
});
test('secteur de lecture identique au découpage de trackConditions (3 secteurs au plus)', () => {
  const seq = [0, 1, 2, 3, 4].map(k => pt(6 + k, k * 18, k === 4 ? { P: 2.4 } : {}));
  const r = json(F.routeTower(seq)), sec = json(F.trackConditions(seq)).sectors;
  assert.deepEqual(r.map(x => x.sector), [1, 2, 2, 3, 3]);
  assert.deepEqual(sec.map(s => s.points), [1, 2, 2].map((_, i) => r.filter(x => x.sector === i + 1).length));
  assert.equal(Math.max(...r.filter(x => x.sector === 3).map(x => x.level)), sec[2].level, 'le pire point du secteur fixe le niveau du secteur');
});
test('valeurs absentes : null (jamais inventées) ; sans heure de passage, heure de la prévision lue', () => {
  const r = json(F.routeTower([{ hs: [{ t: '2026-11-20T06:00', T: 9, Tr: 8, P: 0, vis: 9000 }], i: 0 }]));
  assert.equal(r[0].km, null); assert.equal(r[0].name, null); assert.equal(r[0].gust, null); assert.equal(r[0].at, '06 h');
});
test('prévisions de plus de 60 min ou trajet sans point : aucune ligne', () => {
  assert.equal(F.routeTower([pt(6, 0, {})], { ageMin: 61 }).length, 0);
  assert.equal(F.routeTower([]).length, 0); assert.equal(F.routeTower(null).length, 0);
});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/app/trip-route-map-core.js'),'utf8')+';this.M=TripRouteMapCore;',c);
const M=c.M;
test('assemblage : le nouveau panneau ne masque pas le montage historique',()=>{
 const source=require('../tools/app-source').appSource();
 assert.equal((source.match(/function tripParamMapMount\b/g)||[]).length,1);
 assert.equal((source.match(/function tripMapMount\b/g)||[]).length,1);
});
test('carte : projection exacte de la géométrie canonique et filtrage dans le même ordre que les lignes',()=>{
 const seq=[{...pt(6,0,{},null),lat:50.11,lon:1.79,f:0,k:0},{hs:[],i:99}, {...pt(7,40,{P:2.4},null),lat:49.85,lon:2.10,f:1,k:1}];
 const t={key:'fictif',l:{from:{lat:50.11,lon:1.79},to:{lat:49.85,lon:2.10},g:[[50.11,1.79],[50.02,1.97],[49.85,2.10]],routed:true,km:42,min:40},seq};
 const rows=F.routeTower(seq),m=json(M.model(t,rows));
 assert.deepEqual(m.geometry,t.l.g);assert.deepEqual(m.weather.map(x=>x.label),['S1','S2']);assert.deepEqual(m.weather.map(x=>x.level),json(rows).map(x=>String(x.level)));
 assert.equal(M.model({...t,l:{...t.l,routed:false}},rows),null);
 assert.equal(M.model({...t,l:{...t.l,g:[[50.11,1.79],[null,2.10]]}},rows),null);
 assert.equal(M.weatherPoints(t,[]).length,0);
});
test('noms : aucune adresse inventée, repli Point N et métadonnée de commune uniquement',()=>{
 const p={index:2,name:null};
 assert.equal(M.pointName(p,null),'Point 3');assert.equal(M.pointName(p,'Commune fictive'),'Commune fictive');
 assert.equal(M.pointName({...p,name:'Point 7'},null),'Point 3');
 assert.equal(M.municipality({features:[{properties:{label:'Adresse fictive'}}]}),null);
 assert.equal(M.municipality({features:[{properties:{city:' Commune fictive  ',label:'Adresse fictive'}}]}),'Commune fictive');
 assert.equal(M.municipality({features:[]}),null);
 assert.equal(M.municipality({features:[{properties:{type:'municipality',name:'Commune fictive'}}]}),'Commune fictive');
 assert.deepEqual(json(M.rounded({lat:50.1111,lon:1.7922},2)),{lat:50.11,lon:1.79});
});
test('texte : trois communes au maximum, distinctes et dans l’ordre des points réels',()=>{
 const points=['A','A','B','C','D','C'];assert.deepEqual(json(M.municipalities(points,p=>p)),['A','B','D']);
 assert.deepEqual(json(M.municipalities(['A','A',null],p=>p)),['A']);
});
(async()=>{
 let now=0, calls=0, urls=[], fail=false;
 const cache=M.createMunicipalityCache(async u=>{calls++;urls.push(u);if(fail)throw Error('service indisponible');return {features:[{properties:{city:'Commune fictive'}}]};},{now:()=>now,ttl:100,retry:20,max:2});
 const p={lat:50.11,lon:1.79},q={lat:50.02,lon:1.89};
 const v=await Promise.all([cache.lookup(p),cache.lookup(p)]);
 assert.deepEqual(Array.from(v),['Commune fictive','Commune fictive']);
 assert.equal(calls,1);assert.match(urls[0],/geocodage\/reverse\?index=address&limit=1&lat=50.11&lon=1.79/);
 assert.equal(cache.needs(p),false);assert.equal(cache.read(p),'Commune fictive');
 fail=true;assert.equal(await cache.lookup(q),null);assert.equal(await cache.lookup(q),null);assert.equal(calls,2);
 assert.equal(cache.needs(q),false);now=21;assert.equal(cache.needs(q),true);
 fail=false;assert.equal(await cache.lookup(q),'Commune fictive');assert.equal(calls,3);
 now=101;assert.equal(cache.needs(p),true);
 console.log('✅ cache de communes borné en mémoire, dédoublonnage, échec temporaire et renouvellement');n++;
 console.log(`\n${n}/${n} contrôles « tour du parcours »`);
})().catch(e=>{console.error(e);process.exitCode=1});
