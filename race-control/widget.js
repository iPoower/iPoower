// TYRE WEATHER RACE CONTROL · widget Scriptable (taille moyenne conseillée)
// Données : Open-Meteo (modèle de base + Météo-France AROME). Moteur identique à l'application.
// Pour changer un type de pneus : modifie "type" ci-dessous (summer, winter, allseason, unknown).
const SITE = 'https://ipoower.github.io/iPoower/race-control/';
const CFG = null; // configuration ajoutée par l’app au moment de la copie

const Q_CUR = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
const Q_HR = 'temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation_probability,precipitation,rain,showers,snowfall,weather_code,pressure_msl,cloud_cover,visibility,wind_speed_10m,wind_gusts_10m,shortwave_radiation';
const Q_AR = 'temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation,rain,showers,snowfall,weather_code,pressure_msl,cloud_cover,wind_speed_10m,wind_gusts_10m,shortwave_radiation';
const API = 'https://api.open-meteo.com/v1/forecast';
const urlBase = l => `${API}?latitude=${l.lat}&longitude=${l.lon}&current=${Q_CUR}&hourly=${Q_HR}&timezone=auto&past_days=1&forecast_days=5`;
const urlArome = l => `${API}?latitude=${l.lat}&longitude=${l.lon}&current=${Q_CUR}&hourly=${Q_AR}&models=meteofrance_seamless&timezone=auto&past_days=1&forecast_days=3`;

async function getJSON(u) { const r = new Request(u); r.timeoutInterval = 20; return await r.loadJSON(); }
// Le build embarque le moteur du même checkout approuvé. Aucune mise à jour de code réseau.
const E = (() => {
/* ===================== MOTEUR (pur, sans DOM) ===================== */
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const FZ_CODES = new Set([56, 57, 66, 67]);
const FOG_CODES = new Set([45, 48]);
const LV = [
  // Échelle unique de l'app (4 niveaux, en français) : les clés (go/caution/risk/nogo) restent stables pour le style et les données.
  { i: 0, key: 'go', emoji: '🟢', name: 'RAS', label: 'RAS — CONDITIONS ADAPTÉES' },
  { i: 1, key: 'caution', emoji: '🟡', name: 'VIGILANCE', label: 'VIGILANCE — À SURVEILLER' },
  { i: 2, key: 'risk', emoji: '🟠', name: 'PRUDENCE', label: 'PRUDENCE — RISQUE ÉLEVÉ' },
  { i: 3, key: 'nogo', emoji: '🔴', name: 'DANGER', label: 'DANGER — CONDITIONS DÉFAVORABLES AUX PNEUS MONTÉS' }
];
const TREAD_LEGAL_MM = 1.6;   // minimum légal de sculpture (France) : en dessous, DANGER quel que soit le score (même valeur que TL_LEGAL_MM de tyrelab.js, vérifiée par test)
const ICE_LV = ['FAIBLE', 'MODÉRÉ', 'ÉLEVÉ', 'TRÈS ÉLEVÉ'];
const TYPE_LABEL = { summer: 'été', winter: 'hiver', allseason: '4 saisons 3PMSF', unknown: 'non renseignés', none: 'aucun (en attente)' };
const hasTires = car => car && car.tire && car.tire.type !== 'none';
// type inconnu : analyse prudente, sur la base de pneus été
const effType = car => car.tire.type === 'unknown' ? 'summer' : car.tire.type;
const WMO = {
  0: 'Ciel dégagé', 1: 'Plutôt dégagé', 2: 'Partiellement nuageux', 3: 'Couvert',
  45: 'Brouillard', 48: 'Brouillard givrant',
  51: 'Bruine légère', 53: 'Bruine', 55: 'Bruine dense', 56: 'Bruine verglaçante', 57: 'Bruine verglaçante dense',
  61: 'Pluie faible', 63: 'Pluie modérée', 65: 'Pluie forte', 66: 'Pluie verglaçante', 67: 'Pluie verglaçante forte',
  71: 'Neige faible', 73: 'Neige modérée', 75: 'Neige forte', 77: 'Grains de neige',
  80: 'Averses faibles', 81: 'Averses', 82: 'Averses violentes', 85: 'Averses de neige', 86: 'Averses de neige fortes',
  95: 'Orage', 96: 'Orage avec grêle', 99: 'Orage violent avec grêle'
};

const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pad = n => String(n).padStart(2, '0');
// Lieu réel d'un événement : ni titre, ni label, ni anciennes jambes d'un cache
// ne remplacent LOCATION. Le choix explicite #trajet ne crée pas de coordonnées.
function calendarEventPlace(event, places = []) {
  if (!event || event.mode === 'pasdetrajet') return null;
  const coords = place => !!place && Number.isFinite(place.lat) && Number.isFinite(place.lon) && Math.abs(place.lat) <= 90 && Math.abs(place.lon) <= 180;
  if (coords(event)) return event;
  const normalize = value => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const locations = [event.loc, event.location].map(normalize).filter(Boolean);
  return locations.length && Array.isArray(places) ? places.find(place => coords(place) &&
    [place.id, place.name].some(value => { const name = normalize(value); return name && locations.includes(name); })) || null : null;
}
// Un événement explicitement spatial reste pertinent si son lieu attend encore
// une confirmation. On peut ainsi signaler #trajet inconnu sans inventer sa route.
function calendarEventRelevant(event, places = []) {
  return !!calendarEventPlace(event, places) || !!event && ['trajet', 'direct', 'maison', 'conflit'].includes(event.mode);
}
function pw(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let k = 1; k < pts.length; k++) {
    if (x <= pts[k][0]) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
}

/* ---------- temps (chaînes locales naïves "YYYY-MM-DDTHH:MM") ---------- */
const tsToDate = ts => new Date((ts.length === 16 ? ts + ':00' : ts) + 'Z');
const dateToTs = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const addMin = (ts, m) => dateToTs(new Date(tsToDate(ts).getTime() + m * 60000));
const dayDiff = (a, b) => Math.round((Date.parse(b.slice(0, 10) + 'T00:00:00Z') - Date.parse(a.slice(0, 10) + 'T00:00:00Z')) / 86400000);
const toMin = s => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? (+m[1]) * 60 + (+m[2]) : 0; };
/* ---------- jours de trajet domicile-travail (1 = lundi … 7 = dimanche) ---------- */
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const isoDow = d => { const g = new Date(d.slice(0, 10) + 'T12:00:00Z').getUTCDay(); return g === 0 ? 7 : g; };
const commuteDays = days => Array.isArray(days) && days.length ? days.map(Number) : ALL_DAYS;
const isCommuteDay = (d, days) => commuteDays(days).includes(isoDow(d));
// Jours fériés nationaux (métropole), calcul pur sans réseau : Pâques par l'algorithme grégorien anonyme (Meeus).
// Les jours propres à l'Alsace-Moselle (Vendredi saint, 26 décembre) ne sont pas inclus. Renvoie le nom, sinon null.
function frHoliday(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); if (!m) return null;
  const y = +m[1], md = m[2] + '-' + m[3];
  const fixed = { '01-01': 'Jour de l’an', '05-01': 'Fête du Travail', '05-08': 'Victoire 1945', '07-14': 'Fête nationale', '08-15': 'Assomption',
    '11-01': 'Toussaint', '11-11': 'Armistice 1918', '12-25': 'Noël' };
  if (fixed[md]) return fixed[md];
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, dd = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - dd - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, mm = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * mm + 114) / 31), day = ((h + l - 7 * mm + 114) % 31) + 1, easter = Date.UTC(y, month - 1, day, 12);
  const off = Math.round((Date.UTC(y, +m[2] - 1, +m[3], 12) - easter) / 864e5);
  return { 1: 'Lundi de Pâques', 39: 'Ascension', 50: 'Lundi de Pentecôte' }[off] || null;
}
// décalage (en jours) du prochain trajet domicile-travail à l'heure `time`, vu depuis `today` à `nowHm` ; null si aucun jour coché
function commuteOff(today, time, nowHm, days) {
  let off = toMin(time) > toMin(nowHm) ? 0 : 1;
  for (let k = 0; k < 8; k++, off++) if (isCommuteDay(addMin(today.slice(0, 10) + 'T00:00', off * 1440), days)) return off;
  return null;
}
// Réutiliser le formateur, jamais l'heure : changement de minute et transitions DST restent évalués sur chaque nouvelle Date.
const NOW_FORMATS = new Map();
function nowIn(tz) {
  try {
    let fmt = NOW_FORMATS.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      NOW_FORMATS.set(tz, fmt);
      if (NOW_FORMATS.size > 16) NOW_FORMATS.delete(NOW_FORMATS.keys().next().value);
    }
    const s = fmt.format(new Date());
    return s.replace(' ', 'T').slice(0, 16);
  } catch (e) { return dateToTs(new Date()); }
}

/* ---------- physique simple ---------- */
function dewMagnus(T, RH) {
  if (T == null || RH == null || RH <= 0) return null;
  const a = 17.62, b = 243.12, g = Math.log(RH / 100) + a * T / (b + T);
  return b * g / (a - g);
}
function wetBulb(T, RH) { // Stull 2011
  if (T == null || RH == null) return null;
  return T * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) + Math.atan(T + RH) - Math.atan(RH - 1.676331) +
    0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) - 4.686035;
}
function recentPrecip(hs, i, n) {
  let s = 0;
  for (let k = 0; k < n; k++) { const x = hs[i - k]; if (x && x.P != null) s += x.P; }
  return s;
}
/* Chaussée mouillée / humide : UNE définition pour le verdict (ici), l'Analyse (tyrelab.js : TL_ROAD) et le poste Météo (wxdesk.js : WXD_ROAD),
   dont les copies sont verrouillées par tests/test_road_policy.js. Pluie en cours ≥ 0,2 mm/h ; humide dès 0,1 mm/h ou 0,3 mm cumulés sur les
   3 dernières heures (heure courante comprise) ; air saturé (HR ≥ 95 % et T − Td < 1 °C) = humide sans précipitation (Analyse et poste Météo
   seulement : le verdict pneus ne compte que les précipitations). Distinct d'estRoad ci-dessous, modèle physique de la température de chaussée. */
const ROAD_POLICY = Object.freeze({ rainMmH: 0.2, dampMmH: 0.1, soakMm: 0.3, soakHours: 3, humidRH: 95, humidSpreadC: 1 });
function roadWet(hs, i) {
  const x = hs[i];
  return !!x && ((x.P || 0) >= ROAD_POLICY.dampMmH || recentPrecip(hs, i, ROAD_POLICY.soakHours) >= ROAD_POLICY.soakMm);
}
function recentSnow(hs, i, n) {
  let s = 0;
  for (let k = 0; k < n; k++) { const x = hs[i - k]; if (x && x.snow != null) s += x.snow; }
  return s;
}

/* ---------- température de chaussée ESTIMÉE ---------- */
let ROAD_BIAS = 0;   // correction apprise à partir des retours terrain
const setRoadBias = b => { ROAD_BIAS = b || 0; };
function estRoad(hs, i) {
  const x = hs[i];
  if (!x || !['T', 'wind', 'cloud', 'RH', 'P'].every(k => Number.isFinite(x[k]))) return null;
  const w = [0.40, 0.25, 0.15, 0.10, 0.06, 0.04];
  let s = 0, ws = 0;
  for (let k = 0; k < w.length; k++) {
    const y = hs[i - k];
    if (y && y.T != null) { s += w[k] * y.T; ws += w[k]; }
  }
  const Tb = s / ws;                       // inertie thermique: moyenne pondérée des heures précédentes
  const wind = x.wind, cloud = x.cloud, rh = x.RH;
  let rad = x.rad;
  if (rad == null) rad = Math.max(0, Math.sin(Math.PI * (x.hh - 6.5) / 11)) * 600 * (1 - 0.75 * cloud / 100);
  const wet = recentPrecip(hs, i, 2) >= 0.2;
  let adj = 0;
  if (rad > 20) {                          // gain solaire, freiné par le vent et la pluie
    adj += 7.5 * Math.min(rad, 900) / 800 / (1 + wind / 25);
    if (wet) adj *= 0.4;
  } else {                                 // refroidissement radiatif nocturne: ciel dégagé + vent faible
    const clear = Math.pow(1 - cloud / 100, 1.2);
    const loss = 3.0 * clear / (1 + wind / 15) * (1 + (1 - rh / 100) * 0.3);
    adj -= Math.min(loss, 3.5);
    if (wet) adj *= 0.5;
  }
  if (wet && rh < 85) adj -= (1 - rh / 100) * 1.2;   // évaporation sur chaussée mouillée
  let Tr = Tb + adj + ROAD_BIAS;
  if ((x.snow || 0) > 0.05) Tr = Math.min(Tr, x.T + 0.2);   // neige: chaussée proche de l'air
  Tr = clamp(Tr, x.T - 4, x.T + 9);
  return Math.round(Tr * 10) / 10;
}

/* ---------- risque de verglas ESTIMÉ ---------- */
const iceLevel = s => s == null ? null : s < 20 ? 0 : s < 45 ? 1 : s < 70 ? 2 : 3;
function iceRisk(hs, i) {
  const x = hs[i];
  if (!x || x.T == null || x.Tr == null) return { score: null, level: null, factors: [] };
  const f = [];
  if (FZ_CODES.has(x.code)) return { score: 100, level: 3, factors: ['Pluie ou bruine verglaçante annoncée par le modèle'] };
  const Ta = x.T, Tr = x.Tr, rh = x.RH != null ? x.RH : 80;
  if (Ta >= 6 && Tr >= 4) return { score: 0, level: 0, factors: [] };
  const ts = pw(Tr, [[-5, 52], [-2, 45], [0, 28], [2, 10], [4, 0]]);
  if (ts <= 0) return { score: 0, level: 0, factors: [] };
  const wet6 = recentPrecip(hs, i, 6);
  const P = x.P || 0;
  let m = 0;
  if (P >= 0.1 && Tr <= 1.5) { m = 35; f.push(`Précipitations (${P.toFixed(1)} mm) sur chaussée estimée à ${Tr.toFixed(1)} °C`); }
  else if (wet6 >= 0.3 && Tr <= 1.5) { m = 30; f.push(`Chaussée mouillée par la pluie récente (${wet6.toFixed(1)} mm sur 6 h)`); }
  else if (x.Td != null && Tr <= x.Td + 0.5 && Tr <= 1.5 && rh >= 75) { m = 18; f.push('Chaussée sous le point de rosée : givre ou condensation gelée possibles'); }
  else if (rh >= 90) { m = 12; f.push(`Humidité élevée (${Math.round(rh)} %)`); }
  else if (rh >= 85) { m = 6; }
  if ((x.snow || 0) > 0.05 && Tr <= 1) { m = Math.max(m, 30); f.push('Chute de neige sur chaussée froide'); }
  const sn12 = recentSnow(hs, i, 12);
  let bonus = 0;
  if (sn12 >= 0.2 && Ta <= 1.5 && (x.snow || 0) <= 0.05) { bonus += 12; f.push('Neige récente : regel possible'); }
  const p1 = hs[i - 1], p3 = hs[i - 3];
  if (p1 && p1.T != null && p1.T > 0.5 && Ta <= 0.5) { bonus += 8; f.push('Passage de la température de l’air sous 0 °C'); }
  if (p3 && p3.T != null && p3.T - Ta >= 3 && Tr <= 2 && (wet6 >= 0.2 || rh >= 90)) { bonus += 6; f.push(`Baisse rapide de température (−${(p3.T - Ta).toFixed(1)} °C en 3 h) sur chaussée humide`); }
  if (x.vis != null && x.vis < 1000 && Ta <= 0.5) { bonus += 10; f.push('Brouillard avec air ≤ 0 °C : dépôt de givre possible'); }
  let score = ts * (0.30 + 0.70 * (m / 35)) + bonus;
  if (P >= 0.2 && !(x.snow > 0.05) && Tr <= -0.5 && Ta <= 1) { score = Math.max(score, 75); f.push('Pluie sur chaussée estimée négative : verglas probable'); }
  if (Tr <= 0 && m === 0) f.push('Gel sans humidité détectée : chaussée probablement sèche');
  if (Tr < 2 && f.length === 0) f.push(`Chaussée estimée à ${Tr.toFixed(1)} °C`);
  score = Math.round(clamp(score, 0, 100));
  return { score, level: iceLevel(score), factors: f };
}

