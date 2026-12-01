// Sauvegarde Drive en retard (constat du 29/11/2026), données FICTIVES, iPhone puis PC. Le badge disait « copie non vérifiée
// sur cet appareil » et « 1 modif non sauvegardée depuis 9 jours » sans que personne ne le voie. L'accueil (Pneus) et
// l'onglet Trajet affichent désormais une alerte factuelle au-delà de 48 h, avec un bouton vers les commandes existantes
// du badge : panneau Sauvegarde, ou reconnexion Google dans le geste quand elle est prête. Drive simulé : configuration
// présente, aucune session Google réelle, aucun appel réseau. Contrôles : alerte à 49 h, rien à 47 h, rien si tout est à
// jour, en démo ou sans Drive configuré ; bouton vers l'action existante ; aucun débordement horizontal ; l'affichage
// n'écrit rien (mémoire du badge, horodatages, réglages).
'use strict';
const { session, BR, errors } = require('./lib/context-session');
let fail = 0; const rows = [], check = (n, ok, d) => { rows.push((ok ? '✅ ' : '❌ ') + n + (ok || !d ? '' : ' · ' + String(d).slice(0, 700))); if (!ok) fail++; };
const H = 3600e3, PNEUS = '#driveLate .drive-late', TRAJET = '#secTrip .drive-late';
// État du badge (mémoire de l'appareil) et Drive simulé ; la reconnexion simulée compte les ouvertures de la fenêtre Google.
const setDrive = (p, o) => p.evaluate(({ o, H }) => {
  DRIVE_UI.config = o.config === false ? null : DRIVE_UI.config || { raceOrigin: location.origin };
  DRIVE_UI.session = { connected: false, disconnect() {}, prepare: async () => {}, confirmed: false,
    connect() { window.__connect = (window.__connect || 0) + 1; return new Promise(() => {}); } };
  DRIVE_UI.sync = DRIVE_UI.sync || { stop() {}, run: async () => {}, pause: async () => {}, status: { running: false } };
  DRIVE_UI.hint = o.hint ? { folder: 'dossier-fictif', binding: 'a'.repeat(64) } : null; DRIVE_UI.prepared = !!o.hint; DRIVE_UI.prep = o.hint ? 'ready' : 'idle';
  DRIVE_UI.selected = false; DRIVE_UI.busy = false; DRIVE_UI.status = null;
  const now = Date.now(), at = o.since ? now - o.since * H : 0;
  Object.assign(DRIVE_BADGE, { loaded: true, pending: o.pending || 0, pendingSince: at, list: at ? [{ at, part: 'réglages' }] : [], syncedAt: o.copy ? now - o.copy * H : 0 });
  document.getElementById('settings').open = false;
}, { o, H });
const show = async (s, view) => { await s.p.evaluate(v => { UI.view = v; renderAll(); window.scrollTo(0, 0); }, view); await s.settle(2); };
const read = (p, sel) => p.evaluate(sel => {
  const all = [...document.querySelectorAll(sel)], el = all.find(e => e.getClientRects().length), r = el && el.getBoundingClientRect(), W = document.documentElement.clientWidth;
  const btn = el && el.querySelector('[data-act="drive-late"]');
  return { n: all.length, shown: all.filter(e => e.getClientRects().length).length, visible: !!r && r.height > 0 && r.width > 0, text: el ? el.innerText.replace(/\s+/g, ' ') : '',
    btn: btn ? btn.textContent : null, niveau: el ? el.dataset.niveau : null, inHeader: !!(el && el.closest('header.top')),
    over: document.documentElement.scrollWidth > W + 1, out: el ? [el, ...el.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > W + 1).length : 0 };
}, sel);
// Ce que l'affichage ne doit jamais modifier : mémoire du badge (en mémoire et dans le coffre), horodatages, voitures.
const snap = p => p.evaluate(() => JSON.stringify({ badge: [DRIVE_BADGE.pending, DRIVE_BADGE.pendingSince, DRIVE_BADGE.syncedAt, DRIVE_BADGE.list],
  mem: lsGet('twrc.sync.badge.v1'), stamps: lsGet('twrc.editstamps.v1'), cars: S.cars }));
