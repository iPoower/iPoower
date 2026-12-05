/* Bulletin pour l'assistant (05/12/2026) : texte court lu par un assistant tiers (Google Doc dans « Race Control - Bulletin »).
 * Module PUR : aucun stockage, aucun réseau, aucune horloge lue ; l'heure de calcul est fournie (heure de Paris « AAAA-MM-JJTHH:MM »).
 * Liste FERMÉE de champs : véhicule actif, pneus montés, kilométrage, prochain départ (date et heure), niveau, température de
 * chaussée estimée, état de la chaussée, heure de calcul et de validité. Jamais de lieu, d'adresse, d'itinéraire, de coordonnées,
 * d'extrait du journal, de réglage privé, de jeton ni d'identifiant : le garde-fou refuse le texte entier si l'un d'eux apparaît.
 * Aucun calcul de risque ici : le niveau et l'état de chaussée viennent tels quels de l'app (tripRisk, roadWet). */
const BulletinPure = (() => {
  const MOUNT = Object.freeze({ summer: 'été', winter: 'hiver', allseason: '4 saisons', unknown: 'non renseignés' });
  const LEVELS = Object.freeze(['RAS', 'VIGILANCE', 'PRUDENCE', 'DANGER', 'INDÉTERMINÉ', 'NON CALCULÉ']);
  const ROADS = Object.freeze(['sèche', 'humide', 'inconnue']);
  const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const SOON_MS = 12 * 3600e3, AFTER_MS = 2 * 3600e3, MAX = 2000;
  const bad = () => { throw Object.assign(new Error('bulletin-field'), { code: 'bulletin-field' }); };
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const ts = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && Number.isFinite(Date.parse(v.slice(0, 16) + ':00Z')) ? v.slice(0, 16) : null;
  const ms = v => Date.parse(v + ':00Z');
  const txt = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null;
  const day = v => DAYS[new Date(ms(v)).getUTCDay()] + ' ' + v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4);
  const at = v => 'le ' + day(v) + ' à ' + v.slice(11, 16);
  const km = v => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const deg = v => (Math.round(v) === 0 ? 0 : Math.round(v)) + ' °C';
  // Validité : l'heure du départ s'il a lieu moins de 12 h après le calcul, sinon 2 h après le calcul (heure de Paris).
  function validUntil(genAt, dep) {
    const g = ts(genAt); if (!g) return bad();
    const d = ts(dep), gap = d ? ms(d) - ms(g) : NaN;
    return gap > 0 && gap < SOON_MS ? d : new Date(ms(g) + AFTER_MS).toISOString().slice(0, 16);
  }
  // Champs fermés et validés : une valeur hors liste ou mal formée arrête tout (jamais réparée en silence).
  function fields(v) {
    if (!obj(v)) return bad();
    const genAt = ts(v.genAt); if (!genAt) return bad();
    let car = null, odo = null, trip = null;
    if (v.car != null) {
      if (!obj(v.car) || !txt(v.car.name, 60) || !Object.hasOwn(MOUNT, v.car.mount)) return bad();
      car = { name: txt(v.car.name, 60), mount: v.car.mount };
    }
    if (v.odo != null) {
      if (!obj(v.odo) || !Number.isFinite(v.odo.km) || v.odo.km < 0 || v.odo.km > 2e6 || (v.odo.d != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(v.odo.d)))) return bad();
      odo = { km: v.odo.km, d: v.odo.d || null };
    }
    if (v.trip != null) {
      if (!obj(v.trip) || !ts(v.trip.dep) || !LEVELS.includes(v.trip.level) || !ROADS.includes(v.trip.road) || (v.trip.roadTempC != null && !Number.isFinite(v.trip.roadTempC))) return bad();
      trip = { dep: ts(v.trip.dep), level: v.trip.level, road: v.trip.road, roadTempC: v.trip.roadTempC == null ? null : v.trip.roadTempC };
    }
    return { genAt, car, odo, trip };
  }
  // Garde-fou : lieux, adresses, itinéraires, coordonnées, liens, adresses électroniques, jetons et identifiants longs.
  const PATTERNS = Object.freeze([
    ['coordonnées', /-?\d{1,3}[.,]\d{4,}/],
    ['itinéraire', /→|->|⇒|⟶/],
    ['adresse', /(^|[^\p{L}])(rue|avenue|av\.|boulevard|bd|chemin|impasse|allée|place|quai|route|itinéraire|adresse|lieu|domicile|travail|bureau|latitude|longitude|lat|lon|gps|parcours)(?=[^\p{L}]|$)/iu],
    ['code postal', /(^|\D)\d{5}(?!\d)/],
    ['lien', /https?:\/\/|www\.|[a-z0-9-]+\.(com|fr|net|org|io)\b/i],
    ['adresse électronique', /@/],
    ['jeton ou identifiant', /ya29\.|[A-Za-z0-9_-]{20,}/]
  ]);
  const fold = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function check(text, forbidden) {
    const found = [];
    for (const [name, re] of PATTERNS) if (re.test(text)) found.push(name);
    const t = fold(text);
    for (const f of Array.isArray(forbidden) ? forbidden : []) {
      const w = typeof f === 'string' ? fold(f.trim()) : '';
      if (w.length >= 3 && t.includes(w)) { found.push('nom de lieu ou de trajet'); break; }
    }
    return found;
  }
  // Texte du bulletin. forbidden : noms de lieux, adresses et noms de trajets connus de l'app (jamais écrits, seulement cherchés).
  function build(input, forbidden) {
    const f = fields(input), until = validUntil(f.genAt, f.trip && f.trip.dep);
    const L = ['Race Control · bulletin pour mon assistant', 'Calculé ' + at(f.genAt)];
    L.push('Véhicule actif : ' + (f.car ? f.car.name : 'aucun'));
    L.push('Pneus montés : ' + (f.car ? MOUNT[f.car.mount] : 'non renseignés'));
    L.push('Kilométrage : ' + (f.odo ? km(f.odo.km) + ' km' + (f.odo.d ? ' (relevé du ' + f.odo.d.slice(8, 10) + '/' + f.odo.d.slice(5, 7) + '/' + f.odo.d.slice(0, 4) + ')' : '') : 'non renseigné'));
    if (f.trip) {
      L.push('Prochain départ prévu : ' + at(f.trip.dep));
      L.push('Niveau : ' + f.trip.level);
      L.push('Température de chaussée estimée : ' + (f.trip.roadTempC == null ? 'inconnue' : deg(f.trip.roadTempC) + ' (minimum prévu pendant le trajet)'));
      L.push('État de la chaussée : ' + f.trip.road);
    } else L.push('Prochain départ prévu : aucun');
    L.push('Valable jusqu’à ' + until.slice(11, 16) + ' ' + at(until).replace(/ à \d{2}:\d{2}$/, '') + '. Au-delà, ouvre Race Control.');
    const text = L.join('\n') + '\n';
    const found = check(text, forbidden);
    if (found.length) throw Object.assign(new Error('bulletin-privacy'), { code: 'bulletin-privacy', found });
    if (text.length > MAX) return bad();
    return Object.freeze({ text, validUntil: until, genAt: f.genAt });
  }
  return Object.freeze({ MOUNT, LEVELS, ROADS, validUntil, fields, check, build });
})();
