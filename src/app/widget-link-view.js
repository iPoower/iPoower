// Liaison avec le widget iPhone (19/12/2026) : option PAR APPAREIL (clé twrc.drive.widget, jamais synchronisée), absente tant que
// l'app n'a pas été associée avec le code affiché par le widget. Seuls une voiture, un jour et l'heure du choix circulent (tools/widget-relay).
// Choix du widget → voiture active (appSetCar, la même fonction que la puce « Voiture active »), puis confirmation au widget.
// Choix dans l'app → renvoyé au widget. Pour un même jour, le plus récent gagne : c'est le relais, seul, qui départage.
// Jamais bloquant : aucun appel attendu par l'interface, 8 s au plus, échec affiché dans les Réglages et nouvel essai automatique.
// Jamais en silence : la voiture reprise du widget est annoncée sous les onglets avec « Annuler » ; trajet en cours : l'app demande.
const WIDGET_LINK_KEY = 'twrc.drive.widget', WIDGET_LINK_EVERY_MS = 2 * 60e3, WIDGET_LINK_RETRY_MS = 25e3;
const WIDGET_LINK_BASE = WidgetLink.base(window.TWRC_WIDGET_RELAY);
const WIDGET_LINK = { at: 0, busy: false, again: false, msg: '', hold: null, wait: null, note: null, mute: false };
const WIDGET_LINK_WHY = Object.freeze({ network: 'relais injoignable, nouvel essai automatique', relay: 'le relais a refusé la demande, nouvel essai automatique',
  reply: 'réponse inattendue du relais, rien n’a été changé', slow: 'trop d’essais, réessaie dans 10 minutes', code: 'code inconnu ou expiré, demande un nouveau code sur le widget',
  store: 'enregistrement impossible sur cet appareil, le choix n’est pas confirmé au widget' });