async function run(b, dev) {
  const s = await session(b, { at: '2026-11-29T09:00:00+01:00', dev }), p = s.p; await s.settle(4);
  const vault = await p.evaluate(() => [window.TWRC_VAULT && window.TWRC_VAULT.mode, typeof DEMO === 'object' && DEMO.on, lsGet('twrc.editstamps.v1')]);
  check(`${dev} · contexte : coffre ouvert, hors démo, aucun horodatage de saisie préalable`, vault[0] === 'vault' && !vault[1] && vault[2] == null, JSON.stringify(vault));
  // ---------- 49 h : 1 modification non sauvegardée, aucune copie vérifiée ----------
  await setDrive(p, { pending: 1, since: 49 });
  const before = await snap(p);
  await p.evaluate(() => { window.__writes = []; window.addEventListener('twrc-vault-change', e => window.__writes.push(e.key)); });
  await show(s, 'pneus'); const a = await read(p, PNEUS);
  check(`${dev} · Pneus : alerte visible sous la synthèse à 49 h (durée, aucune copie vérifiée, bouton « Ouvrir Sauvegarde »)`,
    a.shown === 1 && a.visible && a.inHeader && /SAUVEGARDE DRIVE EN RETARD/.test(a.text) && /1 modification non sauvegardée sur Google Drive depuis 49 h/.test(a.text) &&
    /Aucune copie vérifiée sur cet appareil, alors que des données existent depuis 49 h/.test(a.text) && a.btn === 'Ouvrir Sauvegarde' && a.niveau === '2', JSON.stringify(a));
  check(`${dev} · Pneus : aucun débordement horizontal`, !a.over && !a.out, JSON.stringify(a));
  await show(s, 'trajet'); const t = await read(p, TRAJET), slot = await read(p, PNEUS);
  check(`${dev} · Trajet : même alerte en tête du mur des stands, bouton « Ouvrir Sauvegarde »`,
    t.shown === 1 && t.visible && /1 modification non sauvegardée sur Google Drive depuis 49 h/.test(t.text) && t.btn === 'Ouvrir Sauvegarde' && slot.shown === 0, JSON.stringify([t, slot]));
  check(`${dev} · Trajet : aucun débordement horizontal`, !t.over && !t.out, JSON.stringify(t));
  const after = await snap(p), writes = await p.evaluate(() => window.__writes.filter(k => /^twrc\.(sync\.badge|editstamps|settings)\b/.test(k)));
  check(`${dev} · l'affichage n'écrit rien (badge, mémoire du badge, horodatages, voitures inchangés ; aucune écriture de ces clés)`, after === before && !writes.length, JSON.stringify(writes) + ' ' + after.slice(0, 300));
  // ---------- Bouton : panneau Sauvegarde existant, depuis Trajet puis depuis Pneus ----------
  // Défilement instantané (préférence « réduire les animations », respectée par l'app) : l'horloge du banc est simulée.
  await p.emulateMedia({ reducedMotion: 'reduce' });
  for (const [view, sel] of [['trajet', TRAJET], ['pneus', PNEUS]]) {
    await show(s, view); await p.locator(sel + ' [data-act="drive-late"]').click(); await s.settle(3);
    const open = await p.evaluate(() => { const sec = document.getElementById('bkSec'), r = sec && sec.getBoundingClientRect(), panel = document.getElementById('driveSyncPanel');
      return { open: document.getElementById('settings').open, sec: !!sec, inView: !!r && r.top < innerHeight && r.bottom > 0, panel: panel ? panel.innerText.replace(/\s+/g, ' ') : '', connect: window.__connect || 0, pending: DRIVE_BADGE.pending }; });
    check(`${dev} · ${view} : « Ouvrir Sauvegarde » ouvre le panneau Sauvegarde existant (Google Drive, dernière copie), sans fenêtre Google ni changement de la file`,
      open.open && open.sec && open.inView && /Google Drive · PC ↔ iPhone/.test(open.panel) && /DERNIÈRE COPIE · copie non vérifiée sur cet appareil · 1 modif non sauvegardée depuis 2 j/.test(open.panel) && open.connect === 0 && open.pending === 1, JSON.stringify(open).slice(0, 900));
    await p.evaluate(() => { document.getElementById('settings').open = false; window.scrollTo(0, 0); }); await s.settle(1);
  }
  // ---------- Reconnexion prête : même commande que le badge, dans le geste ----------
  await setDrive(p, { pending: 1, since: 49, hint: true }); await show(s, 'pneus');
  const rc = await read(p, PNEUS);
  check(`${dev} · Google prêt : le bouton annonce « Reconnecter Google Drive »`, rc.btn === 'Reconnecter Google Drive', JSON.stringify(rc));
  await p.locator(PNEUS + ' [data-act="drive-late"]').click(); await s.settle(1);
  const conn = await p.evaluate(() => [window.__connect || 0, DRIVE_UI.busy]);
  check(`${dev} · « Reconnecter Google Drive » : fenêtre Google ouverte une fois dans le geste (commande du badge)`, conn[0] === 1 && conn[1] === true, JSON.stringify(conn));
  // ---------- Contre-épreuves : 47 h, tout à jour, démo, Drive non configuré ----------
  await setDrive(p, { pending: 1, since: 47 });
  await show(s, 'pneus'); const p47 = await read(p, PNEUS); await show(s, 'trajet'); const t47 = await read(p, TRAJET);
  check(`${dev} · 47 h sans copie vérifiée : aucune alerte (Pneus ni Trajet)`, p47.shown === 0 && t47.n === 0, JSON.stringify([p47, t47]));
  await setDrive(p, { pending: 0, copy: 1 });
  await show(s, 'pneus'); const ok = await read(p, PNEUS); await show(s, 'trajet'); const okT = await read(p, TRAJET);
  check(`${dev} · tout est à jour (copie vérifiée il y a 1 h) : aucune alerte`, ok.shown === 0 && okT.n === 0, JSON.stringify([ok, okT]));
  await setDrive(p, { pending: 1, since: 49, config: false });
  await show(s, 'pneus'); const nc = await read(p, PNEUS); await show(s, 'trajet'); const ncT = await read(p, TRAJET);
  check(`${dev} · Drive non configuré : aucune alerte`, nc.shown === 0 && ncT.n === 0, JSON.stringify([nc, ncT]));
  await setDrive(p, { pending: 1, since: 49 });
  await p.evaluate(() => { UI.view = 'pneus'; startDemo('froid'); }); await s.settle(3);
  const demo = await read(p, PNEUS); await show(s, 'trajet'); const demoT = await read(p, TRAJET);
  check(`${dev} · démo : aucune alerte`, demo.shown === 0 && demoT.n === 0, JSON.stringify([demo, demoT]));
  await p.evaluate(() => { DEMO.on = false; rebuild(); renderAll(); }); await s.settle(2);
  // ---------- Données présentes depuis 49 h (horodatage de saisie), rien en attente, aucune copie vérifiée ----------
  await setDrive(p, { pending: 0 });
  await p.evaluate(H => lsSet('twrc.editstamps.v1', JSON.stringify({ 'cars.0.name': Date.now() - 49 * H })), H);
  await show(s, 'pneus'); const old = await read(p, PNEUS);
  check(`${dev} · données depuis 49 h sans aucune copie vérifiée : alerte, sans modification en attente annoncée`,
    old.shown === 1 && /^SAUVEGARDE DRIVE EN RETARD Aucune copie vérifiée sur cet appareil, alors que des données existent depuis 49 h\./.test(old.text) && !/modification/.test(old.text), JSON.stringify(old));
  await p.evaluate(H => lsSet('twrc.editstamps.v1', JSON.stringify({ 'cars.0.name': Date.now() - 47 * H })), H);
  await show(s, 'pneus'); const young = await read(p, PNEUS);
  check(`${dev} · données depuis 47 h sans copie : aucune alerte`, young.shown === 0, JSON.stringify(young));
  await s.c.close();
}
(async () => {
  const b = await BR.launch();
  try { for (const dev of ['iphone', 'pc']) await run(b, dev); } finally { await b.close(); }
  check('aucune erreur JavaScript', !errors.length, errors.join(' / '));
  console.log(rows.join('\n'));
  console.log(fail ? `❌ ${fail} contrôle(s) en échec` : `✅ ${rows.length} contrôles au vert`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