/* ---------- construction du modèle d'un lieu ---------- */
// Bruit numérique observé dans Open-Meteo : -1 W/m² sur une heure future.
// Tolérance bornée, puis projection à zéro dans le modèle ; la réponse brute reste intacte.
const SHORTWAVE_MIN = -1;
function buildHours(p) {
  const H = p.hourly || {}, t = H.time || [];
  const g = (k, i) => (H[k] ? num(H[k][i]) : null);
  const hs = t.map((ts, i) => ({
    t: ts, date: ts.slice(0, 10), hh: +ts.slice(11, 13),
    T: g('temperature_2m', i), RH: g('relative_humidity_2m', i), Td: g('dew_point_2m', i), Tapp: g('apparent_temperature', i),
    pp: g('precipitation_probability', i), P: g('precipitation', i), rain: g('rain', i), snow: g('snowfall', i),
    code: g('weather_code', i), Pb: g('precipitation_base', i), ar: g('precipitation_arome', i) === 1, pres: g('pressure_msl', i), cloud: g('cloud_cover', i), vis: g('visibility', i),
    wind: g('wind_speed_10m', i), gust: g('wind_gusts_10m', i), rad: g('shortwave_radiation', i), uv: g('uv_index', i)
  }));
  hs.forEach(x => {
    if (x.rad != null && x.rad < 0 && x.rad >= SHORTWAVE_MIN) { x.rad = 0; x.radClamped = true; }
    x.Pl = (x.snow || 0) > 0.05 ? 0 : x.P;
  });
  hs.forEach(x => {
    if (x.Td == null && x.T != null && x.RH != null) { const d = dewMagnus(x.T, x.RH); if (d != null) { x.Td = Math.round(d * 10) / 10; x.TdEst = true; } }
  });
  hs.forEach((x, i) => { x.Tr = estRoad(hs, i); });
  hs.forEach((x, i) => { x.ice = iceRisk(hs, i); });
  // Cumul de pluie sur 3 h (complet ou non) attaché à chaque heure : le gel heure par heure reste juste quand l'heure est
  // lue seule (poste Météo, points d'un trajet). Une heure du cumul sans valeur le rend incomplet, jamais nul.
  hs.forEach((x, i) => { x.P3 = precipWindow(hs, i); });
  return hs;
}
function makeModel(payload, mode, loc) {
  const hs = buildHours(payload);
  const tz = payload.timezone || 'Europe/Paris';
  const curT = payload.current && payload.current.time;
  // L'heure de consultation avance avec l'appareil. L'instant du modèle reste
  // une provenance distincte : il ne peut ni rembobiner l'horloge ni prolonger
  // artificiellement une prévision expirée ou combler un trou horaire.
  const nowStr = nowIn(tz), curS = curT ? String(curT).slice(0, 16) : null;
  const nowHour = nowStr.slice(0, 13) + ':00';
  const byTime = new Map(hs.map((x, i) => [x.t, i]));
  const nowI = byTime.has(nowHour) ? byTime.get(nowHour) : -1;
  const D = payload.daily || {}, dt = D.time || [];
  const dg = (k, i) => (D[k] ? num(D[k][i]) : null);
  const days = dt.map((d, i) => ({
    date: d, tmin: dg('temperature_2m_min', i), tmax: dg('temperature_2m_max', i),
    sunrise: D.sunrise ? D.sunrise[i] : null, sunset: D.sunset ? D.sunset[i] : null,
    psum: dg('precipitation_sum', i), ssum: dg('snowfall_sum', i), pmax: dg('precipitation_probability_max', i),
    gust: dg('wind_gusts_10m_max', i), code: dg('weather_code', i), uv: dg('uv_index_max', i)
  }));
  // min/max journaliers recalculés sur les heures fusionnées (cohérence avec AROME et le graphique)
  days.forEach(d => { const ts = hs.filter(x => x.date === d.date && x.T != null).map(x => x.T); if (ts.length === 24) { d.tmin = Math.min(...ts); d.tmax = Math.max(...ts); } });
  const currentAgeMin = curS ? (Date.parse(nowStr + 'Z') - Date.parse(curS + 'Z')) / 60000 : null;
  const useCurrent = nowI >= 0 && mode !== 'cache' && currentAgeMin != null && currentAgeMin >= -5 && currentAgeMin <= 20;
  const c = useCurrent ? payload.current || {} : {};
  const h0 = hs[nowI] || {};
  const cur = {
    time: useCurrent ? curT : h0.t || null, source: useCurrent && num(c.temperature_2m) != null ? 'current' : 'hourly',
    T: num(c.temperature_2m) ?? h0.T ?? null, Tapp: num(c.apparent_temperature) ?? h0.Tapp ?? null,
    RH: num(c.relative_humidity_2m) ?? h0.RH ?? null, P: num(c.precipitation) ?? h0.P ?? null,
    snow: num(c.snowfall) ?? h0.snow ?? null, code: num(c.weather_code) ?? h0.code ?? null,
    cloud: num(c.cloud_cover) ?? h0.cloud ?? null, pres: num(c.pressure_msl) ?? h0.pres ?? null,
    wind: num(c.wind_speed_10m) ?? h0.wind ?? null, gust: num(c.wind_gusts_10m) ?? h0.gust ?? null,
    dir: num(c.wind_direction_10m), isDay: c.is_day,
    Td: h0.Td ?? null, vis: h0.vis ?? null, pp: h0.pp ?? null, Tr: h0.Tr ?? null, ice: h0.ice || null
  };
  const effectiveMode = mode === 'live' && (nowI < 0 || curS && !useCurrent) ? 'cache' : mode;
  return { id: loc && loc.id, loc, hs, nowI, nowStr, tz, byTime, days, cur, mode: effectiveMode, payload };
}
const seqOf = (m, i0, n) => {
  const out = [];
  if (i0 < 0) return out;
  for (let k = 0; k <= n; k++) { const i = i0 + k; if (i >= 0 && i < m.hs.length) out.push({ hs: m.hs, i }); }
  return out;
};

/* ---------- évaluation pneumatique ---------- */
const SUMMER_COLD = [[-3, 70], [0, 60], [1, 48], [3, 36], [5, 24], [7, 12], [10, 4], [12, 0]];
function speedRating(size) { const m = /\d{2,3}([A-Z])\b/.exec(size || ''); return m ? m[1] : null; }
function perfFactor(car) {
  let f = car.sporty ? 1.08 : 1;
  if (effType(car) === 'summer') { const s = speedRating(car.tire.size); if (s === 'Y' || s === 'Z') f *= 1.07; else if (s === 'W') f *= 1.04; }
  return f;
}
function tireAssess(car, hs, i) {
  const x = hs[i];
  if (!x || !['T', 'Tr', 'P', 'RH', 'vis', 'gust'].every(k => Number.isFinite(x[k]))) return null;
  const tire = car.tire, type = effType(car), perf = perfFactor(car);
  const parts = []; let pen = 0;
  // cold : pénalité de la famille « gel » (froid, verglas estimé) ; dans la zone de la règle gel (chaussée < 2 °C), elle est
  // remplacée par le NIVEAU de la règle (option A) : la note pneus reprend ce niveau et ne peut pas le dépasser pour le froid.
  let penCold = 0;
  const add = (label, v, kind, cold) => { if (v >= 0.5) { parts.push({ label, v: Math.round(v), kind, ...(cold ? { cold: true } : {}) }); pen += v; if (cold) penCold += v; } };
  const Ta = x.T, Tr = x.Tr, Tc = Tr != null ? (Ta + Tr) / 2 : Ta;
  const P = x.Pl || 0;
  const wet = roadWet(hs, i);
  const snow = (x.snow || 0) > 0.05 || SNOW_CODES.has(x.code);
  const fz = FZ_CODES.has(x.code);
  const ice = x.ice && x.ice.score != null ? x.ice.score : 0;
  const tread = typeof treadAxles === 'function' ? treadAxles(tire).worst : tire.tread;   // essieu le plus usé (page) ; relais : valeur effective
  const fr = frostHour(hs, i), frostZone = !!fr && (fr.key === 'sous0' || fr.key === 'possible' || fr.key === 'incertitude');
  // — météo seule (indépendant du type de pneu)
  if (x.vis != null) add(`Visibilité ${Math.round(x.vis)} m${x.t ? ' vers ' + String(x.t).slice(11, 16) : ''}`, x.vis < 200 ? 30 : x.vis < 500 ? 20 : x.vis < 1000 ? 10 : 0, 'hazard');
  if (x.gust != null) add(`Rafales ${Math.round(x.gust)} km/h`, x.gust >= 90 ? 20 : x.gust >= 70 ? 12 : x.gust >= 55 ? 6 : 0, 'hazard');
  if (snow) add('Chutes de neige', 10 + ((x.snow || 0) >= 1 ? 6 : 0), 'hazard');
  if (fz) add('Pluie ou bruine verglaçante', 50, 'hazard');
  add(`Indicateur verglas estimé (${ice}/100)`, ice * 0.25, 'hazard', true);
  // — pluie / aquaplaning (dépend de la profondeur)
  let rainPen = P >= 7.6 ? 18 : P >= 4 ? 10 : P >= 2.5 ? 4 : 0;
  if (rainPen && tread != null) rainPen *= tread < 3 ? 1.6 : tread < 4 ? 1.25 : 1;
  add(`Pluie ${P.toFixed(1).replace('.', ',')} mm/h : aquaplaning`, rainPen, 'tyre');
  // — spécifique au pneu
  if (type === 'summer') {
    // Présence de la règle décidée sur la météo seule (même heure, même météo → même règle pour TOUTES les voitures en pneus été) ;
    // le facteur de performance de la voiture ne module que son poids, jamais son apparition.
    const cBase = pw(Tc, SUMMER_COLD) * (wet ? 1.25 : 0.75);
    if (cBase >= 0.5) add(`Pneus été et froid (${Tc.toFixed(1).replace('.', ',')} °C air/chaussée${wet ? ', mouillé' : fr && fr.humid === true ? ', humide' : fr && fr.humid === null ? ', humidité inconnue' : ', sec'})`, Math.max(0.5, cBase * perf), 'tyre', true);
    if (snow) add('Pneus été sur neige', 45, 'tyre');
    if (ice >= 45) add('Pneus été et verglas probable', ice * 0.35, 'tyre', true);
    if (tread != null && tread < 3 && wet) add('Profondeur < 3 mm sur sol mouillé', 12, 'tyre');
  } else if (type === 'winter') {
    if (Ta >= 25) add('Pneus hiver et chaleur : usure, précision réduite', 18, 'tyre');
    else if (Ta >= 20) add('Pneus hiver et douceur : usure, précision réduite', wet ? 6 : 10, 'tyre');
    else if (Ta >= 15 && !wet) add('Pneus hiver et douceur', 4, 'tyre');
    if (tread != null && tread < 4 && (snow || ice >= 20)) add('Gomme hiver < 4 mm : efficacité neige réduite', 10, 'tyre');
    add('Verglas (marge pneu hiver)', ice * 0.05, 'tyre', true);
  } else {
    if (Tc < 7) add('4 saisons : compromis hors de la plage idéale', 3, 'tyre');
    if (Tc <= -5) add('4 saisons en froid sévère', 10, 'tyre');
    else if (Tc <= 0) add('4 saisons sous 0 °C', 6 * perf, 'tyre', true);
    if (snow) add('4 saisons sur neige', 12 + ((x.snow || 0) >= 1 ? 4 : 0), 'tyre');
    if (ice >= 45) add('4 saisons et verglas probable', ice * 0.15, 'tyre', true);
    if (Ta >= 28) add('4 saisons en forte chaleur', 6, 'tyre');
    else if (Ta >= 22 && !wet) add('4 saisons en chaleur', 3, 'tyre');
    if (tread != null && tread < 3 && wet) add('Profondeur < 3 mm sur sol mouillé', 8, 'tyre');
  }
  if (tread != null && tread < TREAD_LEGAL_MM) add('Profondeur sous le minimum légal (1,6 mm)', 40, 'tyre');
  // Estimation : même pénalité par précaution, sans affirmer une non-conformité légale non mesurée.
  if (tread != null && tread < TREAD_LEGAL_MM && tire.treadEst) parts.forEach(p => { if (p.label === 'Profondeur sous le minimum légal (1,6 mm)') p.label = 'Profondeur : estimation sous le minimum réglementaire de 1,6 mm, mesure à confirmer'; });
  const age = dotAge(tire.dot, x.t);
  if (age != null && age >= 6 && Tc < 10) add(`Gomme âgée (${age.toFixed(1).replace('.', ',')} ans) : moins d’adhérence à froid`, age >= 10 ? 10 : 5, 'tyre');
  // Note /100 dans la zone de la règle gel (chaussée ≤ 2 °C) — amendement D du 14/11 : le froid est porté par le NIVEAU de la
  // règle, pas par une pénalité concurrente. frostCap = contribution du gel : pneus été (ou type inconnu) = niveau de la règle ;
  // pneus hiver et 4 saisons 3PMSF = leur propre évaluation du froid, jamais au-dessus de la règle (pneus conçus pour le froid).
  // Pénalité effective : la note part du PLAFOND de la tranche de ce niveau (RAS 100, VIGILANCE 79, PRUDENCE 59, DANGER 39) et
  // les AUTRES facteurs (pluie, aquaplaning, profondeur, visibilité, rafales, neige…) s'y soustraient : ils peuvent l'aggraver
  // jusqu'au niveau supérieur ; la note n'est jamais plafonnée au seul niveau gel. Hors zone : pénalité entière, inchangée.
  const frostCap = !frostZone ? 0 : type === 'summer' ? fr.level : Math.min(scoreToLevel(Math.round(clamp(100 - Math.min(100, pen), 0, 100))), fr.level);
  return { x, pen: Math.min(100, pen), penEff: Math.min(100, frostZone ? 100 - LV_CEIL[frostCap] + Math.max(0, pen - penCold) : pen), frost: fr, frostZone, frostLv: frostZone ? fr.level : 0, frostCap,
    parts, flags: { wet, snow, fz, ice, Tc, illegalTread: tread != null && tread < TREAD_LEGAL_MM } };
}
function flagLevel(car, a, k) {
  let L = 0; const type = effType(car), f = a.flags, x = a.x, near = k <= 6;
  if (f.illegalTread) L = 3;   // état critique du pneu (hors minimum légal) : prime sur le score, quelle que soit la météo ou l'heure
  if (f.fz) L = Math.max(L, near ? 3 : 2);
  const iceRules = !a.frostZone;   // dans la zone de la règle gel, le verglas estimé est un indicateur complémentaire
  if (type === 'summer') {
    if (f.snow) L = Math.max(L, near ? 3 : 2);
    if (iceRules && f.ice >= 70) L = Math.max(L, near ? 3 : 2); else if (iceRules && f.ice >= 45) L = Math.max(L, 2);
  } else if (iceRules && f.ice >= 70) L = Math.max(L, 2);
  if (x.vis != null) { if (x.vis < 200) L = Math.max(L, 2); else if (x.vis < 500) L = Math.max(L, 1); }
  if (x.gust != null && x.gust >= 90) L = Math.max(L, 2);
  return Math.max(L, a.frostCap || 0);   // niveau de la règle gel de la même heure (option A), selon le type de pneu
}
const scoreToLevel = s => s >= 80 ? 0 : s >= 60 ? 1 : s >= 40 ? 2 : 3;
// Note affichée = 100 − pénalité effective (voir tireAssess) ; un niveau relevé par une alerte ponctuelle (profondeur, pluie
// verglaçante, neige, brouillard…) plafonne la note au haut de sa tranche ; la note physique d'origine reste dans scoreRaw.
// Correspondance documentée note /100 → niveau (scoreToLevel) : 80–100 RAS · 60–79 VIGILANCE · 40–59 PRUDENCE · 0–39 DANGER.
const LV_CEIL = [100, 79, 59, 39];
// Garde-fou de profondeur : PLAFONNE le verdict (niveau minimal imposé), ne modifie jamais le score physique.
// Valeur lue : la plus basse des essieux (mesure ou estimation, mêmes seuils ; une estimation est signalée comme telle).
// < 1,6 mm : minimum RÉGLEMENTAIRE (arrêté du 18 juillet 2019 relatif aux pneumatiques, art. 5) → DANGER, quelle que soit la météo.
// 1,6 mm inclus à moins de 2 mm : REPÈRE DE SÉCURITÉ INTERNE (marge de mesure et usure irrégulière), non réglementaire →
// PRUDENCE au minimum, même sur route sèche ; DANGER si la pluie prévue atteint au moins 0,5 mm/h PENDANT la fenêtre évaluée
// (une pluie prévue ailleurs dans les 24 h ne compte pas). Météo indisponible (rain = null) : PRUDENCE, jamais DANGER par défaut.
const TREAD_GUARD_MM = 2, TREAD_GUARD_RAIN_MMH = 0.5;
const rainMmH = x => x && Number.isFinite(x.Pl) ? x.Pl : x && Number.isFinite(x.P) ? x.P : 0;
function treadGuard(car, rain) {
  const mm = car && car.tire ? treadWorst(car.tire).mm : null;
  if (mm == null) return null;
  const est = !!car.tire.treadEst, tag = est ? ' (estimation)' : '';
  // Estimation : DANGER conservé par précaution, sans affirmer une non-conformité légale non mesurée.
  if (mm < TREAD_LEGAL_MM) return { level: 3, mm, legal: !est, est, rain, text: est ? `Profondeur ${f1(mm)} mm : estimation sous le minimum réglementaire de 1,6 mm, mesure à confirmer` : `Profondeur ${f1(mm)} mm, sous le minimum légal de 1,6 mm (arrêté du 18 juillet 2019, art. 5)` };
  if (mm < TREAD_GUARD_MM) return { level: rain === true ? 3 : 2, mm, legal: false, est, rain,
    text: `Profondeur ${f1(mm)} mm${tag}, sous 2 mm${rain === true ? ' et pluie prévue (≥ 0,5 mm/h) pendant la fenêtre évaluée' : rain == null ? ' · météo indisponible' : ''} : repère de sécurité interne (marge de mesure et usure irrégulière), non réglementaire` };
  return null;
}
function windowAssess(car, seq, mode) {
  if (!hasTires(car)) return null;
  const items = []; let pMax = -1, kMax = 0, lvl = 0, eMax = 0;
  seq.forEach((s, k) => {
    const a = tireAssess(car, s.hs, s.i);
    if (!a) { items.push(null); return; }
    a.k = k; a.loc = s.loc; items.push(a);
    if (a.pen > pMax) { pMax = a.pen; kMax = k; }
    eMax = Math.max(eMax, a.penEff);
    lvl = Math.max(lvl, flagLevel(car, a, k));
  });
  const valid = items.filter(Boolean);
  if (!valid.length || valid.length !== seq.length) return null; // une heure manquante ne disparaît pas d'un trajet évalué
  const first = valid[0], pNow = first.pen;
  const P = mode === 'trip' ? pMax : (pNow + pMax) / 2, Peff = mode === 'trip' ? eMax : (first.penEff + eMax) / 2;
  const scoreRaw = Math.round(clamp(100 - P, 0, 100));
  // Note et niveau sur la pénalité effective (règle gel + autres facteurs), puis alertes ponctuelles (flagLevel).
  let score = Math.round(clamp(100 - Peff, 0, 100));
  const sl = scoreToLevel(score);
  const level = Math.max(sl, lvl);
  if (level > sl) score = Math.min(score, LV_CEIL[level]);
  // Garde-fou de profondeur : relève le NIVEAU seulement ; le score ci-dessus reste le score physique.
  const guard = treadGuard(car, valid.some(a => rainMmH(a.x) >= TREAD_GUARD_RAIN_MMH));
  const frostLv = Math.max(...valid.map(a => a.frostLv || 0));
  return { items, first, worst: items[kMax], kMax, pNow, pMax, P, score, level: guard ? Math.max(level, guard.level) : level, scoreRaw, scoreLevel: sl, flagLevel: lvl, frostLv, baseLevel: level, guard, depthUnknown: treadWorst(car.tire).mm == null };
}
function hourVerdict(car, hs, i) {
  if (!hasTires(car)) return null;
  const a = tireAssess(car, hs, i);
  if (!a) return null;
  const sc = Math.round(clamp(100 - a.pen, 0, 100)), se = Math.round(clamp(100 - a.penEff, 0, 100));
  const base = Math.max(scoreToLevel(se), flagLevel(car, a, 0)), guard = treadGuard(car, rainMmH(a.x) >= TREAD_GUARD_RAIN_MMH);
  return { a, score: base > scoreToLevel(se) ? Math.min(se, LV_CEIL[base]) : se, scoreRaw: sc, level: guard ? Math.max(base, guard.level) : base, baseLevel: base, frostLv: a.frostLv, guard, depthUnknown: treadWorst(car.tire).mm == null };
}

