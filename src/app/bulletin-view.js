// Bulletin pour l'assistant (05/12/2026) : option PAR APPAREIL (clé twrc.drive.bulletin, jamais synchronisée), désactivée par
// défaut. Activée, l'app réécrit UN Google Doc, toujours le même, après une sauvegarde Drive réussie, dans le dossier
// « Race Control - Bulletin » (GoogleDriveSession.writeBulletin, seule écriture possible, jeton jamais exposé).
// Jamais bloquant : écriture différée, hors du rappel de synchronisation, erreurs captées et affichées, synchronisation intacte.
// Contenu : BulletinPure (liste fermée de champs, garde-fou lieux). Niveau = riskName(tripRisk(t)) et chaussée = tripRoadState(t),
// les MÊMES fonctions que le briefing à l'écran : aucun calcul propre au bulletin.
const BULLETIN_KEY = 'twrc.drive.bulletin', BULLETIN_EVERY_MS = 10 * 60e3;
const BULLETIN_UI = { at: 0, sig: '', msg: '', busy: false, timer: null };
const BULLETIN_WHY = Object.freeze({ auth: 'autorisation Google à renouveler', confirmation: 'compte Google non confirmé', network: 'réseau ou Google Drive indisponible',
  bulletin: 'réponse Google Drive inattendue, rien n’a été remplacé', 'bulletin-privacy': 'garde-fou : un lieu ou un itinéraire a été détecté, rien n’a été écrit',
  'bulletin-field': 'donnée invalide, rien n’a été écrit' });
const bulletinOn = () => lsGet(BULLETIN_KEY) === '1';
const bulletinHm = ms => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
// Champs du bulletin, lus dans l'état déjà calculé par l'app (prochain départ prévu, voiture active, dernier relevé du compteur).
function bulletinInput() {
  const snap = APP_CONTEXT && APP_CONTEXT.snapshot || {}, t = snap.nextTrip || null, car = appActiveCar(), o = car ? lastOdo(car) : null;
  const r = t ? tripRisk(t) : null, type = car && car.tire ? car.tire.type : null;
  return { genAt: nowIn('Europe/Paris').slice(0, 16),
    car: car ? { name: String(car.name || car.short || 'Voiture'), mount: Object.hasOwn(BulletinPure.MOUNT, type) ? type : 'unknown' } : null,
    odo: o && Number.isFinite(o.km) ? { km: o.km, d: o.d ? String(o.d).slice(0, 10) : null } : null,
    trip: t && t.dep ? { dep: t.dep, level: r ? riskName(r) : 'NON CALCULÉ', road: tripRoadState(t), roadTempC: t.sum && Number.isFinite(t.sum.TrMin) ? t.sum.TrMin : null } : null };
}
// Noms de lieux, adresses et noms de trajets connus : cherchés dans le texte final, jamais écrits.
function bulletinForbidden() {
  const out = [], add = v => { if (typeof v === 'string' && v.trim()) out.push(v); };
  for (const l of [...(S.locs || []), ...(S.customs || [])]) if (l) { add(l.name); add(l.label); add(l.address); }
  const snap = APP_CONTEXT && APP_CONTEXT.snapshot || {};
  for (const t of [...(APP_CONTEXT && APP_CONTEXT.trips || []), snap.nextTrip, snap.activeTrip]) if (t) { add(t.name); add(t.from); add(t.to); }
  return out;
}
function bulletinStatus() {
  if (!bulletinOn()) return BULLETIN_UI.msg || 'Désactivé sur cet appareil : aucun fichier écrit.';
  if (!DRIVE_UI.config) return 'Activé, mais Google Drive n’est pas activé sur cette version : aucun fichier écrit.';
  return BULLETIN_UI.msg || 'Activé : écrit après la prochaine sauvegarde Drive réussie.';
}
function bulletinSettingsHtml() {
  const on = bulletinOn();
  return `<div class="set-sec" id="bulletinSec"><h3>📝 Bulletin pour mon assistant</h3><div class="fld"><span class="l">Sur cet appareil</span><div class="seg">${[['0', 'Désactivé'], ['1', 'Activé']].map(([v, l]) => `<button data-act="bulletin" data-v="${v}" aria-pressed="${(on ? '1' : '0') === v}">${l}</button>`).join('')}</div></div>
    <p class="sub">Un seul Google Doc, toujours le même, réécrit après une sauvegarde Drive réussie, dans le dossier « Race Control - Bulletin » (jamais dans le dossier de synchronisation). Contenu : voiture active, pneus montés, kilométrage, date et heure du prochain départ, niveau, température et état de la chaussée, heure de calcul et de validité. Aucun lieu, aucune adresse, aucun itinéraire.</p>
    <p class="sub" id="bulletinMsg" role="status" aria-live="polite">${esc(bulletinStatus())}</p></div>`;
}
function bulletinShow(msg) { BULLETIN_UI.msg = msg; const el = document.getElementById('bulletinMsg'); if (el) el.textContent = bulletinStatus(); }
function bulletinToggle(on) {
  lsSet(BULLETIN_KEY, on ? '1' : '0'); BULLETIN_UI.sig = ''; BULLETIN_UI.at = 0;
  BULLETIN_UI.msg = on ? '' : 'Désactivé sur cet appareil : plus aucune écriture. Le document déjà écrit reste dans Google Drive.';
  renderSettings(true);
  if (on && DRIVE_UI.status && DRIVE_UI.status.state === 'SYNCED') bulletinAfterSync();
}
// Appelé par driveOnChange (état SYNCED) : différé, jamais attendu, jamais levé.
function bulletinAfterSync() {
  if (!bulletinOn() || BULLETIN_UI.timer) return;
  BULLETIN_UI.timer = setTimeout(() => { BULLETIN_UI.timer = null; bulletinWrite().catch(() => {}); }, 0);
}
async function bulletinWrite() {
  if (!bulletinOn() || BULLETIN_UI.busy) return;
  const s = DRIVE_UI.session;
  if (!s || !s.connected || typeof s.writeBulletin !== 'function') return bulletinShow('Activé : en attente de Google Drive connecté.');
  BULLETIN_UI.busy = true;
  try {
    const input = bulletinInput(), sig = JSON.stringify([input.car, input.odo, input.trip]);
    if (sig === BULLETIN_UI.sig && Date.now() - BULLETIN_UI.at < BULLETIN_EVERY_MS) return;   // même contenu, écrit il y a moins de 10 min
    const b = BulletinPure.build(input, bulletinForbidden());
    await s.writeBulletin(b.text);
    BULLETIN_UI.sig = sig; BULLETIN_UI.at = Date.now();
    bulletinShow('Bulletin écrit à ' + bulletinHm(BULLETIN_UI.at) + ' · valable jusqu’à ' + b.validUntil.slice(11, 16) + '.');
  } catch (e) {
    if (e && e.code === 'busy') return;
    bulletinShow('Bulletin : échec à ' + bulletinHm(Date.now()) + ' (' + (BULLETIN_WHY[e && e.code] || BULLETIN_WHY.network) + '). La synchronisation n’est pas affectée.');
  } finally { BULLETIN_UI.busy = false; }
}
