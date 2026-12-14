// Recherche d'adresse explicite : France via IGN/BAN, monde via OpenStreetMap, ville via Open-Meteo en dernier recours.
'use strict';
const GeoSearch = (() => {
  const finite = Number.isFinite;
  const clean = (v, n = 220) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, n) : '';
  // Adresse française : code postal, « France », ou voie à la française (rue, avenue, chemin…) sans pays étranger nommé.
  // Une adresse sans code postal (« 1 Rue de l'Église, Saint-Étienne ») part ainsi d'abord vers la BAN, la référence
  // officielle ; si la BAN ne trouve rien, OpenStreetMap prend le relais comme avant.
  const FR_STREET = /(?:^|[\s,'’-])(?:rue|avenue|av\.|boulevard|bd|chemin|allée|allee|impasse|place|quai|cours|route|faubourg|lieu-dit|hameau|résidence|residence|square|sentier|voie|ruelle|passage|esplanade)(?=[\s,'’-]|$)/i;
  const FOREIGN = /\b(?:belgique|belgium|bruxelles|brussels|suisse|switzerland|schweiz|genève|geneve|lausanne|luxembourg|monaco|canada|québec|quebec|montréal|montreal|maroc|morocco|tunisie|algérie|algerie|sénégal|senegal|uk|england|london|usa|deutschland|germany|españa|spain|italia|italy)\b/i;
  const frenchHint = q => /\b(?:0[1-9]|[1-8]\d|9[0-5]|97[1-6])\d{3}\b/.test(q) || /\bfrance\b/i.test(q) || (FR_STREET.test(q) && !FOREIGN.test(q));

  const validPoint = p => !!p && finite(p.lat) && finite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  // Distance orthodromique et cap initial, uniquement pour situer les résultats (jamais pour le verdict ou la route).
  function proximity(from, to) {
    if (!validPoint(from) || !validPoint(to)) return null;
    const rad = Math.PI / 180, a = from.lat * rad, b = to.lat * rad, d = (to.lon - from.lon) * rad;
    const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(d / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
    const y = Math.sin(d) * Math.cos(b), x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d);
    const bearing = (Math.atan2(y, x) / rad + 360) % 360;
    const directions = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
    return { km, direction: km < .01 ? 'sur place' : Math.hypot(x, y) < 1e-10 ? 'direction indéterminée' : directions[Math.round(bearing / 45) % 8] };
  }
  function rank(hits, from) {
    if (!validPoint(from)) return hits.slice();
    return hits.map((hit, index) => ({ hit, index, p: proximity(from, hit) }))
      .sort((a, b) => (a.p ? a.p.km : Infinity) - (b.p ? b.p.km : Infinity) || a.index - b.index).map(x => x.hit);
  }
  function ban(json) {
    return (json && Array.isArray(json.features) ? json.features : []).map(f => {
      const p = f && f.properties || {}, c = f && f.geometry && f.geometry.coordinates || [];
      const lon = c[0], lat = c[1]; if (!validPoint({ lat, lon })) return null;
      const label = clean(p.label || [p.housenumber, p.street || p.name, p.postcode, p.city].filter(Boolean).join(' '));
      // contexte BAN « 74, Haute-Savoie, Auvergne-Rhône-Alpes » : code et nom du département séparés, jamais la chaîne entière
      const ctx = clean(p.context || '', 160).split(',').map(x => x.trim()), deptCode = /^(\d{2}|2[AB]|97\d)$/i.test(ctx[0] || '') ? ctx[0].toUpperCase() : '';
      return label ? { name: label, address: label, sub: clean(p.context || [p.postcode, p.city].filter(Boolean).join(' · ')), dept: deptCode ? clean(ctx[1] || '', 100) : '', deptCode, region: deptCode ? clean(ctx.slice(2).join(', '), 100) : '',
        city: clean(p.city || '', 120), cityCode: clean(String(p.citycode || ''), 5), postcode: clean(String(p.postcode || ''), 5), lat, lon, provider: 'IGN/BAN', precision: clean(p.type || '', 80) } : null;
    }).filter(Boolean).slice(0, 6);
  }
  function osm(json) {
    return (Array.isArray(json) ? json : []).map(r => {
      const lat = +r.lat, lon = +r.lon; if (r.lat == null || r.lon == null || r.lat === '' || r.lon === '' || !validPoint({ lat, lon })) return null;
      const parts = clean(r.display_name, 500).split(',').map(x => x.trim()).filter(Boolean);
      const name = clean(r.name || parts.slice(0, Math.min(2, parts.length)).join(', '));
      // département : comté OSM ou code ISO « FR-74 » ; jamais la région (state), qui ferait échouer l'alerte montagne
      const a = r.address || {}, fr = !a.country_code || String(a.country_code).toLowerCase() === 'fr', iso = clean(a['ISO3166-2-lvl6'] || '', 12);
      const dept = fr ? clean(a.county || a.state_district || '', 100) : '', deptCode = fr && /^FR-(\d{2}|2[AB]|97\d)/i.test(iso) ? iso.slice(3, iso.startsWith('FR-97') ? 6 : 5).toUpperCase() : '';
      const sub = clean(parts.filter(x => !name.includes(x)).slice(0, 4).join(', '));
      return name ? { name, address: clean(r.display_name, 320), sub, dept, deptCode, region: fr ? clean(a.state || '', 100) : '', city: fr ? clean(a.city || a.town || a.village || a.municipality || '', 120) : '', cityCode: '',
        postcode: fr ? clean(String(a.postcode || ''), 5) : '', lat, lon, provider: 'OpenStreetMap', precision: clean(r.addresstype || r.type || '', 80) } : null;
    }).filter(Boolean).slice(0, 6);
  }
  function openMeteo(json) {
    return (json && Array.isArray(json.results) ? json.results : []).map(r => {
      const lat = r.latitude, lon = r.longitude; if (!validPoint({ lat, lon })) return null;
      return { name: clean(r.name), address: clean([r.name, r.admin2, r.admin1, r.country].filter(Boolean).join(', '), 320), sub: clean([r.admin2, r.admin1, r.country].filter(Boolean).join(', ')), dept: r.country_code === 'FR' ? clean(r.admin2 || '', 100) : '', deptCode: '', region: r.country_code === 'FR' ? clean(r.admin1 || '', 100) : '',
        city: r.country_code === 'FR' ? clean(r.name) : '', cityCode: '', postcode: r.country_code === 'FR' && Array.isArray(r.postcodes) ? clean(String(r.postcodes[0] || ''), 5) : '', lat, lon, provider: 'Open-Meteo', precision: 'locality' };
    }).filter(x => x && x.name).slice(0, 6);
  }
  // Nominatim public : rythme local partagé par les champs départ et destination, 1 requête / 1,1 s.
  // Cache éphémère : ni recherche personnelle ni coordonnées ne sont enregistrées sur disque.
  const OSM_GAP_MS = 1100, OSM_CACHE_MS = 10 * 60 * 1000, OSM_CACHE_MAX = 32;
  const osmCache = new Map(), osmInFlight = new Map();
  let osmNextAt = 0, osmTail = Promise.resolve();
  function nominatim(fetchJson, url) {
    const cached = osmCache.get(url);
    if (cached) {
      if (Date.now() - cached.at < OSM_CACHE_MS) {
        osmCache.delete(url); osmCache.set(url, cached);
        return Promise.resolve(cached.body);
      }
      osmCache.delete(url);
    }
    if (osmInFlight.has(url)) return osmInFlight.get(url);
    const job = osmTail.catch(() => null).then(async () => {
      const delay = Math.max(0, osmNextAt - Date.now());
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      osmNextAt = Date.now() + OSM_GAP_MS;
      const body = await call(fetchJson, url);
      if (body != null) {
        osmCache.set(url, { at: Date.now(), body });
        if (osmCache.size > OSM_CACHE_MAX) osmCache.delete(osmCache.keys().next().value);
      }
      return body;
    });
    osmInFlight.set(url, job);
    osmTail = job.then(() => null, () => null);
    job.then(() => osmInFlight.delete(url), () => osmInFlight.delete(url));
    return job;
  }
  async function call(fetchJson, url) { try { return await fetchJson(url, 8000); } catch (e) { return null; } }
  async function search(q, fetchJson, from = null) {
    q = clean(q, 260); if (q.length < 2) return [];
    const enc = encodeURIComponent(q);
    // Swagger IGN : lat/lon favorisent les candidats proches, sans imposer un tri strict.
    // Même arrondi protecteur que les origines privées du calcul de trajet, jamais le GPS brut.
    // https://data.geopf.fr/geocodage/openapi
    const bias = validPoint(from) ? '&lat=' + from.lat.toFixed(2) + '&lon=' + from.lon.toFixed(2) : '';
    const banUrl = 'https://data.geopf.fr/geocodage/search?q=' + enc + '&limit=6&autocomplete=0' + bias;
    const osmUrl = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&accept-language=fr&q=' + enc;
    const omUrl = 'https://geocoding-api.open-meteo.com/v1/search?name=' + enc + '&count=6&language=fr&format=json';
    const order = frenchHint(q) ? [['ban', banUrl], ['osm', osmUrl], ['om', omUrl]] : [['osm', osmUrl], ['ban', banUrl], ['om', omUrl]];
    for (const [kind, url] of order) {
      const raw = kind === 'osm' ? await nominatim(fetchJson, url) : await call(fetchJson, url);
      const out = kind === 'ban' ? ban(raw) : kind === 'osm' ? osm(raw) : openMeteo(raw);
      if (out.length) return rank(out, from);
    }
    return [];
  }
  return { search, ban, osm, openMeteo, frenchHint, proximity, rank };
})();