/* ---------- résumé d'une séquence d'heures ---------- */
function summarize(seq) {
  const r = { n: 0, Tmin: null, Tmax: null, iTmin: null, TrMin: null, iTrMin: null, frost: null, frostUnknown: 0, iFrostUnknown: null, Pmax: 0, iPmax: null, Psum: 0, visMin: null, iVis: null,
    snowSum: 0, snowCode: false, iSnow: null, iceMax: 0, iceI: null, gustMax: null, iGust: null, windMax: null, fz: false, fog: false, ppMax: null };
  seq.forEach(s => {
    const x = s.hs[s.i]; if (!x) return; r.n++;
    if (x.T != null) { if (r.Tmin == null || x.T < r.Tmin) { r.Tmin = x.T; r.iTmin = s; } if (r.Tmax == null || x.T > r.Tmax) r.Tmax = x.T; }
    if (x.Tr != null && (r.TrMin == null || x.Tr < r.TrMin)) { r.TrMin = x.Tr; r.iTrMin = s; }
    // Gel HEURE PAR HEURE : chaussée et humidité de la MÊME heure ; la fenêtre garde le pire niveau, puis, à niveau égal, l'heure
    // la PLUS PROCHE (décision du 03/11, option A) ; jamais la chaussée d'une heure combinée à l'humidité d'une autre.
    { const h = frostHour(s.hs, s.i); if (!h) { r.frostUnknown++; if (!r.iFrostUnknown) r.iFrostUnknown = s; } else if (!r.frost || h.level > r.frost.level) r.frost = { ...h, s }; }
    if ((x.Pl || 0) > r.Pmax) { r.Pmax = x.Pl; r.iPmax = s; }
    r.Psum += x.Pl || 0;
    if (x.vis != null && (r.visMin == null || x.vis < r.visMin)) { r.visMin = x.vis; r.iVis = s; }
    if ((x.snow || 0) > 0.05) { r.snowSum += x.snow; if (!r.iSnow) r.iSnow = s; }
    if (SNOW_CODES.has(x.code)) { r.snowCode = true; if (!r.iSnow) r.iSnow = s; }
    if (FZ_CODES.has(x.code)) r.fz = true;
    if (FOG_CODES.has(x.code)) r.fog = true;
    const is = x.ice && x.ice.score != null ? x.ice.score : 0;
    if (is > r.iceMax || (r.iceI == null && is >= 0)) { if (is >= r.iceMax) { r.iceMax = is; r.iceI = s; } }
    if (x.gust != null && (r.gustMax == null || x.gust > r.gustMax)) { r.gustMax = x.gust; r.iGust = s; }
    if (x.wind != null && (r.windMax == null || x.wind > r.windMax)) r.windMax = x.wind;
    if (x.pp != null && (r.ppMax == null || x.pp > r.ppMax)) r.ppMax = x.pp;
  });
  r.iceLevel = iceLevel(r.iceMax);
  // neige mouillée possible (estimé) : précipitation avec température du thermomètre mouillé ≤ 1 °C
  r.sleet = false;
  seq.forEach(s => { const x = s.hs[s.i]; if (x && (x.P || 0) >= 0.2 && !(x.snow > 0.05)) { const tw = wetBulb(x.T, x.RH); if (tw != null && tw <= 1 && x.T <= 3) r.sleet = true; } });
  return r;
}
/* Risque de gel : UNE seule règle, lue par toutes les surfaces (Gestion des pneus, carte trajet, bandeaux, synthèse, récit,
   alertes, cartes pneus, Ingénieur de course, A/B, poste Météo). Le seuil s'applique à la CHAUSSÉE ESTIMÉE avec une MARGE DE
   PRUDENCE de ± 2 °C : l'erreur du modèle de chaussée (estRoad) n'a jamais été mesurée contre un capteur routier (seul un
   biais par lieu est appris des retours terrain, setRoadBias) ; ce n'est pas une incertitude validée. Sans chaussée estimée,
   l'air sert de repli, signalé (basis = 'air').
   Calcul HEURE PAR HEURE (frostHour) : chaussée et humidité de la MÊME heure ; une fenêtre garde le maximum (summarize).
   Bornes et niveaux (0 RAS · 1 VIGILANCE · 2 PRUDENCE · 3 DANGER) — option A du 03/11/2026, bornes amendées le 14/11/2026
   (côté prudent : chaque égalité tombe dans la classe la plus grave ; intervalles sans chevauchement) :
     sous0       chaussée ≤ −2,0 °C              → DANGER
     possible    −2,0 °C < chaussée ≤ 1,0 °C     → DANGER si humide ou humidité INCONNUE ; PRUDENCE si sèche
     incertitude 1,0 °C < chaussée ≤ 2,0 °C      → PRUDENCE si humide ; VIGILANCE si sèche ou inconnue
     marge       2,0 °C < chaussée ≤ 4,0 °C      → RAS (marge faible : simple mention, jamais une alerte)
     aucun       chaussée > 4,0 °C               → RAS
     inconnu     ni chaussée ni air exploitables → INDÉTERMINÉ (niveau null, cause nommée) : jamais converti en RAS
   Humidité d'une heure (frostHumid) : VRAIE si un signal est présent, FAUSSE seulement si tous sont MESURÉS et absents,
   INCONNUE sinon — une donnée absente ne devient jamais « sec » :
     précipitations : ROAD_POLICY (≥ 0,1 mm/h à l'heure même, ou ≥ 0,3 mm cumulés sur 3 h) ; une heure du cumul sans valeur
                      rend le cumul incomplet (inconnu), jamais 0 mm ;
     air saturé : HR ≥ 95 % et air − point de rosée < 1 °C (ROAD_POLICY.humidRH, humidSpreadC) ;
     dépôt (rosée, givre) : point de rosée ≥ chaussée estimée.
   Point de rosée : x.Td (API, ou dewMagnus en repli dans buildHours), la même valeur que iceRisk.
   Le verglas, la neige et la pluie verglaçante restent évalués à part (iceLevel, alertes dédiées) et gardent leur priorité. */
const FROST_ROAD_MAX = 1, FROST_ROAD_MARGIN = 2;
const frostNum = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
// Cumul de précipitations sur ROAD_POLICY.soakHours heures (heure courante comprise) : { mm, complete }.
function precipWindow(hs, i) {
  let mm = 0, complete = true;
  for (let k = 0; k < ROAD_POLICY.soakHours; k++) { const y = hs[i - k], P = y ? frostNum(y.P) : null; if (P == null) complete = false; else mm += P; }
  return { mm, complete };
}
function frostHumid(hs, i) {
  const x = hs && hs[i]; if (!x) return null;
  const P = frostNum(x.P), RH = frostNum(x.RH), T = frostNum(x.T), Tr = frostNum(x.Tr);
  const Td = frostNum(x.Td) != null ? x.Td : T != null && RH != null ? dewMagnus(T, RH) : null;
  const win = x.P3 && typeof x.P3 === 'object' ? x.P3 : precipWindow(hs, i);   // cumul attaché par buildHours si présent
  const rainNow = P != null && P >= ROAD_POLICY.dampMmH, soak = win.mm >= ROAD_POLICY.soakMm;
  const sat = RH != null && Td != null && T != null && RH >= ROAD_POLICY.humidRH && T - Td < ROAD_POLICY.humidSpreadC;
  const dep = Td != null && Tr != null && Td >= Tr;
  if (rainNow || soak || sat || dep) return true;
  const precipKnown = P != null && win.complete, satKnown = RH != null && Td != null && T != null, depKnown = Td != null && Tr != null;
  return precipKnown && satKnown && depKnown ? false : null;
}
function frostKey(ref) {
  return ref <= -FROST_ROAD_MARGIN ? 'sous0' : ref <= FROST_ROAD_MAX ? 'possible' : ref <= FROST_ROAD_MARGIN ? 'incertitude' : ref <= 2 * FROST_ROAD_MARGIN ? 'marge' : 'aucun';
}
// Provenance de l'humidité retenue pour une heure (contrat canonique) : le premier signal présent, sinon « mesuré absent »
// (tous les signaux mesurés et absents), sinon « inconnu » (au moins un signal non fourni). Même logique que frostHumid.
function frostHumidSource(hs, i) {
  const x = hs && hs[i]; if (!x) return 'inconnu';
  const P = frostNum(x.P), RH = frostNum(x.RH), T = frostNum(x.T), Tr = frostNum(x.Tr);
  const Td = frostNum(x.Td) != null ? x.Td : T != null && RH != null ? dewMagnus(T, RH) : null;
  const win = x.P3 && typeof x.P3 === 'object' ? x.P3 : precipWindow(hs, i);
  if (P != null && P >= ROAD_POLICY.dampMmH) return 'pluie à cette heure';
  if (win.mm >= ROAD_POLICY.soakMm) return 'pluie cumulée sur 3 h';
  if (RH != null && Td != null && T != null && RH >= ROAD_POLICY.humidRH && T - Td < ROAD_POLICY.humidSpreadC) return 'air saturé';
  if (Td != null && Tr != null && Td >= Tr) return 'dépôt (rosée ou givre)';
  return frostHumid(hs, i) === false ? 'mesuré absent' : 'inconnu';
}
const frostLevel = (key, humid) => key === 'sous0' ? 3 : key === 'possible' ? (humid === false ? 2 : 3) : key === 'incertitude' ? (humid === true ? 2 : 1) : 0;
function frostHour(hs, i) {
  const x = hs && hs[i]; if (!x) return null;
  const road = frostNum(x.Tr) != null, ref = road ? x.Tr : frostNum(x.T); if (ref == null) return null;
  const humid = frostHumid(hs, i), key = frostKey(ref);
  return { key, level: frostLevel(key, humid), humid, humidSrc: frostHumidSource(hs, i), ref, basis: road ? 'road' : 'air' };
}
// Synthèse d'une fenêtre (summarize : sum.frost = pire heure) ou valeur seule ({ TrMin, humid }) : même règle.
function frostRisk(sum) {
  const airMin = frostNum(sum && sum.Tmin), roadMin = frostNum(sum && sum.TrMin);
  const base = { airMin, roadMin, margin: FROST_ROAD_MARGIN };
  const h = sum && sum.frost, sMin = sum && sum.iTrMin || null, unknown = sum && sum.frostUnknown || 0;
  // INDÉTERMINÉ (amendement C du 14/11) : des heures de la fenêtre sans chaussée ni air exploitables ne deviennent jamais RAS.
  // Un niveau ≥ VIGILANCE établi sur les autres heures l'emporte (le pire), l'incomplétude restant signalée (unknownHours).
  const cause = unknown ? `chaussée et air non fournis pour ${unknown} heure${unknown > 1 ? 's' : ''} de la fenêtre${sum.iFrostUnknown ? ' (dès ' + hhmm(sum.iFrostUnknown) + ')' : ''}` : null;
  if (h && (h.level >= 1 || !unknown)) return { ...base, sMin, key: h.key, level: h.level, humid: h.humid, humidSrc: h.humidSrc || null, ref: h.ref, basis: h.basis, s: h.s || null, possible: h.level >= 1 && h.key !== 'marge', unknownHours: unknown, cause };
  if (h) return { ...base, sMin, key: 'inconnu', level: null, indeterminate: true, cause, humid: null, ref: null, basis: null, s: null, possible: null, unknownHours: unknown };
  const ref = roadMin != null ? roadMin : airMin, humid = sum && (sum.humid === true || sum.humid === false) ? sum.humid : null;
  if (ref == null) return { ...base, sMin, key: 'inconnu', level: null, indeterminate: true, cause: cause || 'chaussée et air non fournis', humid, ref: null, basis: null, s: null, possible: null, unknownHours: unknown };
  const key = frostKey(ref), level = frostLevel(key, humid);
  return { ...base, sMin, key, level, humid, ref, basis: roadMin != null ? 'road' : 'air', s: null, possible: level >= 1 };
}
/* Vocabulaire UNIQUE du gel (constat du 14/11 : « gel de surface probable », « risque de verglas », « gel possible » et
   « incertitude gel » pour la même nuit). Le mot dépend de la clé de la règle, jamais du bloc qui l'affiche ; jamais
   « probable » : la chaussée est estimée, sans capteur routier. L'humidité est celle de la MÊME heure (frostHumid). */
