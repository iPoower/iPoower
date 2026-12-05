// @include app/live-broadcast-core.js
// @include app/live-broadcast-style.js
// @include app/live-world-view.js
/* ONGLET LIVE · RETRANSMISSION (04/12/2026) : l'onglet Live habillé comme une retransmission de course (grille des départs,
 * circuit du trajet en trois secteurs, feux, HUD, secteurs, télémétrie, course contre la pluie, radio, direction de course).
 * Lecture seule du contexte partagé : trajet actif sinon prochain trajet, voiture du Garage, prévisions déjà reçues, tracé
 * OSRM. Aucune requête, aucun stockage, aucune donnée inventée. Un départ choisi dans la grille est un ESSAI d'affichage :
 * rien n'est enregistré. Gel GPS : aucune limitation de vitesse, la vitesse affichée est la moyenne PRÉVUE du tronçon. */
const LIVE_BC = { root: null, trip: null, car: null, scene: null, context: null, route: null, circuit: null, fallback: null, requested: false,
  loading: false, gen: 0, shift: 0, pending: false, timer: null, raf: null, replay: null, prev: null, log: [], data: null, dataAt: 0, track: null,
  chart: null, speed: null, resize: null, width: 0, lastDom: 0, media: null, speaking: false };
// Vue retenue pour la session (Embarquée, Hélico, Ensemble, Plan, Carte ; mémoire seulement, rien n'est stocké). Plan par défaut :
// la 3D (≈ 650 ko, GPU) ne se charge que si on la demande.
let LIVE_BC_VIEW = 'plan';
const LIVE_BC_FLAGS = [['var(--bx-g0)'], ['var(--bx-g1)'], ['var(--bx-g1)', 'var(--bx-g1)'], ['var(--bx-g3)']];
const liveBcLv = l => Number.isInteger(l) && l >= 0 && l <= 3 ? 'l' + l : 'lx';
const liveBcFlag = l => '<span class="bx-fl" aria-hidden="true">' + (LIVE_BC_FLAGS[l] || ['#5a5e69']).map(c => '<i style="--c:' + c + '"></i>').join('') + '</span>';
const liveBcPad = n => String(n).padStart(2, '0');
// Heures murales de Paris codées comme de l'UTC (convention de l'app) : lecture directe, sans fuseau du navigateur.
const liveBcHms = ms => Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 19) : '--:--:--';
const liveBcHm = ms => liveBcHms(ms).slice(0, 5);
const liveBcDay = (ms, now) => {
  if (!Number.isFinite(ms) || !Number.isFinite(now)) return '';
  const d = Math.round((Date.parse(new Date(ms).toISOString().slice(0, 10)) - Date.parse(new Date(now).toISOString().slice(0, 10))) / 864e5);
  return d === 0 ? '' : d === 1 ? 'demain · ' : d === -1 ? 'hier · ' : new Date(ms).toISOString().slice(8, 10) + '/' + new Date(ms).toISOString().slice(5, 7) + ' · ';
};
const liveBcCountdown = sec => { const s = Math.max(0, Math.ceil(sec)); return liveBcPad(Math.floor(s / 3600)) + ':' + liveBcPad(Math.floor(s / 60) % 60) + ':' + liveBcPad(s % 60); };
// Durées façon chronométrage (3′18″, 1 h 05′12″) : jamais confondues avec une heure (08:10).
const liveBcDur = min => { const s = Math.max(0, Math.floor(min * 60 + 1e-6)), h = Math.floor(s / 3600); return (h ? h + ' h ' + liveBcPad(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + '′' + liveBcPad(s % 60) + '″'; };
const liveBcDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(8, 10) + '/' + d.slice(5, 7) : null;
const liveBcTs = ms => Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 16) : null;

function liveBcHtml() {
  const lamps = Array.from({ length: 5 }, () => '<span class="bx-lamp"><i></i><i></i></span>').join('');
  return '<div class="bx" data-view="' + LIVE_BC_VIEW + '">' +
    '<div class="bx-hdr"><span class="bx-brand"><i aria-hidden="true"></i>Race Control</span>' +
    '<span class="bx-live"><b aria-hidden="true"></b>LIVE</span><span class="bx-sim" data-bx="mode">ESTIMATION</span>' +
    '<span class="bx-trk lx" data-bx="trk" role="status"></span><span class="bx-sp"></span>' +
    '<time class="bx-clk" data-bx="clk" aria-label="Heure de Paris">--:--:--</time></div>' +
    '<div class="bx-grid">' +
    '<section class="bx-pan bx-tower" aria-label="Grille des départs"><div class="bx-ph"><h3>Grille des départs</h3><small data-bx="tower-sub">même lecture que « Meilleur départ »</small></div>' +
    '<div class="bx-thead" aria-hidden="true"><span>POS</span><span></span><span>DÉPART</span><span></span><span>ÉCART</span></div><div class="bx-list" data-bx="tower"></div></section>' +
    '<div class="bx-main">' +
    '<section class="bx-pan" aria-label="Circuit du trajet"><div class="bx-ph"><h3 data-bx="title">Circuit du trajet</h3>' +
    '<div class="bx-vsw" role="group" aria-label="Vue du trajet">' + [['emb', 'Embarquée'], ['heli', 'Hélico'], ['ens', 'Ensemble'], ['plan', 'Plan'], ['carte', 'Carte']]
      .map(([v, t]) => '<button type="button" data-bx-view="' + v + '" aria-pressed="' + (LIVE_BC_VIEW === v) + '">' + t + '</button>').join('') + '</div></div>' +
    '<div class="bx-track" data-bx="track"><div class="bx-3d" data-bx="v3"></div><svg data-bx="tsvg" role="img" aria-label="Le trajet dessiné comme un circuit en trois secteurs colorés selon le niveau de risque, avec la position estimée"></svg>' +
    '<div class="bx-lights" role="img" aria-label="Feux de départ : 0 allumé sur 5" data-bx="lights">' + lamps + '</div>' +
    '<div class="bx-lstate" data-bx="lstate" role="status">SUR LA GRILLE</div>' +
    '<div class="bx-spd"><div class="bx-lim" role="img" aria-label="Limitation non disponible : fonction de navigation gelée"><i>—</i><em>non disponible</em></div>' +
    '<div class="xv"><b data-bx="spd">0</b><span>km/h · vitesse prévue</span><small data-bx="pk">PK —</small></div></div>' +
    '<div class="bx-hud"><small data-bx="hud-tag"></small><b data-bx="hud-big">—</b><span data-bx="hud-line"></span></div></div>' +
    '<p class="bx-3dnote" data-bx="vnote" role="status" hidden></p>' +
    '<div class="bx-carte" data-live-part="cockpit"></div></section>' +
    '<div class="bx-ctrl"><button type="button" class="bx-go" data-bx-act="replay">Rejouer en accéléré</button>' +
    '<div class="bx-dep"><b data-bx="dep">--:--</b><span data-bx="dep-sub"></span></div>' +
    '<button type="button" class="bx-reset" data-bx-act="reset" hidden>Revenir à mon départ</button>' +
    '<div class="bx-mount" data-bx="mount" role="status" aria-label="Monte active, lue dans le Garage et l’onglet Pneus"></div></div>' +
    '<div class="bx-secs" data-bx="secs"></div>' +
    '<section class="bx-pan" aria-label="Télémétrie de la chaussée"><div class="bx-ph"><h3>Télémétrie · chaussée estimée</h3><small>ton départ contre la pole</small></div>' +
    '<div class="bx-lg" data-bx="lg"></div><div class="bx-fig" data-bx="fig"><svg role="img" aria-label="Température de chaussée estimée aux points météo du trajet pour deux heures de départ"></svg></div>' +
    '<p class="bx-hyp" data-bx="fig-note"></p></section>' +
    '<section class="bx-pan" aria-label="Télémétrie de la vitesse prévue"><div class="bx-ph"><h3>Télémétrie · vitesse prévue</h3><small>par tronçon de l’itinéraire</small></div>' +
    '<div class="bx-lg" data-bx="vlg"></div><div class="bx-fig" data-bx="vfig"><svg role="img" aria-label="Vitesse moyenne prévue par tronçon le long du trajet"></svg></div>' +
    '<p class="bx-hyp"><b>Vitesse :</b> moyenne prévue de chaque tronçon d’après la durée calculée de l’itinéraire (OSRM), jamais une mesure. <b>Limitations :</b> non affichées, la navigation (limitations, guidage) reste gelée tant que le GPS n’est pas validé sur trajets réels.</p></section>' +
    '</div>' +
    '<div class="bx-side">' +
    '<section class="bx-pan" aria-label="Course contre la pluie"><div class="bx-ph"><h3>Course contre la pluie</h3><small>pluie au point d’arrivée</small></div>' +
    '<div class="bx-iv"><b data-bx="iv">—</b><p data-bx="iv-txt"></p><div class="bx-tl" data-bx="tl"></div><div class="bx-tla" data-bx="tla"></div></div></section>' +
    '<section class="bx-pan" aria-label="Radio de l’ingénieur de course"><div class="bx-ph"><h3>Radio</h3><small>lue à voix haute sur demande</small></div>' +
    '<div class="bx-radio"><div class="bx-rname"><i aria-hidden="true"></i>INGÉNIEUR DE COURSE</div>' +
    '<div class="bx-wave" data-bx="wave" aria-hidden="true">' + Array.from({ length: 26 }, (_, i) => '<i style="--d:' + (i * 7) % 13 + '"></i>').join('') + '</div>' +
    '<p data-bx="radio"></p><button type="button" class="bx-btn" data-bx-act="listen">Écouter la radio</button></div></section>' +
    '<section class="bx-pan" aria-label="Messages de la direction de course"><div class="bx-ph"><h3>Direction de course</h3><small data-bx="rc-sub">messages</small></div>' +
    '<ol class="bx-rc" data-bx="rc"></ol></section>' +
    '</div></div>' +
    '<details class="bx-how"><summary>ⓘ Comment c’est calculé</summary>' +
    '<p><b>Position :</b> estimée d’après l’heure de départ prévue et la vitesse prévue par tronçon (OSRM), jamais un suivi GPS. Le suivi réel reste dans la vue Carte, mode GPS LIVE.</p>' +
    '<p><b>Secteurs :</b> trois tiers de distance égale ; couleur = pire niveau des points météo du trajet tombant dans le tiers (mêmes seuils que le reste de l’app). Temps de secteur = temps prévu, jamais mesuré.</p>' +
    '<p><b>Grille :</b> même lecture que « Meilleur départ », à l’heure entière, sur les prévisions déjà reçues ; classement par niveau puis pluie. Toucher une ligne teste ce départ à l’écran, rien n’est enregistré.</p>' +
    '<p><b>Pluie :</b> première heure à 0,2 mm/h ou plus au point d’arrivée, précision à l’heure. <b>Chaussée :</b> température estimée aux points météo. <b>Pneus :</b> monte lue dans le Garage, jamais choisie ici.</p>' +
    '<p>Habillage inspiré d’une retransmission de course, sans logo, police ni habillage officiel de la F1.</p></details>' +
    '</div>';
}
function liveBcEl(key) { return LIVE_BC.root && LIVE_BC.root.querySelector('[data-bx="' + key + '"]'); }
function liveBcText(key, value) { const n = liveBcEl(key); if (n && n.textContent !== value) n.textContent = value; }
function liveBcHtmlSet(node, html) { if (node && node._bx !== html) { node.innerHTML = html; node._bx = html; } }
function liveBcAllowed() {
  return !!(LIVE_BC.root && LIVE_BC.root.isConnected && UI.view === 'live' && !document.hidden && !GARAGE_LIVE.suspended && !LOCKED());
}
function liveBcStop() {
  const s = LIVE_BC; live3dStopLoop();
  clearTimeout(s.timer); s.timer = null;
  if (s.raf != null) cancelAnimationFrame(s.raf);
  s.raf = null;
}
function liveBcSilence() {
  try { if ((LIVE_BC.speaking || LIVE_BC.pending) && window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* lecture vocale absente */ }
  LIVE_BC.speaking = LIVE_BC.pending = false;
  const w = liveBcEl('wave'); if (w) w.classList.remove('xon');
}
function liveBcDetach() {
  const s = LIVE_BC;
  liveBcStop(); liveBcSilence(); live3dDetach();
  if (s.resize) s.resize.disconnect();
  s.gen++;
  Object.assign(s, { root: null, trip: null, car: null, scene: null, context: null, route: null, circuit: null, fallback: null, requested: false, loading: false,
    shift: 0, replay: null, prev: null, log: [], data: null, dataAt: 0, track: null, chart: null, speed: null, resize: null, width: 0 });
}
function liveBcReduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return !!(LIVE_BC.media && LIVE_BC.media.matches); } }

