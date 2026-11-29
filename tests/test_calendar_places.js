// Lieux de l'agenda (29/11/2026, constat réel du propriétaire) : « À la maison » géocodé en lieu-dit « La Maison » d'une
// commune à 730 km. Vrai code du relais, géocodeurs SIMULÉS (aucun réseau), données FICTIVES.
// 1. placeAlias : maison / domicile / chez moi → domicile ; travail / bureau → travail ; un vrai lieu (« Maison de la Culture »)
//    n'est jamais pris pour le domicile.
// 2. geocodeLoc : un lieu-dit n'est retenu que si sa commune ou son code postal figure dans l'adresse ; adresses, rues et
//    communes inchangées. Contre-tests : chaque régression volontaire doit être rejetée.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src0 = fs.readFileSync(path.join(__dirname, '../src/relay.js'), 'utf8');
const slice = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i >= 0 && j > i, 'section introuvable : ' + a); return src.slice(i, j); };
// Géoplateforme simulée : « la maison » → lieu-dit lointain ; « le moulin » → lieu-dit ; rue et commune ordinaires.
const GEO = {
  'a la maison': { type: 'locality', label: 'La Maison 33000 Commune-Fictive', city: 'Commune-Fictive', postcode: '33000', score: 0.71, lon: -0.5, lat: 45.0 },
  'le moulin': { type: 'locality', label: 'Le Moulin 80000 Ville-Fictive', city: 'Ville-Fictive', postcode: '80000', score: 0.8, lon: 2.3, lat: 49.9 },
  'le moulin, 80000 ville-fictive': { type: 'locality', label: 'Le Moulin 80000 Ville-Fictive', city: 'Ville-Fictive', postcode: '80000', score: 0.9, lon: 2.3, lat: 49.9 },
  'le moulin, ville-fictive': { type: 'locality', label: 'Le Moulin 80000 Ville-Fictive', city: 'Ville-Fictive', postcode: '80000', score: 0.9, lon: 2.3, lat: 49.9 },
  '10 rue fictive, 80000 ville-fictive': { type: 'housenumber', label: '10 Rue Fictive 80000 Ville-Fictive', city: 'Ville-Fictive', postcode: '80000', score: 0.95, lon: 2.31, lat: 49.89 },
  'ville-fictive': { type: 'municipality', label: 'Ville-Fictive', city: 'Ville-Fictive', postcode: '80000', score: 0.9, lon: 2.3, lat: 49.9 },
};
function load(src = src0) {
  const calls = [], ctx = { console, encodeURIComponent, decodeURIComponent, calls };
  ctx.getJSON = async u => { calls.push(u); const q = decodeURIComponent((u.split('q=')[1] || u.split('name=')[1] || '')).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (u.includes('geopf')) { const g = GEO[q]; return g ? { features: [{ geometry: { coordinates: [g.lon, g.lat] }, properties: g }] } : { features: [] }; }
    return { results: [] }; };   // repli open-meteo : rien
  vm.createContext(ctx);
  vm.runInContext(slice(src, 'function placeAlias(', 'function sealWith(') + ';this.alias=placeAlias;this.geo=geocodeLoc;', ctx);
  return ctx;
}
async function run(ctx) {
  let n = 0; const ok = (label, cond, d) => { assert(cond, label + ' · ' + String(JSON.stringify(d)).slice(0, 500)); n++; };
  const home = ['À la maison', 'a la maison', 'Maison', 'Domicile', 'Chez moi', 'chez nous', 'À LA MAISON !', 'Home'];
  const work = ['Travail', 'Au travail', 'Bureau', 'au boulot'];
  const real = ['Maison de la Culture d’Amiens, 2 place Léon Gontier, 80000 Amiens', 'La Maison du Vélo', 'Maison test', 'Travail test', 'Rue de la Maison', 'Domicile Lieu A'];
  ok('domicile reconnu : ' + home.join(' · '), home.every(x => ctx.alias(x) === 'home'), home.map(x => [x, ctx.alias(x)]));
  ok('travail reconnu : ' + work.join(' · '), work.every(x => ctx.alias(x) === 'work'), work.map(x => [x, ctx.alias(x)]));
  ok('un vrai lieu n’est jamais un alias (Maison de la Culture, Maison du Vélo, Rue de la Maison…)', real.every(x => ctx.alias(x) === null), real.map(x => [x, ctx.alias(x)]));
  const far = await ctx.geo('À la maison');
  ok('« À la maison » : le lieu-dit lointain « La Maison » est refusé (aucune coordonnée inventée)', far === null, far);
  const bare = await ctx.geo('Le Moulin');
  ok('lieu-dit sans commune ni code postal : refusé', bare === null, bare);
  const withCp = await ctx.geo('Le Moulin, 80000 Ville-Fictive'), withCity = await ctx.geo('Le Moulin, Ville-Fictive');
  ok('lieu-dit avec code postal ou commune : retenu', withCp && withCp.lat === 49.9 && withCity && withCity.lon === 2.3, { withCp, withCity });
  const addr = await ctx.geo('10 rue Fictive, 80000 Ville-Fictive'), town = await ctx.geo('Ville-Fictive');
  ok('adresse et commune inchangées', addr && addr.label.startsWith('10 Rue Fictive') && town && town.label === 'Ville-Fictive', { addr, town });
  // intégration : le relais n'appelle aucun géocodeur pour un alias (vérifié sur la ligne de calendarSync)
  ok('calendarSync : un alias prend le lieu enregistré, sans géocodage', /alias \? \(aliasPt && Number\.isFinite\(aliasPt\.lat\)/.test(src0) && /: geo\[loc\] !== undefined \? geo\[loc\] : \(geo\[loc\] = await geocodeLoc\(loc\)\)/.test(src0));
  return n;
}
(async () => {
  const n = await run(load());
  const muts = [
    ['garde-fou des lieux-dits retiré', "if (P && P.type === 'locality' && !(P.postcode && c.includes(P.postcode)) && !(P.city && fold(c).includes(fold(P.city)))) continue;", ''],
    ['alias du domicile retiré', "if (/^(a |a la |chez |chez la )?(la )?(maison|domicile|moi|nous|home)$/.test(t)) return 'home';", ''],
    ['alias trop large (« maison » n’importe où)', "/^(a |a la |chez |chez la )?(la )?(maison|domicile|moi|nous|home)$/.test(t)", "/maison|domicile|moi|nous|home/.test(t)"],
  ];
  for (const [label, a, b] of muts) {
    assert(src0.includes(a), 'mutation introuvable : ' + label);
    let caught = false; try { await run(load(src0.replace(a, b))); } catch (e) { caught = true; }
    assert(caught, 'contre-test non détecté : ' + label);
  }
  console.log(`✅ ${n} contrôles · ${muts.length} contre-tests rejetés`);
})().catch(e => { console.error('❌ ' + (e && e.message || e)); process.exit(1); });