const FROST_WORDS = { sous0: 'gel · chaussée sous 0 °C possible', possible: 'gel possible', incertitude: 'gel possible (marge de prudence)', marge: 'pas de gel attendu (marge faible)', aucun: 'aucun risque de gel', inconnu: 'gel indéterminé' };
const frostHumidWord = h => h === true ? 'chaussée humide' : h === false ? 'chaussée sèche' : 'humidité inconnue';
function frostWords(fr) {
  if (!fr) return { word: FROST_WORDS.inconnu, humid: null, label: FROST_WORDS.inconnu, level: null };
  const word = FROST_WORDS[fr.key] || FROST_WORDS.inconnu, alert = fr.level >= 1;
  return { word, humid: alert ? frostHumidWord(fr.humid) : null, label: alert ? word + ' · ' + frostHumidWord(fr.humid) : word, level: fr.level };
}
// Phrase complète du verdict gel d'une fenêtre NOMMÉE (horizon : « nuit », « 12 h », « 24 h », « fenêtre du trajet ») :
// niveau, heure retenue (pire niveau, puis la plus proche) et UN SEUL minimum de chaussée pour cet horizon, avec son heure.
function frostSentence(fr, horizon) {
  if (!fr || fr.key === 'inconnu') return `Gel INDÉTERMINÉ : ${fr && fr.cause || 'chaussée et air non fournis'}.`;
  const fw = frostWords(fr), road = fr.basis === 'road', hz = horizon ? ` (${horizon})` : '';
  const minTxt = road ? `chaussée estimée min ${f1(fr.roadMin)} °C${fr.sMin ? ' vers ' + hhmm(fr.sMin) : ''}${hz}` : `air min ${f1(fr.airMin)} °C${hz}, chaussée non estimée`;
  if (fr.level >= 1) {
    // Heure retenue distincte du minimum : nommée à part (sa chaussée et son humidité), jamais présentée comme un minimum.
    const other = fr.s && road && fr.ref !== fr.roadMin;
    return other ? `${cap1(fw.word)} · ${LV[fr.level].name} vers ${hhmm(fr.s)} (chaussée ${f1(fr.ref)} °C, ${fw.humid}) · ${minTxt}.`
      : `${cap1(fw.word)} · ${LV[fr.level].name} · ${fw.humid} · ${minTxt}.`;
  }
  return `${cap1(fw.word)} · ${minTxt}.`;
}
const hhmm = s => s ? s.hs[s.i].t.slice(11, 16) : '';
/* CONTRAT CANONIQUE du gel (mission du 14/11) : UN résultat métier par lieu × horizon, construit depuis la synthèse de la
   fenêtre (summarize) et la règle (frostRisk). Tout bloc qui présente le gel d'un même lieu, d'une même heure et d'un même
   horizon lit CE résultat (verdict, minimum, humidité et provenance), jamais un calcul propre. Fuseau : Europe/Paris (heures
   locales du modèle). Deux horizons différents peuvent avoir deux minimums différents : l'horizon est toujours nommé. */
function frostTruth(sum, ctx = {}) {
  const fr = frostRisk(sum), at = s => s && s.hs && s.hs[s.i] ? s.hs[s.i].t : null;
  const state = fr.level == null ? 'INDÉTERMINÉ' : LV[fr.level].name;
  return { tz: 'Europe/Paris', place: ctx.place || null, horizon: { label: ctx.horizon || sum && sum.horizon || null, from: ctx.from || null, to: ctx.to || null },
    verdict: { state, level: fr.level, key: fr.key, words: frostWords(fr).label, at: at(fr.s), roadC: fr.ref, basis: fr.basis, humid: fr.humid, humidSrc: fr.humidSrc || null, cause: fr.cause || null },
    roadMin: { value: fr.roadMin, at: at(fr.sMin) }, airMin: { value: fr.airMin, at: at(sum && sum.iTmin) }, unknownHours: fr.unknownHours || 0,
    freshness: ctx.freshness || null, margin: fr.margin, sentence: frostSentence(fr, ctx.horizon || sum && sum.horizon), risk: fr };
}
// Bandeaux d'alerte (fenêtre de 24 h à partir de l'heure courante nowHHMM) : une heure « vers HH:MM » antérieure à l'heure
// courante est forcément demain. Sans ce mot, « Gel possible … vers 03:00 » se lisait comme cette nuit passée (audit du 12/11/2026).
function alertWhen(title, nowHHMM) {
  if (!/^\d{2}:\d{2}$/.test(String(nowHHMM || ''))) return String(title || '');
  return String(title || '').replace(/\bvers (\d{2}:\d{2})(?! demain)/g, (m, t) => t < nowHHMM ? `vers ${t} demain` : m);
}
const f1 = v => v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
const f0 = v => v == null ? '—' : String(Math.round(v));
const rainClass = P => P == null ? null : P < 0.1 ? 'aucune' : P < 2.5 ? 'faible' : P < 7.6 ? 'modérée' : 'forte';

/* ---------- explication en langage naturel ---------- */
function narrate(car, w, sum, intro) {
  const L = LV[w.level], type = effType(car), unk = car.tire.type === 'unknown';
  const head = `${L.emoji} ${L.name} — ${car.short} ${unk ? ': type de pneus non renseigné, analyse prudente comme des pneus été' : 'équipée de pneus ' + TYPE_LABEL[type]}.`;
  // Humidité de chaussée : celle de la règle gel pour la MÊME heure (frostHumid : pluie, air saturé ou dépôt ; inconnue jamais
  // « sèche »), lue par toutes les surfaces (constat du 14/11 : « chaussée sèche » ici, « chaussée humide » dans la synthèse).
  const x0 = w.first.x, hum0 = w.first.frost ? w.first.frost.humid : frostHumid([x0], 0);
  const s = [];
  s.push(`${f1(x0.T)} °C ${intro}, ${frostHumidWord(hum0)}.`);
  const drop = sum.Tmin != null && x0.T - sum.Tmin >= 2;
  if (drop) {
    const it = sum.iTmin, hT = frostHumid(it.hs, it.i);
    s.push(`Baisse vers ${f1(sum.Tmin)} °C prévue à ${hhmm(it)}, ${frostHumidWord(hT)}.`);
  } else if (sum.Tmax != null && sum.Tmax - sum.Tmin >= 2) {
    s.push(`Températures comprises entre ${f0(sum.Tmin)} et ${f0(sum.Tmax)} °C.`);
  }
  if (sum.Pmax >= 7.6) s.push(`Pluie forte (jusqu’à ${f1(sum.Pmax)} mm/h vers ${hhmm(sum.iPmax)}) : risque d’aquaplaning.`);
  else if (sum.Pmax >= 2.5) s.push(`Pluie modérée (jusqu’à ${f1(sum.Pmax)} mm/h vers ${hhmm(sum.iPmax)}).`);
  else if (sum.Pmax >= 0.1) s.push('Pluie faible.');
  if (sum.snowSum > 0 || sum.snowCode) s.push(`Neige prévue${sum.snowSum > 0 ? ` (${f1(sum.snowSum)} cm cumulés)` : ''} dès ${hhmm(sum.iSnow)}.`);
  else if (sum.sleet) s.push('Pas de neige annoncée, mais neige mouillée possible (estimé).');
  else s.push('Pas de neige prévue.');
  // Verdict gel : TOUJOURS la règle (option A), avec l'horizon de la fenêtre ; le verglas estimé suit comme indicateur
  // complémentaire, jamais à la place du verdict (constat du 14/11 : « verglas faible » affiché au lieu de « gel possible »).
  { const fr = frostRisk(sum);
    s.push(fr.key === 'aucun' ? `Aucun risque de gel détecté${sum.horizon ? ' (' + sum.horizon + ')' : ''}.` : frostSentence(fr, sum.horizon));
    if (sum.iceLevel >= 1) s.push(`Indicateur verglas (complémentaire) : ${ICE_LV[sum.iceLevel].toLowerCase()} vers ${hhmm(sum.iceI)}${fr.level != null && Math.min(3, sum.iceLevel + 1) > fr.level ? ' ; la règle gel retient ' + LV[fr.level].name + ' (' + frostWords(fr).label + ')' : ''}.`); }
  if (sum.visMin != null && sum.visMin < 1000) s.push(`Brouillard : visibilité jusqu’à ${f0(sum.visMin)} m vers ${hhmm(sum.iVis)}.`);
  if (sum.gustMax != null && sum.gustMax >= 55) s.push(`Rafales jusqu’à ${f0(sum.gustMax)} km/h.`);
  // advice : les seules phrases de conseil du récit (même texte), reprises telles quelles par la carte de décision
  const advice = [], say = t => { s.push(t); advice.push(t); };
  if ((sum.visMin != null && sum.visMin < 500) || (sum.gustMax != null && sum.gustMax >= 90)) say('Indépendamment des pneus, la météo elle-même impose une prudence particulière.');
  // conclusion selon le pneu
  const cold = sum.Tmin != null && sum.Tmin < 7, lv = Number.isInteger(w.baseLevel) ? w.baseLevel : w.level;
  if (w.depthUnknown) s.push('Profondeur non renseignée : verdict établi sans la profondeur de sculpture.');
  if (w.guard && w.guard.level > lv) say(`${w.guard.text} : verdict plafonné à ${LV[w.level].name}, score physique inchangé (${w.score}/100).${w.guard.legal ? ' Remplacement avant de circuler.' : ' Mesurer à la jauge sur plusieurs points ; remplacement à prévoir.'}`);
  if (type === 'summer') {
    if (lv >= 2) say(unk ? 'Si ce sont des pneus été, ils sont hors de leur plage de confiance : vérifie le flanc (marquage 3PMSF ou M+S) pour fixer le type.' : 'Les pneus été sont hors de leur plage de confiance : adhérence fortement réduite, freinages et relances à anticiper.');
    else if (lv === 1 && cold) say('Adhérence à surveiller, surtout au départ à froid et sur route humide.');
  } else if (type === 'winter') {
    if (sum.Tmax != null && sum.Tmax >= 18) say('Douceur : les pneus hiver restent sûrs mais s’usent plus vite et perdent en précision.');
  } else if (cold && lv >= 1) {
    say('Les 4 saisons 3PMSF sont polyvalents, sans égaler un excellent pneu hiver dans les conditions hivernales sévères.');
  }
  return { head, body: s.join(' '), advice };
}

/* ---------- saison pneus ---------- */
function dayInfos(model, car) {
  const today = model.nowStr.slice(0, 10), out = [];
  model.days.forEach(d => {
    const off = dayDiff(today, d.date);
    if (off < 0 || off > 14) return;
    const idx = []; model.hs.forEach((x, i) => { if (x.date === d.date) idx.push(i); });
    if (!idx.length) return;
    const seq = idx.map(i => ({ hs: model.hs, i }));
    const sm = summarize(seq);
    const tmin = d.tmin != null ? d.tmin : sm.Tmin, tmax = d.tmax != null ? d.tmax : sm.Tmax;
    const w = windowAssess(car, seq, 'trip');
    const iceHours = idx.filter(i => model.hs[i].ice && model.hs[i].ice.score >= 45).length;
    out.push({ date: d.date, off, tmin, tmax, snow: Math.max(d.ssum || 0, sm.snowSum), snowCode: sm.snowCode, fz: sm.fz, iceHours, iceMax: sm.iceMax,
      psum: d.psum != null ? d.psum : sm.Psum, code: d.code, level: w ? w.level : null, score: w ? w.score : null });
  });
  return out;
}
function seasonAnalysis(model, car) {
  const di = dayInfos(model, car), nd = di.slice(0, 7), type = effType(car);
  const severeDay = d => (d.snow > 0.2 || d.snowCode) || d.iceHours > 0 || (d.tmin != null && d.tmin <= -1) || d.fz;
  const consec = (arr, pred, n) => { let c = 0; for (const d of arr) { c = pred(d) ? c + 1 : 0; if (c >= n) return true; } return false; };
  let level = 0, title = '', text = '';
  const firstSevere = di.find(severeDay);
  if (type === 'summer') {
    const cold7 = nd.filter(d => d.tmin != null && d.tmin < 3).length;
    const chill7 = nd.filter(d => d.tmin != null && d.tmin < 7).length;
    if (firstSevere && firstSevere.off <= 7) { level = 3; title = 'Conditions hivernales détectées avant montage'; text = `Neige, gel ou verglas probable dès le ${fmtDay(firstSevere.date)}. Les pneus été ne sont pas adaptés à ces conditions.`; }
    else if (firstSevere || cold7 >= 3 || nd.some(d => d.tmin != null && d.tmin <= 1) || consec(nd, d => d.tmax != null && d.tmax < 10, 3)) { level = 2; title = 'Montage hiver recommandé prochainement'; text = firstSevere ? `Conditions hivernales annoncées vers le ${fmtDay(firstSevere.date)} (prévision lointaine, moins fiable).` : `${cold7} nuit(s) sous 3 °C sur les 7 prochains jours.`; }
    else if (chill7 >= 2 || nd.filter(d => d.tmax != null && d.tmax < 12).length >= 3) { level = 1; title = 'Transition hiver à envisager'; text = `${chill7} nuit(s) sous 7 °C sur les 7 prochains jours : les performances relatives des pneus hiver et été commencent à évoluer.`; }
    else { level = 0; title = 'Pneus été encore adaptés'; text = 'Aucune période froide significative détectée dans les prévisions.'; }
  } else if (type === 'winter') {
    const warm = nd.filter(d => d.tmax != null && d.tmax >= 18).length;
    if (nd.filter(d => d.tmax != null && d.tmax >= 20).length >= 5) { level = 2; title = 'Pneus hiver moins pertinents'; text = 'Chaleur durable prévue : usure accrue, précision réduite, performances estivales inférieures à un bon pneu été.'; }
    else if (consec(nd, d => d.tmax != null && d.tmax >= 17, 3) || warm >= 4) { level = 1; title = 'Transition été à envisager'; text = 'Températures durablement douces : les pneus hiver s’usent plus vite et perdent en précision.'; }
    else { level = 0; title = 'Pneus hiver adaptés'; text = 'Températures cohérentes avec des pneus hiver.'; }
  } else {
    level = 0; title = '4 saisons 3PMSF : polyvalents';
    text = firstSevere ? 'Conditions hivernales annoncées : le 4 saisons reste utilisable mais n’égale pas un excellent pneu hiver.' : 'Aucune contrainte particulière détectée. En été, ils ne donnent pas les performances maximales d’un pneu été sportif.';
  }
  // compte à rebours + période froide avant montage.
  // Un rendez-vous confirmé est un fait plus fort que l'estimation ; l'ETA fournisseur
  // reste informative et ne pilote jamais seule le verdict météo.
  let countdown = null, coldBefore = null;
  const plan = car.plan;
  if (plan && plan.on && type !== 'winter') {
    const confirmed = !!plan.appointmentConfirmed && !!plan.appointmentDate;
    const mountDate = confirmed ? plan.appointmentDate : plan.date;
    if (mountDate) {
      const n = dayDiff(model.nowStr.slice(0, 10), mountDate);
      const before = di.filter(d => d.date < mountDate);
      const covered = Math.max(0, Math.min(Math.max(0, n), before.length));
      const remaining = Math.max(0, n - covered);
      countdown = { n, date: mountDate, kind: confirmed ? 'confirmed' : 'estimated', weatherCoveredDays: covered, weatherRemainingDays: remaining, partial: remaining > 0 };
      const ev = before.filter(d => severeDay(d) || (d.tmin != null && d.tmin <= 2));
      const sev = before.find(severeDay);
      const cold2 = before.filter(d => d.tmin != null && d.tmin <= 2).length;
      if (sev || cold2 >= 2) coldBefore = { first: sev || ev[0], severe: !!sev, cold2, partial: remaining > 0 };
    } else countdown = { n: null, kind: confirmed ? 'confirmed' : 'estimated', weatherCoveredDays: 0, weatherRemainingDays: 0, partial: false };
  }
  return { level, title, text, days: di, countdown, coldBefore };
}
const DAYN = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const WDN = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const daysTxt = days => { const d = commuteDays(days); return d.length === 7 ? 'tous les jours' : d.map(k => WDN[k - 1]).join(', '); };
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : s;
function fmtDay(d) { const dt = new Date(d + 'T12:00:00Z'); return `${DAYN[dt.getUTCDay()]} ${pad(dt.getUTCDate())}/${pad(dt.getUTCMonth() + 1)}`; }

