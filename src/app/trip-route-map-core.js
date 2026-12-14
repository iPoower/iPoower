// Projection de lecture seule du trajet déjà analysé. Aucun calcul d'itinéraire ou seuil météo ici.
const TripRouteMapCore = (() => {
  const valid = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  function rounded(p, digits = 3) {
    if (!valid(p)) return null;
    return { lat: +p.lat.toFixed(digits), lon: +p.lon.toFixed(digits) };
  }
  function same(a, b, digits = 4) {
    return valid(a) && valid(b) && a.lat.toFixed(digits) === b.lat.toFixed(digits) && a.lon.toFixed(digits) === b.lon.toFixed(digits);
  }
  function weatherPoints(trip, rows) {
    // EXACTEMENT le même filtrage et le même ordre que F1Pure.routeTower (y compris les valeurs absentes).
    const seq = Array.isArray(trip?.seq) ? trip.seq.filter(q => q && q.hs && q.hs[q.i]) : [];
    return (rows || []).map((row, index) => {
      const q = seq[index], point = valid(q) ? { lat: q.lat, lon: q.lon } : null;
      return { index, label: 'S' + (index + 1), point, f: q?.f, k: q?.k, level: row.level == null ? 'x' : String(row.level),
        verdict: row.label || 'Données insuffisantes', name: typeof row.name === 'string' ? row.name : null };
    });
  }
  function model(trip, rows) {
    const leg = trip && (trip.l || trip.planL);
    if (!leg || !leg.routed || trip.originPending || trip.destinationPending || leg.originPending || !valid(leg.from) || !valid(leg.to)
      || !Number.isFinite(leg.km) || !Number.isFinite(leg.min) || !Array.isArray(leg.g) || leg.g.length < 2
      || !leg.g.every(p => Array.isArray(p) && valid({ lat:p[0], lon:p[1] }))) return null;
    return { key: trip.key, geometry: leg.g.map(p=>[p[0],p[1]]), km: leg.km, min: leg.min,
      from: { lat: leg.from.lat, lon: leg.from.lon }, to: { lat: leg.to.lat, lon: leg.to.lon }, weather: weatherPoints(trip, rows) };
  }
  // Seule la commune RENVOYÉE par le géocodeur est retenue, jamais le numéro ou l'adresse.
  function municipality(body) {
    const p = body && Array.isArray(body.features) && body.features[0]?.properties;
    if (!p) return null;
    const name = typeof p.city === 'string' && p.city.trim() ? p.city : p.type === 'municipality' && typeof p.name === 'string' ? p.name : '';
    return name.trim().replace(/\s+/g,' ').slice(0,120) || null;
  }
  function createMunicipalityCache(fetchJson, { now = Date.now, max = 128, ttl = 30*60e3, retry = 60e3 } = {}) {
    const values = new Map(), pending = new Map(), key = p => valid(p) ? p.lat + ',' + p.lon : null;
    const fresh = k => {
      const e = values.get(k);
      if (!e) return null;
      if (now() - e.at >= (e.name ? ttl : retry)) { values.delete(k); return null; }
      return e;
    };
    const read = p => fresh(key(p))?.name || null;
    const needs = p => { const k = key(p); return !!k && !fresh(k) && !pending.has(k); };
    function lookup(p) {
      const k = key(p);
      if (!k) return Promise.resolve(null);
      const hit = fresh(k); if (hit) return Promise.resolve(hit.name);
      if (pending.has(k)) return pending.get(k);
      const url = 'https://data.geopf.fr/geocodage/reverse?index=address&limit=1&lat=' + encodeURIComponent(p.lat) + '&lon=' + encodeURIComponent(p.lon);
      const job = Promise.resolve().then(() => fetchJson(url, 6000)).then(municipality, () => null).then(name => {
        values.set(k,{ name, at:now() }); pending.delete(k);
        while(values.size > max) values.delete(values.keys().next().value);
        return name;
      });
      pending.set(k,job); return job;
    }
    return Object.freeze({read, needs, lookup});
  }
  function pointName(p, municipalityName) {
    if (municipalityName) return municipalityName;
    return p?.name && !/^point(?:\s|$)/i.test(p.name) ? p.name : 'Point ' + ((p?.index ?? 0) + 1);
  }
  function municipalities(points, lookup) {
    const names = [...new Set(points.map(lookup).filter(Boolean))];
    // Au plus trois noms représentatifs et dans l'ordre de passage, sans faire croire à une liste exhaustive.
    return names.length <= 3 ? names : [names[0], names[Math.floor((names.length - 1)/2)], names[names.length-1]];
  }
  return Object.freeze({rounded,same,weatherPoints,model,municipality,createMunicipalityCache,pointName,municipalities});
})();
