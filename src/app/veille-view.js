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
//  - Veille 2.0 (09/12/2026) : horloge-pluie (radar 2 h autour de l'heure), phrase du moment, grille de départ à 5 feux,
//    stations mesurées autour (relais), ruban du temps sur 12 h (retour à maintenant après 1 min) et lecture à 3 m (session).
//  - Prévision du trajet (09/12/2026) : au départ, à l'arrivée et sur le parcours, dans la grille de départ ; jamais de lieu.
const VEILLE = { skyKey: '', wake: null, wakeWanted: false, idleTimer: null, resizeTimer: null, entered: false, at: 0, atTimer: null, far: false };
const VEILLE_SKY = { night: ['#050b1f', '#14254a'], dawn: ['#1d2b5c', '#e7906a'], day: ['#2f78c8', '#a9d3f2'], dusk: ['#2a2457', '#ef8a5c'] };
const VEILLE_STYLE = `<style>
#veille{--vl-soft:rgba(255,255,255,.78);--vl-line:rgba(255,255,255,.18);--vl-glass:rgba(6,12,30,.56);--vl-ice:#9fe7ff;--vl-amber:#ffb347;--vl-gold:#ffd66b;--vl-coral:#ff6f59;--vl-green:#7be0a6;
  position:relative;overflow:hidden;isolation:isolate;border-radius:18px;background:#0b1a33;color:#fff;color-scheme:dark;min-height:clamp(560px,calc(100dvh - 190px),1000px);display:flex}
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
#veille .vl-wrap{text-shadow:0 1px 4px rgba(0,0,0,.45);position:relative;z-index:1;flex:1;display:grid;grid-template-rows:auto 1fr auto auto;gap:clamp(10px,2vh,22px);padding:clamp(12px,2.6vh,30px) clamp(14px,3.6vw,56px);transition:transform 2s ease}
#veille h2.vl-title{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;margin:0}
#veille .vl-top{display:flex;justify-content:space-between;align-items:center;gap:10px 16px;flex-wrap:wrap}
#veille .vl-place{font-weight:600;font-size:17px}
#veille .vl-place small{display:block;font-weight:400;color:var(--vl-soft);font-size:14px}
#veille .vl-fresh{display:inline-flex;align-items:center;gap:10px;font-size:14px;color:var(--vl-soft);background:var(--vl-glass);border:1px solid var(--vl-line);border-radius:999px;padding:6px 14px 6px 8px}
#veille .vl-fresh svg{width:24px;height:24px;flex:none}
#veille .vl-fresh.late{color:#fff;border-color:var(--vl-amber)}
#veille .vl-main{display:grid;grid-template-columns:auto minmax(0,1fr);gap:clamp(16px,3.4vw,48px);align-items:center}
#veille .vl-dial{position:relative;width:clamp(260px,min(36vw,54vh),560px);aspect-ratio:1}
#veille .vl-dial>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
#veille .vl-dial text{font:600 14px system-ui,sans-serif;fill:rgba(255,255,255,.85)}
#veille .vl-mid{position:absolute;inset:16%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center}
#veille .vl-pill{font-size:12px;font-weight:700;letter-spacing:.12em;color:#141413;background:var(--vl-amber);border-radius:999px;padding:3px 10px;text-shadow:none}
#veille .vl-clock{font-size:clamp(44px,min(8vw,10vh),108px);font-weight:600;line-height:1;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
#veille .vl-day{color:var(--vl-soft);font-size:clamp(13px,1.4vw,18px)}
#veille .vl-rainline{font-size:clamp(14px,1.6vw,21px);font-weight:600;color:var(--vl-ice);margin-top:6px}
#veille .vl-legend{font-size:12px;color:var(--vl-soft)}
#veille .vl-right{display:flex;flex-direction:column;gap:clamp(10px,1.8vh,18px)}
#veille .vl-k{font-size:12px;font-weight:700;letter-spacing:.2em;color:var(--vl-gold)}
#veille .vl-sent{margin:6px 0 0;font-size:clamp(18px,2vw,28px);line-height:1.3;font-weight:500}
#veille .vl-now{display:flex;align-items:flex-end;gap:clamp(14px,2.4vw,32px);flex-wrap:wrap}
#veille .vl-cond{font-size:15px;color:var(--vl-soft)}
#veille .vl-temp{font-size:clamp(64px,min(10vw,15vh),150px);font-weight:300;line-height:.95;letter-spacing:-.04em;font-variant-numeric:tabular-nums;white-space:nowrap}
#veille .vl-temp sup{font-size:.32em;font-weight:500;vertical-align:.95em;margin-left:.04em}
#veille .vl-facts{display:grid;grid-template-columns:repeat(2,minmax(0,auto));gap:6px 22px;color:var(--vl-soft);font-size:15px;padding-bottom:6px}
#veille .vl-facts b{color:#fff;font-weight:600;white-space:nowrap}
#veille .vl-cards{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:14px}
#veille .vl-card{background:var(--vl-glass);border:1px solid var(--vl-line);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:8px}
#veille .vl-card h3{margin:0;font-size:13px;font-weight:700;letter-spacing:.14em;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
#veille .vl-card h3 span{font-weight:500;letter-spacing:0;color:var(--vl-soft)}
#veille .vl-card p{margin:0;font-size:15px;color:var(--vl-soft)}
#veille .vl-card p.adv{color:var(--vl-gold);font-weight:600}
#veille .vl-card p:empty,#veille .vl-fc:empty{display:none}
#veille .vl-fc{border-top:1px solid var(--vl-line);padding-top:8px;display:grid;gap:3px;font-size:15px}
#veille .vl-fc b{font-size:12px;font-weight:700;letter-spacing:.14em;color:var(--vl-soft)}
#veille .vl-fc small{color:var(--vl-soft);font-size:13px}
#veille .vl-grid{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
#veille .vl-lights{display:flex;gap:8px}
#veille .vl-lights i{width:28px;height:28px;border-radius:50%;border:2px solid rgba(255,255,255,.3);background:rgba(0,0,0,.35)}
#veille .vl-lights i.on{border-color:var(--c);background:var(--c);box-shadow:0 0 14px var(--c)}
#veille .vl-verdict{font-size:clamp(20px,2vw,28px);font-weight:800;letter-spacing:.04em}
#veille .vl-st{display:flex;justify-content:space-between;align-items:center;gap:10px}
#veille .vl-st small{display:block;color:var(--vl-soft);font-size:12px}
#veille .vl-st b{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums}
#veille .vl-ribbon{display:grid;grid-template-columns:repeat(12,minmax(56px,1fr));gap:8px;overflow-x:auto;padding:2px}
#veille .vl-ribbon button{font:inherit;color:#fff;display:flex;flex-direction:column;align-items:center;gap:3px;min-height:44px;padding:8px 4px;border-radius:14px;cursor:pointer;background:var(--vl-glass);border:2px solid var(--vl-line);touch-action:manipulation;text-shadow:inherit}
#veille .vl-ribbon button[aria-pressed=true]{border-color:var(--vl-amber);background:rgba(255,255,255,.18)}
#veille .vl-ribbon .h{font-size:13px;color:var(--vl-soft)}
#veille .vl-ribbon .t{font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
#veille .vl-ribbon .b{display:flex;align-items:flex-end;justify-content:center;height:26px;width:100%}
#veille .vl-ribbon .b i{display:block;width:12px;border-radius:4px;background:#5fb0ff}
#veille .vl-ribbon .b i.dry{height:2px;background:rgba(255,255,255,.25)}
#veille .vl-ribbon .d{width:10px;height:10px;border-radius:50%}
#veille .c0{--c:var(--vl-green);color:var(--vl-green)}#veille .c1{--c:#ffe066;color:#ffe066}#veille .c2{--c:var(--vl-amber);color:var(--vl-amber)}#veille .c3{--c:var(--vl-coral);color:var(--vl-coral)}#veille .cx{--c:#c9d0d6;color:#c9d0d6}
#veille .vl-ribbon .d.c0{background:var(--vl-green)}#veille .vl-ribbon .d.c1{background:#ffe066}#veille .vl-ribbon .d.c2{background:var(--vl-amber)}#veille .vl-ribbon .d.c3{background:var(--vl-coral)}#veille .vl-ribbon .d.cx{background:#c9d0d6}
#veille .vl-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-end;transition:opacity .5s}
#veille.idle .vl-tools{opacity:0}
#veille .vl-tools button{font:inherit;font-size:14px;font-weight:500;color:#fff;background:rgba(255,255,255,.1);border:1px solid var(--vl-line);border-radius:10px;padding:8px 12px;min-height:44px;cursor:pointer;touch-action:manipulation}
#veille .vl-tools button[aria-pressed=true]{background:#fff;color:#0b1a33}
#veille button:focus-visible{outline:2px solid var(--vl-ice);outline-offset:2px}
#veille .vl-tools small{color:var(--vl-soft);font-size:13px;margin-right:auto}
#veille.far .vl-detail{display:none}
#veille.far .vl-sent{font-size:clamp(24px,3vw,40px)}
#veille.far .vl-temp{font-size:clamp(80px,min(14vw,20vh),200px)}
@media (max-width:860px){#veille .vl-main{grid-template-columns:minmax(0,1fr)}#veille .vl-dial{width:min(100%,380px);margin:0 auto}#veille .vl-cards{grid-template-columns:minmax(0,1fr)}#veille{margin:0 -4px}}
@media (prefers-reduced-motion:reduce){#veille .vl-wrap,#veille .vl-tools{transition:none}#veille .vl-sky *{animation:none!important}}
</style>`;
function veilleHtml() {
  return `<div id="veille" class="veille"><svg class="vl-sky" aria-hidden="true" focusable="false"></svg><div class="vl-wrap">
    <h2 class="vl-title">Écran de veille météo</h2>
    <header class="vl-top"><div class="vl-place" data-vl="place"></div><div class="vl-fresh" data-vl="fresh" role="status"></div></header>
    <section class="vl-main">
      <div class="vl-dial"><div data-vl="dial"></div><div class="vl-mid"><span data-vl="pill"></span><div class="vl-clock" data-vl="clock"></div><div class="vl-day" data-vl="day"></div>
        <div class="vl-rainline" data-vl="rainTitle"></div><div class="vl-legend" data-vl="legend"></div></div></div>
      <div class="vl-right">
        <div><div class="vl-k" data-vl="sentTitle"></div><p class="vl-sent" data-vl="sentence" aria-live="polite"></p></div>
        <div class="vl-now"><div><div class="vl-cond" data-vl="cond"></div><div class="vl-temp" data-vl="temp"></div></div><div class="vl-facts vl-detail" data-vl="facts"></div></div>
        <div class="vl-cards">
          <section class="vl-card" aria-label="Grille de départ"><h3 data-vl="depHead"></h3><div class="vl-grid"><div class="vl-lights" data-vl="lights"></div><div class="vl-verdict" data-vl="dep"></div></div>
            <p data-vl="depWhy"></p><div class="vl-fc" data-vl="tripFc"></div><p class="adv" data-vl="advice"></p></section>
          <section class="vl-card vl-detail" aria-label="Mesuré autour"><h3>MESURÉ AUTOUR</h3><div data-vl="stations"></div></section>
        </div>
      </div>
    </section>
    <section class="vl-detail" aria-label="Ruban du temps"><div class="vl-k" style="margin-bottom:8px">RUBAN DU TEMPS <span style="font-weight:400;letter-spacing:0;color:var(--vl-soft)">· touche une heure : le ciel, l’anneau et la phrase se recalent sur ce moment</span></div><div class="vl-ribbon" data-vl="ribbon"></div></section>
    <div class="vl-tools" data-vl="tools"></div>
  </div></div>`;
}
const veilleSet = (root, key, html) => { const el = root.querySelector('[data-vl="' + key + '"]'); if (el && el._vl !== html) { el.innerHTML = html; el._vl = html; } };
const veilleLvCls = lv => Number.isInteger(lv) ? 'c' + Math.max(0, Math.min(3, lv)) : 'cx';
function veilleVis(v) { return !Number.isFinite(v) ? '—' : v >= 10000 ? '> 10 km' : v >= 1000 ? f1(v / 1000) + ' km' : f0(v) + ' m'; }
function veilleRing(frac, late) {
  const r = 10, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="${r}" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="3"/><circle cx="13" cy="13" r="${r}" fill="none" stroke="${late ? '#ffb347' : '#9fe7ff'}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${(c * frac).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 13 13)"/></svg>`;
}
// Horloge-pluie : 8 arcs de 15 min (couleur et épaisseur selon l'intensité), repère « maintenant » et point de départ.
function veilleDial(rg, aria, depCls) {
  const C = 280, R = 214, pt = (a, r) => { const t = (a - 90) * Math.PI / 180; return [(C + r * Math.cos(t)).toFixed(1), (C + r * Math.sin(t)).toFixed(1)]; };
  const col = s => !s.wet ? 'rgba(255,255,255,.16)' : s.snow ? (s.P < 1 ? '#c9d2ff' : '#f2f4ff') : s.P < 0.5 ? '#9bd3ff' : s.P < 2 ? '#4fa8ff' : s.P < 4 ? '#2f6bff' : '#8a5cff';
  let g = `<circle cx="${C}" cy="${C}" r="194" fill="rgba(6,10,24,.55)"/><circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="30"/>`;
  rg.segs.forEach(s => { g += `<path d="${VeillePure.arc(C, C, R, s.a0, s.a1)}" fill="none" stroke="${col(s)}" stroke-width="${s.wet ? Math.round(14 + Math.min(s.P, 4) * 4) : 10}" stroke-linecap="round"/>`; });
  const n = pt(rg.now == null ? 0 : rg.now, 176), n2 = pt(rg.now == null ? 0 : rg.now, 250);
  g += `<line x1="${n[0]}" y1="${n[1]}" x2="${n2[0]}" y2="${n2[1]}" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
  [[90, '+30'], [180, '+1 h'], [270, '+1 h 30']].forEach(([a, l]) => { const p = pt(a, 258); g += `<text x="${p[0]}" y="${(+p[1] + 5).toFixed(1)}" text-anchor="middle">${l}</text>`; });
  if (rg.dep != null) { const p = pt(rg.dep, R), lp = pt(rg.dep, 168); g += `<circle class="${depCls}" cx="${p[0]}" cy="${p[1]}" r="11" fill="currentColor" stroke="#fff" stroke-width="3"/><text x="${lp[0]}" y="${(+lp[1] + 5).toFixed(1)}" text-anchor="middle" style="fill:#fff">Départ</text>`; }
  return `<svg viewBox="0 0 560 560" role="img" aria-label="${esc(aria)}">${g}</svg>`;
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
  root.classList.toggle('far', VEILLE.far);
  veilleSet(root, 'place', esc(loc ? loc.name || 'Lieu' : 'Lieu inconnu') + '<small>' + (gps ? 'Position de ce PC' + (acc ? ' · précision ' + (acc >= 1000 ? '~' + Math.round(acc / 1000) + ' km' : '±' + acc + ' m') : '') : 'Lieu choisi dans Météo') + '</small>');
  const fr = VeillePure.freshness({ fetchedAt: s ? s.fetchedAt : null, nowMs: Date.now(), everyMs: AUTO_MS, mode: s ? s.mode : '', fresh: !!(s && s.fresh) });
  root.querySelector('[data-vl="fresh"]').classList.toggle('late', fr.late);
  veilleSet(root, 'fresh', veilleRing(fr.frac, fr.late) + '<span>' + esc(fr.text) + '</span>');
  const rows = VeillePure.ribbon(s ? s.timeline : []);
  if (VEILLE.at >= rows.length) VEILLE.at = 0;
  const at = VEILLE.at, row = at ? s.timeline[at] : null, cur = m && m.cur || {}, code = row ? row.code : Number.isFinite(cur.code) ? cur.code : null;
  // Départ : trajet en cours ou prochain (contexte de l'app), niveau et motif du moteur, conseil pluie tiré du nowcast.
  const snap = APP_CONTEXT.snapshot || {}, t = snap.activeTrip || snap.nextTrip || null, nowStr = input ? input.now : nowIn('Europe/Paris');
  const r = t && t.dep ? tripRisk(t) : null, today = t && t.dep && t.dep.slice(0, 10) === nowStr.slice(0, 10), left = today ? Math.round(liveMin(nowStr, t.dep)) : null;
  const rn = VeillePure.rain(input && input.nowcast), advice = t && t.dep && !snap.activeTrip ? VeillePure.departAdvice(input && input.nowcast, t.dep) : null;
  const tip = t && t.sum ? (tripPrepTips(t.sum)[0] || '') : '';   // le conseil pluie est déjà dans la phrase : la carte donne la préparation
  // Anneau : radar 2 h maintenant ; prévision horaire pour une heure choisie dans le ruban.
  const rg = row ? VeillePure.hourRing(s.timeline, at) : VeillePure.ring(input && input.nowcast, nowStr, t && t.dep && !snap.activeTrip ? t.dep : null);
  const depCls = r ? veilleLvCls(r.indet ? null : r.lv) : 'cx';
  veilleSet(root, 'dial', rg.segs.length ? veilleDial(rg, row ? 'Prévision horaire sur deux heures à partir de ' + row.hh : rn.title + (rg.dep != null ? ' · point de départ sur l’anneau' : ''), depCls) : '');
  veilleSet(root, 'pill', row ? '<span class="vl-pill">PRÉVISION</span>' : '');
  veilleSet(root, 'clock', row ? esc(row.hh) : pad(now.getHours()) + ':' + pad(now.getMinutes()));
  veilleSet(root, 'day', esc((row ? new Date(row.t.slice(0, 10) + 'T12:00') : now).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })));
  veilleSet(root, 'rainTitle', esc(row ? (Number.isFinite(row.P) && row.P >= 0.1 ? 'Pluie ' + VeillePure.fr1(row.P) + ' mm/h' : 'Sec') : rn.available ? rn.title.replace(' dans les 2 prochaines heures : aucune', ' : aucune sur 2 h') : 'Radar pluie indisponible'));
  veilleSet(root, 'legend', esc(row ? 'Anneau : prévision horaire · retour à maintenant dans 1 min' : rg.segs.length ? 'Anneau : pluie des 2 prochaines heures, 1 trait = 15 min' : 'Pluie à 2 h : donnée indisponible'));
  if (s && s.coverage) {
    const T = row ? row.T : s.current.T;
    veilleSet(root, 'cond', esc(code == null ? 'Conditions actuelles' : wx(code)) + (s.mode === 'LIVE' ? '' : ' · <small>' + esc(s.mode.toLowerCase()) + '</small>'));
    veilleSet(root, 'temp', Number.isFinite(T) ? VeillePure.fr1(T) + '<sup>°C</sup>' : '—');
    veilleSet(root, 'facts', row ? `<span>Pluie <b>${Number.isFinite(row.pp) ? f0(row.pp) + ' %' : '—'}</b></span><span>Cumul <b>${Number.isFinite(row.P) ? VeillePure.fr1(row.P) + ' mm/h' : '—'}</b></span>`
      : `<span>Ressenti <b>${Number.isFinite(s.current.Tapp) ? VeillePure.fr1(s.current.Tapp) + ' °C' : '—'}</b></span><span>Vent <b>${Number.isFinite(s.wind) ? f0(s.wind) + ' km/h' : '—'}</b></span>` +
        `<span>Humidité <b>${Number.isFinite(cur.RH) ? f0(cur.RH) + ' %' : '—'}</b></span><span>Visibilité <b>${veilleVis(s.vis)}</b></span>`);
  } else {
    veilleSet(root, 'cond', 'Météo indisponible pour ce lieu'); veilleSet(root, 'temp', '—');
    veilleSet(root, 'facts', '<span>Les prévisions reçues ne couvrent pas l’heure actuelle. Nouvel essai automatique.</span>');
  }
  // Phrase du moment (ou de l'heure choisie) : uniquement des faits du moteur et du nowcast.
  const frostLine = s && s.frost && s.frost.lv >= 1 ? s.frost.line : '';
  veilleSet(root, 'sentTitle', row ? 'SI TU REGARDES À ' + esc(row.hh.replace(':00', ' H')) : 'EN UNE PHRASE');
  veilleSet(root, 'sentence', esc(row ? VeillePure.hourSentence(row, Number.isFinite(row.code) ? wx(row.code) : '', Number.isInteger(row.lv) ? LV[Math.max(0, Math.min(3, row.lv))].name : '')
    : s && s.coverage ? VeillePure.sentence({ rn, advice, trip: t && t.dep && r ? { hh: t.dep.slice(11, 16), name: riskName(r), why: r.why } : null, frost: frostLine }) : 'Météo indisponible pour ce lieu : nouvel essai automatique.'));
  // Grille de départ : 5 feux (un de plus toutes les 10 min dans les 50 dernières), verdict du moteur, motif, conseil.
  if (t && t.dep) {
    const lit = VeillePure.lights(left, !!snap.activeTrip);
    veilleSet(root, 'depHead', 'GRILLE DE DÉPART<span>' + esc(snap.activeTrip ? 'En route' : (today ? '' : t.dep.slice(8, 10) + '/' + t.dep.slice(5, 7) + ' · ') + t.dep.slice(11, 16).replace(':', ' h ') + (today && left > 0 ? ' · dans ' + (left < 60 ? left + ' min' : Math.floor(left / 60) + ' h ' + pad(left % 60)) : '')) + '</span>');
    veilleSet(root, 'lights', `<span class="vl-lights ${depCls}" role="img" aria-label="${lit} feu${lit > 1 ? 'x' : ''} allumé${lit > 1 ? 's' : ''} sur 5">${[0, 1, 2, 3, 4].map(i => `<i class="${i < lit ? 'on' : ''}"></i>`).join('')}</span>`);
    veilleSet(root, 'dep', r ? `<span class="${depCls}">${esc(riskName(r))}</span>` : '<span class="cx">À ANALYSER</span>');
    const road = 'chaussée ' + tripRoadState(t), why = r && r.why ? r.why.charAt(0).toUpperCase() + r.why.slice(1) : '';
    veilleSet(root, 'depWhy', esc(r ? (why && why.toLowerCase().includes(road) ? why : (why ? why + ' · ' : '') + road) : 'Trajet pas encore analysé'));
    // Prévision du trajet : météo horaire au passage de chaque point du parcours (seq du moteur), sans aucun nom de lieu.
    const pts = (Array.isArray(t.seq) ? t.seq : []).map(q => { const x = q && Array.isArray(q.hs) ? q.hs[q.i] : null; return x ? { t: x.t, T: x.T, P: x.P, code: x.code, wx: Number.isFinite(x.code) ? wx(x.code) : '' } : null; }).filter(Boolean);
    const fc = VeillePure.tripForecast(pts, t.sum, t.dep, t.arr);
    veilleSet(root, 'tripFc', fc ? '<b>PRÉVISION DU TRAJET</b>' + fc.rows.map(x => '<span>' + esc(x) + '</span>').join('') + (fc.route ? '<small>' + esc(fc.route) + '</small>' : '')
      : '<b>PRÉVISION DU TRAJET</b><small>' + (t.wait ? 'En cours de calcul : elle s’affiche dès que la météo du parcours est reçue.' : 'Indisponible pour ce trajet pour le moment.') + '</small>');
    veilleSet(root, 'advice', esc(tip));
  } else {
    // Sans départ : la carte montre la route ici, maintenant (niveau et motif du moteur Météo, comme la Station).
    const rl = s && s.road && Number.isFinite(s.road.score) ? Math.max(0, Math.min(3, s.road.level)) : null;
    veilleSet(root, 'depHead', 'ROUTE ICI, MAINTENANT<span>aucun départ prévu</span>');
    veilleSet(root, 'lights', ''); veilleSet(root, 'tripFc', '');
    veilleSet(root, 'dep', `<span class="${veilleLvCls(rl)}">${rl == null ? 'INDÉTERMINÉ' : esc(LV[rl].name)}</span>`);
    const why = frostLine || (rl >= 1 ? (s.hero && s.hero.title) || 'Conditions à surveiller (moteur Météo)' : (s && s.frost && s.frost.line) || (s && s.hero && s.hero.title));
    veilleSet(root, 'depWhy', esc((s && Number.isFinite(s.roadT) ? 'Chaussée ' + VeillePure.fr1(s.roadT) + ' °C · ' : '') + (why || 'Estimation du moteur Race Control, pas un capteur routier.')));
    veilleSet(root, 'advice', 'Agenda, Trajet ou travail : le prochain départ s’affiche ici.');
  }
  // Mesuré autour : stations du relais (obs.json frais seulement) et écart mesure − prévision de la plus proche.
  const st = VeillePure.stations(typeof OBS !== 'undefined' && OBS ? OBS.stations : null, loc, Date.now(), 3), ob = m && m.obs;
  veilleSet(root, 'stations', st.length ? st.map(x => `<div class="vl-st"><div>${esc(x.name)}<small>${VeillePure.fr1(x.km)} km · il y a ${Math.max(0, x.ageMin)} min</small></div><b>${VeillePure.fr1(x.T)}°</b></div>`).join('') +
    (ob && Number.isFinite(ob.dT) ? `<p>Mesuré − prévu : ${ob.dT >= 0 ? '+' : ''}${VeillePure.fr1(ob.dT)} °C · prévision recalée sur la plus proche</p>` : '')
    : '<p>Aucune station mesurée à moins de 35 km dans les 100 dernières minutes : prévision du modèle seule.</p>');
  // Ruban du temps : 12 heures, la sélection recale ciel, anneau et phrase ; retour automatique à maintenant après 1 min.
  veilleSet(root, 'ribbon', rows.map(x => `<button type="button" data-act="veille-hour" data-i="${x.i}" aria-pressed="${x.i === at}" aria-label="${esc((x.i ? x.label : 'Maintenant') + ', ' + (x.T == null ? 'température inconnue' : VeillePure.fr1(x.T) + ' °C') + ', ' + (x.bar ? VeillePure.fr1(x.P) + ' mm/h' : 'sec') + (x.lv == null ? '' : ', route ' + LV[x.lv].name.toLowerCase()))}">` +
    `<span class="h">${esc(x.label)}</span><span class="t">${x.T == null ? '—' : Math.round(x.T) + '°'}</span><span class="b"><i class="${x.bar ? '' : 'dry'}" style="${x.bar ? 'height:' + Math.round(x.bar * 26) + 'px' : ''}"></i></span><span class="d ${veilleLvCls(x.lv)}"></span></button>`).join('') || '<p class="sub">Prévisions horaires indisponibles</p>');
  veilleTools(root, gps);
  // Anti-marquage des écrans OLED : quelques pixels de décalage par minute.
  const mn = Math.floor(Date.now() / 60000), wrap = root.querySelector('.vl-wrap');
  wrap.style.transform = `translate(${(mn % 5 - 2) * 2}px,${(mn % 3 - 1) * 2}px)`;
  const hourStr = row ? row.t : nowStr;
  const ph = VeillePure.phase(hourStr, input && input.sun.sunrise, input && input.sun.sunset);
  const sc = row ? VeillePure.scene({ code: row.code, P: row.P }) : VeillePure.scene({ code, cloud: cur.cloud, P: s ? s.rain : null, vis: s ? s.vis : null, snow: s ? s.snow : null });
  veilleSky(root, sc, ph, hourStr);
}
function veilleHour(i) {
  clearTimeout(VEILLE.atTimer); VEILLE.at = Number.isInteger(i) && i > 0 ? i : 0;
  if (VEILLE.at) VEILLE.atTimer = setTimeout(() => { VEILLE.at = 0; const r = document.getElementById('veille'); if (r && UI.view === 'live' && !LOCKED()) veilleFill(r); }, 60e3);
  const r = document.getElementById('veille'); if (r) veilleFill(r);
}
function veilleFar() { VEILLE.far = !VEILLE.far; const r = document.getElementById('veille'); if (r) veilleFill(r); }
function veilleTools(root, gps) {
  const fs = !!document.fullscreenElement, wake = 'wakeLock' in navigator;
  veilleSet(root, 'tools', `<small>Se met à jour tout seul, toutes les 5 min tant que la page reste ouverte.</small>` +
    (gps ? '' : '<button data-act="locate">📍 Utiliser la position de ce PC</button>') +
    `<button data-act="veille-far" aria-pressed="${VEILLE.far}">${VEILLE.far ? '👁 Vue complète' : '👁 Lecture à 3 m'}</button>` +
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
  clearTimeout(VEILLE.idleTimer); clearTimeout(VEILLE.atTimer); VEILLE.at = 0; VEILLE.wakeWanted = false; VEILLE.skyKey = '';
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