/* ---------- alertes ---------- */
const ALERT_DEFS = [
  { id: 't7', label: 'Température prévue < 7 °C' },
  { id: 't5s', label: 'Température < 5 °C avec pneus été' },
  { id: 't0', label: 'Température proche de 0 °C' },
  { id: 'ice', label: 'Indicateur verglas (modéré ou plus, complémentaire)' },
  { id: 'snow', label: 'Neige prévue' },
  { id: 'rain', label: 'Forte pluie' },
  { id: 'fog', label: 'Brouillard important (< 500 m)' },
  { id: 'vis', label: 'Visibilité faible (< 1 000 m)' },
  { id: 'frost', label: 'Gel nocturne' },
  { id: 'drop', label: 'Baisse brutale de température' },
  { id: 'pre', label: 'Montage hiver à prévoir (météo hivernale avant le montage)' },
  { id: 'tread', label: 'Profondeur de sculpture faible (minimum légal 1,6 mm ; repères indicatifs 3 et 4 mm)' },
  { id: 'treadgap', label: 'Usure irrégulière d’un pneu (écart côté / milieu supérieur à 1 mm, repère indicatif)' }
];
// Profondeur de sculpture : alerte dédiée, indépendante de la température.
// Seul 1,6 mm est réglementaire : arrêté du 18 juillet 2019 relatif aux pneumatiques (NOR TRER1921975A, JORF du 30/08/2019),
// art. 5 (véhicules M1, N1, O1, O2, rainures principales). 3 mm (été / 4 saisons, pluie ou saison froide) et 4 mm (hiver)
// sont des REPÈRES INDICATIFS de l'app, sans source primaire : toujours affichés comme tels, jamais comme une obligation.
const TREAD_HINT_MM = 3, TREAD_HINT_WINTER_MM = 4;
function treadWorst(tire) {
  if (!tire) return { mm: null, ax: null };
  if (typeof treadAxles === 'function') { const x = treadAxles(tire); return { mm: x.worst, ax: x.ax }; }
  const n = v => typeof v === 'number' && Number.isFinite(v) ? v : null, av = n(tire.treadAv), ar = n(tire.treadAr);
  if (av == null && ar == null) return { mm: n(tire.tread), ax: null };
  if (av != null && ar != null) return { mm: Math.min(av, ar), ax: av === ar ? null : av < ar ? 'av' : 'ar' };
  return av != null ? { mm: av, ax: 'av' } : { mm: ar, ax: 'ar' };
}
function treadAlert(cars, sm, seq) {
  const first = seq && seq[0] && seq[0].hs[seq[0].i], month = first && first.t ? +String(first.t).slice(5, 7) : null;
  const cold = month != null && (month >= 11 || month <= 3), rain = sm && sm.Pmax != null && sm.Pmax >= 0.5;
  const wet = (seq || []).some(s => s && s.hs && rainMmH(s.hs[s.i]) >= TREAD_GUARD_RAIN_MMH);   // même critère que le garde-fou du verdict
  const AX = { av: 'essieu avant', ar: 'essieu arrière' };
  const rows = (cars || []).map(c => {
    const t = c && c.tire; if (!t) return null;
    const w = treadWorst(t); if (w.mm == null) return null;
    const hist = (Array.isArray(t.treads) ? t.treads : []).filter(r => r && r.d && (!w.ax || !r.ax || r.ax === w.ax || r.ax === 'both'));
    const last = hist.slice().sort((a, b) => String(a.d).localeCompare(String(b.d))).pop() || null;
    const est = !!(last ? last.est : t.treadEst);
    const where = (w.ax ? AX[w.ax] : 'pneus') + ' · ' + (last ? 'relevé du ' + fmtDay(last.d) : 'date du relevé inconnue') + (est ? ', estimation' : '');
    const type = effType(c), mm = f1(w.mm);
    if (w.mm < TREAD_LEGAL_MM) return { sev: 3, t: est ? `${c.short} : ${mm} mm, estimation sous le minimum réglementaire de 1,6 mm, mesure à confirmer` : `${c.short} : ${mm} mm, sous le minimum légal de 1,6 mm`, d: `${where}. Minimum réglementaire : arrêté du 18 juillet 2019 relatif aux pneumatiques, art. 5.` };
    if (w.mm < TREAD_GUARD_MM) return { sev: wet ? 3 : 2, t: `${c.short} : ${mm} mm, sous le repère de sécurité de 2 mm${wet ? ' et pluie prévue' : ''}`, d: `${where}. Repère de sécurité interne (marge de mesure et usure irrégulière), non réglementaire : verdict plafonné à ${wet ? 'DANGER (pluie ≥ 0,5 mm/h prévue pendant la fenêtre évaluée)' : 'PRUDENCE'}.` };
    if (type === 'winter' && w.mm < TREAD_HINT_WINTER_MM) return { sev: 1, t: `${c.short} : ${mm} mm, sous le repère indicatif de 4 mm (pneus hiver)`, d: `${where}. Repère indicatif, non réglementaire : efficacité réduite sur neige.` };
    if (type !== 'winter' && w.mm < TREAD_HINT_MM && (cold || rain)) return { sev: rain ? 2 : 1, t: `${c.short} : ${mm} mm, sous le repère indicatif de 3 mm`, d: `${where}. Repère indicatif, non réglementaire${rain ? ' : pluie prévue, évacuation de l’eau réduite' : ' : saison froide et humide (novembre – mars)'}.` };
    return null;
  }).filter(Boolean);
  if (!rows.length) return null;
  return { sev: Math.max(...rows.map(r => r.sev)), title: rows.map(r => r.t).join(' · '), detail: rows.map(r => r.d).join(' ') };
}
// Usure irrégulière : écart côté / milieu supérieur à 1 mm sur un pneu (relevé par pneu, tyrestate.js). Entretien, jamais un danger
// du verdict : VIGILANCE (sev 1). Le seuil de 1 mm est un REPÈRE INDICATIF de l'app, non réglementaire, toujours présenté comme tel.
// Sans tyrestate.js (relais), aucune alerte : le relais ne lit que les valeurs par essieu.
function treadGapAlert(cars, S) {
  if (typeof treadGapRows !== 'function' || typeof treadWheelsRecord !== 'function') return null;
  const rows = (cars || []).map(c => {
    const g = c && c.tire ? treadGapRows(c.tire, treadWheelsRecord(S, c)) : []; if (!g.length) return null;
    return { t: `${c.short || c.name || 'Véhicule'} : usure irrégulière ${g.map(x => x.label).join(', ')}`,
      d: `${g.map(x => x.text).join(' ; ')}${g[0].d ? ' · relevé du ' + fmtDay(g[0].d) : ''}. Contrôle de géométrie conseillé. Seuil indicatif de 1 mm, non réglementaire.` };
  }).filter(Boolean);
  return rows.length ? { sev: 1, title: rows.map(r => r.t).join(' · '), detail: rows.map(r => r.d).join(' ') } : null;
}
// hours : fenêtre des alertes (24 h pour le panneau Alertes ; 3 h pour le verdict « ici, maintenant »).
function computeAlerts(model, cars, S, seasonByCar, hours = 24) {
  const res = {}; const seq = seqOf(model, model.nowI, hours); const sm = summarize(seq);
  const set = (id, sev, title, detail) => { res[id] = { id, sev, title, detail }; };
  if (sm.Tmin != null && sm.Tmin < 7) set('t7', 1, `Minimum prévu ${f1(sm.Tmin)} °C`, `Vers ${hhmm(sm.iTmin)}. Le seuil de 7 °C est une règle pratique : les performances relatives hiver/été évoluent, ce n’est pas une bascule instantanée.`);
  const summerCars = cars.filter(c => effType(c) === 'summer');
  if (sm.Tmin != null && sm.Tmin < 5 && summerCars.length) set('t5s', 2, `${f1(sm.Tmin)} °C avec pneus été (${summerCars.map(c => c.short + (c.tire.type === 'unknown' ? ' : type inconnu' : '')).join(', ')})`, `Vers ${hhmm(sm.iTmin)}. Adhérence réduite, surtout sur chaussée humide.`);
  // Le titre dit qu'il s'agit du MINIMUM prévu et quand : la température actuelle affichée à côté peut être bien plus haute.
  // Gel : même règle que toutes les surfaces (frostRisk, chaussée estimée et marge de prudence), niveau identique ; le titre
  // nomme la valeur de référence (chaussée, ou air en repli) et son heure. Fenêtre : les `hours` prochaines heures.
  const frAl = frostRisk(sm);
  { const fr = frAl;
    if (fr.level >= 1) { const road = fr.basis === 'road', at = hhmm(fr.s || (road ? sm.iTrMin : sm.iTmin)), fw = frostWords(fr);
      set('t0', fr.level, `${cap1(fw.word)} : ${road ? 'chaussée estimée' : 'air'} ${f1(fr.ref)} °C${at ? ' vers ' + at : ''} · ${fw.humid}`,
        `Sur les ${hours} prochaines heures${road ? ` : chaussée estimée min ${f1(fr.roadMin)} °C${sm.iTrMin ? ' vers ' + hhmm(sm.iTrMin) : ''}, air min ${f1(fr.airMin)} °C` : ' : chaussée non estimée'}. Marge de prudence ± ${fr.margin} °C (erreur du modèle non mesurée). Estimation sans capteur routier.`); } }
  // Verglas estimé : indicateur complémentaire, plafonné au niveau de la règle gel (sauf pluie verglaçante annoncée, sm.fz).
  if (sm.iceLevel >= 1) { const lv = sm.fz ? 3 : Math.min(sm.iceLevel >= 2 ? 3 : 2, Math.max(1, frAl.level || 0));
    set('ice', lv, `Indicateur verglas ${ICE_LV[sm.iceLevel]} (estimé, complémentaire)`, `Pic vers ${hhmm(sm.iceI)}. Risque calculé, non observé sur la route.${frAl.level != null && !sm.fz ? ' Verdict gel (règle) : ' + LV[frAl.level].name + '.' : ''}`); }
  if (sm.snowSum > 0 || sm.snowCode) set('snow', summerCars.length ? 3 : 2, `Neige prévue${sm.snowSum > 0 ? ` (${f1(sm.snowSum)} cm)` : ''}`, `À partir de ${hhmm(sm.iSnow)}.`);
  const thr = S.rainThr || 5;
  if (sm.Pmax >= thr) set('rain', 2, `Forte pluie : ${f1(sm.Pmax)} mm/h`, `Vers ${hhmm(sm.iPmax)}. Seuil réglé à ${thr} mm/h.`);
  // toute visibilité affichée porte son heure : « maintenant » pour l'heure en cours, sinon « minimum prévu vers HH:MM »
  const visWhen = sm.iVis && sm.iVis === seq[0] ? 'maintenant' : `minimum prévu vers ${hhmm(sm.iVis)}`;
  if (sm.visMin != null && sm.visMin < 500) set('fog', sm.visMin < 200 ? 3 : 2, `Brouillard : visibilité ${f0(sm.visMin)} m ${visWhen}`, `Vers ${hhmm(sm.iVis)}.`);
  if (sm.visMin != null && sm.visMin < 1000) set('vis', 1, `Visibilité réduite : ${f0(sm.visMin)} m ${visWhen}`, `Vers ${hhmm(sm.iVis)}.`);
  // gel nocturne : 21h → 9h
  let frost = null;
  seq.forEach(s => { const x = s.hs[s.i]; if ((x.hh >= 21 || x.hh <= 9) && x.T != null && x.T <= 0 && (!frost || x.T < frost.T)) frost = { T: x.T, s }; });
  if (frost) set('frost', 2, `Gel nocturne : ${f1(frost.T)} °C`, `Vers ${hhmm(frost.s)}.`);
  let drop = null;
  for (let k = 0; k + 3 < seq.length; k++) { const a = seq[k].hs[seq[k].i], b = seq[k + 3].hs[seq[k + 3].i]; if (a.T != null && b.T != null && a.T - b.T >= 5 && (!drop || a.T - b.T > drop.d)) drop = { d: a.T - b.T, s: seq[k + 3], from: a.T, to: b.T }; }
  if (drop) set('drop', drop.d >= 8 ? 3 : 2, `Baisse brutale : −${f1(drop.d)} °C en 3 h`, `De ${f1(drop.from)} à ${f1(drop.to)} °C vers ${hhmm(drop.s)}.`);
  const pre = cars.map(c => ({ c, s: seasonByCar[c.id] })).filter(o => o.s && o.s.coldBefore && effType(o.c) === 'summer');
  const tw = treadAlert(cars, sm, seq);
  if (tw) set('tread', tw.sev, tw.title, tw.detail);
  const tg = treadGapAlert(cars, S);
  if (tg) set('treadgap', tg.sev, tg.title, tg.detail);
  // Montage hiver à prévoir : alerte de PLANIFICATION (VIGILANCE, Garage et Pneus), jamais un danger du verdict immédiat :
  // absente de la fenêtre courte « ici, maintenant » (hours < 24), où elle désignerait une autre voiture que celle affichée.
  if (pre.length && hours >= 24) { const o = pre[0], when = o.s.countdown.kind === 'confirmed' ? 'rendez-vous confirmé' : 'montage estimé'; set('pre', 1, `Montage hiver à prévoir (${o.c.short}) : météo hivernale avant le montage`, `Premier épisode : ${fmtDay(o.s.coldBefore.first.date)}, avant le ${when} du ${fmtDay(o.s.countdown.date)}.${o.s.coldBefore.partial ? ' La météo disponible ne couvre pas toute la période restante.' : ''}`); }
  return res;
}