// Monte de la voiture du trajet : lue dans le Garage (onglet Pneus), jamais choisie ici.
function liveBcTyre(car) {
  if (!car) return null;
  const t = car.tyre, notice = (car.notices || []).map(n => ({ level: Number.isFinite(+n.level) ? Math.max(0, Math.min(3, Math.round(+n.level))) : 1, text: n.text }))
    .filter(n => n.text && n.level >= 1).sort((a, b) => b.level - a.level)[0];
  if (!t) return { warn: 'Monte non confirmée dans Pneus : on ne conclut rien sur les pneus.', pit: 'monte à confirmer dans Pneus', pitLevel: 1 };
  return notice ? { warn: notice.level >= 2 ? notice.text : null, pit: notice.text, pitLevel: notice.level } : {};
}
function liveBcMountHtml(car) {
  if (!car) return { due: true, html: '<i class="bx-cmp" style="--c:var(--bx-fg2)">?</i><div><b>Voiture à choisir</b><span><em>aucune voiture confirmée pour ce trajet</em></span><small>MONTE ACTIVE · LUE DANS LE GARAGE</small></div>' };
  const t = car.tyre, type = t ? String(t.type || '') : '';
  const look = /hiver/i.test(type) ? ['var(--bx-ice)', 'H'] : /4|saison/i.test(type) ? ['var(--bx-g1)', '4S'] : /été|ete/i.test(type) ? ['var(--bx-g2)', 'É'] : ['var(--bx-fg2)', '?'];
  const name = esc(car.short || car.name);
  if (!t) return { due: true, html: '<i class="bx-cmp" style="--c:var(--bx-fg2)">?</i><div><b>' + name + '</b><span><em>monte non confirmée dans Pneus</em></span><small>MONTE ACTIVE · LUE DANS PNEUS</small></div>' };
  const parts = [t.mount ? 'montés le ' + liveBcDate(t.mount) : 'date de montage inconnue',
    t.tread ? String(t.tread.mm).replace('.', ',') + ' mm' + (t.tread.estimated ? ' estimés' : '') : 'profondeur non mesurée',
    t.pressure && t.pressure.checked ? 'pression vue le ' + liveBcDate(t.pressure.checked) : 'pression non datée'];
  return { due: false, html: '<i class="bx-cmp" style="--c:' + look[0] + '">' + look[1] + '</i><div><b>' + name + ' · ' + esc(type || 'monte') + '</b><span>' + esc(parts.join(' · ')) +
    '</span><small>MONTE ACTIVE · LUE DANS PNEUS' + (car.active ? '' : ' · VOITURE AFFICHÉE, NON CONFIRMÉE') + '</small></div>' };
}

