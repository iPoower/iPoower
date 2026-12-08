// @include app/veille-core.js
// ÉCRAN DE VEILLE MÉTÉO (08/12/2026) : l'onglet « Veille » remplace la retransmission Live (identifiant de vue inchangé : « live »,
// raccourci 4, ?vue=live). Pensé pour un PC laissé allumé : il se met à jour tout seul, sans aucune requête nouvelle.
//  - Données : EXACTEMENT celles de Météo pour le lieu affiché (WeatherWatch.snapshot sur wxInput/wxDesk, comme la Station),
//    prochain départ via tripRisk/tripRoadState (comme le briefing et le bulletin). Aucun calcul de risque propre.
//  - Lieu : la position de ce PC (« Ma position » de l'app) quand elle est connue et qu'aucun lieu n'est confirmé ; sinon le lieu
//    choisi dans Météo, avec un bouton pour utiliser la position (permission demandée seulement sur ce geste).
//  - Mise à jour : cycle existant de l'app (relance météo toutes les 5 min si la page est visible, rendu à chaque minute).
//  - Fond animé : transformations et opacité seulement, en pause onglet masqué, coupé si l'animation réduite est demandée.
//  - Écran allumé : verrou d'écran (Screen Wake Lock) seulement sur demande, rendu en quittant l'onglet ; jamais mémorisé.
const VEILLE = { skyKey: '', wake: null, wakeWanted: false, idleTimer: null, resizeTimer: null, entered: false };
const VEILLE_SKY = { night: ['#050b1f', '#14254a'], dawn: ['#1d2b5c', '#e7906a'], day: ['#2f78c8', '#a9d3f2'], dusk: ['#2a2457', '#ef8a5c'] };
const VEILLE_STYLE = `<style>
#veille{--vl-soft:rgba(255,255,255,.74);--vl-line:rgba(255,255,255,.18);--vl-glass:rgba(8,18,40,.42);--vl-ice:#9fe7ff;--vl-amber:#ffb347;--vl-coral:#ff6f59;--vl-green:#7be0a6;
  position:relative;overflow:hidden;isolation:isolate;border-radius:18px;background:#0b1a33;color:#fff;color-scheme:dark;min-height:clamp(540px,calc(100dvh - 190px),1000px);display:flex}
#veille:fullscreen{border-radius:0;min-height:100vh;width:100vw}
#veille *{box-sizing:border-box;min-width:0}
#veille .vl-sky{position:absolute;inset:0;width:100%;height:100%;z-index:0}
#veille .vl-sky .cl{animation:vlDrift linear infinite;will-change:transform}
#veille .vl-sky .rainA{animation:vlFall .9s linear infinite;will-change:transform}
#veille .vl-sky .rainB{animation:vlFall 1.35s linear infinite;will-change:transform}
#veille .vl-sky .snowA{animation:vlFall 7s linear infinite;will-change:transform}
#veille .vl-sky .snowB{animation:vlFall 11s linear infinite;will-change:transform}
#veille .vl-sky .tw{animation:vlTwinkle ease-in-out infinite alternate}
#veille .vl-sky .fog{animation:vlSway ease-in-out infinite alternate;will-change:transform}
@keyframes vlDrift{from{transform:translateX(0)}to{transform:translateX(var(--dx))}}
@keyframes vlFall{from{transform:translate(0,0)}to{transform:translate(var(--fx),var(--fy))}}
@keyframes vlTwinkle{from{opacity:.15}to{opacity:.95}}
@keyframes vlSway{from{transform:translateX(-6%)}to{transform:translateX(6%)}}
#veille.paused .vl-sky *{animation-play-state:paused}
#veille .vl-wrap{text-shadow:0 1px 3px rgba(0,0,0,.35);position:relative;z-index:1;flex:1;display:grid;grid-template-rows:auto 1fr auto auto auto;gap:clamp(8px,2vh,22px);padding:clamp(12px,2.6vh,30px) clamp(14px,4vw,56px);transition:transform 2s ease}
#veille h2.vl-title{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;margin:0}
#veille .vl-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px 16px;flex-wrap:wrap}
#veille .vl-place{font-weight:600;font-size:17px}
#veille .vl-place small{display:block;font-weight:400;color:var(--vl-soft);font-size:14px}
#veille .vl-fresh{display:inline-flex;align-items:center;gap:10px;font-size:14px;color:var(--vl-soft);background:var(--vl-glass);border:1px solid var(--vl-line);border-radius:999px;padding:6px 14px 6px 8px;margin-top:10px}
#veille .vl-fresh svg{width:24px;height:24px;flex:none}
#veille .vl-fresh.late{color:#fff;border-color:var(--vl-amber)}
#veille .vl-clock{text-align:right}
#veille .vl-clock .t{font-family:inherit;font-size:clamp(40px,min(7vw,9vh),96px);font-weight:300;line-height:1;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
#veille .vl-clock .d{color:var(--vl-soft);font-size:16px;margin-top:4px}
#veille .vl-main{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:clamp(16px,3vw,40px);align-items:end}
#veille .vl-cond{font-size:clamp(20px,2.2vw,28px);font-weight:500}
#veille .vl-temp{font-size:clamp(72px,min(15vw,20vh),220px);font-weight:300;line-height:1.05;letter-spacing:-.05em;font-variant-numeric:tabular-nums;white-space:nowrap}
#veille .vl-temp sup{font-size:.32em;font-weight:500;vertical-align:.95em;margin-left:.04em}
#veille .vl-facts{display:flex;flex-wrap:wrap;gap:6px 22px;color:var(--vl-soft);font-size:16px;margin-top:14px}
#veille .vl-facts b{color:#fff;font-weight:600;white-space:nowrap}
#veille .vl-cards{display:grid;gap:12px}
#veille .vl-card{background:var(--vl-glass);border:1px solid var(--vl-line);border-radius:16px;padding:14px 16px}
#veille .vl-card h3{margin:0 0 6px;font-size:14px;font-weight:500;color:var(--vl-soft)}
#veille .vl-card .big{font-size:26px;font-weight:600;line-height:1.15}
#veille .vl-card p{margin:4px 0 0;font-size:15px;color:var(--vl-soft)}
#veille .vl-lv{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:700;color:#10203a;vertical-align:3px;margin-left:6px}
#veille .vl-lv.l0{background:var(--vl-green)}#veille .vl-lv.l1{background:#ffe066}#veille .vl-lv.l2{background:var(--vl-amber)}#veille .vl-lv.l3{background:var(--vl-coral);color:#fff}#veille .vl-lv.lx{background:#c9d0d6}
#veille .vl-rain h3 b{color:#fff;font-weight:600}
#veille .vl-bars{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;align-items:end;height:clamp(30px,5.5vh,64px)}
#veille .vl-bars i{display:block;background:linear-gradient(#bfe6ff,#5fb0ff);border-radius:6px 6px 2px 2px;min-height:3px;opacity:.9}
#veille .vl-bars i.dry{background:rgba(255,255,255,.22)}
#veille .vl-ticks{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;font-size:13px;color:var(--vl-soft);margin-top:4px;font-variant-numeric:tabular-nums}
#veille .vl-fig{position:relative;height:clamp(92px,14vh,160px)}
#veille .vl-fig>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
#veille .vl-fig text{font-size:13px;fill:#fff}
#veille .vl-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-end;transition:opacity .5s}
#veille.idle .vl-tools{opacity:0}
#veille .vl-tools button{font:inherit;font-size:14px;font-weight:500;color:#fff;background:rgba(255,255,255,.1);border:1px solid var(--vl-line);border-radius:10px;padding:8px 12px;min-height:44px;cursor:pointer;touch-action:manipulation}
#veille .vl-tools button[aria-pressed=true]{background:#fff;color:#0b1a33}
#veille .vl-tools button:focus-visible{outline:2px solid var(--vl-ice);outline-offset:2px}
#veille .vl-tools small{color:var(--vl-soft);font-size:13px;margin-right:auto}
@media (max-width:760px){#veille .vl-main{grid-template-columns:minmax(0,1fr)}#veille .vl-clock{text-align:left}#veille .vl-top{flex-direction:column}#veille{margin:0 -4px}}
@media (prefers-reduced-motion:reduce){#veille .vl-wrap,#veille .vl-tools{transition:none}#veille .vl-sky *{animation:none!important}}
</style>`;
function veilleHtml() {
  return `<div id="veille" class="veille"><svg class="vl-sky" aria-hidden="true" focusable="false"></svg><div class="vl-wrap">
    <h2 class="vl-title">Écran de veille météo</h2>
    <header class="vl-top"><div><div class="vl-place" data-vl="place"></div><div class="vl-fresh" data-vl="fresh" role="status"></div></div>
      <div class="vl-clock"><div class="t" data-vl="clock"></div><div class="d" data-vl="day"></div></div></header>
    <section class="vl-main"><div><div class="vl-cond" data-vl="cond"></div><div class="vl-temp" data-vl="temp"></div><div class="vl-facts" data-vl="facts"></div></div>
      <div class="vl-cards"><section class="vl-card"><h3>Route ici, maintenant</h3><div class="big" data-vl="road"></div><p data-vl="roadWhy"></p></section>
        <section class="vl-card"><h3>Prochain départ</h3><div class="big" data-vl="dep"></div><p data-vl="depWhy"></p></section></div></section>
    <section class="vl-card vl-rain"><h3 data-vl="rainTitle"></h3><div class="vl-bars" data-vl="bars" aria-hidden="true"></div><div class="vl-ticks" data-vl="ticks" aria-hidden="true"></div></section>
    <section class="vl-card vl-hours"><h3>Les 12 prochaines heures</h3><div class="vl-fig" data-vl="fig"></div></section>
    <div class="vl-tools" data-vl="tools"></div>
  </div></div>`;
}
const veilleSet = (root, key, html) => { const el = root.querySelector('[data-vl="' + key + '"]'); if (el && el._vl !== html) { el.innerHTML = html; el._vl = html; } };
const veilleLv = (lv, name) => `<span class="vl-lv l${lv}">${esc(name)}</span>`;
function veilleVis(v) { return !Number.isFinite(v) ? '—' : v >= 10000 ? '> 10 km' : v >= 1000 ? f1(v / 1000) + ' km' : f0(v) + ' m'; }
function veilleRing(frac, late) {
  const r = 10, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="${r}" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="3"/><circle cx="13" cy="13" r="${r}" fill="none" stroke="${late ? '#ffb347' : '#9fe7ff'}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${(c * frac).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 13 13)"/></svg>`;
}
// Lieu affiché : la position de ce PC dès qu'elle est connue, sauf lieu confirmé (le contexte de l'app reste alors ce lieu).
// Retourne vrai si le lieu a changé (le rendu complet suit, hors du rendu en cours).
function veilleEnter() {
  if (typeof PLACE !== 'undefined' && PLACE.conf) return false;
  if (GPS && UI.loc !== 'gps') { UI.loc = 'gps'; return true; }
  return false;
}
function renderLive() {
  const el = $('#secLive'); if (!el) return;
  el.hidden = UI.view !== 'live';
  if (el.getAttribute('aria-label') !== 'Veille : écran météo qui se met à jour tout seul') el.setAttribute('aria-label', 'Veille : écran météo qui se met à jour tout seul');
  if (el.hidden) { if (el.innerHTML) { veilleStop(); el.innerHTML = ''; } VEILLE.entered = false; return; }
  if (LOCKED()) { veilleStop(); el.innerHTML = '<div class="mod-h"><h2>🌙 Veille</h2></div><p class="sub">Déverrouille Race Control pour retrouver l’écran de veille.</p>'; return; }
  if (!VEILLE.entered) { VEILLE.entered = true; if (veilleEnter()) { setTimeout(() => { rebuild(); renderAll(); }, 0); } }
  let root = el.querySelector('#veille');
  if (!root) { el.innerHTML = VEILLE_STYLE + veilleHtml(); root = el.querySelector('#veille'); VEILLE.skyKey = ''; veilleBind(root); }
  veilleFill(root);
}
function veilleFill(root) {
  const now = new Date(), loc = curLoc(), m = CX && CX.m;
  const input = m && wxInput(), desk = input && wxDesk(input);
  const s = input && desk ? WeatherWatch.snapshot({ input, desk, model: m, raw: RAW[UI.loc], place: loc, offline: offlineNow(), demo: DEMO.on, nowMs: Date.now() }) : null;
  const gps = loc && loc.gps && GPS, acc = gps && Number.isFinite(GPS.acc) ? GPS.acc : null;
  veilleSet(root, 'place', esc(loc ? loc.name || 'Lieu' : 'Lieu inconnu') + '<small>' + (gps ? 'Position de ce PC' + (acc ? ' · précision ' + (acc >= 1000 ? '~' + Math.round(acc / 1000) + ' km' : '±' + acc + ' m') : '') : 'Lieu choisi dans Météo') + '</small>');
  veilleSet(root, 'clock', pad(now.getHours()) + ':' + pad(now.getMinutes()));
  veilleSet(root, 'day', esc(now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })));
  const fr = VeillePure.freshness({ fetchedAt: s ? s.fetchedAt : null, nowMs: Date.now(), everyMs: AUTO_MS, mode: s ? s.mode : '', fresh: !!(s && s.fresh) });
  root.querySelector('[data-vl="fresh"]').classList.toggle('late', fr.late);
  veilleSet(root, 'fresh', veilleRing(fr.frac, fr.late) + '<span>' + esc(fr.text) + '</span>');
  const cur = m && m.cur || {}, code = Number.isFinite(cur.code) ? cur.code : null;
  if (s && s.coverage) {
    veilleSet(root, 'cond', esc(code == null ? 'Conditions actuelles' : wx(code)) + (s.mode === 'LIVE' ? '' : ' · <small>' + esc(s.mode.toLowerCase()) + '</small>'));
    veilleSet(root, 'temp', Number.isFinite(s.current.T) ? VeillePure.fr1(s.current.T) + '<sup>°C</sup>' : '—');
    veilleSet(root, 'facts', `<span>Ressenti <b>${Number.isFinite(s.current.Tapp) ? VeillePure.fr1(s.current.Tapp) + ' °C' : '—'}</b></span><span>Vent <b>${Number.isFinite(s.wind) ? f0(s.wind) + ' km/h' : '—'}</b></span>` +
      (Number.isFinite(cur.RH) ? `<span>Humidité <b>${f0(cur.RH)} %</b></span>` : '') + `<span>Visibilité <b>${veilleVis(s.vis)}</b></span>`);
    const rl = s.road && Number.isFinite(s.road.score) ? Math.max(0, Math.min(3, s.road.level)) : null;
    veilleSet(root, 'road', (Number.isFinite(s.roadT) ? VeillePure.fr1(s.roadT) + ' °C' : 'Chaussée inconnue') + (rl == null ? veilleLv('x', 'INDÉTERMINÉ') : veilleLv(rl, LV[rl].name)));
    // Motif : la règle gel quand elle alerte ; sinon, si la route est en alerte pour une autre cause, le titre de Météo (même
    // phénomène dominant) ; jamais « aucun risque » sous un niveau VIGILANCE ou plus.
    const frostOn = s.frost && s.frost.lv >= 1, why = frostOn ? s.frost.line : rl >= 1 ? (s.hero && s.hero.title) || 'Conditions à surveiller (moteur Météo)' : (s.frost && s.frost.line) || (s.hero && s.hero.title);
    veilleSet(root, 'roadWhy', esc(why || 'Estimation du moteur Race Control, pas un capteur routier.'));
  } else {
    veilleSet(root, 'cond', 'Météo indisponible pour ce lieu');
    veilleSet(root, 'temp', '—'); veilleSet(root, 'facts', '<span>Les prévisions reçues ne couvrent pas l’heure actuelle. Nouvel essai automatique.</span>');
    veilleSet(root, 'road', 'Chaussée inconnue' + veilleLv('x', 'INDÉTERMINÉ')); veilleSet(root, 'roadWhy', 'Aucune donnée : rien n’est extrapolé.');
  }
  const snap = APP_CONTEXT.snapshot || {}, t = snap.activeTrip || snap.nextTrip || null;
  if (t && t.dep) {
    const r = tripRisk(t), today = t.dep.slice(0, 10) === nowIn('Europe/Paris').slice(0, 10);
    veilleSet(root, 'dep', esc((snap.activeTrip ? 'En cours · ' : today ? '' : t.dep.slice(8, 10) + '/' + t.dep.slice(5, 7) + ' · ') + t.dep.slice(11, 16)) + (r ? `<span class="vl-lv l${riskCls(r)}">${esc(riskName(r))}</span>` : ''));
    veilleSet(root, 'depWhy', esc(r ? 'Chaussée ' + tripRoadState(t) + (t.sum && Number.isFinite(t.sum.TrMin) ? ' · minimum ' + VeillePure.fr1(t.sum.TrMin) + ' °C sur le trajet' : '') : 'Trajet pas encore analysé'));
  } else { veilleSet(root, 'dep', 'Aucun départ prévu'); veilleSet(root, 'depWhy', 'Agenda, Trajet ou travail : le prochain départ s’affiche ici.'); }
  const rn = VeillePure.rain(input && input.nowcast);
  veilleSet(root, 'rainTitle', esc(rn.title).replace(/(aucune|en cours|dans \d+ min)/, '<b>$1</b>'));
  veilleSet(root, 'bars', rn.bars.map(b => `<i class="${b.dry ? 'dry' : ''}" style="height:${Math.round(b.h * 100)}%"></i>`).join(''));
  veilleSet(root, 'ticks', rn.bars.map((b, i) => `<span>${i % 2 ? '' : esc(b.hh)}</span>`).join(''));
  veilleHours(root, s ? s.timeline : []);
  veilleTools(root, gps);
  // Anti-marquage des écrans OLED : quelques pixels de décalage par minute.
  const mn = Math.floor(Date.now() / 60000), wrap = root.querySelector('.vl-wrap');
  wrap.style.transform = `translate(${(mn % 5 - 2) * 2}px,${(mn % 3 - 1) * 2}px)`;
  const hourStr = input ? input.now : nowIn('Europe/Paris');
  const ph = VeillePure.phase(hourStr, input && input.sun.sunrise, input && input.sun.sunset);
  const sc = VeillePure.scene({ code, cloud: cur.cloud, P: s ? s.rain : null, vis: s ? s.vis : null, snow: s ? s.snow : null });
  veilleSky(root, sc, ph, hourStr);
}
function veilleHours(root, timeline) {
  const box = root.querySelector('[data-vl="fig"]'), c = VeillePure.curve(timeline, box.clientWidth, box.clientHeight);
  if (!c) { veilleSet(root, 'fig', '<p class="sub">Températures indisponibles</p>'); return; }
  let g = c.zero == null ? '' : `<line x1="14" x2="${c.W - 14}" y1="${c.zero.toFixed(1)}" y2="${c.zero.toFixed(1)}" stroke="#9fe7ff" stroke-dasharray="4 5" opacity=".7"/><text x="${c.W - 14}" y="${(c.zero - 6).toFixed(1)}" text-anchor="end" style="fill:#9fe7ff">0 °C</text>`;
  c.points.forEach(p => { if (p.bar) g += `<rect x="${(p.x - 6).toFixed(1)}" y="${(c.base - 4 - p.bar).toFixed(1)}" width="12" height="${p.bar.toFixed(1)}" rx="3" fill="#5fb0ff" opacity=".85"/>`; });
  g += `<path d="${c.d}" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>`;
  c.points.forEach(p => { if (!p.label) return;
    if (p.T != null) g += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="${p.T <= 0 ? '#9fe7ff' : '#fff'}"/><text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle">${p.T === 0 ? 0 : Math.round(p.T)}°</text>`;
    g += `<text x="${p.x.toFixed(1)}" y="${c.H - 2}" text-anchor="middle" opacity=".75">${esc(p.hh)}</text>`; });
  veilleSet(root, 'fig', `<svg viewBox="0 0 ${c.W} ${c.H}" role="img" aria-label="Température et pluie prévues sur les 12 prochaines heures">${g}</svg>`);
}
function veilleTools(root, gps) {
  const fs = !!document.fullscreenElement, wake = 'wakeLock' in navigator;
  veilleSet(root, 'tools', `<small>Se met à jour tout seul, toutes les 5 min tant que la page reste ouverte.</small>` +
    (gps ? '' : '<button data-act="locate">📍 Utiliser la position de ce PC</button>') +
    (wake ? `<button data-act="veille-wake" aria-pressed="${!!VEILLE.wake}">${VEILLE.wake ? '🔆 Écran gardé allumé' : '🔆 Garder l’écran allumé'}</button>` : '') +
    (document.fullscreenEnabled ? `<button data-act="veille-fs" aria-pressed="${fs}">${fs ? '⤡ Quitter le plein écran' : '⛶ Plein écran'}</button>` : ''));
}
// Ciel : redessiné seulement si la scène, le moment, la taille ou l'heure changent (pas de saut d'animation chaque minute).
function veilleSky(root, sc, ph, hourStr) {
  const svg = root.querySelector('.vl-sky'), W = Math.max(1, Math.round(root.clientWidth)), H = Math.max(1, Math.round(root.clientHeight));
  const hr = +hourStr.slice(11, 13) + +hourStr.slice(14, 16) / 60, key = [sc.kind, Math.round(sc.clouds * 10), ph, W, H, Math.floor(hr)].join('|');
  if (key === VEILLE.skyKey) return; VEILLE.skyKey = key;
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  let [a, b] = VEILLE_SKY[ph];
  if (sc.clouds > 0.5) { a = ph === 'day' ? '#5d6f86' : '#1b2436'; b = ph === 'day' ? '#9aa9bb' : '#3a4558'; }
  if (sc.kind === 'fog') { a = ph === 'day' ? '#8e9aa6' : '#2c3440'; b = ph === 'day' ? '#c9d0d6' : '#56606b'; }
  let g = `<defs><linearGradient id="vlG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <radialGradient id="vlGlow"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="vlFog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#vlG)"/>`;
  if ((ph === 'night' || ph === 'dawn') && sc.clouds < 0.5 && sc.kind !== 'fog') for (let i = 0; i < 140; i++) { const tw = rnd() < 0.35;
    g += `<circle ${tw ? `class="tw" style="animation-duration:${(2 + rnd() * 4).toFixed(1)}s;animation-delay:-${(rnd() * 5).toFixed(1)}s"` : ''} cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * H * 0.6).toFixed(0)}" r="${(rnd() * 1.3 + 0.3).toFixed(1)}" fill="#fff" opacity="${((ph === 'dawn' ? 0.4 : 1) * (rnd() * 0.7 + 0.2)).toFixed(2)}"/>`; }
  const day = ph === 'day' || ph === 'dawn' || ph === 'dusk' ? hr >= 6 && hr <= 20 : false;
  const f = day ? Math.max(0, Math.min(1, (hr - 7.5) / 9.5)) : ((hr + 24 - 17) % 24) / 14.5, bx = W * (0.12 + 0.76 * f), by = H * (0.42 - 0.3 * Math.sin(Math.PI * f));
  if (sc.kind !== 'fog' && sc.clouds < 0.8) g += `<circle cx="${bx.toFixed(0)}" cy="${by.toFixed(0)}" r="${day ? 90 : 60}" fill="url(#vlGlow)" opacity=".5"/><circle cx="${bx.toFixed(0)}" cy="${by.toFixed(0)}" r="${day ? 30 : 20}" fill="${day ? '#fff6d8' : '#f2f4ff'}"/>`;
  // Nuages : partent hors champ à gauche et traversent en 2 à 4 min (retard négatif : déjà répartis à l'ouverture).
  const cl = Math.max(2, Math.round(sc.clouds * 10));
  for (let i = 0; i < cl; i++) { const y = H * (0.06 + rnd() * 0.34), r = 50 + rnd() * 90, c = ph === 'day' ? '#eef3f8' : '#5b6578', x = -r * 2.4, dur = 120 + rnd() * 120;
    g += `<g class="cl" style="--dx:${(W + r * 4.8).toFixed(0)}px;animation-duration:${dur.toFixed(0)}s;animation-delay:-${(rnd() * dur).toFixed(0)}s" opacity="${((sc.clouds < 0.2 ? 0.18 : 0.35) + rnd() * 0.35).toFixed(2)}" fill="${c}"><ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${(r * 1.6).toFixed(0)}" ry="${(r * 0.45).toFixed(0)}"/><ellipse cx="${(x - r * 0.5).toFixed(0)}" cy="${(y - r * 0.22).toFixed(0)}" rx="${(r * 0.7).toFixed(0)}" ry="${(r * 0.45).toFixed(0)}"/><ellipse cx="${(x + r * 0.4).toFixed(0)}" cy="${(y - r * 0.3).toFixed(0)}" rx="${(r * 0.8).toFixed(0)}" ry="${(r * 0.55).toFixed(0)}"/></g>`; }
  // Pluie (deux couches de traits) ou neige (deux couches de flocons), chacune dessinée deux fois pour une boucle sans couture.
  if (sc.kind === 'rain') for (const [cls, n, w, op, len] of [['rainB', 70, 1, 0.3, 14], ['rainA', 60, 1.6, 0.5, 24]]) {
    let lines = ''; for (let i = 0; i < n; i++) { const x = rnd() * (W + H * 0.3), y = rnd() * H; lines += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - len * 0.27).toFixed(0)}" y2="${(y + len).toFixed(0)}"/><line x1="${(x + H * 0.27).toFixed(0)}" y1="${(y - H).toFixed(0)}" x2="${(x + H * 0.27 - len * 0.27).toFixed(0)}" y2="${(y - H + len).toFixed(0)}"/>`; }
    g += `<g class="${cls}" style="--fx:${(-H * 0.27).toFixed(0)}px;--fy:${H}px" stroke="#d6ecff" stroke-width="${w}" stroke-linecap="round" opacity="${op}">${lines}</g>`; }
  if (sc.kind === 'snow') for (const [cls, n, r0, op] of [['snowB', 70, 1.4, 0.55], ['snowA', 50, 2.6, 0.85]]) {
    let dots = ''; for (let i = 0; i < n; i++) { const x = rnd() * W, y = rnd() * H, r = (r0 * (0.6 + rnd() * 0.6)).toFixed(1); dots += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r}"/><circle cx="${x.toFixed(0)}" cy="${(y - H).toFixed(0)}" r="${r}"/>`; }
    g += `<g class="${cls}" style="--fx:0px;--fy:${H}px" fill="#fff" opacity="${op}">${dots}</g>`; }
  if (sc.kind === 'fog') for (let i = 0; i < 6; i++) g += `<rect class="fog" style="animation-duration:${(30 + rnd() * 30).toFixed(0)}s;animation-delay:-${(rnd() * 30).toFixed(0)}s" x="${(-W * 0.1).toFixed(0)}" y="${(H * (0.12 + i * 0.13)).toFixed(0)}" width="${(W * 1.2).toFixed(0)}" height="${(H * 0.22).toFixed(0)}" fill="url(#vlFog)" opacity="${(0.5 + rnd() * 0.5).toFixed(2)}"/>`;
  g += `<path d="M0 ${(H * 0.86).toFixed(0)} Q ${(W * 0.2).toFixed(0)} ${(H * 0.8).toFixed(0)} ${(W * 0.42).toFixed(0)} ${(H * 0.85).toFixed(0)} T ${W} ${(H * 0.82).toFixed(0)} V ${H} H 0 Z" fill="#06101f" opacity=".55"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.innerHTML = g;
  root.dataset.scene = sc.kind; root.dataset.phase = ph;
}
function veilleBind(root) {
  root.classList.toggle('paused', document.hidden);
  // Plein écran : commandes masquées après 4 s sans mouvement de souris, réaffichées au moindre geste.
  const wake = () => { root.classList.remove('idle'); clearTimeout(VEILLE.idleTimer); if (document.fullscreenElement === root) VEILLE.idleTimer = setTimeout(() => root.classList.add('idle'), 4000); };
  ['mousemove', 'keydown', 'pointerdown'].forEach(ev => root.addEventListener(ev, wake, { passive: true }));
}
function veilleStop() {
  clearTimeout(VEILLE.idleTimer); VEILLE.wakeWanted = false; VEILLE.skyKey = '';
  if (VEILLE.wake) { const w = VEILLE.wake; VEILLE.wake = null; w.release().catch(() => {}); }
  if (document.fullscreenElement && document.fullscreenElement.id === 'veille') document.exitFullscreen().catch(() => {});
}
function veilleFullscreen() {
  const root = document.getElementById('veille'); if (!root) return;
  const done = () => { const r = document.getElementById('veille'); if (r) veilleTools(r, curLoc() && curLoc().gps && GPS); };
  (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).then(done, done);
}
async function veilleWake() {
  if (!('wakeLock' in navigator)) return;
  if (VEILLE.wake) { VEILLE.wakeWanted = false; const w = VEILLE.wake; VEILLE.wake = null; await w.release().catch(() => {}); }
  else { VEILLE.wakeWanted = true; await veilleWakeAcquire(); }
  const root = document.getElementById('veille'); if (root) veilleTools(root, curLoc() && curLoc().gps && GPS);
}
async function veilleWakeAcquire() {
  if (!VEILLE.wakeWanted || VEILLE.wake || document.hidden || UI.view !== 'live') return;
  try { const w = await navigator.wakeLock.request('screen'); VEILLE.wake = w; w.addEventListener('release', () => { if (VEILLE.wake === w) VEILLE.wake = null; const r = document.getElementById('veille'); if (r) veilleTools(r, curLoc() && curLoc().gps && GPS); }); }
  catch (e) { VEILLE.wakeWanted = false; }
}
document.addEventListener('visibilitychange', () => {
  const root = document.getElementById('veille'); if (!root) return;
  root.classList.toggle('paused', document.hidden);
  if (!document.hidden) veilleWakeAcquire();   // le navigateur rend le verrou quand l'onglet est masqué : repris au retour si demandé
});
document.addEventListener('fullscreenchange', () => { const r = document.getElementById('veille'); if (r) { VEILLE.skyKey = ''; r.classList.remove('idle'); if (UI.view === 'live' && !LOCKED()) veilleFill(r); } });
window.addEventListener('resize', () => { clearTimeout(VEILLE.resizeTimer); VEILLE.resizeTimer = setTimeout(() => { const r = document.getElementById('veille'); if (r && UI.view === 'live' && !LOCKED()) veilleFill(r); }, 250); });
window.addEventListener('twrc-session-expired', veilleStop);