/* ===================== AJOUTS : géométrie, soleil, pneus, Loi Montagne ===================== */
const RAD = Math.PI / 180;
function distKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const y = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
// position du soleil (algorithme simplifié, précision ~1°) ; ms = instant UTC
function sunPos(ms, lat, lon) {
  const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const g = (357.529 + 0.98560028 * d) % 360, q = (280.459 + 0.98564736 * d) % 360;
  const L = q + 1.915 * Math.sin(g * RAD) + 0.020 * Math.sin(2 * g * RAD), e = 23.439 - 0.00000036 * d;
  const RA = Math.atan2(Math.cos(e * RAD) * Math.sin(L * RAD), Math.cos(L * RAD)) / RAD;
  const dec = Math.asin(Math.sin(e * RAD) * Math.sin(L * RAD)) / RAD;
  const GMST = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const H = ((GMST * 15 + lon - RA) % 360 + 540) % 360 - 180;
  const alt = Math.asin(Math.sin(lat * RAD) * Math.sin(dec * RAD) + Math.cos(lat * RAD) * Math.cos(dec * RAD) * Math.cos(H * RAD)) / RAD;
  const az = (Math.atan2(-Math.sin(H * RAD), Math.tan(dec * RAD) * Math.cos(lat * RAD) - Math.sin(lat * RAD) * Math.cos(H * RAD)) / RAD + 360) % 360;
  return { alt, az };
}
// soleil bas (0,5° à 15°) à ±30° du cap de la route, ciel peu couvert
function glareCheck(A, B, depTs, durMin, offsetSec, cloudAt) {
  const br = bearing(A, B); let best = null;
  for (let m = 0; m <= durMin; m += 10) {
    const ts = addMin(depTs, m), f = m / Math.max(1, durMin);
    const s = sunPos(tsToDate(ts).getTime() - offsetSec * 1000, A.lat + (B.lat - A.lat) * f, A.lon + (B.lon - A.lon) * f);
    const diff = Math.abs(((s.az - br) % 360 + 540) % 360 - 180), cl = cloudAt(ts);
    if (s.alt > 0.5 && s.alt <= 15 && diff <= 30 && (cl == null || cl < 60) && (!best || s.alt < best.alt)) best = { ts, alt: s.alt, az: s.az, diff, cloud: cl };
  }
  return { bearing: br, glare: best };
}
const CAP = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const capTxt = b => CAP[Math.round(b / 45) % 8];
// âge d'un pneu depuis le code DOT (SSAA)
function dotAge(dot, nowStr) {
  const m = /^(\d{2})(\d{2})$/.exec(String(dot || '').trim()); if (!m) return null;
  const wk = +m[1], yr = 2000 + (+m[2]); if (wk < 1 || wk > 53) return null;
  const made = Date.UTC(yr, 0, 1) + (wk - 1) * 7 * 864e5, now = Date.parse(nowStr.slice(0, 10) + 'T12:00:00Z');
  const y = (now - made) / (365.25 * 864e5); return y < -0.1 ? null : Math.max(0, y);
}
// pression : loi des gaz parfaits sur la pression absolue
function pressTarget(s) { const m = /(\d+(?:[.,]\d+)?)/.exec(String(s || '')); const v = m ? parseFloat(m[1].replace(',', '.')) : null; return v != null && v > 0.8 && v < 5 ? v : null; }
function pressLoss(target, Tcheck, Tnow) { const p = target != null ? target : 2.4; return (p + 1.013) * (Tcheck - Tnow) / (273.15 + Tcheck); }
// Départements français (code officiel → nom). Sert à reconnaître un même département quelle que soit la source
// (IGN/BAN « 74, Haute-Savoie, Auvergne-Rhône-Alpes », OSM « FR-74 », Open-Meteo « Haute-Savoie », code postal 74000).
const FR_DEPT = { '01': 'Ain', '02': 'Aisne', '03': 'Allier', '04': 'Alpes-de-Haute-Provence', '05': 'Hautes-Alpes', '06': 'Alpes-Maritimes', '07': 'Ardèche', '08': 'Ardennes',
  '09': 'Ariège', '10': 'Aube', '11': 'Aude', '12': 'Aveyron', '13': 'Bouches-du-Rhône', '14': 'Calvados', '15': 'Cantal', '16': 'Charente', '17': 'Charente-Maritime', '18': 'Cher',
  '19': 'Corrèze', '2A': 'Corse-du-Sud', '2B': 'Haute-Corse', '21': 'Côte-d’Or', '22': 'Côtes-d’Armor', '23': 'Creuse', '24': 'Dordogne', '25': 'Doubs', '26': 'Drôme', '27': 'Eure',
  '28': 'Eure-et-Loir', '29': 'Finistère', '30': 'Gard', '31': 'Haute-Garonne', '32': 'Gers', '33': 'Gironde', '34': 'Hérault', '35': 'Ille-et-Vilaine', '36': 'Indre', '37': 'Indre-et-Loire',
  '38': 'Isère', '39': 'Jura', '40': 'Landes', '41': 'Loir-et-Cher', '42': 'Loire', '43': 'Haute-Loire', '44': 'Loire-Atlantique', '45': 'Loiret', '46': 'Lot', '47': 'Lot-et-Garonne',
  '48': 'Lozère', '49': 'Maine-et-Loire', '50': 'Manche', '51': 'Marne', '52': 'Haute-Marne', '53': 'Mayenne', '54': 'Meurthe-et-Moselle', '55': 'Meuse', '56': 'Morbihan', '57': 'Moselle',
  '58': 'Nièvre', '59': 'Nord', '60': 'Oise', '61': 'Orne', '62': 'Pas-de-Calais', '63': 'Puy-de-Dôme', '64': 'Pyrénées-Atlantiques', '65': 'Hautes-Pyrénées', '66': 'Pyrénées-Orientales',
  '67': 'Bas-Rhin', '68': 'Haut-Rhin', '69': 'Rhône', '70': 'Haute-Saône', '71': 'Saône-et-Loire', '72': 'Sarthe', '73': 'Savoie', '74': 'Haute-Savoie', '75': 'Paris', '76': 'Seine-Maritime',
  '77': 'Seine-et-Marne', '78': 'Yvelines', '79': 'Deux-Sèvres', '80': 'Somme', '81': 'Tarn', '82': 'Tarn-et-Garonne', '83': 'Var', '84': 'Vaucluse', '85': 'Vendée', '86': 'Vienne',
  '87': 'Haute-Vienne', '88': 'Vosges', '89': 'Yonne', '90': 'Territoire de Belfort', '91': 'Essonne', '92': 'Hauts-de-Seine', '93': 'Seine-Saint-Denis', '94': 'Val-de-Marne', '95': 'Val-d’Oise',
  '971': 'Guadeloupe', '972': 'Martinique', '973': 'Guyane', '974': 'La Réunion', '976': 'Mayotte' };
const normTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const FR_DEPT_BY_NAME = new Map(Object.entries(FR_DEPT).map(([c, n]) => [normTxt(n), c]).concat([['reunion', '974']]));
const deptCodeOk = c => typeof c === 'string' && Object.prototype.hasOwnProperty.call(FR_DEPT, c) ? c : null;
// Code département depuis un texte libre : « 74 », « 2a », « FR-74 », « FR-75C », « 74, Haute-Savoie, Auvergne-Rhône-Alpes », « Haute Savoie ».
function deptCodeOf(v) {
  const s = String(v == null ? '' : v).trim(); if (!s) return null;
  const iso = /^FR-(\d{2,3}|2[AB])[A-Z]?$/i.exec(s); if (iso) return deptCodeOk(iso[1].toUpperCase()) || deptCodeOk(iso[1].slice(0, 2));
  const head = /^(97[1-6]|\d{2}|2[AB])(?=$|[\s,·-])/i.exec(s); if (head) return deptCodeOk(head[1].toUpperCase());
  for (const part of s.split(/[,·]/)) { const c = FR_DEPT_BY_NAME.get(normTxt(part)); if (c) return c; }
  return null;
}
// Code département depuis un code postal (repli) : 97x → 3 chiffres, Corse 200xx–201xx → 2A, 202xx–206xx → 2B.
function deptFromPostcode(pc) {
  const m = /^(\d{5})$/.exec(String(pc || '').trim()); if (!m) return null;
  const z = m[1]; if (z.startsWith('97')) return deptCodeOk(z.slice(0, 3)); if (z.startsWith('98')) return null;
  if (z.startsWith('20')) return +z.slice(2, 3) <= 1 ? '2A' : '2B';
  return deptCodeOk(z.slice(0, 2));
}
// Métadonnées administratives normalisées d'un lieu (recherche, lieu enregistré, point manuel, ancienne donnée) :
// toujours les mêmes champs, quelle que soit la source. Code commune INSEE et code postal gardés tels quels s'ils sont valides.
function frAdmin(x) {
  x = x && typeof x === 'object' ? x : {};
  const pc = /^\d{5}$/.test(String(x.postcode || '').trim()) ? String(x.postcode).trim() : '', cc = /^(\d{5}|2[AB]\d{3})$/i.test(String(x.cityCode || '').trim()) ? String(x.cityCode).trim().toUpperCase() : '';
  const code = deptCodeOk(String(x.deptCode || '').toUpperCase()) || deptCodeOf(x.dept) || deptCodeOf(x.iso) || (cc ? deptCodeOk(cc.slice(0, cc.startsWith('97') ? 3 : 2)) : null) || deptFromPostcode(pc);
  const city = typeof x.city === 'string' ? x.city.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
  return { deptCode: code || '', dept: code ? FR_DEPT[code] : '', city, cityCode: cc, postcode: pc };
}
// Loi Montagne (indicatif) : départements dont certaines communes sont soumises à l'obligation d'équipements hiver
// (1er novembre – 31 mars). Le département n'est qu'un indicateur de VIGILANCE : seule la liste de communes fixée par
// arrêté préfectoral fait foi (carte officielle). Aucun nombre de départements affiché : les sources divergent.
// Aucun seuil d'altitude : il n'en existe pas dans le décret ; l'altitude est montrée à titre d'information seulement.
const MONT_CODES = new Set(['01', '03', '04', '05', '06', '07', '09', '11', '12', '15', '25', '26', '31', '38', '39', '42', '43', '48', '57', '63', '64', '65', '66', '67', '68', '69', '70', '73', '74', '81', '83', '84', '88', '90']);
const MONT_DEPTS = [...MONT_CODES].map(c => FR_DEPT[c]);
const MONT_SRC = { asOf: '2025-10-29', season: '2025-2026', text: 'décret n° 2020-1264 du 16 octobre 2020 (NOR INTS2027076D) ; liste embarquée de la saison 2025-2026, indicative : la carte officielle fait foi',
  url: 'https://www.service-public.gouv.fr/particuliers/actualites/A14389', communes: 'https://www.securite-routiere.gouv.fr/equipements-hivernaux-departements-et-communes',
  legifrance: 'https://www.legifrance.gouv.fr/eli/decret/2020/10/16/INTS2027076D/jo/texte' };