// Lectures du trajet pour le départ affiché (prévu ou testé). Recalculées au rendu, au choix d'une ligne et chaque minute.
function liveBcCompute() {
  const s = LIVE_BC, t = s.trip, route = s.route, seq = Array.isArray(t.seq) ? t.seq : [];
  const src = seq.length && typeof f1WeatherSources === 'function' ? f1WeatherSources(seq) : { known: false, ageMin: null };
  // Âge inconnu = non vérifiable : traité comme périmé (même prudence que « Meilleur départ »).
  const ageMin = src.known ? src.ageMin : Infinity, fresh = ageMin <= 60;
  const snap = APP_CONTEXT.snapshot || {}, active = !!(t.running || snap.activeTrip && snap.activeTrip.key === t.key);
  let opts = null;
  try { opts = seq.length ? F1Pure.departureOptions(seq, { ageMin, shifts: [-3, -2, -1, 1, 2, 3] }) : null; } catch (e) { opts = null; }
  // Trajet en cours : aucun autre départ proposé (comme les créneaux de Trajet).
  if (opts && active) opts = { ...opts, options: opts.options.filter(o => o && o.shift === 0) };
  const grid = LiveBroadcast.grid(opts, { dep: t.dep, now: typeof liveNow === 'function' ? liveNow() : localTs(Date.now()), outbound: t.src === 'cal' && !!t.l && t.l.k !== 'ret' });
  if (!grid.some(r => r.shift === s.shift)) s.shift = 0;
  const shift = s.shift, seqAt = h => h ? F1Pure.shiftSeq(seq, h) : seq;
  const seqKm = seq.reduce((m, q) => q && Number.isFinite(q.km) ? Math.max(m, q.km) : m, 0);
  const km = route ? route.km : seqKm > 0 ? seqKm : null;
  const shifted = seqAt(shift) || [];
  const tower = shifted.length ? F1Pure.routeTower(shifted, { ageMin }) : [];
  const sectors = LiveBroadcast.sectorLevels(tower, km);
  const pole = grid[0] || null, mine = grid.find(r => r.shift === shift) || null;
  const roadOf = h => {
    const x = seqAt(h); if (!x || !km || !fresh) return [];
    return x.filter(q => q && q.hs && q.hs[q.i] && Number.isFinite(q.hs[q.i].Tr) && Number.isFinite(q.km)).map(q => [Math.max(0, Math.min(1, q.km / km)), q.hs[q.i].Tr]);
  };
  const other = pole && pole.shift !== shift ? pole.shift : shift !== 0 ? 0 : null;
  const dep = t.dep && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(t.dep) ? addMin(t.dep.slice(0, 16), shift * 60) : null;
  const minutes = route && route.min > 0 ? route.min : t.dep && t.arr ? (tsToDate(t.arr) - tsToDate(t.dep)) / 60000 : null;
  const arr = dep && Number.isFinite(minutes) && minutes > 0 ? addMin(dep, Math.round(minutes)) : null;
  const rain = !fresh ? { available: false, stale: true } : dep && arr ? LiveBroadcast.rainRace(seq, { dep, arr }) : { available: false };
  const tyre = liveBcTyre(s.car), risk = typeof tripRisk === 'function' ? tripRisk(t) : null;
  return { ageMin, known: src.known, fresh, active, grid, shift, pole, mine, sectors, tower, km, dep, arr, minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null, rain, tyre, risk,
    roadMe: roadOf(shift), roadOther: other == null ? [] : roadOf(other), other,
    radio: LiveBroadcast.radio({ sectors, best: pole && pole.shift !== shift ? pole.at : null, rain, tyre }),
    messages: LiveBroadcast.raceControl({ sectors, rain, tyre }) };
}
function liveBcPush(level, text) {
  const s = LIVE_BC, at = liveBcHm(garageLiveClock(s.trip, s.route).now);
  s.log.unshift({ level, text, at }); s.log.length = Math.min(s.log.length, 9);
  liveBcRc();
}
function liveBcRc() {
  const s = LIVE_BC, ol = liveBcEl('rc'); if (!ol) return;
  liveBcHtmlSet(ol, s.log.map(m => '<li>' + liveBcFlag(m.level) + '<span class="xt">' + esc(m.at) + '</span><span>' + esc(m.text) + '</span></li>').join(''));
  const d = s.data;
  liveBcText('rc-sub', !d || !d.known ? 'âge des prévisions inconnu · lecture suspendue' : 'prévisions reçues il y a ' + (d.ageMin < 1 ? 'moins d’une minute' : Math.round(d.ageMin) + ' min') + (d.ageMin > 60 ? ' · à actualiser' : ''));
}
function liveBcRefreshData(force) {
  const s = LIVE_BC; if (!s.trip) return;
  const d = liveBcCompute(), sig = JSON.stringify([d.grid.map(r => [r.shift, r.level, r.rain]), d.sectors.map(x => [x.level, x.why]), d.shift, d.dep, d.arr, d.rain.rainAt, d.roadMe, d.roadOther, d.radio, d.risk && d.risk.lv]);
  const changed = !s.data || s.data._sig !== sig; d._sig = sig; s.data = d; s.dataAt = Date.now();
  // Nouveaux messages d'état seulement (pas de répétition en boucle).
  d.messages.slice().reverse().forEach(([lv, text]) => { if (!s.log.some(m => m.text === text)) liveBcPush(lv, text); });
  liveBcRc();
  if (changed || force) liveBcDrawAll();
}
// Titre du circuit : longueur et phase réelle (jamais « en direct » avant le départ). Départ et destination restent dans l'en-tête du Live.
function liveBcPhaseWord(st) {
  if (!st || !st.valid) return 'horaire inconnu';
  if (LIVE_BC.replay) return 'relecture accélérée';
  return st.ph === 'pre' ? 'sur la grille' : st.ph === 'run' ? 'en course · position estimée' : 'arrivée estimée';
}
function liveBcTitle(st) {
  if (!LIVE_BC.data) return;
  const r = LIVE_BC.route, km = r && Number.isFinite(r.km) ? ' · ' + f1(r.km) + ' km' : '';
  liveBcText('title', 'Circuit du trajet' + km + ' · ' + liveBcPhaseWord(st || liveBcState()));
}
function liveBcDrawAll() {
  liveBcHeader(); liveBcTower(); liveBcTrack(); liveBcChart(); liveBcSpeed(); liveBcRain(); liveBcRadio(); liveBcMount(); liveBcTick(true);
}
function liveBcHeader() {
  const s = LIVE_BC, d = s.data, r = d.risk, node = liveBcEl('trk');
  const lv = d.shift ? d.mine && d.mine.level : r ? r.lv : null, indet = !d.shift && r && r.indet;
  const label = lv == null || indet ? 'INDÉTERMINÉ' : LiveBroadcast.FLAG[lv] + ' · ' + LiveBroadcast.LABEL[lv];
  if (node) { node.className = 'bx-trk ' + (indet ? 'lx' : liveBcLv(lv)); liveBcHtmlSet(node, liveBcFlag(indet ? null : lv) + esc((d.shift ? 'DÉPART TESTÉ · ' : '') + label)); }
}
function liveBcTower() {
  const s = LIVE_BC, d = s.data, list = liveBcEl('tower'); if (!list) return;
  liveBcText('tower-sub', d.active ? 'trajet en cours · départ figé' : d.grid.length ? d.grid.length + ' départ' + (d.grid.length > 1 ? 's' : '') + ' · heures entières' : 'indisponible');
  liveBcHtmlSet(list, d.grid.length ? d.grid.map(r => '<button type="button" class="bx-row ' + liveBcLv(r.level) + '" data-bx-shift="' + r.shift + '" aria-pressed="' + (r.shift === d.shift) + '" aria-label="' +
    esc('Position ' + r.pos + ', départ ' + (r.at || '—') + ', ' + r.label + (r.mine ? ', ton départ prévu' : '') + (r.cause ? ', ' + r.cause : '')) + '">' +
    '<span class="xpos">' + r.pos + '</span><i class="xbar"></i><span class="xtm">' + esc(r.at || '—') + '</span><span class="xtag">' + (r.mine ? 'TOI' : '') + '</span>' +
    '<span class="xgap' + (r.pole ? ' xpole' : '') + '">' + esc(r.gap) + '</span></button>').join('') :
    '<p class="bx-empty">Grille indisponible : prévisions du parcours absentes ou trop anciennes. Aucun classement inventé.</p>');
  const mine = d.grid.find(r => r.shift === d.shift);
  liveBcText('dep', d.dep ? d.dep.slice(11, 16) : '--:--');
  liveBcText('dep-sub', (d.shift ? 'départ testé · non enregistré' : 'ton départ prévu') + (mine ? ' · P' + mine.pos + ' sur ' + d.grid.length : ''));
  const reset = s.root.querySelector('[data-bx-act=reset]'); if (reset) reset.hidden = !d.shift;
}
function liveBcMount() {
  const node = liveBcEl('mount'); if (!node) return;
  const m = liveBcMountHtml(LIVE_BC.car);
  node.className = 'bx-mount' + (m.due ? ' xdue' : ''); liveBcHtmlSet(node, m.html);
}
// Circuit : tracé réel projeté à plat (nord en haut), mis à l'échelle de la boîte. Décor nul : rien d'inventé.
// Placement des étiquettes du circuit : chaque texte essaie plusieurs positions et n'est posé que s'il ne recouvre
// ni le tracé, ni un encart (feux, état, vitesse, chrono), ni une étiquette déjà posée ; sinon il est omis.
function liveBcLabels(W, H, obstacles) {
  const used = obstacles.slice(), hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const box = (x, y, w, h, anchor) => ({ x: anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x, y, w, h });
  return {
    used,
    // cands : [x, y (ligne de base), ancre] ; px : taille de police ; char : largeur moyenne d'un caractère.
    text(label, cls, cands, px, char) {
      const w = label.length * px * char + 4, h = px + 4;
      for (const [x, y, anchor] of cands) {
        const b = box(x, y - px, w, h, anchor);
        if (b.x < 2 || b.y < 2 || b.x + b.w > W - 2 || b.y + b.h > H - 2 || used.some(o => hit(b, o))) continue;
        used.push(b);
        return '<text' + (cls ? ' class="' + cls + '"' : '') + ' x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '">' + esc(label) + '</text>';
      }
      return '';
    },
    rect(cands, w, h) {
      for (const [x, y] of cands) { const b = { x, y, w, h }; if (b.x >= 2 && b.y >= 2 && b.x + w <= W - 2 && b.y + h <= H - 2 && !used.some(o => hit(b, o))) { used.push(b); return b; } }
      return null;
    }
  };
}
// Encarts posés sur le circuit, en coordonnées du tracé (mesurés : leur taille dépend de l'écran et du texte).
// Le chrono (bas) change de hauteur selon la phase : sa zone est réservée à sa hauteur la plus grande probable.
function liveBcOverlays(box) {
  const o = box.getBoundingClientRect(), phone = o.width < 560;
  return [...box.querySelectorAll('.bx-lights,.bx-lstate,.bx-spd,.bx-hud')].map(n => [n, n.getBoundingClientRect()]).filter(([, r]) => r.width && r.height).map(([n, r]) => {
    const h = n.classList.contains('bx-hud') ? Math.max(r.height, phone ? 104 : 92) : r.height;
    return { x: r.left - o.left - 4, y: r.bottom - o.top - h - 4, w: Math.max(r.width, n.classList.contains('bx-hud') ? Math.min(o.width - 16, 330) : 0) + 8, h: h + 8, top: n.classList.contains('bx-hud') ? 0 : 1 };
  });
}
function liveBcTrack() {
  const s = LIVE_BC, box = liveBcEl('track'), svg = liveBcEl('tsvg'); if (!box || !svg) return;
  const c = s.circuit, d = s.data, W = box.clientWidth, phone = W < 560;
  s.track = null;
  if (!W) return;
  // Téléphone : une route allongée nord-sud (aucun circuit fermé) gagne de la hauteur au lieu de devenir un trait fin.
  // Marges tirées des encarts mesurés : haut = feux, état, vitesse (et l'échelle sur téléphone), bas = chrono.
  const ov = liveBcOverlays(box), topBand = Math.max(40, ...ov.filter(r => r.top).map(r => r.y + r.h)), hudBand = Math.max(0, ...ov.filter(r => !r.top).map(r => r.h + 4));
  const by = phone ? topBand + 22 : 0, myT = phone ? by + 34 : Math.max(100, topBand + 30), myB = Math.max(phone ? 0 : 92, hudBand + 30);
  let want = '';
  if (c && phone && !live3dIs(LIVE_BC_VIEW)) {
    const [x0, y0, x1, y1] = c.box, mx = Math.max(26, W * .05), need = myT + myB + (y1 - y0) * (W - 2 * mx) / Math.max(1, x1 - x0);
    want = Math.round(Math.max(470, Math.min(660, need))) + 'px';
  }
  if (box.style.height !== want) box.style.height = want;
  const H = box.clientHeight;
  if (!H) return;
  if (!c) { svg.innerHTML = '<text x="' + W / 2 + '" y="' + H / 2 + '" text-anchor="middle">' + (s.loading ? 'Tracé du trajet en cours de chargement…' : 'Tracé routier indisponible · secteurs et prévisions restent lisibles') + '</text>'; return; }
  const [x0, y0, x1, y1] = c.box, mx = Math.max(26, W * .05);
  // Écran large : seuls les encarts que la route croise réellement réduisent la hauteur utile (deux passes suffisent).
  const fit = (t, b) => { const k = Math.min((W - 2 * mx) / Math.max(1, x1 - x0), (H - t - b) / Math.max(1, y1 - y0)); return { k, l: (W - (x1 - x0) * k) / 2, t, b }; };
  let F = fit(myT, myB);
  if (!phone) for (let pass = 0; pass < 2; pass++) {
    let t = 44, b = 30; const l = F.l - 24, r = W - F.l + 24;
    for (const o of ov) if (o.x < r && o.x + o.w > l) { if (o.top) t = Math.max(t, o.y + o.h + 30); else b = Math.max(b, H - o.y + 26); }
    F = fit(t, b);
  }
  const sc = F.k, ox = F.l, oy = F.t + (H - F.t - F.b - (y1 - y0) * sc) / 2;
  const X = p => ox + (p[0] - x0) * sc, Y = p => oy + (p[1] - y0) * sc;
  const path = pts => { const step = Math.max(1, Math.ceil(pts.length / 700)); let h = ''; for (let i = 0; i < pts.length; i += step) h += (h ? 'L' : 'M') + X(pts[i]).toFixed(1) + ',' + Y(pts[i]).toFixed(1); const z = pts[pts.length - 1]; return h + 'L' + X(z).toFixed(1) + ',' + Y(z).toFixed(1); };
  const at = f => { const p = LiveBroadcast.pointAt(c, f); return { x: X([p.x, p.y]), y: Y([p.x, p.y]) }; };
  const perp = (f, len) => { const a = at(Math.max(0, f - .004)), b = at(Math.min(1, f + .004)), l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: -(b.y - a.y) / l * len, y: (b.x - a.x) / l * len }; };
  // Direction qui s'éloigne du tracé à une extrémité (pour poser « Départ » et « Arrivée » dans le prolongement).
  const away = (f, g) => { const a = at(f), b = at(g), l = Math.hypot(a.x - b.x, a.y - b.y) || 1; return { x: (a.x - b.x) / l, y: (a.y - b.y) / l }; };
  const full = path(c.xy), color = l => Number.isInteger(l) ? ['var(--bx-g0)', 'var(--bx-g1)', 'var(--bx-g2)', 'var(--bx-g3)'][l] : '#5a5e69';
  // Obstacles : encarts mesurés, échelle (téléphone : sous les feux), puis le tracé lui-même échantillonné tous les ~6 px.
  const nice = [.5, 1, 2, 5, 10, 20, 50, 100].find(k => k * 1000 * sc >= 50) || 100, bl = nice * 1000 * sc, bx = phone ? 30 : W - 16 - bl, sy = phone ? by : H - 16;
  // Mesure refaite après le changement de hauteur : le chrono est ancré en bas et a bougé avec.
  const obstacles = liveBcOverlays(box).map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h })).concat([{ x: bx - 24, y: sy - 21, w: bl + 30, h: 25 }]);
  for (let i = 0, n = Math.max(2, Math.ceil(c.km * 1000 * sc / 6)); i <= n; i++) { const p = at(i / n); obstacles.push({ x: p.x - 4, y: p.y - 4, w: 8, h: 8 }); }
  const L = liveBcLabels(W, H, obstacles);
  // Position décalée de n depuis p, ancrée du côté opposé au tracé (le texte ne revient jamais sur la route).
  const off = (p, n, px) => { const l = Math.hypot(n.x, n.y) || 1; return [p.x + n.x, p.y + n.y + px * .35, n.x > l * .3 ? 'start' : n.x < -l * .3 ? 'end' : 'middle']; };
  let h = '<defs><pattern id="bxChk" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#fff"/><rect width="4" height="4" fill="#111"/><rect x="4" y="4" width="4" height="4" fill="#111"/></pattern></defs>' +
    '<path class="tk-edge" d="' + full + '"/><path class="tk-base" data-bx="tkb" d="' + full + '"/>';
  d.sectors.forEach((x, i) => { h += '<path class="tk-sec" d="' + path(LiveBroadcast.slice(c, i / 3, (i + 1) / 3)) + '" style="stroke:' + color(x.level) + '"/>'; });
  h += '<path class="tk-prog" data-bx="tkp" d="' + full + '" style="stroke-dasharray:0 1e6"/>';
  [1 / 3, 2 / 3].forEach(f => { const p = at(f), n = perp(f, 11); h += '<line x1="' + (p.x + n.x).toFixed(1) + '" y1="' + (p.y + n.y).toFixed(1) + '" x2="' + (p.x - n.x).toFixed(1) + '" y2="' + (p.y - n.y).toFixed(1) + '" stroke="#fff" stroke-width="2"/>'; });
  // Ordre de priorité : extrémités, drapeau, secteurs, points nommés, repères kilométriques.
  const s0 = at(0), s1 = at(1), u0 = away(0, .03), u1 = away(1, .97);
  const ends = (p, u, dist, px) => [off(p, { x: u.x * dist, y: u.y * dist }, px), [p.x + 12, p.y + 4, 'start'], [p.x - 12, p.y + 4, 'end'], [p.x, p.y + 22, 'middle'], [p.x, p.y - 14, 'middle'],
    [p.x + 12, p.y + 20, 'start'], [p.x - 12, p.y + 20, 'end'], [p.x + 12, p.y - 10, 'start'], [p.x - 12, p.y - 10, 'end']];
  h += '<circle cx="' + s0.x.toFixed(1) + '" cy="' + s0.y.toFixed(1) + '" r="4" fill="#fff"/>';
  const flag = L.rect([[s1.x + u1.x * 16 - 9, s1.y + u1.y * 16 - 7], [s1.x + 8, s1.y - 22], [s1.x - 26, s1.y - 22], [s1.x + 8, s1.y + 6], [s1.x - 26, s1.y + 6]], 18, 14);
  if (flag) h += '<rect x="' + flag.x.toFixed(1) + '" y="' + flag.y.toFixed(1) + '" width="18" height="14" fill="url(#bxChk)" stroke="#fff" stroke-width="1"/>';
  const fx = flag ? { x: flag.x + 9, y: flag.y + 7 } : s1, uf = flag ? away(1, .97) : u1;
  h += L.text('Arrivée · ' + f1(c.km) + ' km', '', ends(fx, uf, 22, 11.5).concat(ends(s1, u1, 22, 11.5)), 11.5, .56);
  h += L.text('Départ', '', ends(s0, u0, 18, 11.5), 11.5, .56);
  [1 / 6, 1 / 2, 5 / 6].forEach((f, i) => { const p = at(f), a = perp(f, 24), b = perp(f, 34);
    const neg = n => ({ x: -n.x, y: -n.y });
    h += L.text('S' + (i + 1), 'xsl', [off(p, a, 15), off(p, neg(a), 15), off(p, b, 15), off(p, neg(b), 15)], 15, .62); });
  // Points météo nommés du trajet (au plus trois, espacés) : mêmes points que les secteurs, jamais un lieu ajouté.
  const named = [];
  (d.tower || []).filter(r => r.name && Number.isFinite(r.km) && r.km > c.km * .08 && r.km < c.km * .92)
    .forEach(r => { if (named.length < 3 && named.every(n => Math.abs(n.km - r.km) > c.km * .18)) named.push(r); });
  named.forEach(r => { const p = at(r.km / c.km), name = r.name.length > 18 ? r.name.slice(0, 17) + '…' : r.name;
    const t = L.text(name, '', [[p.x + 10, p.y - 9, 'start'], [p.x - 10, p.y - 9, 'end'], [p.x + 10, p.y + 18, 'start'], [p.x - 10, p.y + 18, 'end']], 11.5, .56);
    if (t) h += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.5" fill="#fff"/>' + t; });
  const km = c.km, step = km <= 15 ? 5 : km <= 60 ? 10 : km <= 150 ? 25 : 50;
  for (let k = step; k < km - step * .3; k += step) { const f = k / km, p = at(f), a = perp(f, -12), b = perp(f, -22), lab = k + ' km', neg = n => ({ x: -n.x, y: -n.y });
    h += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.6" fill="#fff"/>' + L.text(lab, 'xkm', [off(p, a, 11), off(p, neg(a), 11), off(p, b, 11), off(p, neg(b), 11)], 11, .62); }
  h += '<path d="M' + bx.toFixed(1) + ',' + (sy - 5) + 'V' + sy + 'H' + (bx + bl).toFixed(1) + 'V' + (sy - 5) + '" fill="none" stroke="#fff" stroke-width="1.5"/><text class="xkm" x="' + (bx + bl / 2).toFixed(1) + '" y="' + (sy - 8) + '" text-anchor="middle">' + String(nice).replace('.', ',') + ' km</text><text class="xnn" x="' + (bx - 14).toFixed(1) + '" y="' + (sy - 2) + '" text-anchor="middle">N↑</text>';
  // Voiture : pastille « TOI » sur fond opaque, dessinée en dernier, donc toujours lisible au-dessus des étiquettes.
  h += '<g data-bx="car" opacity="0"><circle r="11" fill="rgba(240,22,46,.25)"/><circle r="6" fill="#f0162e" stroke="#fff" stroke-width="2"/><rect x="9" y="-22" width="30" height="16" rx="2" fill="#050507" stroke="#f0162e" stroke-width="1"/><text class="xcar" x="24" y="-10" text-anchor="middle">TOI</text></g>';
  svg.innerHTML = h;
  const base = svg.querySelector('[data-bx=tkb]'), len = base && typeof base.getTotalLength === 'function' ? base.getTotalLength() : 0;
  s.track = { base, L: len, prog: svg.querySelector('[data-bx=tkp]'), car: svg.querySelector('[data-bx=car]'), W, H };
}
function liveBcPlace(f) {
  const t = LIVE_BC.track; if (!t || !t.L) return;
  if (f == null) { t.car.setAttribute('opacity', '0'); t.prog.style.strokeDasharray = '0 ' + t.L; return; }
  const q = t.base.getPointAtLength(Math.max(0, Math.min(1, f)) * t.L);
  t.car.setAttribute('transform', 'translate(' + q.x.toFixed(1) + ',' + q.y.toFixed(1) + ')'); t.car.setAttribute('opacity', '1');
  // Pastille « TOI » retournée près d'un bord : jamais coupée.
  const flip = (q.x > t.W - 46 ? 'l' : 'r') + (q.y < 28 ? 'b' : 't');
  if (t.flip !== flip) { t.flip = flip; const r = t.car.querySelector('rect'), x = t.car.querySelector('text'), dx = flip[0] === 'l' ? -39 : 9, dy = flip[1] === 'b' ? 6 : -22;
    r.setAttribute('x', dx); r.setAttribute('y', dy); x.setAttribute('x', dx + 15); x.setAttribute('y', dy + 12); }
  t.prog.style.strokeDasharray = (f * t.L).toFixed(1) + ' ' + t.L;
}
function liveBcAxis(W, H, l, km) {
  return [[0, 'Départ'], [1 / 3, 'S2'], [2 / 3, 'S3'], [1, 'Arrivée']].map(([f, n]) => '<text x="' + (l.l + f * (W - l.l - l.r)).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (f === 0 ? 'start' : f === 1 ? 'end' : 'middle') + '">' +
    n + (km && f > 0 && W >= 420 ? ' · ' + f1(f * km).replace(',0', '') + ' km' : '') + '</text>').join('');
}
// Chaussée estimée (Tr) aux points météo réels du trajet : départ affiché contre la pole (ou contre ton départ prévu).
function liveBcChart() {
  const s = LIVE_BC, d = s.data, fig = liveBcEl('fig'), svg = fig && fig.querySelector('svg'); if (!svg) return;
  const W = fig.clientWidth, H = fig.clientHeight, me = d.roadMe, ot = d.roadOther; s.chart = null;
  const nameOf = h => h === d.shift ? (d.shift ? 'TON ESSAI ' : 'TON DÉPART ') : h === (d.pole && d.pole.shift) ? 'POLE ' : 'TON DÉPART ';
  const atOf = h => d.dep ? addMin(d.dep, (h - d.shift) * 60).slice(11, 16) : '—';
  liveBcHtmlSet(liveBcEl('lg'), me.length ? '<span><i style="--c:#fff"></i>' + esc(nameOf(d.shift) + atOf(d.shift)) + '</span>' + (ot.length ? '<span style="color:var(--bx-purple)"><i style="--c:var(--bx-purple)"></i>' + esc(nameOf(d.other) + atOf(d.other)) + '</span>' : '') : '');
  if (!W || !H) return;
  if (!me.length) { svg.innerHTML = '<text x="' + W / 2 + '" y="' + H / 2 + '" text-anchor="middle">Chaussée estimée indisponible pour ce trajet</text>'; liveBcText('fig-note', 'Aucune température de chaussée lisible aux points du trajet (prévisions absentes ou trop anciennes) : aucune courbe inventée.'); return; }
  const vals = me.concat(ot).map(p => p[1]), lo = Math.min(-2, Math.floor(Math.min(...vals)) - 1), hi = Math.max(4, Math.ceil(Math.max(...vals)) + 1), l = { t: 16, r: 14, b: 26, l: 40 };
  const X = f => l.l + f * (W - l.l - l.r), Y = v => l.t + (hi - v) / (hi - lo) * (H - l.t - l.b), stepY = Math.max(1, Math.ceil((hi - lo) / 6));
  let h = '';
  for (let v = Math.ceil(lo / stepY) * stepY; v <= hi; v += stepY) h += '<line x1="' + l.l + '" x2="' + (W - l.r) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="#272a33"/><text x="' + (l.l - 6) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + '°</text>';
  h += '<line x1="' + l.l + '" x2="' + (W - l.r) + '" y1="' + Y(0).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '" stroke="var(--bx-ice)"/><text x="' + (l.l + 6) + '" y="' + (Y(0) - 6).toFixed(1) + '" style="fill:var(--bx-ice)">0 °C · gel</text>';
  h += '<line x1="' + l.l + '" x2="' + (W - l.r) + '" y1="' + Y(2).toFixed(1) + '" y2="' + Y(2).toFixed(1) + '" stroke="#3a3d48" stroke-dasharray="3 4"/>';
  h += liveBcAxis(W, H, l, d.km);
  const line = (a, col) => a.length > 1 ? '<path d="M' + a.map(p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L') + '" fill="none" stroke="' + col + '" stroke-width="2.5"/>' : '';
  const dots = (a, col) => a.map(p => '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="3" fill="' + col + '"/>').join('');
  h += line(ot, 'var(--bx-purple)') + dots(ot, 'var(--bx-purple)') + line(me, '#fff') + dots(me, '#fff');
  const k = me.reduce((m, p, i) => p[1] < me[m][1] ? i : m, 0), cold = me[k];
  const twin = ot.length ? ot.reduce((m, p) => !m || Math.abs(p[0] - cold[0]) < Math.abs(m[0] - cold[0]) ? p : m, null) : null;
  if (twin && Math.abs(twin[0] - cold[0]) < .02) {
    const rx = X(cold[0]) > W - 150;
    h += '<line x1="' + X(cold[0]).toFixed(1) + '" x2="' + X(cold[0]).toFixed(1) + '" y1="' + Y(cold[1]).toFixed(1) + '" y2="' + Y(twin[1]).toFixed(1) + '" stroke="var(--bx-g1)" stroke-width="1.5" stroke-dasharray="2 3"/>' +
      '<text x="' + (X(cold[0]) + (rx ? -8 : 8)).toFixed(1) + '" text-anchor="' + (rx ? 'end' : 'start') + '" y="' + ((Y(cold[1]) + Y(twin[1])) / 2 + 4).toFixed(1) + '" style="fill:var(--bx-g1)">écart ' + f1(Math.abs(twin[1] - cold[1])) + ' °C</text>';
  }
  h += '<line data-bx="cur" x1="0" x2="0" y1="' + l.t + '" y2="' + (H - l.b) + '" stroke="#f0162e" stroke-width="2" opacity="0"/>';
  svg.innerHTML = h; s.chart = { X, cur: svg.querySelector('[data-bx=cur]') };
  liveBcText('fig-note', 'Point le plus froid : ' + f1(cold[1]).replace('-', '−') + ' °C vers ' + f1(cold[0] * d.km).replace(',0', '') + ' km. Ligne bleue : 0 °C ; pointillé : marge de prudence 2 °C. Estimation aux ' + me.length + ' points météo du trajet, pas une mesure.');
}
// Vitesse moyenne PRÉVUE par tronçon (profil OSRM), en escalier sur la distance. Aucune limitation (gel GPS).
function liveBcProfile() {
  const s = LIVE_BC, r = s.route, min = s.data && s.data.minutes;
  if (!r || !(min > 0)) return null;
  const k = r.profile || [[0, 0], [1, 1]], segs = [];
  for (let i = 1; i < k.length; i++) { const dt = (k[i][0] - k[i - 1][0]) * min / 60, dd = (k[i][1] - k[i - 1][1]) * r.km; if (dd > 0 && dt > 0) segs.push([k[i - 1][1], k[i][1], dd / dt]); }
  return segs.length ? { segs, osrm: !!r.profile, avg: r.km / (min / 60) } : null;
}
function liveBcSpeed() {
  const s = LIVE_BC, fig = liveBcEl('vfig'), svg = fig && fig.querySelector('svg'); if (!svg) return;
  const W = fig.clientWidth, H = fig.clientHeight, P = liveBcProfile(); s.speed = null;
  liveBcHtmlSet(liveBcEl('vlg'), P ? '<span><i style="--c:#fff"></i>' + (P.osrm ? 'VITESSE PRÉVUE PAR TRONÇON' : 'ALLURE MOYENNE (PROFIL ABSENT)') + '</span><span style="color:var(--bx-fg2)">MOYENNE ' + Math.round(P.avg) + ' KM/H · ' + esc(liveBcDur(s.data.minutes)) + '</span>' : '');
  if (!W || !H) return;
  if (!P) { svg.innerHTML = '<text x="' + W / 2 + '" y="' + H / 2 + '" text-anchor="middle">Vitesse prévue indisponible (tracé ou durée absents)</text>'; return; }
  const top = Math.max(130, Math.ceil(Math.max(...P.segs.map(x => x[2])) / 10) * 10 + 10), l = { t: 18, r: 14, b: 26, l: 40 };
  const X = f => l.l + f * (W - l.l - l.r), Y = v => l.t + (1 - Math.min(v, top) / top) * (H - l.t - l.b);
  let h = '';
  [0, 30, 50, 70, 90, 110, 130].filter(v => v <= top).forEach(v => { h += '<line x1="' + l.l + '" x2="' + (W - l.r) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="#272a33"/><text x="' + (l.l - 6) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + v + '</text>'; });
  let p = 'M' + X(0).toFixed(1) + ',' + Y(P.segs[0][2]).toFixed(1);
  P.segs.forEach((x, i) => { if (i) p += 'V' + Y(x[2]).toFixed(1); p += 'H' + X(x[1]).toFixed(1); });
  h += '<path d="' + p + '" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>';
  h += '<line x1="' + l.l + '" x2="' + (W - l.r) + '" y1="' + Y(P.avg).toFixed(1) + '" y2="' + Y(P.avg).toFixed(1) + '" stroke="var(--bx-fg2)" stroke-dasharray="4 4"/>';
  h += liveBcAxis(W, H, l, s.route.km);
  h += '<line data-bx="vcur" x1="0" x2="0" y1="' + l.t + '" y2="' + (H - l.b) + '" stroke="#f0162e" stroke-width="2" opacity="0"/><circle data-bx="vdot" r="4.5" fill="#f0162e" stroke="#fff" stroke-width="1.5" opacity="0"/>';
  svg.innerHTML = h; s.speed = { X, Y, cur: svg.querySelector('[data-bx=vcur]'), dot: svg.querySelector('[data-bx=vdot]') };
}
function liveBcCursor(f, kmh) {
  const s = LIVE_BC, on = f != null;
  if (s.chart) { const x = on ? s.chart.X(f).toFixed(1) : 0; s.chart.cur.setAttribute('x1', x); s.chart.cur.setAttribute('x2', x); s.chart.cur.setAttribute('opacity', on ? '1' : '0'); }
  if (s.speed) {
    const x = on ? s.speed.X(f).toFixed(1) : 0; s.speed.cur.setAttribute('x1', x); s.speed.cur.setAttribute('x2', x); s.speed.cur.setAttribute('opacity', on ? '1' : '0');
    s.speed.dot.setAttribute('cx', x); s.speed.dot.setAttribute('cy', s.speed.Y(kmh || 0).toFixed(1)); s.speed.dot.setAttribute('opacity', on ? '1' : '0');
  }
}
function liveBcRain() {
  const s = LIVE_BC, d = s.data, r = d.rain, iv = liveBcEl('iv'), tl = liveBcEl('tl'), axis = liveBcEl('tla'); if (!iv) return;
  const dep = d.dep ? Date.parse(d.dep + ':00Z') : NaN, arr = d.arr ? Date.parse(d.arr + ':00Z') : NaN, hm = t => t ? t.slice(11, 16) : '—';
  if (!r.available) {
    liveBcText('iv', '—'); iv.style.color = ''; liveBcText('iv-txt', r.stale ? 'Prévisions trop anciennes ou de date inconnue : pas de course contre la pluie tant qu’elles ne sont pas actualisées.' : 'Pluie à l’arrivée non lisible : prévisions horaires du point d’arrivée indisponibles. Aucun écart inventé.');
    liveBcHtmlSet(tl, ''); liveBcHtmlSet(axis, ''); tl.hidden = true; return;
  }
  tl.hidden = false;
  if (!r.rainAt) { liveBcText('iv', 'SEC'); iv.style.color = 'var(--bx-g0)'; liveBcText('iv-txt', 'Aucune pluie de 0,2 mm/h ou plus prévue à l’arrivée jusqu’à ' + hm(r.until) + ' (heure entière).'); }
  else if (r.already) { liveBcText('iv', 'MOUILLÉ'); iv.style.color = 'var(--bx-g3)'; liveBcText('iv-txt', 'Il pleut déjà à l’arrivée à l’heure du départ (0,2 mm/h ou plus) : chaussée mouillée en fin de parcours.'); }
  else {
    const g = Math.abs(r.gapMin), txt = (r.beats ? '+' : '−') + (g >= 60 ? Math.floor(g / 60) + ' h ' + liveBcPad(g % 60) : g + ' min');
    liveBcText('iv', txt); iv.style.color = r.beats ? 'var(--bx-g0)' : 'var(--bx-g3)';
    liveBcText('iv-txt', r.beats ? 'Tu arrives vers ' + hm(d.arr) + ', avant la pluie prévue vers ' + hm(r.rainAt) + ' à l’arrivée (précision à l’heure).' :
      'La pluie est prévue vers ' + hm(r.rainAt) + ' à l’arrivée : elle te rattrape avant ton arrivée vers ' + hm(d.arr) + '.');
  }
  const [a, b] = r.span, x = ms => Math.max(0, Math.min(100, (ms - a) / (b - a) * 100)).toFixed(2) + '%';
  const wet = r.hours.filter(h => h.mm != null && h.mm >= .2).map(h => '<div class="xrain" style="left:' + x(h.ms) + ';width:' + (3600e3 / (b - a) * 100).toFixed(2) + '%"></div>').join('');
  const trip = Number.isFinite(dep) && Number.isFinite(arr) ? '<div class="xtrip' + (r.rainAt && !r.beats ? ' xwet' : '') + '" style="left:' + x(dep) + ';width:' + ((arr - dep) / (b - a) * 100).toFixed(2) + '%"></div>' : '';
  liveBcHtmlSet(tl, wet + trip);
  liveBcHtmlSet(axis, [a, (a + b) / 2, b].map(ms => '<span>' + liveBcHm(Math.round(ms / 36e5) * 36e5) + '</span>').join(''));
}
function liveBcRadio() { liveBcText('radio', '« ' + LIVE_BC.data.radio + ' »'); }
function liveBcSpeak(button) {
  const s = LIVE_BC, wave = liveBcEl('wave');
  try {
    const sy = window.speechSynthesis; if (!sy || typeof SpeechSynthesisUtterance !== 'function') throw new Error('absent');
    if (s.speaking || s.pending) { liveBcSilence(); button.textContent = 'Écouter la radio'; return; }
    const u = new SpeechSynthesisUtterance(s.data.radio); u.lang = 'fr-FR'; u.rate = 1.03;
    const fr = sy.getVoices().find(v => /^fr/i.test(v.lang)); if (fr) u.voice = fr;
    u.onstart = () => { s.pending = false; if (!liveBcAllowed()) { liveBcSilence(); return; } s.speaking = true; if (!liveBcReduced()) wave.classList.add('xon'); button.textContent = 'Couper'; };
    u.onend = u.onerror = () => { s.speaking = s.pending = false; wave.classList.remove('xon'); button.textContent = 'Écouter la radio'; };
    sy.cancel(); s.pending = true; button.textContent = 'Couper'; sy.speak(u);
  } catch (e) { button.textContent = 'Lecture vocale indisponible ici'; button.disabled = true; }
}

// Horloge de course : temps réel (heure de Paris) ou relecture accélérée (6 s avant le départ, puis ≈ 40 s pour tout le trajet).
function liveBcNow(clock) {
  const r = LIVE_BC.replay; if (!r) return clock.now;
  const t = performance.now();
  return r.fastAt == null ? r.base + (t - r.start) : r.fastBase + (t - r.fastAt) * r.speed;
}
function liveBcState() {
  const s = LIVE_BC, d = s.data, clock = garageLiveClock(s.trip, s.route), now = liveBcNow(clock);
  const dep = Number.isFinite(clock.dep) ? clock.dep + d.shift * 3600e3 : NaN, minutes = d.minutes;
  if (!Number.isFinite(dep) || !minutes) return { valid: false, now, clock };
  const dur = minutes * 60000, el = now - dep, ph = el < 0 ? 'pre' : el < dur ? 'run' : 'done';
  const time = Math.max(0, Math.min(1, el / dur)), f = s.route ? LiveRoute.distanceAt(s.route, time) : time;
  const sector = ph === 'pre' ? 0 : ph === 'done' ? 4 : Math.min(3, Math.floor(f * 3 + 1e-9) + 1);
  return { valid: true, now, clock, dep, dur, minutes, el, ph, time, f: ph === 'pre' ? 0 : ph === 'done' ? 1 : f, sector,
    countdown: ph === 'pre' ? Math.ceil(-el / 1000) : 0, speed: ph === 'run' && s.route ? LiveRoute.speedAt(s.route, time, minutes) : 0 };
}
function liveBcReplayStep(st) {
  const r = LIVE_BC.replay; if (!r || !st.valid) return;
  if (r.fastAt == null && st.ph !== 'pre') { r.fastAt = performance.now(); r.fastBase = st.now; r.speed = Math.max(1, st.minutes * 60 / 40); }
  else if (r.fastAt != null && st.ph === 'done' && st.el > st.dur + 3000 * r.speed) { liveBcEndReplay(); return true; }
  return false;
}
function liveBcEndReplay() {
  const s = LIVE_BC; s.replay = null; s.prev = null;
  if (s.raf != null) cancelAnimationFrame(s.raf);
  s.raf = null; liveBcPulse();
}
function liveBcTransitions(a, c) {
  if (!a || !c.valid) return;
  const tail = LIVE_BC.replay ? ' · relecture' : '';
  if (a.ph === 'pre' && c.ph === 'run') liveBcPush(0, 'Feux éteints · départ ' + liveBcHm(c.dep) + (LIVE_BC.replay ? ' · relecture accélérée' : ' · position estimée'));
  if (c.ph !== 'pre') {
    const from = a.ph === 'run' ? a.sector - 1 : a.ph === 'done' ? 3 : 0, to = c.ph === 'done' ? 3 : c.sector - 1, d = LIVE_BC.data;
    for (let i = from; i < to; i++) { const x = d.sectors[i]; liveBcPush(x.level || 0, 'Secteur ' + (i + 1) + ' bouclé (estimé)' + (x.level ? ' · ' + LiveBroadcast.FLAG[x.level] + ', ' + x.why : x.level === 0 ? ' · piste verte' : '') + tail); }
  }
  if (a.ph === 'run' && c.ph === 'done') liveBcPush(0, 'Drapeau à damier · arrivée estimée ' + liveBcHm(c.dep + c.dur) + tail);
}
function liveBcSectors(st) {
  const s = LIVE_BC, d = s.data, node = liveBcEl('secs'); if (!node) return;
  const times = s.route && d.minutes ? LiveRoute.sectors(s.route, d.minutes) : d.minutes ? [d.minutes / 3, d.minutes / 3, d.minutes / 3] : null;
  const starts = times ? [0, times[0], times[0] + times[1]] : null, km = d.km;
  const html = d.sectors.map((x, i) => {
    const state = !st.valid || st.ph === 'pre' ? 'pred' : st.ph === 'done' || i < st.sector - 1 ? 'done' : i === st.sector - 1 ? 'cur' : 'pred';
    const head = '<div class="xsh"><b>S' + (i + 1) + '</b>' + liveBcFlag(x.level) + '</div>';
    const where = (km ? 'km ' + f1(km * i / 3).replace(',0', '') + ' → ' + f1(km * (i + 1) / 3).replace(',0', '') + ' · ' : '') + x.why + (x.nearest ? ' (point le plus proche)' : '') + (x.road != null ? ' · chaussée ' + f1(x.road).replace('-', '−') + ' °C' : '');
    const plan = times ? liveBcDur(times[i]) : '—';
    if (state === 'cur') return '<div class="bx-sb xcur ' + liveBcLv(x.level) + '">' + head + '<div class="xst">' + liveBcDur(Math.max(0, st.el / 60000 - starts[i])) + '</div><div class="xdl"><span class="xtg">EN COURS</span> · prévu ' + plan + '</div><div class="xsw">' + esc(where) + '</div></div>';
    return '<div class="bx-sb x' + state + ' ' + liveBcLv(x.level) + '">' + head + '<div class="xst">' + plan + '</div><div class="xdl"><span class="xtg">' + (state === 'done' ? 'BOUCLÉ · ESTIMÉ' : 'PRÉVU') + '</span> · ' + esc(x.label) + '</div><div class="xsw">' + esc(where) + '</div></div>';
  }).join('');
  liveBcHtmlSet(node, html);
}
function liveBcTick(force) {
  const s = LIVE_BC; if (!s.root || !s.data) return;
  const st = liveBcState();
  if (liveBcReplayStep(st)) return; // fin de relecture : le tick en temps réel a déjà été rendu
  const lightsOn = st.valid ? LiveBroadcast.lights(st.ph, st.countdown, !!s.replay) : 0, lamps = liveBcEl('lights');
  if (lamps && lamps.dataset.on !== String(lightsOn)) {
    lamps.dataset.on = String(lightsOn); lamps.setAttribute('aria-label', 'Feux de départ : ' + lightsOn + ' allumé' + (lightsOn > 1 ? 's' : '') + ' sur 5');
    lamps.querySelectorAll('.bx-lamp').forEach((x, i) => x.classList.toggle('xon', i < lightsOn));
  }
  liveBcPlace(st.valid && s.route ? st.f : null);
  liveBcText('clk', liveBcHms(st.clock.now));
  liveBcTitle(st);
  liveBcText('mode', s.replay ? 'REPLAY ACCÉLÉRÉ' : s.data.shift ? 'DÉPART TESTÉ' : 'ESTIMATION');
  const lstate = liveBcEl('lstate'), hud = s.root.querySelector('.bx-hud');
  let tag, big, line, col = '#fff', ls = 'SUR LA GRILLE', lc = '#fff';
  const head = (s.replay ? 'REPLAY ACCÉLÉRÉ' : s.data.shift ? 'DÉPART TESTÉ · NON ENREGISTRÉ' : 'HEURE RÉELLE') + ' · ';
  if (!st.valid) { tag = head + liveBcHms(st.now); big = '—'; line = 'heure de départ ou durée prévue inconnue · aucune position'; ls = 'INDISPONIBLE'; }
  else if (st.ph === 'pre') {
    tag = head + liveBcHms(st.now); big = 'T−' + liveBcCountdown(st.countdown); col = lightsOn ? '#f0162e' : '#fff';
    line = liveBcDay(st.dep, st.now) + 'départ ' + liveBcHm(st.dep) + ' · arrivée prévue ' + liveBcHm(st.dep + st.dur);
    if (lightsOn) { ls = 'FEUX'; lc = '#f0162e'; }
  } else if (st.ph === 'run') {
    tag = (s.replay ? 'REPLAY · ' : '') + 'POSITION ESTIMÉE · D’APRÈS L’HEURE DE DÉPART'; big = liveBcDur(st.el / 60000); col = 'var(--bx-g0)';
    line = 'reste ' + liveBcDur((st.dur - st.el) / 60000) + (s.route ? ' · ' + f1(s.route.km * (1 - st.f)) + ' km' : '') + ' · arrivée ' + liveBcHm(st.dep + st.dur);
    ls = 'S' + st.sector + ' EN COURS'; lc = 'var(--bx-g0)';
  } else { tag = head + liveBcHms(st.now); big = 'ARRIVÉ'; line = 'arrivée estimée ' + liveBcDay(st.dep + st.dur, st.now) + liveBcHm(st.dep + st.dur) + ' · temps prévu ' + liveBcDur(st.minutes); ls = 'ARRIVÉE'; }
  liveBcText('hud-tag', tag); liveBcText('hud-big', big); liveBcText('hud-line', line);
  if (hud && hud.style.getPropertyValue('--hc') !== col) hud.style.setProperty('--hc', col);
  liveBcText('lstate', ls); if (lstate && lstate.style.getPropertyValue('--st') !== lc) lstate.style.setProperty('--st', lc);
  // Vitesse prévue du tronçon en route, 0 à l'arrêt (grille, arrivée) ; inconnue = « — », jamais un chiffre inventé.
  const kmh = !st.valid ? null : st.ph !== 'run' ? 0 : s.route && Number.isFinite(st.speed) ? st.speed : null;
  liveBcText('spd', kmh == null ? '—' : String(Math.round(kmh)));
  liveBcText('pk', s.route ? 'PK ' + (st.valid ? f1(s.route.km * st.f) : '—') + ' / ' + f1(s.route.km) + ' km' : 'PK — · tracé indisponible');
  const go = s.root.querySelector('[data-bx-act=replay]');
  if (go) {
    const off = !!s.replay || !st.valid || liveBcReduced(); if (go.disabled !== off) go.disabled = off;
    go.title = liveBcReduced() ? 'Animation désactivée : réglage « Réduire les animations » de l’appareil' : !st.valid ? 'Heure de départ ou durée prévue inconnue' : '';
  }
  const t = performance.now(), changed = !s.prev || s.prev.ph !== st.ph || s.prev.sector !== st.sector;
  if (s.prev) liveBcTransitions(s.prev, st);
  if (force === true || changed || t - s.lastDom > 250) { s.lastDom = t; liveBcSectors(st); liveBcCursor(st.valid && st.ph !== 'pre' ? st.f : null, kmh || 0); }
  s.prev = st.valid ? { ph: st.ph, sector: st.sector, dep: st.dep, dur: st.dur, valid: true } : null;
  if (live3dIs(LIVE_BC_VIEW)) live3dUpdate(st, force === true);
}
function liveBcPulse() {
  const s = LIVE_BC; liveBcStop();
  if (!liveBcAllowed() || !s.data) return;
  if (Date.now() - s.dataAt > 60000) liveBcRefreshData();
  liveBcRedraw(); // filet de sécurité si l'observateur de taille n'a pas signalé un changement de largeur
  liveBcTick();
  if (s.replay) s.raf = requestAnimationFrame(liveBcFrame);
  else s.timer = setTimeout(liveBcPulse, 1000 - Date.now() % 1000 + 5);
}
function liveBcFrame() {
  const s = LIVE_BC; s.raf = null;
  if (!s.replay) { liveBcPulse(); return; }
  if (!liveBcAllowed() || liveBcReduced()) { s.replay = null; s.prev = null; liveBcPulse(); return; }
  liveBcTick();
  if (s.replay) s.raf = requestAnimationFrame(liveBcFrame);
}
function liveBcRedraw() {
  const s = LIVE_BC; if (!s.root || !s.data) return;
  const w = s.root.clientWidth; if (w === s.width) return;
  s.width = w; liveBcTrack(); liveBcChart(); liveBcSpeed(); liveBcTick(true);
}
function liveBcSetView(view) {
  const s = LIVE_BC, bx = s.root; if (!bx || (view !== 'plan' && view !== 'carte' && !live3dIs(view))) return;
  if (live3dIs(view) && LIVE_3D.status === 'failed') { live3dFail(LIVE_3D.why); return; }
  bx.dataset.view = view; LIVE_BC_VIEW = view;
  bx.querySelectorAll('[data-bx-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.bxView === view)));
  if (live3dIs(view)) { liveBcTrack(); live3dShow(view); liveBcTick(true); return; }
  live3dHide(); if (LIVE_3D.status !== 'failed') live3dNote('', false);
  if (view === 'plan') { liveBcTrack(); liveBcTick(true); }
}
async function liveBcEnsureRoute() {
  const s = LIVE_BC; if (!s.trip || s.loading) return;
  let route = garageLiveRouteFor(s.trip, s.fallback || GARAGE_LIVE.fallback);
  if (!route && !s.requested && garageLiveCanFetch(s.trip)) {
    s.requested = true; s.loading = true; const token = s.gen;
    liveBcTrack();
    try { const fallback = await garageLiveGeo(s.trip); if (token !== s.gen) return; s.fallback = fallback; route = garageLiveRouteFor(s.trip, fallback); }
    catch (e) { route = null; } finally { if (token === s.gen) s.loading = false; }
    if (token !== s.gen) return;
  }
  const sig = route ? route.signature + '|' + route.min : null;
  if (sig !== (s.route ? s.route.signature + '|' + s.route.min : null)) {
    s.route = route; s.circuit = route ? LiveBroadcast.circuit(route) : null; s.prev = null; s.replay = null;
    liveBcRefreshData(true);
  } else if (!route) liveBcTrack();
}
function liveBcAttach(trip, car, scene) {
  const s = LIVE_BC, root = document.querySelector('#secLive .bx'), context = garageLiveContext(trip);
  if (!root || !trip || LOCKED()) { liveBcDetach(); return; }
  if (root !== s.root || context !== s.context) {
    liveBcDetach(); s.root = root; s.context = context; s.trip = trip; s.car = car; s.scene = scene;
    if (!s.media) {
      s.media = matchMedia('(prefers-reduced-motion: reduce)');
      s.media.addEventListener('change', () => { if (LIVE_BC.replay) liveBcEndReplay(); else liveBcTick(true); });
    }
    root.onclick = event => {
      const b = event.target.closest('[data-bx-shift],[data-bx-act],[data-bx-view]'); if (!b || !root.contains(b) || LIVE_BC.root !== root || !liveBcAllowed()) return;
      if (b.dataset.bxView) { liveBcSetView(b.dataset.bxView); return; }
      const act = b.dataset.bxAct;
      if (b.dataset.bxShift != null || act === 'reset') {
        LIVE_BC.shift = act === 'reset' ? 0 : Number(b.dataset.bxShift) || 0; LIVE_BC.prev = null; if (LIVE_BC.replay) LIVE_BC.replay = null;
        liveBcRefreshData(true); liveBcPulse();
      } else if (act === 'replay' && !b.disabled && !LIVE_BC.replay && !liveBcReduced()) {
        const st = liveBcState(); if (!st.valid) return;
        LIVE_BC.replay = { start: performance.now(), base: st.dep - 6000, fastAt: null }; LIVE_BC.prev = null;
        liveBcPush(0, 'Relecture accélérée · départ ' + liveBcHm(st.dep) + ', trajet en ≈ 40 s · aucune position réelle');
        liveBcPulse();
      } else if (act === 'listen') liveBcSpeak(b);
    };
    // Redessin à l'image suivante, hors du rappel : le circuit peut changer de hauteur (téléphone) et WebKit signalerait
    // sinon une boucle « ResizeObserver loop completed with undelivered notifications ».
    if (typeof ResizeObserver === 'function') { let queued = false; s.resize = new ResizeObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; liveBcRedraw(); }); }); s.resize.observe(root); }
    s.data = null; liveBcRefreshData(true); s.width = root.clientWidth;
    liveBcEnsureRoute();
  } else {
    s.trip = trip; s.car = car; s.scene = scene;
    liveBcRefreshData(); liveBcMount(); if (s.data) liveBcTitle();
    liveBcEnsureRoute();
  }
  liveBcPulse();
}
function liveBcVisibility() {
  if (!LIVE_BC.root) return;
  if (document.hidden || GARAGE_LIVE.suspended) { liveBcStop(); liveBcSilence(); if (LIVE_BC.replay) { LIVE_BC.replay = null; LIVE_BC.prev = null; } }
  else liveBcPulse();
}
document.addEventListener('visibilitychange', liveBcVisibility);
// Le cockpit Carte pose GARAGE_LIVE.suspended dans ses propres écouteurs : la reprise attend la fin de cet évènement.
window.addEventListener('pagehide', () => { liveBcStop(); liveBcSilence(); LIVE_BC.replay = null; LIVE_BC.prev = null; });
window.addEventListener('pageshow', () => setTimeout(liveBcVisibility, 0));
window.addEventListener('twrc-session-expired', liveBcDetach);