const widgetLinkFailure = code => Object.assign(new Error('widget-link'), { code });
const widgetLinkHm = ms => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const widgetLinkReady = () => !!WIDGET_LINK_BASE && !DEMO.on && !LOCKED() && !(window.TWRC_VAULT && window.TWRC_VAULT.expired && window.TWRC_VAULT.expired());
const widgetLinkTrip = () => LIVE.phase === 'active' || !!TRIPSTART;
const widgetLinkName = id => { const c = S.cars.find(x => x.id === id); return c ? c.short || c.name || c.id : 'aucune voiture'; };
function widgetLinkRead() { try { return WidgetLink.clean(JSON.parse(lsGet(WIDGET_LINK_KEY) || 'null'), S.cars); } catch (e) { return null; } }
function widgetLinkWrite(link) { if (link) lsSet(WIDGET_LINK_KEY, JSON.stringify(link)); else try { APP_STORAGE.removeItem(WIDGET_LINK_KEY); } catch (e) { /* stockage indisponible */ } }
async function widgetLinkCall(method, path, body, id) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(WIDGET_LINK_BASE + path, { method, signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      headers: { ...(id ? { authorization: 'Bearer ' + id } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text(); let j = null;
    if (text.length <= WidgetLink.REPLY_MAX) try { j = JSON.parse(text); } catch (e) { /* refusé ci-dessous */ }
    if (r.status === 401) throw widgetLinkFailure('unknown');
    if (r.status === 429) throw widgetLinkFailure('slow');
    if (r.status === 404 && path === 'link') throw widgetLinkFailure('code');
    if (r.status === 400 && path === 'choice') throw widgetLinkFailure('refused');
    if (!r.ok) throw widgetLinkFailure('relay');
    if (!j) throw widgetLinkFailure('reply');
    return j;
  } catch (e) { throw e && typeof e.code === 'string' ? e : widgetLinkFailure('network'); }
  finally { clearTimeout(timer); }
}
// ---------- échange : envoyer ce qui a changé ici, lire, décider, appliquer, confirmer ----------
function widgetLinkSync(force = false) {
  if (!widgetLinkReady() || document.hidden || offlineNow() || !widgetLinkRead()) return;
  if (WIDGET_LINK.busy) { if (force) WIDGET_LINK.again = true; return; }
  if (!force && Date.now() - WIDGET_LINK.at < WIDGET_LINK_EVERY_MS) return;
  WIDGET_LINK.busy = true; WIDGET_LINK.at = Date.now();
  widgetLinkRun().catch(widgetLinkFailed).finally(() => {
    WIDGET_LINK.busy = false;
    if (WIDGET_LINK.again) { WIDGET_LINK.again = false; setTimeout(() => widgetLinkSync(true), 0); }
  });
}
function widgetLinkFailed(e) {
  const code = e && e.code;
  if (code === 'unknown') {   // liaison effacée sur le widget, ou restée 120 jours sans échange
    widgetLinkWrite(null); WIDGET_LINK.hold = WIDGET_LINK.wait = null;
    WIDGET_LINK.msg = 'Le widget n’est plus relié à cette app. Refais l’association avec un nouveau code.';
    renderSettings(true); renderDayContext(); return;
  }
  WIDGET_LINK.at = Date.now() - WIDGET_LINK_EVERY_MS + WIDGET_LINK_RETRY_MS;
  widgetLinkShow('Échec à ' + widgetLinkHm(Date.now()) + ' : ' + (WIDGET_LINK_WHY[code] || WIDGET_LINK_WHY.network) + '.');
}
async function widgetLinkRun() {
  let link = widgetLinkRead(), got = null;
  // La voiture peut changer dans l'app pendant l'envoi : ce nouveau choix part à son tour AVANT de lire celui du widget.
  for (let i = 0; i < 4 && !got; i++) {
    const id = link.id, out = link.out, age = out ? WidgetLink.ago(out.at, Date.now()) : null;
    let raw = null;
    try { raw = out && age !== null ? await widgetLinkCall('PUT', 'choice', { day: out.day, car: out.car, ago: age }, id) : await widgetLinkCall('GET', 'state', null, id); }
    catch (e) { if (!e || e.code !== 'refused') throw e; }   // choix devenu trop ancien pour le relais : abandonné, puis lecture normale
    link = widgetLinkRead();
    if (!link || link.id !== id || !widgetLinkReady()) return;   // délié, verrouillé ou démo lancée entre-temps
    if (JSON.stringify(link.out) !== JSON.stringify(out)) continue;
    if (out) { link.out = null; widgetLinkWrite(link); }
    if (!raw) continue;
    got = WidgetLink.reply(raw); if (!got) throw widgetLinkFailure('reply');
  }
  if (!got) return;
  const d = WidgetLink.decide({ days: got.days, link, today: placeToday(), activeId: appDay().activeCarId, tripOn: widgetLinkTrip(), ids: S.cars.map(c => c.id) });
  const shown = JSON.stringify([WIDGET_LINK.hold, link.applied]);
  WIDGET_LINK.hold = d.act === 'hold' ? { ...d, at: Date.now() - (got.now - d.row.at) } : null;
  WIDGET_LINK.wait = d.act === 'wait' ? d.row : null;
  link.okAt = Date.now();
  if (d.act === 'apply' || d.act === 'undo') widgetLinkApply(link, d, Date.now() - (got.now - d.row.at));
  else if (d.act === 'same') { link.done = link.ack = { day: d.row.day, seq: d.row.seq }; link.held = null; if (d.row.car === 'none') link.applied = null; }
  else if (d.act === 'hold') link.held = { day: d.row.day, seq: d.row.seq };
  widgetLinkWrite(link);
  WIDGET_LINK.msg = d.act === 'unmapped' ? 'Le widget a choisi ' + WidgetLink.LABEL[d.row.car] + ', mais aucune voiture de l’app n’y correspond. Règle les voitures ci-dessus.' : '';
  if (d.act !== 'none' || shown !== JSON.stringify([WIDGET_LINK.hold, link.applied])) renderDayContext();
  widgetLinkShow(WIDGET_LINK.msg);
  if (link.ack) {
    const { id, ack } = link; await widgetLinkCall('POST', 'ack', ack, id);
    link = widgetLinkRead(); if (link && link.id === id && link.ack && link.ack.seq === ack.seq) { link.ack = null; widgetLinkWrite(link); }
  }
}
// Report dans l'app : la voiture d'abord, la trace ensuite. Sans enregistrement sûr, aucune confirmation n'est envoyée.
function widgetLinkApply(link, d, at) {
  const from = appDay().activeCarId;
  widgetLinkSetCar(d.to);
  if (appDay().activeCarId !== d.to || USER_STORE.durability().status === 'degraded') throw widgetLinkFailure('store');
  link.done = link.ack = { day: d.row.day, seq: d.row.seq }; link.held = null;
  link.applied = d.act === 'apply' ? { day: d.row.day, seq: d.row.seq, from, to: d.to, at: Math.max(0, Math.round(at)) } : null;
  WIDGET_LINK.hold = null;
  WIDGET_LINK.note = d.act === 'undo' ? { day: d.row.day, car: d.to, text: 'Choix retiré sur le widget · voiture active : ' + widgetLinkName(d.to) } : null;
}
function widgetLinkSetCar(id) {
  WIDGET_LINK.mute = true;
  try { if (id === null) appAction(() => { appDay().activeCarId = null; }); else appSetCar(id); } finally { WIDGET_LINK.mute = false; }
}
// Appelé par appSetCar et par un trajet programmé avec une voiture : le choix fait dans l'app part vers le widget.
function widgetLinkCarChanged() {
  if (WIDGET_LINK.mute || !widgetLinkReady()) return;
  const link = widgetLinkRead(); if (!link) return;
  link.out = { day: placeToday(), car: WidgetLink.toCode(link.cars, appDay().activeCarId), at: Date.now() };
  const bar = !!(link.applied || WIDGET_LINK.hold || WIDGET_LINK.note);
  link.applied = link.held = null; WIDGET_LINK.hold = WIDGET_LINK.note = null;
  widgetLinkWrite(link); if (bar) renderDayContext();
  widgetLinkSync(true);
}
// ---------- bandeau sous les onglets ----------
function widgetLinkBarHtml() {
  if (!widgetLinkReady()) return '';
  const link = widgetLinkRead(); if (!link) return '';
  const today = placeToday(), active = appDay().activeCarId, h = WIDGET_LINK.hold, a = link.applied, n = WIDGET_LINK.note;
  const btn = (v, label) => `<button type="button" class="btn sm" data-act="widget-link" data-v="${v}">${esc(label)}</button>`;
  const bar = (text, buttons = '') => `<div class="wl-bar" role="status"><span>${text}</span>${buttons}</div>`;
  if (h && h.row.day === today && h.to !== active) return bar((h.to ? `Le widget indique <b>${esc(widgetLinkName(h.to))}</b> (${esc(widgetLinkHm(h.at))}). ` : 'Choix retiré sur le widget. ') + `${widgetLinkTrip() ? 'Trajet en cours avec' : 'Trajet fait avec'} ${esc(widgetLinkName(active))} : rien n’a changé.`,
    btn('take', h.to ? 'Prendre ' + widgetLinkName(h.to) : 'Retirer la voiture') + btn('keep', 'Garder ' + widgetLinkName(active)));
  if (a && a.day === today && a.to === active) return bar(`<b>${esc(widgetLinkName(a.to))}</b> · choisie depuis le widget à ${esc(widgetLinkHm(a.at))}`, btn('undo', 'Annuler'));
  return n && n.day === today && n.car === active ? bar(esc(n.text)) : '';
}
// ---------- Réglages ----------
function widgetLinkStatus(link) {
  if (WIDGET_LINK.msg) return WIDGET_LINK.msg;
  if (!link) return 'Pas encore relié : aucune donnée envoyée.';
  const w = WIDGET_LINK.wait, d = w && w.day.split('-');
  return (link.okAt ? 'Relié · dernier échange à ' + widgetLinkHm(link.okAt) + '.' : 'Relié.') + (link.out ? ' Ton dernier choix reste à envoyer.' : '')
    + (w ? ' Choix reçu pour le ' + d[2] + '/' + d[1] + ' : ' + WidgetLink.LABEL[w.car] + ', appliqué ce jour-là.' : '');
}
function widgetLinkShow(msg) { WIDGET_LINK.msg = msg; const el = document.getElementById('widgetLinkMsg'); if (el) el.textContent = widgetLinkStatus(widgetLinkRead()); }
function widgetLinkSettingsHtml() {
  if (!WIDGET_LINK_BASE) return '';
  const link = widgetLinkRead(), map = link ? link.cars : WidgetLink.guess(S.cars);
  const pick = c => `<div class="fld"><label for="wlCar-${c}">« ${esc(WidgetLink.LABEL[c])} » sur le widget</label><select id="wlCar-${c}"><option value="">Choisir une voiture</option>${S.cars.map(x => `<option value="${esc(x.id)}" ${map[c] === x.id ? 'selected' : ''}>${esc(x.short || x.name || x.id)}</option>`).join('')}</select></div>`;
  const btn = (v, label, pri = '') => `<button type="button" class="btn${pri}" data-act="widget-link" data-v="${v}">${label}</button>`;
  return `<div class="set-sec" id="widgetLinkSec"><h3>🔗 Widget iPhone · voiture du jour</h3>
    <p class="sub">La voiture choisie sur l’écran d’accueil devient la voiture active ici, et un choix fait ici revient sur le widget. Pour un même jour, le plus récent gagne. L’app prend le choix dès que tu l’ouvres, pas pendant qu’elle est fermée.</p>
    <p class="sub">Seuls la voiture, le jour et l’heure de ton choix passent par ton relais Cloudflare, effacés après deux jours. Aucun lieu, aucun trajet, aucun autre réglage. Réglage propre à cet appareil, jamais synchronisé.</p>
    <div class="frow">${WidgetLink.CODES.map(pick).join('')}</div>
    ${link ? `<div class="chips">${btn('cars', 'Enregistrer les voitures')}${btn('check', 'Vérifier maintenant')}${btn('unlink', 'Délier')}</div>`
      : `<div class="fld"><label for="wlCode">Code à 8 chiffres affiché par le widget</label><input type="text" id="wlCode" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="ex. 1234 5678"></div><div class="chips">${btn('pair', 'Relier', ' pri')}</div>`}
    <p class="sub" id="widgetLinkMsg" role="status" aria-live="polite">${esc(widgetLinkStatus(link))}</p></div>`;
}
function widgetLinkPickedCars() {
  const v = c => { const el = document.getElementById('wlCar-' + c); return el && el.value || null; };
  const raw = { i20n: v('i20n'), 308: v('308') }, ok = WidgetLink.cars(raw, S.cars);
  return ok.i20n && ok['308'] ? ok : null;
}
async function widgetLinkPair() {
  const input = document.getElementById('wlCode'), code = WidgetLink.code(input && input.value), cars = widgetLinkPickedCars();
  if (!cars) return widgetLinkShow('Choisis d’abord une voiture différente pour « i20 N » et pour « 308 ».');
  if (!code) { widgetLinkShow('Le code contient 8 chiffres.'); if (input) input.focus(); return; }
  if (offlineNow()) return widgetLinkShow('Hors connexion : réessaie avec du réseau.');
  if (WIDGET_LINK.busy) return;
  WIDGET_LINK.busy = true; widgetLinkShow('Association en cours…');
  try {
    const j = await widgetLinkCall('POST', 'link', { code }, null);
    if (!widgetLinkReady()) return;
    const link = WidgetLink.clean({ v: 1, id: j.id, cars, okAt: Date.now() }, S.cars);
    if (!link || !WidgetLink.reply(j)) throw widgetLinkFailure('reply');
    widgetLinkWrite(link); if (!widgetLinkRead()) throw widgetLinkFailure('store');
    WIDGET_LINK.msg = ''; renderSettings(true);
  } catch (e) { widgetLinkShow('Association impossible : ' + (WIDGET_LINK_WHY[e && e.code] || WIDGET_LINK_WHY.network) + '.'); return; }
  finally { WIDGET_LINK.busy = false; }
  widgetLinkSync(true);
}
async function widgetLinkUnlink() {
  const link = widgetLinkRead(); if (!link) return;
  widgetLinkWrite(null); WIDGET_LINK.hold = WIDGET_LINK.wait = WIDGET_LINK.note = null;
  WIDGET_LINK.msg = 'Délié : plus aucun échange. La voiture active ne change pas.';
  renderSettings(true); renderDayContext();
  try { await widgetLinkCall('POST', 'unlink', {}, link.id); }
  catch (e) { if (!e || e.code !== 'unknown') widgetLinkShow('Délié sur cet appareil. Le relais n’a pas répondu : délie aussi côté widget.'); }
}
function widgetLinkAction(v) {
  if (v === 'pair') return void widgetLinkPair();
  if (v === 'unlink') return void widgetLinkUnlink();
  if (!widgetLinkReady()) return;
  const link = widgetLinkRead(), h = WIDGET_LINK.hold, today = placeToday(); if (!link) return;
  if (v === 'check') { widgetLinkShow('Vérification…'); return widgetLinkSync(true); }
  if (v === 'cars') {
    const cars = widgetLinkPickedCars(); if (!cars) return widgetLinkShow('Choisis une voiture différente pour « i20 N » et pour « 308 ».');
    link.cars = cars; widgetLinkWrite(link); widgetLinkShow('Voitures enregistrées.'); return widgetLinkSync(true);
  }
  if (v === 'undo' && link.applied && link.applied.day === today && link.applied.to === appDay().activeCarId) {
    widgetLinkSetCar(S.cars.some(c => c.id === link.applied.from) ? link.applied.from : null);
    link.applied = null; link.out = { day: today, car: 'none', at: Date.now() };
  } else if (v === 'take' && h && h.row.day === today) {
    try { widgetLinkApply(link, { ...h, act: h.to ? 'apply' : 'undo' }, h.at); } catch (e) { return widgetLinkFailed(e); }
  } else if (v === 'keep' && h && h.row.day === today) {
    link.done = { day: h.row.day, seq: h.row.seq }; link.held = link.applied = null; link.out = { day: today, car: WidgetLink.toCode(link.cars, appDay().activeCarId), at: Date.now() };
  } else return;
  WIDGET_LINK.hold = null; widgetLinkWrite(link); renderDayContext(); widgetLinkSync(true);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => widgetLinkSync(true), 200); });
window.addEventListener('pageshow', e => { if (e.persisted) setTimeout(() => widgetLinkSync(true), 200); });
window.addEventListener('online', () => setTimeout(() => widgetLinkSync(true), 200));