function montagneInfo(loc, dateStr, elev) {
  const a = frAdmin(loc), inDept = MONT_CODES.has(a.deptCode);
  const md = String(dateStr || '').slice(5, 10), season = md >= '11-01' || md <= '03-31';
  return { inDept, season, elev, high: false, concerned: inDept, deptCode: a.deptCode, deptName: a.dept, src: MONT_SRC };
}
// Trajet : départements TRAVERSÉS × période × monte déclarée. 'allseason' = 4 saisons 3PMSF (TYPE_LABEL).
// Statut : 'alerte' (pneus été en période), 'conforme' (hiver ou 3PMSF, chaînes quand même exigées sous panneau B26),
// 'a-verifier' (monte inconnue), 'hors-periode'. Indicatif : jamais « obligation » pour une commune non vérifiée.
function montagneTrip(deptCodes, dateStr, tireType) {
  const codes = [...new Set((deptCodes || []).filter(c => MONT_CODES.has(c)))];
  if (!codes.length) return null;
  const md = String(dateStr || '').slice(5, 10), season = md >= '11-01' || md <= '03-31';
  const ok = tireType === 'winter' || tireType === 'allseason';
  const status = !season ? 'hors-periode' : ok ? 'conforme' : tireType === 'summer' ? 'alerte' : 'a-verifier';
  return { season, status, level: status === 'alerte' ? 2 : season ? 1 : 0, depts: codes.map(c => ({ code: c, name: FR_DEPT[c] })), src: MONT_SRC };
}
function montagneSeason(dateStr) {
  const y = +String(dateStr || '').slice(0, 4), m = +String(dateStr || '').slice(5, 7); if (!y || !m) return { season: '', listOk: false, note: '' };
  const season = m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`, listOk = season === MONT_SRC.season;
  return { season, listOk, note: listOk ? '' : `liste de la saison ${MONT_SRC.season} : celle de ${season} reste à confirmer` };
}
// Phrase courte et sourcée : jamais « obligation » pour un lieu dont la commune n'est pas vérifiée.
function montagneWhy(mc, name) {
  const where = mc.deptName ? `${mc.deptName} (${mc.deptCode})` : '';
  return `${name}${where ? ' · ' + where : ''} : département où certaines communes imposent les équipements hiver (indicatif)`;
}

/* ===================== AJOUTS 2 : AROME, ensemble, pluie 15 min, calibration ===================== */
// Réponse de prévision exploitable ? null si oui, sinon la raison. Une réponse refusée ne remplace jamais la dernière météo valide.
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
function validForecast(p) {
  const H = p && typeof p === 'object' ? p.hourly : null;
  if (!H || typeof H !== 'object') return 'prévision horaire absente';
  const t = H.time, T = H.temperature_2m;
  if (!Array.isArray(t) || t.length < 24) return 'moins de 24 heures de prévision';
  for (let i = 0; i < t.length; i++) if (typeof t[i] !== 'string' || !TS_RE.test(t[i]) || !Number.isFinite(Date.parse(t[i] + 'Z')) || new Date(t[i] + 'Z').toISOString().slice(0, 16) !== t[i] || (i && t[i] <= t[i - 1])) return 'horodatages invalides';
  if (!Array.isArray(T) || T.length !== t.length) return 'températures absentes ou incomplètes';
  if (T.filter(v => typeof v === 'number' && isFinite(v)).length < t.length / 2) return 'températures majoritairement manquantes';
  const bounds = { temperature_2m: [-100, 70], apparent_temperature: [-150, 100], dew_point_2m: [-120, 70],
    relative_humidity_2m: [0, 100], precipitation_probability: [0, 100], cloud_cover: [0, 100],
    precipitation: [0, 1000], rain: [0, 1000], showers: [0, 1000], snowfall: [0, 1000],
    wind_speed_10m: [0, 500], wind_gusts_10m: [0, 500], visibility: [0, 1e6], pressure_msl: [300, 1200], shortwave_radiation: [SHORTWAVE_MIN, 2000], uv_index: [0, 100] };
  for (const [key, range] of Object.entries(bounds)) {
    const a = H[key];
    if (a != null && (!Array.isArray(a) || a.length !== t.length || a.some(v => v != null && (!Number.isFinite(v) || v < range[0] || v > range[1])))) return key + ' invalide';
    const v = p.current && p.current[key];
    if (v != null && (!Number.isFinite(v) || v < range[0] || v > range[1])) return key + ' actuel invalide';
  }
  if (p.current && p.current.time != null && (typeof p.current.time !== 'string' || !TS_RE.test(p.current.time.slice(0, 16)))) return 'instant actuel invalide';
  return null;
}
function mergeArome(src, ar) {
  // Copie : la réponse de base reste intacte dans le cache de requêtes (un ancien AROME ne s'y incruste jamais).
  // La quantité du modèle de base remplacée par AROME est gardée (precipitation_base) : la probabilité de pluie, elle,
  // vient toujours du modèle de base ; leur désaccord doit pouvoir être expliqué au lieu de produire deux messages opposés.
  const base = src && typeof src === 'object' ? { ...src } : src;
  if (!base) return base;
  base.__arome = { hours: 0, until: null };
  if (!ar || !ar.hourly || !Array.isArray(ar.hourly.time) || !base.hourly) return base;
  const H = base.hourly = { ...base.hourly }, A = ar.hourly, idx = new Map(H.time.map((t, i) => [t, i]));
  Object.keys(H).forEach(k => { if (Array.isArray(H[k])) H[k] = H[k].slice(); });
  if (base.current) base.current = { ...base.current };
  const ct = (base.current && base.current.time) || (ar.current && ar.current.time);
  const limit = ct ? addMin(ct.slice(0, 13) + ':00', 48 * 60) : null;
  const Pb = H.time.map(() => null), ARH = H.time.map(() => 0);
  A.time.forEach((t, j) => {
    const i = idx.get(t); if (i == null || (limit && t > limit)) return;
    let any = false;
    Object.keys(A).forEach(k => { if (k === 'time' || !Array.isArray(H[k]) || !Array.isArray(A[k])) return; const v = A[k][j]; if (typeof v === 'number' && isFinite(v)) {
      if (k === 'precipitation') { Pb[i] = num(H[k][i]); ARH[i] = 1; }
      H[k][i] = v; any = true; } });
    if (any) { base.__arome.hours++; base.__arome.until = t; }
  });
  if (base.__arome.hours) { H.precipitation_base = Pb; H.precipitation_arome = ARH; }
  if (ar.current && base.current) Object.keys(ar.current).forEach(k => { const v = ar.current[k]; if (k !== 'time' && k !== 'interval' && typeof v === 'number' && isFinite(v)) base.current[k] = v; });
  return base;
}

// statistiques d'ensemble : chaque scénario est passé dans le même moteur (chaussée, verglas)
function interpGaps(arr) {
  const a = arr.map(num), n = a.length;
  for (let i = 0; i < n; i++) if (a[i] == null) {
    let j = i; while (j < n && a[j] == null) j++;
    if (i > 0 && j < n && a[i - 1] != null) for (let k = i; k < j; k++) a[k] = a[i - 1] + (a[j] - a[i - 1]) * (k - i + 1) / (j - i + 1);
    i = j;
  }
  return a;
}
function ensembleStats(ens, base) {
  const H = ens && ens.hourly; if (!H || !H.time || !base) return null;
  const mem = {};
  Object.keys(H).forEach(k => { if (k === 'time') return; const m = /^(.*?)(?:_member(\d+))?$/.exec(k); (mem[m[2] || '00'] = mem[m[2] || '00'] || {})[m[1]] = H[k]; });
  const ids = Object.keys(mem).filter(id => Array.isArray(mem[id].temperature_2m) && mem[id].temperature_2m.some(v => num(v) != null));
  if (ids.length < 5) return null;
  const t = H.time, per = t.map(() => ({ n: 0, road0: 0, air0: 0, ice: 0, t5: 0, rain: 0, Ts: [] }));
  ids.forEach(id => {
    const mb = mem[id], T = interpGaps(mb.temperature_2m), RHa = mb.relative_humidity_2m ? interpGaps(mb.relative_humidity_2m) : null;
    const CL = mb.cloud_cover ? interpGaps(mb.cloud_cover) : null, WI = mb.wind_speed_10m ? interpGaps(mb.wind_speed_10m) : null, PR = mb.precipitation ? mb.precipitation.map(num) : null;
    const hs = t.map((ts, i) => {
      const bi = base.byTime.get(ts), b = bi != null ? base.hs[bi] : {};
      const RH = RHa && RHa[i] != null ? RHa[i] : (b.RH ?? null), P = PR && PR[i] != null ? PR[i] : 0;
      return { t: ts, date: ts.slice(0, 10), hh: +ts.slice(11, 13), T: T[i], RH, Td: dewMagnus(T[i], RH), P, Pl: P, snow: 0, code: null,
        vis: b.vis ?? null, cloud: CL && CL[i] != null ? CL[i] : (b.cloud ?? null), wind: WI && WI[i] != null ? WI[i] : (b.wind ?? null), rad: b.rad ?? null };
    });
    hs.forEach((x, i) => { x.Tr = estRoad(hs, i); }); hs.forEach((x, i) => { x.ice = iceRisk(hs, i); });
    hs.forEach((x, i) => {
      if (x.T == null) return; const s = per[i]; s.n++; s.Ts.push(x.T);
      if (x.Tr != null && x.Tr <= 0) s.road0++; if (x.T <= 0) s.air0++; if (x.ice.score != null && x.ice.score >= 45) s.ice++; if (x.T < 5) s.t5++; if ((x.P || 0) >= 0.5) s.rain++;
    });
  });
  const out = new Map();
  t.forEach((ts, i) => {
    const s = per[i]; if (!s.n) return; s.Ts.sort((a, b) => a - b);
    const q = p => s.Ts[Math.min(s.Ts.length - 1, Math.max(0, Math.round(p * (s.Ts.length - 1))))];
    out.set(ts, { n: s.n, pRoad0: s.road0 / s.n, pAir0: s.air0 / s.n, pIce: s.ice / s.n, pT5: s.t5 / s.n, pRain: s.rain / s.n, p10: q(0.1), p90: q(0.9) });
  });
  return out;
}
function ensWindow(stats, times) {
  if (!stats) return null;
  const r = { n: 0, pRoad0: 0, pAir0: 0, pIce: 0, pT5: 0, pRain: 0, tRoad0: null };
  times.forEach(ts => { const s = stats.get(ts); if (!s) return; r.n = Math.max(r.n, s.n);
    if (s.pRoad0 > r.pRoad0) { r.pRoad0 = s.pRoad0; r.tRoad0 = ts; }
    ['pAir0', 'pIce', 'pT5', 'pRain'].forEach(k => { r[k] = Math.max(r[k], s[k]); }); });
  return r.n ? r : null;
}
// pluie au quart d'heure : prochaine averse et état actuel
function nowcast(p, nowStr) {
  const M15 = p && p.minutely_15; if (!M15 || !M15.time) return null;
  const now = nowStr.slice(0, 16), q = Math.floor(+now.slice(14, 16) / 15) * 15, start = now.slice(0, 14) + pad(q);
  const slots = [];
  M15.time.forEach((ts, i) => { if (ts >= start && slots.length < 8) slots.push({ ts, P: num(M15.precipitation ? M15.precipitation[i] : null), S: num(M15.snowfall ? M15.snowfall[i] : null) }); });
  if (!slots.length || slots.every(s => s.P == null)) return null;
  const wet = s => (s.P || 0) >= 0.1;
  const nowWet = wet(slots[0]), firstWet = slots.find(wet), firstDry = slots.find(s => !wet(s));
  const mins = ts => Math.round((tsToDate(ts) - tsToDate(now)) / 60000);
  return { slots, nowWet, startIn: !nowWet && firstWet ? Math.max(0, mins(firstWet.ts)) : null, stopAt: nowWet && firstDry ? firstDry.ts.slice(11, 16) : null,
    snow: slots.some(s => (s.S || 0) > 0), total: slots.reduce((a, s) => a + (s.P || 0), 0) };
}
// Retours terrain : une observation n'est pas une calibration.
//  - givre vu → chaussée réelle ≤ 0 ; mouillé non gelé → chaussée réelle > 0 ; « Sec, RAS » ne dit rien du gel (noté, sans effet).
//  - PAR LIEU : seuls les retours faits à ce lieu comptent (un retour ailleurs ne décale jamais ce lieu).
//  - 1 retour utile = observation · 2 = motif · 3–4 = signal · 5+ = suggestion ; la correction n'est appliquée qu'à partir
//    de 5 retours utiles au même lieu ET cohérents (aucun écart de sens opposé). Sinon 0 °C.
const CALIB_MIN = 5, CALIB_KEEP = 12;
function calibBias(list, loc) {
  const here = (list || []).filter(r => r && loc != null && r.loc === loc);
  const dry = here.filter(r => r.kind === 'dry').length;
  const inf = here.filter(r => (r.kind === 'ice' || r.kind === 'wet') && Number.isFinite(r.Tr)).slice(-CALIB_KEEP);
  const n = inf.length, level = n >= CALIB_MIN ? 'suggestion' : n >= 3 ? 'signal' : n === 2 ? 'motif' : n === 1 ? 'observation' : null;
  if (!n) return { bias: 0, n: 0, level, dry, applied: false, coherent: true };
  const errs = inf.map(r => r.kind === 'ice' ? Math.min(0, -0.3 - r.Tr) : Math.max(0, 0.5 - r.Tr));
  const coherent = !(errs.some(e => e > 0) && errs.some(e => e < 0));
  const mean = errs.reduce((a, b) => a + b, 0) / n;
  const proposed = Math.round(clamp(mean * n / (n + 2), -3, 3) * 10) / 10;
  const applied = n >= CALIB_MIN && coherent && proposed !== 0;
  return { bias: applied ? proposed : 0, proposed, n, level, dry, applied, coherent };
}

/* ===================== BASE PNEUS + DÉCODAGE AUTOMATIQUE ===================== */
// Catégories au niveau du modèle (type, 3PMSF, usage). Les étiquettes UE dépendent de la dimension : non stockées.
const TIRE_DB = [
  ['Michelin', 'Pilot Sport 4S', 'summer', 0, 'Été ultra-haute performance (UHP), sportive'],
  ['Michelin', 'Pilot Sport 5', 'summer', 0, 'Été sport'],
  ['Michelin', 'Primacy 4+', 'summer', 0, 'Été confort / longévité'],
  ['Michelin', 'CrossClimate 2', 'allseason', 1, '4 saisons 3PMSF, orienté été'],
  ['Michelin', 'Pilot Alpin 5', 'winter', 1, 'Hiver performance'],
  ['Michelin', 'Alpin 6', 'winter', 1, 'Hiver tourisme'],
  ['Goodyear', 'UltraGrip Performance 3', 'winter', 1, 'Hiver performance (gamme 2022)'],
  ['Goodyear', 'UltraGrip 9+', 'winter', 1, 'Hiver tourisme'],
  ['Goodyear', 'Vector 4Seasons Gen-3', 'allseason', 1, '4 saisons 3PMSF'],
  ['Goodyear', 'Eagle F1 Asymmetric 6', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Goodyear', 'Eagle F1 Asymmetric 5', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Goodyear', 'EfficientGrip Performance 2', 'summer', 0, 'Été tourisme'],
  ['Continental', 'SportContact 7', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Continental', 'PremiumContact 7', 'summer', 0, 'Été tourisme premium'],
  ['Continental', 'AllSeasonContact 2', 'allseason', 1, '4 saisons 3PMSF'],
  ['Continental', 'WinterContact TS 870', 'winter', 1, 'Hiver tourisme'],
  ['Continental', 'WinterContact TS 870 P', 'winter', 1, 'Hiver performance'],
  ['Bridgestone', 'Potenza Sport', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Bridgestone', 'Turanza 6', 'summer', 0, 'Été tourisme'],
  ['Bridgestone', 'Turanza All Season 6', 'allseason', 1, '4 saisons 3PMSF'],
  ['Bridgestone', 'Weather Control A005 Evo', 'allseason', 1, '4 saisons 3PMSF'],
  ['Bridgestone', 'Blizzak LM005', 'winter', 1, 'Hiver tourisme'],
  ['Pirelli', 'P Zero', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Pirelli', 'Cinturato P7', 'summer', 0, 'Été tourisme'],
  ['Pirelli', 'Cinturato All Season SF3', 'allseason', 1, '4 saisons 3PMSF'],
  ['Pirelli', 'Sottozero 3', 'winter', 1, 'Hiver performance'],
  ['Hankook', 'Ventus S1 evo3', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Hankook', 'Kinergy 4S2', 'allseason', 1, '4 saisons 3PMSF'],
  ['Hankook', 'Winter i*cept RS3', 'winter', 1, 'Hiver tourisme'],
  ['Dunlop', 'Sport Maxx RT2', 'summer', 0, 'Été ultra-haute performance (UHP)'],
  ['Dunlop', 'Winter Sport 5', 'winter', 1, 'Hiver performance']
].map(([brand, model, type, pmsf, cat]) => ({ brand, model, type, pmsf: !!pmsf, cat, sizes: {}, tier: '' }));
let TIRE_DB_META = { version: 0, updated: null, sizes: {}, count: TIRE_DB.length, source: 'intégrée' };
const sizeKey = s => { const d = decodeSize(s); return d ? `${d.w}/${d.ar} R${d.rim}` : null; };
// charge une base JSON (fichier publié) : remplace la liste intégrée si elle est valide
function loadTireDB(js, source) {
  if (!js || !Array.isArray(js.tires) || js.tires.length < 5) return false;
  const list = js.tires.filter(x => x && x.b && x.m && ['summer', 'winter', 'allseason'].includes(x.t))
    .map(x => ({ brand: x.b, model: x.m, type: x.t, pmsf: x.p == null ? null : !!x.p, cat: x.c || '', sizes: x.s || {}, variants: x.v && typeof x.v === 'object' && !Array.isArray(x.v) ? x.v : {}, tier: x.tier || '', added: x.a || null, year: x.y || null,
      labels: x.e && typeof x.e === 'object' && !Array.isArray(x.e) ? x.e : {}, guessed: !!x.q }));
  if (list.length < 5) return false;
  TIRE_DB.length = 0; list.forEach(x => TIRE_DB.push(x));
  TIRE_DB_META = { version: js.version || 0, updated: js.updated || null, sizes: js.sizes || {}, count: list.length, source: source || 'fichier', note: js.note || '',
    labels: js.labels && typeof js.labels === 'object' ? { source: String(js.labels.source || ''), fetched: js.labels.fetched || null } : null };
  return true;
}
function findTire(brand, model) {
  const b = normTxt(brand), raw = String(model || ''), m = normTxt(raw.replace(/\(.*?\)/g, '')), mFull = normTxt(raw);
  if (!m) return null;
  const pool = TIRE_DB.filter(t => !b || normTxt(t.brand) === b);
  const exact = pool.find(t => normTxt(t.model) === mFull || normTxt(t.model) === m || normTxt(t.model.replace(/\(.*?\)/g, '')) === m);
  if (exact) return exact;
  // sinon le préfixe le plus long (évite de confondre « Pilot Sport 4 » et « Pilot Sport 4S »)
  return pool.filter(t => m.startsWith(normTxt(t.model.replace(/\(.*?\)/g, '')))).sort((x, y) => y.model.length - x.model.length)[0] || null;
}
// Fiche SAP de la dimension exacte ; distincte du DOT, des mesures et du pneu actuellement monté.
function tirePlanVariant(car, plan) {
  if (!plan || !plan.brand || !plan.model) return null;
  const db = findTire(plan.brand, plan.model);
  const k = sizeKey(plan.size || (car && car.tire && car.tire.size) || '');
  return db && db.type === 'winter' && k && db.variants ? db.variants[k] || null : null;
}
const SRC_TXT = { 'vérifié': 'dimension vérifiée', catalogue: 'vu au catalogue pour ce véhicule', gamme: 'gamme du fabricant, à confirmer à l’achat', eprel: 'registre européen EPREL (étiquette officielle)' };
// Étiquette UE d'une variante (registre EPREL, champ e de tiredb.json) : « indices|conso|mouillé|dB|classe bruit|3PMSF|glace|n° EPREL ».
function tireLabel(v) {
  const p = String(v || '').split('|'); if (p.length < 8 || !/^[A-E]$/.test(p[1]) || !/^[A-E]$/.test(p[2])) return null;
  const d = decodeSize('000/00 R00 ' + p[0].replace(/[()]/g, ''));
  return { idx: p[0], li: d ? d.li : null, si: d ? d.si : null, xl: /\b(XL|RF)\b/.test(p[0]), energy: p[1], wet: p[2], db: p[3] === '' ? null : +p[3], noise: p[4] || null,
    snow: p[5] === '1', ice: p[6] === '1', eprel: p[7] || null };
}
// Étiquettes d'un modèle dans une dimension, meilleures d'abord (mouillé, puis consommation).
function tireLabels(db, k) { return db && db.labels && k && Array.isArray(db.labels[k]) ? db.labels[k].map(tireLabel).filter(Boolean) : []; }
function compatible(car) {
  const k = sizeKey(car.tire.size || (car.sets && car.sets.summer && car.sets.summer.size) || '');
  return k ? TIRE_DB.filter(t => t.sizes && t.sizes[k]) : [];
}
const LOAD_KG = { 60: 250, 61: 257, 62: 265, 63: 272, 64: 280, 65: 290, 66: 300, 67: 307, 68: 315, 69: 325, 70: 335, 71: 345, 72: 355, 73: 365, 74: 375, 75: 387, 76: 400, 77: 412, 78: 425, 79: 437, 80: 450, 81: 462, 82: 475, 83: 487, 84: 500, 85: 515, 86: 530, 87: 545, 88: 560, 89: 580, 90: 600, 91: 615, 92: 630, 93: 650, 94: 670, 95: 690, 96: 710, 97: 730, 98: 750, 99: 775, 100: 800, 101: 825, 102: 850, 103: 875, 104: 900, 105: 925, 106: 950, 107: 975, 108: 1000, 109: 1030, 110: 1060 };
const SPEED_KMH = { L: 120, M: 130, N: 140, P: 150, Q: 160, R: 170, S: 180, T: 190, U: 200, H: 210, V: 240, W: 270, Y: 300 };
function decodeSize(size) {
  const s = String(size || '').toUpperCase(), m = /(\d{3})\s*\/\s*(\d{2})\s*(ZR|R)?\s*(\d{2})(?:\s*\(?\s*(\d{2,3})\s*([A-Z])\s*\)?)?/.exec(s);
  if (!m) return null;
  const w = +m[1], ar = +m[2], rim = +m[4], side = Math.round(w * ar / 100), dia = Math.round(rim * 25.4 + 2 * side);
  const li = m[5] ? +m[5] : null, si = m[6] || null;
  return { w, ar, rim, side, dia, zr: m[3] === 'ZR', li, kg: li != null ? LOAD_KG[li] || null : null, si, kmh: si ? SPEED_KMH[si] || null : null,
    xl: /\bXL\b|EXTRA\s*LOAD|REINF/.test(s), fp: /\bFP\b|\bMFS\b|\bFR\b/.test(s), rf: /\bRFT\b|\bROF\b|RUN\s*FLAT|\bSSR\b/.test(s) };
}
function dotTxt(dot, nowStr) {
  const m = /^(\d{2})(\d{2})$/.exec(String(dot || '').trim()); if (!m) return null;
  const age = dotAge(dot, nowStr);
  return `DOT ${dot} = semaine ${+m[1]} de 20${m[2]}${age != null ? ` (${(Math.round(age * 10) / 10).toFixed(1).replace('.', ',')} ans)` : ''}`;
}
// fiche automatique : décodage dimension + DOT + base de modèles
function tireSheet(tire, nowStr) {
  const out = [], d = decodeSize(tire.size), db = findTire(tire.brand, tire.model);
  if (db) { const k = sizeKey(tire.size), src = k && db.sizes ? db.sizes[k] : null;
    out.push(`${db.brand} ${db.model} : ${db.cat}${db.pmsf === true ? ' · marquage 3PMSF (flocon)' : db.pmsf === false ? ' · sans 3PMSF' : ' · 3PMSF à vérifier sur le flanc'}${db.tier ? ' · gamme ' + db.tier : ''}${src ? ' · ' + (SRC_TXT[src] || src) : ''}`); }
  if (db && d) {   // étiquette UE de la variante exacte (registre EPREL), sinon rien : jamais une autre variante présentée comme la sienne
    const L = tireLabels(db, sizeKey(tire.size)).find(l => l.li === d.li && l.si === d.si && (!d.xl || l.xl));
    if (L) out.push(`Étiquette UE (EPREL${L.eprel ? ' ' + L.eprel : ''}) : adhérence sur mouillé ${L.wet} · consommation ${L.energy}${L.db != null ? ` · bruit ${L.db} dB${L.noise ? ' (' + L.noise + ')' : ''}` : ''}${L.snow ? ' · 3PMSF' : ''}${L.ice ? ' · glace' : ''}`);
  }
  if (d) {
    out.push(`Largeur ${d.w} mm · flanc ${d.side} mm (${d.ar} %) · jante ${d.rim}" · diamètre ≈ ${d.dia} mm`);
    const idx = [];
    if (d.li != null) idx.push(`charge ${d.li} = ${d.kg ? d.kg + ' kg par pneu' : 'indice inconnu'}`);
    if (d.si) idx.push(`vitesse ${d.si} = ${d.kmh ? d.kmh + ' km/h' : 'au-delà de 240 km/h'}`);
    if (idx.length) out.push(idx.join(' · '));
    const fl = []; if (d.xl) fl.push('Extra Load (renforcé)'); if (d.zr) fl.push('ZR (> 240 km/h)'); if (d.fp) fl.push('protège-jante'); if (d.rf) fl.push('roulage à plat');
    if (fl.length) out.push(fl.join(' · '));
  }
  const dt = dotTxt(tire.dot, nowStr); if (dt) out.push(dt);
  return { lines: out, db };
}

