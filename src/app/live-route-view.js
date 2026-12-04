// @include app/live-route-core.js
// @include app/live-route-style.js
// @include app/live-broadcast-view.js
/* Adaptateur de lecture du contexte partagé. La carte ne pilote ni l'agenda,
 * ni la destination, ni le watch GPS, ni les requêtes Route Radar/DATEX. */
const GARAGE_LIVE = { root: null, trip: null, car: null, context: null, route: null, fallback: null, requested: false,
  map: null, marker: null, progress: null, weatherLayer: null, roadLayer: null, signature: null, carId: null,
  observer: null, visible: false, generation: 0, timer: null, raf: null, playing: false, frame: null,
  fraction: 0, time: 0, mode: 'estimate', compact: false, lastGood: null, gps: null, resumeAfter: 0, suspended: false, media: null };
function garageLiveHtml() {
  return '<section id="garageLiveRoute" aria-label="TRAJET EN DIRECT · cockpit du trajet" data-mode="estimate" data-live="false" data-compact="false">' +
    '<div class="lr-top"><b class="lr-title">TRAJET EN DIRECT</b><span class="lr-mode" role="status">ESTIMÉE · PRÉPARATION</span></div>' +
    '<p class="lr-signal" data-lr-value="signal" role="status">POSITION ESTIMÉE · aucune position réelle suivie.</p>' +
    '<div class="lr-hud"><div><small>DISTANCE RESTANTE</small><b data-lr-value="distance">—</b><small>km · estimation du tracé</small></div>' +
    '<div><small data-lr-value="eta-label">ARRIVÉE PRÉVUE</small><b data-lr-value="eta">—</b><small>trafic non inclus</small></div>' +
    '<div><small data-lr-value="progress-label">PARCOURS SIMULÉ</small><b data-lr-value="percent">—</b><small data-lr-value="sector">secteurs de distance</small></div></div>' +
    '<div class="lr-f1" aria-label="Départ et télémétrie prévus, jamais mesurés">' +
    '<div class="lr-lights" data-on="0" role="img" aria-label="Feux de départ : 0 allumé sur 5"><i></i><i></i><i></i><i></i><i></i></div>' +
    '<div class="lr-f1-grid"><div><small data-lr-value="start-label">DÉPART PRÉVU</small><b data-lr-value="start">—</b></div>' +
    '<div><small>VITESSE PRÉVUE</small><b data-lr-value="speed">—</b><small>km/h · moyenne du tronçon</small></div>' +
    '<div><small>PK</small><b data-lr-value="pk">—</b><small>km depuis le départ</small></div></div></div>' +
    '<div class="lr-map-shell"><div class="lr-map" role="region" aria-label="Carte routière interactive du trajet"></div>' +
    '<p class="lr-map-note" role="status">Carte chargée à l’approche de ce panneau.</p></div>' +
    '<div class="lr-sectors" aria-label="Trois secteurs de distance égale"><span>S1 · DÉPART<i data-lr-value="s1">—</i></span><span>S2 · PARCOURS<i data-lr-value="s2">—</i></span><span>S3 · ARRIVÉE<i data-lr-value="s3">—</i></span></div>' +
    '<div class="lr-actions"><button type="button" class="btn sm" data-lr="estimate" aria-pressed="true">Position estimée</button>' +
    '<button type="button" class="btn sm" data-lr="simulation" aria-pressed="false">Simulation</button>' +
    '<button type="button" class="btn sm" data-lr="gps" aria-pressed="false">GPS LIVE</button>' +
    '<button type="button" class="btn sm" data-lr="play" disabled>Lire ▶</button>' +
    '<button type="button" class="btn sm" data-lr="fit">Recentrer</button>' +
    '<button type="button" class="btn sm" data-lr="compact" aria-pressed="false">Vue compacte</button></div>' +
    '<label class="lr-scrub" for="garageRouteTime">Chronologie simulée · <span data-lr-value="pace">allure moyenne</span><input id="garageRouteTime" type="range" min="0" max="1000" step="1" value="0" disabled></label>' +
    '<p class="lr-clock" data-lr-value="clock">Durée et passage à confirmer.</p>' +
    '<div class="lr-weather"><b data-lr-value="weather">PRÉVISIONS PONCTUELLES</b><span data-lr-value="weather-detail">Les points météo disponibles apparaîtront sur le parcours.</span></div>' +
    '<p class="lr-trust" data-lr-value="gps-trust">Estimation indépendante de la position réelle.</p>' +
    '<p class="lr-trust" data-lr-value="road">Circulation : couverture partielle, selon les sources disponibles.</p>' +
    '<p class="lr-trust">Carte OSRM · trois secteurs de distance égale, temps de secteur prévus et jamais mesurés. Position estimée = départ prévu + vitesse prévue par tronçon, sans GPS. Le suivi nécessite l’app ouverte. Manipulations à l’arrêt ou par un passager.</p></section>';
}
// Signal d'état indépendant des calculs GPS : aucune donnée de mouvement inventée.
function garageLiveSignal(simulated, gps, lastGood, est) {
  if (simulated) return { kind: 'simulation', text: 'SIMULATION · lecture fictive du parcours, sans position GPS réelle.' };
  if (est) return est.valid ? { kind: 'estimate', text: 'POSITION ESTIMÉE · d’après le départ prévu et ' +
    (est.source === 'osrm' ? 'la vitesse prévue par tronçon (OSRM)' : 'une allure moyenne (profil OSRM absent)') + ' · aucune position GPS réelle.' } :
    { kind: 'unavailable', text: 'ESTIMATION INDISPONIBLE · ' + est.reason + ' · aucun véhicule placé.' };
  if (gps && gps.valid) return { kind: 'active', text: 'GPS ACTIF · position validée sur le tracé, actualisation tant que la page reste ouverte.' };
  const reason = gps && gps.reason || 'Position indisponible';
  if (reason === 'Position non actualisée' || reason === 'Déplacement GPS à confirmer')
    return { kind: 'stale', text: 'GPS À ACTUALISER · ' + (lastGood ? 'dernière position figée ; ' : '') + 'distance et ETA courantes masquées.' };
  return { kind: 'unavailable', text: 'GPS INDISPONIBLE OU À CONFIRMER · ' + reason + ' · aucune progression réelle déduite.' };
}
function garageLiveText(selector, value) {
  const node = GARAGE_LIVE.root && GARAGE_LIVE.root.querySelector(selector);
  if (node && node.textContent !== value) node.textContent = value;
}
function garageLiveData(key, value) {
  const root = GARAGE_LIVE.root, text = String(value);
  if (root && root.dataset[key] !== text) root.dataset[key] = text;
}
function garageLiveContext(t) {
  if (!t) return null;
  const l = t.planL || (!t.running && t.l), p = x => x ? [x.lat, x.lon] : null;
  return JSON.stringify([t.key, t.to, !!(t.originPending || t.destinationPending || t.l && t.l.originPending),
    p(l && l.from || t.td && t.td.LA), p(l && l.to || t.l && t.l.to || t.td && t.td.LB)]);
}
function garageLivePause() {
  const s = GARAGE_LIVE;
  if (s.raf != null) cancelAnimationFrame(s.raf);
  s.raf = null; s.frame = null; s.playing = false;
  garageLiveText('[data-lr=play]', 'Lire ▶');
}
function garageLiveRemoveMap() {
  const s = GARAGE_LIVE;
  if (s.map) s.map.remove();
  s.map = s.marker = s.progress = s.weatherLayer = s.roadLayer = null;
  s.signature = s.carId = null;
}
function garageLiveDetach() {
  const s = GARAGE_LIVE;
  garageLivePause(); clearTimeout(s.timer); s.timer = null;
  if (s.observer) s.observer.disconnect();
  s.observer = null; s.visible = false; s.generation++;
  garageLiveRemoveMap();
  s.root = s.trip = s.car = s.route = s.fallback = s.context = s.lastGood = s.gps = null;
  s.requested = false; s.fraction = 0; s.time = 0; s.mode = 'estimate'; s.resumeAfter = 0;
}
function garageLiveAllowed() {
  return !!(GARAGE_LIVE.root && GARAGE_LIVE.root.isConnected && GARAGE_LIVE.visible &&
    !GARAGE_LIVE.suspended && !document.hidden && UI.view === 'live' && !LOCKED());
}
function garageLiveRadar() {
  const t = GARAGE_LIVE.trip, sourceFor = garageWeatherSources(), sources = [];
  for (const q of t && t.seq || []) {
    if (!q || !Array.isArray(q.hs)) continue;
    const source = sourceFor(q);
    if (source && !sources.some(s => s.hs === q.hs)) sources.push({ hs: q.hs, at: source.at, mode: source.mode });
  }
  return RouteRadar.snapshot({ trip: t, sources, offline: offlineNow(), now: Date.now() });
}
function garageLivePose() {
  const s = GARAGE_LIVE, active = !!(s.trip && LIVE.key === s.trip.key && LIVE.phase === 'active' &&
    (s.trip.running || APP_CONTEXT.snapshot.activeTrip && APP_CONTEXT.snapshot.activeTrip.key === s.trip.key));
  // L'effacement/désactivation canonique du GPS vaut aussi pour la dernière
  // position affichée ici ; seule une perte temporaire garde un repère figé.
  if (!S.gpsAuto || !FIX || DEMO.on) s.lastGood = null;
  if (active) { s.mode = 'gps'; garageLivePause(); }
  s.gps = LiveRoute.gps({ route: s.route, fix: FIX, previous: s.lastGood, now: Date.now(),
    floor: Math.max(appGpsFloor(), s.resumeAfter), enabled: !!S.gpsAuto, active, held: PLACE_HOLD || !!PLACE_PENDING,
    hidden: document.hidden || s.suspended, locked: LOCKED(), demo: DEMO.on });
  if (s.gps.valid) s.lastGood = s.gps;
  const simulated = s.mode === 'simulation', estimated = s.mode === 'estimate';
  const est = estimated ? LiveRoute.estimate(s.route, garageLiveClock(s.trip, s.route)) : null;
  const fraction = simulated ? s.fraction : estimated ? est.fraction : s.gps.valid ? s.gps.fraction : null;
  return { active, simulated, estimated, est, fraction, time: simulated ? s.time : est && est.valid ? est.time : null,
    pose: simulated ? LiveRoute.at(s.route, fraction) : estimated ? est.valid ? est : null : s.gps.valid ? s.gps : s.lastGood };
}
// Heures de trajet = heure murale de Paris (convention de l'app) : départ et instant courant dans le même repère, à la seconde.
function garageLiveClock(t, r) {
  const now = Date.now(), dep = t && typeof t.dep === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(t.dep) ? tsToDate(t.dep.slice(0, 16)).getTime() : NaN;
  return { dep, now: tsToDate(localTs(now)).getTime() + now % 60000, minutes: r && r.min };
}
function garageLiveDuration(min) {
  const sec = Math.max(0, Math.round(min * 60)), h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
  return h ? h + ' h ' + String(m).padStart(2, '0') + ' min' : m + ' min ' + String(sec % 60).padStart(2, '0') + ' s';
}
function garageLiveChrono(sec) {
  const x = Math.max(0, Math.round(sec)), h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60);
  return h ? h + ' h ' + String(m).padStart(2, '0') : String(m).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
}
function garageLiveRefresh() {
  const s = GARAGE_LIVE;
  if (!s.root || !s.trip) return;
  const state = garageLivePose(), t = s.trip, r = s.route, simulated = state.simulated, estimated = state.estimated, est = state.est;
  const startedAt = TRIPSTART && TRIPSTART.key === t.key ? TRIPSTART.at : LIVE.key === t.key && LIVE.manual || null;
  const m = LiveRoute.metrics(r, state.fraction, { simulated, now: Date.now(), startedAt, time: state.time });
  const value = (k, v) => garageLiveText('[data-lr-value="' + k + '"]', v);
  garageLiveData('mode', s.mode); garageLiveData('live', !simulated && !estimated && s.gps.valid); garageLiveData('compact', s.compact);
  const signal = garageLiveSignal(simulated, s.gps, s.lastGood, est);
  garageLiveData('signal', signal.kind);
  garageLiveText('[data-lr-value="signal"]', signal.text);
  const compact = s.root.querySelector('[data-lr=compact]');
  if (compact.getAttribute('aria-pressed') !== String(s.compact)) compact.setAttribute('aria-pressed', String(s.compact));
  garageLiveText('.lr-mode', simulated ? (DEMO.on ? 'DÉMO · ' : '') + 'SIMULATION · ' + (s.playing ? 'LECTURE ACCÉLÉRÉE' : 'PRÉPARATION') :
    estimated ? (DEMO.on ? 'DÉMO · ' : '') + 'ESTIMÉE · ' + (!est.valid ? 'INDISPONIBLE' : est.phase === 'pre' ? 'AVANT LE DÉPART' : est.phase === 'run' ? 'EN ROUTE' : 'ARRIVÉE') : s.gps.reason);
  value('distance', m.remaining == null ? '—' : f1(m.remaining));
  value('percent', m.percent == null ? '—' : m.percent + '%');
  value('progress-label', simulated ? 'PARCOURS SIMULÉ' : estimated ? 'PARCOURS ESTIMÉ' : r && r.remainingRoute ? 'TRACÉ RESTANT' : 'PARCOURS GPS');
  value('eta-label', simulated ? 'ARRIVÉE PRÉVUE' : estimated ? 'ARRIVÉE ESTIMÉE' : 'ETA ESTIMÉE');
  const planned = f => t.dep && r && r.min != null ? addMin(t.dep.slice(0, 16), Math.round(f * r.min)).slice(11, 16) : null;
  const eta = simulated ? t.arr && t.arr.slice(11, 16) : estimated ? est.valid && planned(1) :
    m.remainingMin == null ? null : addMin(localTs(Date.now()), Math.ceil(m.remainingMin)).slice(11, 16);
  value('eta', eta || '—');
  value('sector', m.sector == null ? estimated ? 'estimation indisponible' : 'position non actualisée' : 'secteur ' + m.sector + ' / 3');
  const elapsed = m.elapsed == null ? 'durée indisponible' : Math.floor(m.elapsed) + ' min ' + String(Math.floor(m.elapsed * 60) % 60).padStart(2, '0') + ' s';
  const passage = simulated && planned(s.time) ? ' · passage simulé ' + planned(s.time) : '';
  value('clock', estimated ? !est.valid ? est.reason + ' · position estimée indisponible.' :
    est.phase === 'pre' ? 'Départ prévu ' + t.dep.slice(11, 16) + ' · dans ' + garageLiveDuration(est.countdown / 60) :
      est.phase === 'run' ? 'Écoulé depuis le départ prévu · ' + elapsed + ' · estimation' : 'Arrivée estimée ' + (eta || '—') + ' · trajet prévu terminé' :
    (simulated ? 'Durée simulée · ' : 'Écoulé depuis le départ · ') + elapsed + passage);
  value('pace', r && r.profile ? 'vitesse prévue par tronçon (OSRM)' : 'allure moyenne');
  value('gps-trust', simulated ? 'Lecture accélérée ' + (r && r.profile ? 'selon la vitesse prévue par tronçon (OSRM)' : 'à allure moyenne') + ' · aucune position réelle simulée en mode GPS.' :
    estimated ? 'Estimation horaire, pas une position : un départ décalé, un arrêt ou un bouchon ne sont pas vus. Position réelle : GPS LIVE pendant le trajet.' : s.gps.valid ?
    'Relevé GPS · ±' + Math.round(s.gps.acc) + ' m · reçu il y a ' + Math.max(0, Math.floor((Date.now() - s.gps.ts) / 1000)) + ' s · position projetée sur le tracé.' :
    s.gps.reason + (s.lastGood ? ' · véhicule figé à la dernière position reçue.' : ' · aucune position affichée.'));
  s.root.querySelector('[data-lr=simulation]').disabled = state.active;
  s.root.querySelector('[data-lr=estimate]').disabled = state.active;
  for (const mode of ['gps', 'simulation', 'estimate']) {
    const node = s.root.querySelector('[data-lr=' + mode + ']'), pressed = String(s.mode === mode);
    if (node.getAttribute('aria-pressed') !== pressed) node.setAttribute('aria-pressed', pressed);
  }
  const play = s.root.querySelector('[data-lr=play]');
  play.disabled = !simulated || !r || !!(s.media && s.media.matches);
  garageLiveText('[data-lr=play]', s.playing ? 'Pause Ⅱ' : 'Lire ▶');
  const slider = s.root.querySelector('#garageRouteTime'); slider.disabled = !simulated || !r;
  // Commande grisée : dire pourquoi (aucun trajet tracé, mode GPS, animations réduites par l'appareil).
  const why = !r ? 'Aucun trajet tracé : disponible dès qu’un prochain trajet est connu' : !simulated ? 'Disponible en mode Simulation' : '';
  play.title = play.disabled ? why || 'Animation désactivée : réglage « Réduire les animations » de l’appareil' : '';
  slider.title = slider.disabled ? why : '';
  if (document.activeElement !== slider) slider.value = String(Math.round(s.time * 1000));
  const sectors = LiveRoute.sectors(r, r && r.min);
  s.root.querySelectorAll('.lr-sectors span').forEach((node, i) => {
    for (const [key, b] of Object.entries({ passed: m.sector != null && i + 1 < m.sector, current: i + 1 === m.sector }))
      if (node.dataset[key] !== String(b)) node.dataset[key] = String(b);
    value('s' + (i + 1), sectors ? '≈ ' + garageLiveDuration(sectors[i]) : '—');
  });
  garageLiveF1(state, planned);
  const radar = garageLiveRadar(), forecast = { ...radar, points: LiveRoute.forecasts(r, radar.points) }, next = LiveRoute.weather(forecast.points, state.fraction);
  value('weather', next ? (next.snow ? '🌨️ Neige prévue' : next.visibility != null && next.visibility < 1000 ? '🌫️ Visibilité réduite prévue' : next.rain > 0 ? '🌧️ Pluie prévue' : next.gust >= 40 ? '💨 Rafales prévues' : '⚠️ Vigilance prévue') : 'PRÉVISIONS PONCTUELLES');
  value('weather-detail', next ? 'Point de prévision proche du tracé · ' + (r ? 'dans ≈ ' + f1(Math.max(0, next.fraction - state.fraction) * r.km) + ' km · ' : '') +
    (next.time ? next.timeKind + ' ' + next.time.slice(11, 16) + ' · ' : '') + next.state + ' · ' + (next.age == null ? 'réception inconnue' : Math.floor(next.age) + ' min depuis réception') +
    (next.gap > 60 ? ' · point à ≈ ' + Math.round(next.gap) + ' m du tracé' : '') :
    state.fraction == null ? 'Position non actualisée : distance aux phénomènes non calculée.' : !forecast.points.length && radar.points.length ? 'Position des prévisions non comparable à ce tracé · voir les points météo ci-dessous.' :
      radar.points.length ? 'Aucun phénomène documenté aux points à venir · couverture ponctuelle, pas une mesure continue.' : 'Prévisions de trajet indisponibles · aucun phénomène inventé.');
  if (s.marker) {
    if (state.pose) {
      s.marker.setLatLng(state.pose.point); s.marker.setOpacity(1);
      const bearing = s.marker.getElement() && s.marker.getElement().querySelector('.lr-bearing');
      if (bearing) bearing.style.transform = 'rotate(' + (state.pose.bearing - 90) + 'deg)';
      if (s.progress) s.progress.setLatLngs([...r.pts.slice(0, state.pose.index), state.pose.point]);
    } else {
      s.marker.setOpacity(0);
      // Le marqueur Leaflet ne doit pas conserver une position GPS effacée.
      if (r) s.marker.setLatLng(r.pts[0]);
      if (s.progress) s.progress.setLatLngs([]);
    }
  }
  garageLiveDrawWeather(forecast);
  garageLiveRoad(!simulated && !estimated && s.gps.valid);
}
// Bandeau façon F1 (simulation et estimation seulement) : feux, départ, vitesse prévue du tronçon et PK. Rien n'est mesuré.
function garageLiveF1(state, planned) {
  const s = GARAGE_LIVE, r = s.route, est = state.est, value = (k, v) => garageLiveText('[data-lr-value="' + k + '"]', v);
  const lights = state.estimated ? est.valid ? est.lights : 0 : state.simulated && r && s.time === 0 && !s.playing ? 5 : 0;
  const lamp = s.root.querySelector('.lr-lights');
  if (lamp.dataset.on !== String(lights)) {
    lamp.dataset.on = String(lights); lamp.setAttribute('aria-label', 'Feux de départ : ' + lights + ' allumé' + (lights > 1 ? 's' : '') + ' sur 5');
    lamp.querySelectorAll('i').forEach((x, i) => { x.dataset.on = String(i < lights); });
  }
  const [label, start] = state.simulated ? ['PASSAGE SIMULÉ', planned(s.time)] : !state.estimated ? ['DÉPART PRÉVU', s.trip.dep && s.trip.dep.slice(11, 16)] :
    !est.valid ? ['ESTIMATION', null] : est.phase === 'pre' ? ['DÉPART DANS', garageLiveChrono(est.countdown)] :
      est.phase === 'run' ? ['EN ROUTE DEPUIS', garageLiveChrono(est.elapsed * 60)] : ['ARRIVÉE ESTIMÉE', planned(1)];
  value('start-label', label); value('start', start || '—');
  const speed = state.simulated ? LiveRoute.speedAt(r, s.time, r && r.min) : state.estimated && est.valid ? est.speed : null;
  value('speed', speed == null ? '—' : String(Math.round(speed)));
  value('pk', (state.simulated || state.estimated) && r && state.fraction != null ? f1(r.km * state.fraction) : '—');
}
function garageLiveDrawWeather(radar) {
  const s = GARAGE_LIVE;
  if (!s.weatherLayer || !s.route) return;
  const points = radar.points.filter(p => p.routeLocated && Number.isFinite(p.fraction));
  const signature = JSON.stringify(points.map(p => [p.routePoint, p.fraction, p.tone, p.snow, p.rain, p.visibility, p.gust, p.state, p.forecastHour]));
  if (s.weatherLayer._liveSignature === signature) return;
  s.weatherLayer._liveSignature = signature; s.weatherLayer.clearLayers();
  points.slice(0, 12).forEach(p => {
    const pose = LiveRoute.at(s.route, p.fraction); if (!pose) return;
    L.marker(p.routePoint, { interactive: true, keyboard: false, icon: L.divIcon({ className: 'lr-weather-icon', iconSize: [24,24], iconAnchor: [12,12],
      html: '<span class="lr-waypoint">' + (p.snow ? '❄' : p.visibility != null && p.visibility < 1000 ? '≋' : p.rain > 0 ? '☂' : '·') + '</span>' }) })
      .bindTooltip('Prévision ponctuelle · ' + esc(p.timeKind) + ' ' + esc(p.time ? p.time.slice(11,16) : 'horaire inconnu') + ' · ' + esc(p.state) +
        (p.gap > 60 ? ' · à ≈ ' + Math.round(p.gap) + ' m du tracé' : '')).addTo(s.weatherLayer);
  });
}
function garageLiveRoad(valid) {
  const s = GARAGE_LIVE, manager = ROAD.manager;
  const allowed = valid && S.road.on === 1 && manager && manager.context && manager.context.key === s.trip.key &&
    manager.context.fix && FIX && manager.context.fix.ts === FIX.ts;
  const snapshot = allowed ? manager.snapshot({ online: !offlineNow() }) : null;
  const events = snapshot && snapshot.fresh && !snapshot.reason ? snapshot.events.filter(e => e.providerFresh).slice(0,3) : [];
  garageLiveText('[data-lr-value=road]', events.length ? events.map(e => e.title + ' · ' + roadDistance(e.distanceAhead) + ' devant · ' + (e.producer || e.provider)).join(' / ') :
    S.road.on !== 1 ? 'Circulation : source désactivée.' : 'Circulation : aucun événement vérifié disponible ici · couverture partielle.');
  if (!s.roadLayer) return;
  const signature = JSON.stringify(events.map(e => [e.id, e.updatedAt]));
  if (s.roadLayer._liveSignature === signature) return;
  s.roadLayer._liveSignature = signature; s.roadLayer.clearLayers();
  events.filter(e => Number.isFinite(e.lat) && Number.isFinite(e.lon)).forEach(e => L.circleMarker([e.lat,e.lon], { radius: 7, color: '#f4ad55', weight: 2, fillOpacity: .5 })
    .bindTooltip(esc(e.title) + ' · ' + esc(e.producer || e.provider) + ' · ' + esc(e.updatedAt || 'date inconnue')).addTo(s.roadLayer));
}
function garageLiveCarIcon() {
  return L.divIcon({ className: 'lr-vehicle-icon', iconSize: [58,28], iconAnchor: [29,14],
    html: '<div class="lr-bearing">' + garageCarSvg(GARAGE_LIVE.car && GARAGE_LIVE.car.silhouette) + '</div>' });
}
// Tracé du Live (carte et retransmission) : itinéraire canonique, sinon tracé de secours du trajet de travail ; durée prévue =
// durée OSRM, sinon arrivée − départ du trajet.
function garageLiveRouteFor(trip, fallback) {
  const route = trip ? LiveRoute.route(trip, fallback) : null;
  if (route && route.min == null && trip.dep && trip.arr) {
    const duration = (tsToDate(trip.arr) - tsToDate(trip.dep)) / 60000;
    if (Number.isFinite(duration) && duration > 0) route.min = duration;
  }
  return route;
}
// Un seul appel tripGeo par trajet pour la vue Plan et la vue Carte (même cache historique) ; un échec permet de réessayer.
const LIVE_GEO = { key: null, promise: null };
function garageLiveGeo(t) {
  if (LIVE_GEO.key !== t.key || !LIVE_GEO.promise) {
    const key = t.key; LIVE_GEO.key = key;
    LIVE_GEO.promise = Promise.resolve().then(() => tripGeo(t)).then(v => { if (!v && LIVE_GEO.key === key) LIVE_GEO.promise = null; return v; },
      e => { if (LIVE_GEO.key === key) LIVE_GEO.promise = null; throw e; });
  }
  return LIVE_GEO.promise;
}
function garageLiveCanFetch(t) {
  return !!(t && t.src === 'work' && t.td && !t.destinationPending && !t.originPending && !(t.l && t.l.originPending));
}
async function garageLiveEnsure() {
  const s = GARAGE_LIVE;
  if (!garageLiveAllowed() || !s.trip || s.loading) return;
  const token = s.generation, root = s.root, current = () => token === s.generation && root === s.root && garageLiveAllowed();
  s.loading = true;
  try {
    let route = garageLiveRouteFor(s.trip, s.fallback || LIVE_BC.fallback);
    if (!route && !s.requested && garageLiveCanFetch(s.trip)) {
      s.requested = true;
      // Chemin cartographique historique : mêmes arrondis privés et même cache.
      const fallback = await garageLiveGeo(s.trip);
      if (!current()) return;
      s.fallback = fallback; route = garageLiveRouteFor(s.trip, fallback);
    }
    if (!current()) return;
    if (!route) {
      garageLivePause(); garageLiveRemoveMap(); s.lastGood = null;
      garageLiveText('.lr-map-note', 'Tracé routier indisponible · la scène 2D reste consultable. Recentrer permet de réessayer.');
      s.route = null; garageLiveRefresh(); return;
    }
    const signature = route.signature + '|' + isLight();
    if (s.signature !== signature) {
      garageLivePause(); garageLiveRemoveMap(); s.lastGood = null; s.fraction = 0; s.time = 0; s.route = route;
      await loadLeaflet(); if (!current()) return;
      const node = root.querySelector('.lr-map');
      const map = L.map(node, { zoomControl: false, scrollWheelZoom: false, keyboard: true, dragging: true, touchZoom: true, attributionControl: true, zoomAnimation: false });
      s.map = map; s.signature = signature;
      const dark = !isLight(), prefix = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_' + (dark ? 'Dark' : 'Light') + '_Gray_';
      let loaded = false, errors = 0, fallback = false;
      const base = L.tileLayer(prefix + 'Base/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 18,
        attribution: '© Esri · © OpenStreetMap · Itinéraire © OSRM' }).addTo(map);
      map.createPane('routeLabels'); map.getPane('routeLabels').style.zIndex = 450; map.getPane('routeLabels').style.pointerEvents = 'none';
      const labels = L.tileLayer(prefix + 'Reference/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 18, pane: 'routeLabels' }).addTo(map);
      const tileLoaded = () => { if (s.map === map) { loaded = true; garageLiveText('.lr-map-note', 'OSRM · ' + (route.remainingRoute ? 'tracé restant actualisé' : 'tracé routier') + ' · orientation selon le parcours'); } };
      base.on('tileload', tileLoaded);
      base.on('tileerror', () => {
        if (s.map !== map) return;
        garageLiveText('.lr-map-note', 'Fond de carte indisponible · tracé OSRM conservé');
        if (++errors >= 3 && !loaded && !fallback && !offlineNow()) {
          fallback = true; map.removeLayer(base); map.removeLayer(labels);
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, className: dark ? 'osm-dark' : '', attribution: '© OpenStreetMap · Itinéraire © OSRM' })
            .on('tileload', tileLoaded).addTo(map);
        }
      });
      const color = getComputedStyle(root).getPropertyValue('--accent').trim() || '#2ecc71';
      const line = L.polyline(route.pts, { color, weight: 5, opacity: .3 }).addTo(map);
      s.progress = L.polyline([], { color, weight: 5, opacity: 1 }).addTo(map);
      [0,1/3,2/3,1].forEach((f,i) => {
        const pose = LiveRoute.at(route,f);
        L.circleMarker(pose.point, { radius: i === 0 || i === 3 ? 6 : 4, color, weight: 2, fillColor: color, fillOpacity: .8 })
          .bindTooltip(i === 0 ? 'Départ du tracé' : i === 3 ? 'Arrivée du tracé' : 'Secteur ' + (i + 1) + ' · repère de distance').addTo(map);
      });
      s.weatherLayer = L.layerGroup().addTo(map); s.roadLayer = L.layerGroup().addTo(map);
      s.marker = L.marker(route.pts[0], { icon: garageLiveCarIcon(), keyboard: false, interactive: false, zIndexOffset: 800 }).addTo(map);
      s.carId = s.car && s.car.id;
      map.fitBounds(line.getBounds(), { padding: [35,45], maxZoom: 14, animate: false });
      garageLiveText('.lr-map-note', 'OSRM · fond de carte en cours de chargement');
    } else { s.route = route; if (s.map) s.map.invalidateSize({ pan: false }); }
    if (s.marker && s.carId !== (s.car && s.car.id)) { s.marker.setIcon(garageLiveCarIcon()); s.carId = s.car && s.car.id; }
    garageLiveRefresh();
  } catch (e) {
    if (current()) garageLiveText('.lr-map-note', 'Carte indisponible · la scène 2D reste consultable. Recentrer permet de réessayer.');
  } finally { if (token === s.generation) s.loading = false; }
}
function garageLivePulse() {
  const s = GARAGE_LIVE; clearTimeout(s.timer); s.timer = null;
  if (!garageLiveAllowed()) { if (LOCKED()) garageLiveDetach(); return; }
  const canonical = APP_CONTEXT.snapshot.activeTrip || APP_CONTEXT.snapshot.nextTrip;
  if (garageLiveContext(canonical) !== s.context) { renderLive(); return; }
  garageLiveRefresh();
  s.timer = setTimeout(garageLivePulse, 1000);
}
function garageLiveFrame(ts) {
  const s = GARAGE_LIVE; s.raf = null;
  if (!s.playing || !garageLiveAllowed() || s.mode !== 'simulation' || s.media.matches) { garageLivePause(); return; }
  const delta = s.frame == null ? 0 : Math.min(80, Math.max(0, ts - s.frame)); s.frame = ts;
  s.time = Math.min(1, s.time + delta / 40000); s.fraction = LiveRoute.distanceAt(s.route, s.time) ?? s.time;
  garageLiveRefresh();
  if (s.time >= 1) garageLivePause();
  else s.raf = requestAnimationFrame(garageLiveFrame);
}
function garageLiveAttach(trip, car) {
  const s = GARAGE_LIVE, root = document.getElementById('garageLiveRoute'), context = garageLiveContext(trip);
  if (!root || !trip || LOCKED()) { garageLiveDetach(); return; }
  if (root !== s.root || context !== s.context) {
    garageLiveDetach(); s.loading = false; s.root = root; s.trip = trip; s.car = car; s.context = context;
    if (!s.media) {
      s.media = matchMedia('(prefers-reduced-motion: reduce)');
      s.media.addEventListener('change', () => { garageLivePause(); garageLiveRefresh(); });
    }
    root.onclick = event => {
      const button = event.target.closest('[data-lr]'); if (!button || !garageLiveAllowed()) return;
      event.preventDefault(); const a = button.dataset.lr;
      if (a === 'simulation' || a === 'gps' || a === 'estimate') { garageLivePause(); s.mode = a; }
      else if (a === 'play' && !button.disabled) {
        if (s.playing) garageLivePause();
        else { if (s.time >= 1) s.time = s.fraction = 0; s.playing = true; s.frame = null; s.raf = requestAnimationFrame(garageLiveFrame); }
      } else if (a === 'compact') {
        s.compact = !s.compact; button.setAttribute('aria-pressed', String(s.compact));
        garageLiveData('compact', s.compact); if (s.map) s.map.invalidateSize({ pan: false });
      } else if (a === 'fit') {
        if (s.map && s.route) s.map.fitBounds(L.latLngBounds(s.route.pts), { padding: [35,45], maxZoom: 14, animate: false });
        else { s.requested = false; garageLiveEnsure(); }
      }
      garageLiveRefresh();
    };
    root.oninput = event => {
      if (event.target.id !== 'garageRouteTime' || event.target.disabled || !garageLiveAllowed()) return;
      garageLivePause(); s.time = Math.max(0,Math.min(1,Number(event.target.value)/1000)); s.fraction = LiveRoute.distanceAt(s.route, s.time) ?? s.time; garageLiveRefresh();
    };
    s.observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const e of entries) if (e.target === root) {
        s.visible = e.isIntersecting;
        if (s.visible) { garageLiveEnsure(); garageLivePulse(); }
        else { garageLivePause(); clearTimeout(s.timer); s.timer = null; }
      }
    }, { threshold: .05 }) : null;
    if (s.observer) s.observer.observe(root);
    else { s.visible = true; garageLiveEnsure(); garageLivePulse(); }
  }
  s.trip = trip; s.car = car;
  garageLiveRefresh(); if (s.visible) garageLiveEnsure();
}
function garageLiveVisibility() {
  const s = GARAGE_LIVE; if (!s.root) return;
  if (document.hidden || s.suspended) {
    s.resumeAfter = Date.now() + 1; garageLivePause(); clearTimeout(s.timer); s.timer = null; garageLiveRefresh();
  } else { garageLiveEnsure(); garageLivePulse(); }
}
// ONGLET LIVE (03/12, retransmission 04/12) : surface propre, après Trajet. Même contexte partagé que le Garage (trajet actif,
// sinon prochain trajet ; voiture confirmée, sinon affichée) : aucune donnée, requête ni stockage nouveaux. La retransmission
// (vue Plan) et le cockpit cartographique (vue Carte) sont conservés entre deux rendus ; seul l'en-tête du trajet est réécrit.
function renderLive() {
  const el = $('#secLive');
  if (!el) return;
  el.hidden = UI.view !== 'live';
  const clear = () => { garageLiveDetach(); liveBcDetach(); };
  if (el.hidden) { if (el.innerHTML) { clear(); el.innerHTML = ''; } return; }
  if (LOCKED()) { clear(); el.innerHTML = '<div class="mod-h"><h2>🏎️ LIVE</h2></div><p class="sub">Déverrouille Race Control pour retrouver le Live.</p>'; return; }
  const trip = APP_CONTEXT.snapshot && (APP_CONTEXT.snapshot.activeTrip || APP_CONTEXT.snapshot.nextTrip);
  const active = appActiveCar(), cars = Garage.overview(S.cars, active && active.id, tyreStateOf), shown = appDisplayedCar();
  const car = cars.find(c => c.active) || (shown && cars.find(c => c.id === shown.id)) || null;
  const scene = trip ? Garage.preview(trip, { sourceFor: garageWeatherSources(), offline: offlineNow(), now: Date.now(), freshness: Reliability.freshState,
    frostFor: q => q && q.hs ? frostHour(q.hs, q.i) : null }) : null;
  const ready = !!(scene && scene.available);
  const times = ready ? (scene.departure ? scene.departure.slice(8, 10) + '/' + scene.departure.slice(5, 7) + ' · ' + scene.departure.slice(11, 16) : 'Horaire à confirmer') +
    (scene.arrival ? ' → ' + scene.arrival.slice(11, 16) : '') : '';
  const head = ready ? '<div class="live-route"><div><small>DÉPART</small><b>' + esc(scene.from) + '</b></div><span aria-hidden="true">→</span><div><small>DESTINATION</small><b>' + esc(scene.to) + '</b></div></div>' +
    '<p class="live-caption"><span class="num">' + esc(times) + '</span><span>' + esc(car ? car.name + (car.active ? ' · voiture active' : ' · affichée, non confirmée pour le trajet') : 'Voiture du trajet à choisir') + '</span></p>' :
    '<p class="garage-empty">Aucun prochain trajet connu : le Live s’active dès qu’un trajet est prévu (agenda, Trajet ou travail).</p>';
  if (!el.querySelector('[data-live-part=head]')) el.innerHTML = LIVE_ROUTE_STYLE + LIVE_BC_STYLE +
    '<div class="mod-h"><h2>🏎️ LIVE</h2><span class="src est">RETRANSMISSION · position estimée, simulation ou GPS</span></div>' +
    '<div data-live-part="head"></div><div data-live-part="bc"></div>';
  const headNode = el.querySelector('[data-live-part=head]'), bc = el.querySelector('[data-live-part=bc]');
  if (headNode._liveHTML !== head) { headNode.innerHTML = head; headNode._liveHTML = head; }
  if (!ready) { if (bc.firstChild) { clear(); bc.innerHTML = ''; } return; }
  if (!bc.querySelector('.bx')) { clear(); bc.innerHTML = liveBcHtml(); }
  const slot = bc.querySelector('[data-live-part=cockpit]');
  if (!slot.querySelector('#garageLiveRoute')) slot.innerHTML = garageLiveHtml();
  liveBcAttach(trip, car, scene);
  garageLiveAttach(trip, car);
}
document.addEventListener('visibilitychange', garageLiveVisibility);
window.addEventListener('pagehide', () => { GARAGE_LIVE.suspended = true; garageLiveVisibility(); });
window.addEventListener('pageshow', () => { GARAGE_LIVE.suspended = false; garageLiveVisibility(); });
window.addEventListener('twrc-session-expired', garageLiveDetach);
