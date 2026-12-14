// Jeux de données exclusivement fictifs. Aucun accès au réseau (voir browser.js et context-session.js).
'use strict';
const assert = require('node:assert/strict');
const viewport = { iphone: { width: 390, height: 844 }, pc: { width: 1440, height: 900 } };
const query = "Rue de l'Église";
// Points de démonstration synthétiques (pas de géocodage d'adresses réelles).
const origin = { id: 'home', name: 'Lieu A', lat: 50.11, lon: 1.79 };
const hits = [
  ['F', '25, Doubs, Bourgogne-Franche-Comté', 47.20, 6.10],
  ['D', '14, Calvados, Normandie', 49.10, -0.40],
  ['B', '80, Somme, Hauts-de-France', 49.85, 2.10],
  ['E', '10, Aube, Grand Est', 48.30, 4.00],
  ['A', '62, Pas-de-Calais, Hauts-de-France', 50.20, 1.93],
  ['C', '60, Oise, Hauts-de-France', 49.45, 2.30]
].map(([n, context, lat, lon]) => ({
  type: 'Feature', properties: { label: query + ' — Commune fictive ' + n, city: 'Commune fictive ' + n, context, type: 'street' },
  geometry: { type: 'Point', coordinates: [lon, lat] }
}));
const style = {
  version: 8, sources: { plan_ign: { type: 'vector', tiles: ['https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 18 } },
  layers: [
    { id: 'vegetation', type: 'fill', source: 'plan_ign', 'source-layer': 'ocs_vegetation_surf', paint: { 'fill-color': '#d8ebc8' } },
    { id: 'route', type: 'line', source: 'plan_ign', 'source-layer': 'routier_route', paint: { 'line-color': '#ffffff', 'line-width': 6 } }
  ]
};
function weather(o) {
  const h = o.hourly || {}, rank = Number.isFinite(o.latitude) ? Math.max(0, Math.min(3, Math.round((50.11 - o.latitude) / .08))) : 0;
  const rain = [0, .5, 2.5, 3][rank];
  for (const k of ['precipitation', 'rain']) if (Array.isArray(h[k])) h[k] = h[k].map(() => rain);
  if (Array.isArray(h.visibility)) h.visibility = h.visibility.map(() => rank === 3 ? 180 : 12000);
  if (Array.isArray(h.temperature_2m)) h.temperature_2m = h.temperature_2m.map(() => 9);
  if (Array.isArray(h.snowfall)) h.snowfall = h.snowfall.map(() => 0);
  if (Array.isArray(h.weather_code)) h.weather_code = h.weather_code.map(() => rain ? 61 : 0);
  return o;
}
async function setupTripMapFixture(s) {
  const p = s.p, calls = { search: [], reverse: [], style: 0, tiles: 0, osrm: 0 };
  const state = { reverseFail: false, styleFail: false };
  const json = (r, o) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
  await p.route('https://data.geopf.fr/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname.includes('/geocodage/search')) {
      calls.search.push({ lat: u.searchParams.get('lat'), lon: u.searchParams.get('lon') });
      return json(r, { features: hits });
    }
    if (u.pathname.includes('/geocodage/reverse')) {
      calls.reverse.push({ lat: u.searchParams.get('lat'), lon: u.searchParams.get('lon') });
      if (state.reverseFail) return json(r, { features: [] });
      const lat = Number(u.searchParams.get('lat')), city = lat > 50.05 ? 'Commune fictive Alpha' : lat > 49.96 ? 'Commune fictive Beta' : 'Commune fictive Gamma';
      return json(r, { features: [{ properties: { city, type: 'street', label: 'Adresse fictive à ne pas afficher' } }] });
    }
    if (u.pathname.endsWith('/PLAN.IGN/standard.json')) {
      calls.style++;
      return state.styleFail ? json(r, {}) : json(r, style);
    }
    if (u.pathname.includes('/PLAN.IGN/')) { calls.tiles++; return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' }); }
    return json(r, {});
  });
  await p.route('https://router.project-osrm.org/**', r => {
    calls.osrm++;
    const m = /driving\/([^;]+);([^?]+)/.exec(new URL(r.request().url()).pathname);
    const [a,b] = m ? m.slice(1).map(x=>x.split(',').map(Number)) : [[origin.lon,origin.lat],[2.10,49.85]];
    const coordinates = Array.from({ length: 41 }, (_, i) => {
      const f = i / 40;
      return [a[0] + (b[0] - a[0]) * f + .025 * Math.sin(f * Math.PI * 2), a[1] + (b[1] - a[1]) * f];
    });
    return json(r, { routes: [{ distance: 42000, duration: 2400, geometry: { coordinates }, legs: [{ annotation: { duration: Array(40).fill(60) } }] }] });
  });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(o => {
    S.locs = [o, { id: 'work', name: 'Lieu C', lat: 49.45, lon: 1.55 }];
    S.customs = []; S.work.from = 'home'; S.work.to = 'work'; S.work.days = []; S.gpsAuto = 0;
    CAL = { events: [] }; USER_STORE.state.dayContext = { activeCarId: S.cars[0].id };
    saveSettings(); USER_STORE.flush(); TRIP_FORM.bound = null;
    UI.view = 'trajet'; rebuild(); renderAll();
    TRIP_FORM.originMode = 'home'; renderTripView();
  }, origin);
  await s.settle(3);
  return { calls, state };
}
async function searchResult(s, q = query) {
  const p = s.p;
  await p.fill('#tripDestQ', q);
  await p.locator('#secTrip [data-act=trip-dest-search]').click();
  for (let i=0; i<24 && await p.locator('#secTrip [data-act=trip-dest-pick]').count()!==hits.length; i++) await s.settle(1);
  assert.equal(await p.locator('#secTrip [data-act=trip-dest-pick]').count(), hits.length, 'six homonymes');
}
async function programFixture(s, n = 'B') {
  const p = s.p;
  await p.locator('#secTrip [data-act=trip-dest-pick]').filter({ hasText: 'Commune fictive ' + n }).click();
  await p.locator('#secTrip input[name=tripWhen][value=later]').check();
  await p.fill('#tripTime','16:00');
  const car = await p.evaluate(()=>S.cars[0].id);
  await p.selectOption('#tripCar', car);
  await p.locator('#secTrip [data-act=trip-plan]').click();
}
async function waitForRoute(s) {
  for (let i=0; i<50; i++) {
    if (await s.p.evaluate(()=>{const r=tripRouteState();return !!(r && r.ready && r.l.routed && r.l.g && r.l.g.length>1 && r.t.seq && r.t.seq.length>=5)})) return;
    await s.settle(1);
  }
  throw new Error('Parcours météorologique fictif non disponible');
}
module.exports={viewport,origin,hits,query,weather,setupTripMapFixture,searchResult,programFixture,waitForRoute};