/* ===================== RECALAGE PAR OBSERVATION RÉELLE (station METAR) ===================== */
// La mesure de la station corrige l'heure en cours, puis l'écart s'estompe sur 6 h (température, rosée)
// et sur 3 h pour la visibilité (brouillard observé).
function applyObs(model, stations, maxKm) {
  if (!model || model.nowI < 0 || !stations) return null;
  const loc = model.loc || {}, now = Date.now();
  let best = null;
  Object.values(stations).forEach(s => {
    if (!s || !s.last || s.last.T == null || loc.lat == null) return;
    const d = distKm(loc, s), age = (now - Date.parse(s.last.t)) / 60000;
    if (d <= (maxKm || 35) && age >= -10 && age <= 100 && (!best || d < best.d)) best = { s, d, age };
  });
  if (!best) return null;
  const o = best.s.last, hs = model.hs, i0 = model.nowI, x0 = hs[i0];
  if (!x0 || x0.T == null) return null;
  const dT = o.T - x0.T, dTd = o.Td != null && x0.Td != null ? o.Td - x0.Td : 0;
  for (let k = 0; k <= 6; k++) { const x = hs[i0 + k]; if (!x || x.T == null) continue; const w = 1 - k / 7; x.T = Math.round((x.T + dT * w) * 10) / 10; if (x.Td != null) x.Td = Math.round((x.Td + dTd * w) * 10) / 10; }
  let visAdj = false;
  if (o.vis != null && (x0.vis == null || o.vis < x0.vis)) {
    for (let k = 0; k <= 3; k++) { const x = hs[i0 + k]; if (!x) continue; const w = 1 - k / 4, mv = x.vis != null ? x.vis : 20000; x.vis = Math.round(o.vis * w + mv * (1 - w)); }
    visAdj = true;
  }
  if (/FG/.test(o.wx || '') && x0.code !== 45 && x0.code !== 48) x0.code = (o.T <= 0 ? 48 : 45);
  hs.forEach((x, i) => { x.Tr = estRoad(hs, i); }); hs.forEach((x, i) => { x.ice = iceRisk(hs, i); });
  model.cur.Tr = hs[i0].Tr; model.cur.ice = hs[i0].ice; model.cur.vis = hs[i0].vis; model.cur.Td = hs[i0].Td;
  return { id: best.s.id, name: best.s.name, dist: best.d, age: Math.round(best.age), T: o.T, Td: o.Td, vis: o.vis, wx: o.wx, wind: o.wind, gust: o.gust, qnh: o.qnh, t: o.t, dT, visAdj, raw: o.raw };
}
const WX_FR = { FG: 'brouillard', BR: 'brume', FZFG: 'brouillard givrant', RA: 'pluie', DZ: 'bruine', SN: 'neige', SHRA: 'averses', TS: 'orage', HZ: 'brume sèche', FZRA: 'pluie verglaçante', FZDZ: 'bruine verglaçante', MIFG: 'brouillard mince', BCFG: 'bancs de brouillard', PRFG: 'brouillard partiel' };
const wxFr = s => String(s || '').split(' ').filter(Boolean).map(t => { const k = t.replace(/^[-+]|^VC/, ''); return (t[0] === '-' ? 'faible ' : t[0] === '+' ? 'fort ' : '') + (WX_FR[k] || WX_FR[k.slice(2)] || t); }).join(', ');

/* ===================== MÉTÉO SEULE : UV, QUALITÉ DE L'AIR, POLLENS ===================== */
// UV : échelle OMS
const UV_LV = [[0, 'Faible', 0], [3, 'Modéré', 1], [6, 'Élevé', 2], [8, 'Très élevé', 3], [11, 'Extrême', 3]];
function uvInfo(u) {
  if (u == null || isNaN(u)) return null;
  let r = UV_LV[0]; UV_LV.forEach(x => { if (u >= x[0]) r = x; });
  const tip = r[2] === 0 ? 'Pas de protection nécessaire' : r[2] === 1 ? 'Lunettes, crème si exposition longue' : r[2] === 2 ? 'Crème, lunettes, chapeau, ombre aux heures centrales' : 'Éviter le soleil de 12 h à 16 h, protection maximale';
  return { v: Math.round(u * 10) / 10, name: r[1], lv: r[2], tip };
}
// indice européen de qualité de l'air (EEA)
const AQI_LV = [[0, 'Bon', 0], [20, 'Correct', 0], [40, 'Moyen', 1], [60, 'Médiocre', 2], [80, 'Très médiocre', 3], [100, 'Extrêmement médiocre', 3]];
function aqiInfo(a) {
  if (a == null || isNaN(a)) return null;
  let r = AQI_LV[0]; AQI_LV.forEach(x => { if (a >= x[0]) r = x; });
  return { v: Math.round(a), name: r[1], lv: r[2] };
}
// pollens (grains/m³) : seuils indicatifs, arbres plus émissifs que les herbacées
const POLLENS = [
  { k: 'birch_pollen', name: 'Bouleau', th: [1, 10, 50, 200] },
  { k: 'alder_pollen', name: 'Aulne', th: [1, 10, 50, 200] },
  { k: 'olive_pollen', name: 'Olivier', th: [1, 10, 50, 200] },
  { k: 'grass_pollen', name: 'Graminées', th: [1, 5, 20, 50] },
  { k: 'mugwort_pollen', name: 'Armoise', th: [1, 5, 20, 50] },
  { k: 'ragweed_pollen', name: 'Ambroisie', th: [1, 5, 20, 50] }
];
const POL_NAME = ['Nul', 'Faible', 'Modéré', 'Élevé', 'Très élevé'];
function pollenLv(p, v) { if (v == null || isNaN(v)) return null; let l = 0; p.th.forEach((t, i) => { if (v >= t) l = i + 1; }); return l; }
// synthèse air + pollens : valeur actuelle et pic des 24 prochaines heures
function airSummary(js, nowStr) {
  if (!js || !js.hourly || !js.hourly.time) return null;
  const H = js.hourly, t = H.time, c = js.current || {};
  const now = (nowStr || '').slice(0, 13) + ':00'; let i0 = t.findIndex(x => x >= now); if (i0 < 0) i0 = 0;
  const win = k => (H[k] || []).slice(i0, i0 + 24).map(num).filter(v => v != null);
  const peak = k => { const a = win(k); return a.length ? Math.max(...a) : null; };
  const peakAt = k => { const a = (H[k] || []).slice(i0, i0 + 24); let b = -1, bi = -1; a.forEach((v, j) => { if (v != null && v > b) { b = v; bi = j; } }); return bi >= 0 ? t[i0 + bi].slice(11, 16) : null; };
  const cur = k => num(c[k]) ?? num((H[k] || [])[i0]);
  const pol = POLLENS.map(p => { const v = cur(p.k), pk = peak(p.k); return { ...p, v, pk, lv: pollenLv(p, v), pkLv: pollenLv(p, pk) }; });
  const anyPol = pol.some(p => p.v != null || p.pk != null);
  return {
    aqi: aqiInfo(cur('european_aqi')), aqiPk: aqiInfo(peak('european_aqi')), aqiPkAt: peakAt('european_aqi'),
    pm25: cur('pm2_5'), pm10: cur('pm10'), o3: cur('ozone'), no2: cur('nitrogen_dioxide'),
    pol, anyPol, polMax: anyPol ? Math.max(...pol.map(p => Math.max(p.lv || 0, p.pkLv || 0))) : null
  };
}

/* ===================== TRAJETS AGENDA : météo le long de l'itinéraire ===================== */
// points du trajet : départ (f = 0), points intermédiaires de la route, arrivée (f = 1)
function legPoints(leg) {
  return [{ f: 0, lat: leg.from.lat, lon: leg.from.lon, km: 0, name: leg.from.city || leg.from.label || null }, ...(leg.pts || []), { f: 1, lat: leg.to.lat, lon: leg.to.lon, km: leg.km, name: leg.to.city || leg.to.label || null }];
}
// séquence horaire : chaque point est pris à l'heure où on y passe (départ + fraction × durée)
function legSeq(models, pts, dep, min) {
  const seq = [];
  pts.forEach((p, k) => {
    const m = models[k]; if (!m) return;
    const t = addMin(dep, Math.round(p.f * (min || 0))), i = m.byTime.get(t.slice(0, 13) + ':00');
    if (i != null) seq.push({ hs: m.hs, i, f: p.f, t, k, km: p.km, name: p.name, lat: p.lat, lon: p.lon, elev: m.payload && Number.isFinite(m.payload.elevation) ? m.payload.elevation : null });
  });
  return seq;
}
// point le plus délicat du trajet (verdict pneus, verglas, brouillard, chaussée)
function legCritical(seq, cars) {
  let best = null;
  seq.forEach(q => {
    const x = q.hs[q.i], lv = cars.map(c => hourVerdict(c, q.hs, q.i)).filter(Boolean).reduce((a, b) => Math.max(a, b.level), 0);
    const ice = x.ice ? x.ice.level || 0 : 0, fog = x.vis != null && x.vis < 1000, sc = lv * 100 + ice * 20 + (fog ? 15 : 0) + (x.Tr != null && x.Tr < 2 ? 5 : 0) + ((x.P || 0) >= 1 ? 5 : 0);
    if (!best || sc > best.sc) best = { q, x, lv, ice, fog, sc };
  });
  return best;
}

return { makeModel, mergeArome, seqOf, summarize, windowAssess, LV, ICE_LV, TYPE_LABEL, f1, f0, addMin, toMin, commuteOff, fmtDay };
})();
async function model(E, loc) {
  const base = await getJSON(urlBase(loc));
  let ar = null; try { ar = await getJSON(urlArome(loc)); } catch (e) { ar = null; }
  return E.makeModel(E.mergeArome(base, ar), 'live', loc);
}
const COL = { bg: new Color('#080c11'), fg: new Color('#e9eff6'), mute: new Color('#9aa9bb'), acc: new Color('#62c7f0'),
  lv: [new Color('#2fcf7a'), new Color('#f2c230'), new Color('#ff8c2b'), new Color('#ff4a4a')] };

async function build() {
  const w = new ListWidget(); w.backgroundColor = COL.bg; w.url = SITE; w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  try {
    if (!E) throw new Error('Moteur absent : recopiez le script du widget depuis l’application.');
    const [mA, mB] = await Promise.all([model(E, CFG.home), model(E, CFG.work)]);
    const now = mA.nowStr, x = mA.hs[mA.nowI];
    // départ : prochain matin de trajet domicile-travail (télétravail et repos sautés)
    const today = now.slice(0, 10), off = E.commuteOff(today, CFG.dep, now.slice(11, 16), CFG.days) ?? 0;
    const dep = E.addMin(today + 'T00:00', off * 1440 + E.toMin(CFG.dep)), arr = E.addMin(dep, CFG.durMin);
    const seq = []; for (let t = dep.slice(0, 13) + ':00'; t <= arr.slice(0, 13) + ':00'; t = E.addMin(t, 60)) {
      const a = mA.byTime.get(t), b = mB.byTime.get(t); if (a != null) seq.push({ hs: mA.hs, i: a }); if (b != null) seq.push({ hs: mB.hs, i: b }); }
    const sum = E.summarize(seq);
    const h = w.addStack(); h.centerAlignContent();
    const t1 = h.addText('RACE CONTROL'); t1.font = Font.heavySystemFont(12); t1.textColor = COL.acc;
    h.addSpacer();
    const t2 = h.addText(`${E.f1(x.T)} °C · chaussée ${E.f1(x.Tr)} °C`); t2.font = Font.mediumMonospacedSystemFont(11); t2.textColor = COL.fg;
    w.addSpacer(4);
    const sub = w.addText(`Départ ${dep.slice(11, 16)} ${off === 0 ? 'aujourd’hui' : off === 1 ? 'demain' : E.fmtDay(dep.slice(0, 10))} · min ${E.f1(sum.Tmin)} °C · verglas ${E.ICE_LV[sum.iceLevel || 0].toLowerCase()}${sum.visMin != null && sum.visMin < 1000 ? ' · brouillard ' + E.f0(sum.visMin) + ' m' : ''}`);
    sub.font = Font.systemFont(11); sub.textColor = COL.mute; sub.lineLimit = 2;
    w.addSpacer(6);
    CFG.cars.forEach(car => {
      if (car.tire.type === 'none') { const r = w.addStack(); r.spacing = 8; const d = r.addText('◌'); d.font = Font.boldSystemFont(16); d.textColor = COL.mute;
        const n = r.addText(`${car.short} · en attente de pneus`); n.font = Font.semiboldSystemFont(13); n.textColor = COL.mute; w.addSpacer(3); return; }
      const wa = E.windowAssess(car, seq, 'trip'); if (!wa) return;
      const r = w.addStack(); r.centerAlignContent(); r.spacing = 8;
      const dot = r.addText('●'); dot.font = Font.boldSystemFont(16); dot.textColor = COL.lv[wa.level];
      const nm = r.addText(`${car.short} · ${E.TYPE_LABEL[car.tire.type]}`); nm.font = Font.semiboldSystemFont(13); nm.textColor = COL.fg; nm.lineLimit = 1;
      r.addSpacer();
      const sc = r.addText(`${E.LV[wa.level].name} ${wa.score}`); sc.font = Font.heavyMonospacedSystemFont(13); sc.textColor = COL.lv[wa.level];
      w.addSpacer(3);
    });
    w.addSpacer();
    const f = w.addText(`MAJ ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · Open-Meteo / AROME · indice d’aide à la décision`);
    f.font = Font.systemFont(9); f.textColor = COL.mute;
  } catch (e) {
    const t = w.addText('Météo indisponible'); t.font = Font.boldSystemFont(14); t.textColor = COL.fg;
    const d = w.addText(String(e && e.message || e)); d.font = Font.systemFont(10); d.textColor = COL.mute;
  }
  return w;
}
const widget = await build();
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
