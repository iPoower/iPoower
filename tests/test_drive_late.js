// Sauvegarde Drive en retard (constat du 29/11/2026) : le badge affichait « copie non vérifiée sur cet appareil » et
// « 1 modif non sauvegardée depuis 9 jours » sans que personne ne le remarque. Vrai code de src/app/drive-sync-view.js,
// données FICTIVES, horloge fixe.
// 1. driveLateAlert (pure) : alerte au-delà de 48 h d'une modification en attente, ou de données sans aucune copie vérifiée
//    sur cet appareil ; jamais à 48 h pile, jamais si tout est à jour, en démo, coffre verrouillé ou Drive non configuré ;
//    date inconnue ou future jamais transformée en durée ; niveau 3 au-delà de 7 jours.
// 2. driveLateHtml / driveLateInput (app chargée hors navigateur) : bandeau échappé, bouton unique vers les commandes
//    existantes du badge, première donnée datée lue sans rien écrire.
// Contre-tests : chaque régression volontaire doit être rejetée.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src0 = fs.readFileSync(path.join(__dirname, '../src/app/drive-sync-view.js'), 'utf8');
const section = src => {
  const i = src.indexOf('/* sauvegarde-en-retard:début'), j = src.indexOf('/* sauvegarde-en-retard:fin */');
  assert(i > 0 && j > i, 'section sauvegarde-en-retard introuvable'); return src.slice(i, j);
};
// Fonction pure seule : aucun stockage, aucune horloge, aucun DOM dans son contexte.
function loadPure(src) {
  const ctx = { Math, Number, Object };
  vm.createContext(ctx); vm.runInContext(section(src) + ';this.api = { alert: driveLateAlert, age: driveLateAge };', ctx);
  return ctx.api;
}
const H = 3600e3, NOW = Date.UTC(2026, 10, 29, 8, 0);   // 29/11/2026 09:00 à Paris
const st = (o = {}) => ({ configured: true, demo: false, unlocked: true, syncedAt: 0, pending: 0, pendingSince: 0, dataSince: 0, ...o });
let n = 0, fail = 0;
function check(label, fn) { try { fn(); n++; console.log('✅ ' + label); } catch (e) { fail++; console.log('❌ ' + label + ' · ' + e.message); } }
function suite(api) {
  const { alert: late, age } = api;
  check('constat du 29/11 : 1 modif depuis 9 jours, aucune copie vérifiée → niveau 3, durée et absence de copie écrites',
    () => { const a = late(st({ pending: 1, pendingSince: NOW - 9 * 24 * H, dataSince: NOW - 9 * 24 * H }), NOW);
      assert.strictEqual(a.niveau, 3);
      assert(/^1 modification non sauvegardée sur Google Drive depuis 9 jours : elle n’est que sur cet appareil\. Aucune copie vérifiée sur cet appareil, alors que des données existent depuis 9 jours\.$/.test(a.texte), a.texte); });
  check('modification en attente depuis 49 h, copie vérifiée il y a 3 jours → niveau 2, « 49 h » et date de la copie',
    () => { const a = late(st({ pending: 2, pendingSince: NOW - 49 * H, syncedAt: NOW - 74 * H }), NOW);
      assert.deepStrictEqual({ ...a }, { niveau: 2, texte: '2 modifications non sauvegardées sur Google Drive depuis 49 h : elles ne sont que sur cet appareil. Dernière copie vérifiée il y a 3 jours.' }); });
  check('47 h et 48 h pile : rien (seuil strictement au-delà de 48 h)', () => {
    assert.strictEqual(late(st({ pending: 1, pendingSince: NOW - 47 * H, syncedAt: NOW - 50 * H }), NOW), null);
    assert.strictEqual(late(st({ pending: 1, pendingSince: NOW - 48 * H, syncedAt: NOW - 50 * H }), NOW), null);
    assert(late(st({ pending: 1, pendingSince: NOW - 48 * H - 60e3, syncedAt: NOW - 50 * H }), NOW));
  });
  check('aucune copie vérifiée et données depuis 49 h, rien en attente → alerte (niveau 2)', () => {
    const a = late(st({ dataSince: NOW - 49 * H }), NOW);
    assert.deepStrictEqual({ ...a }, { niveau: 2, texte: 'Aucune copie vérifiée sur cet appareil, alors que des données existent depuis 49 h.' });
  });
  check('aucune copie et données depuis 47 h ; modif récente (2 h) → rien', () => {
    assert.strictEqual(late(st({ dataSince: NOW - 47 * H, pending: 1, pendingSince: NOW - 2 * H }), NOW), null);
  });
  check('aucune copie, données depuis 49 h, modif en attente depuis 2 h → alerte, la modif récente citée sans « non sauvegardée depuis »', () => {
    const a = late(st({ dataSince: NOW - 49 * H, pending: 1, pendingSince: NOW - 2 * H }), NOW);
    assert.strictEqual(a.texte, '1 modification en attente d’envoi depuis 2 h. Aucune copie vérifiée sur cet appareil, alors que des données existent depuis 49 h.');
  });
  check('tout est à jour (copie vérifiée, rien en attente) → rien, même avec des données anciennes', () => {
    assert.strictEqual(late(st({ syncedAt: NOW - 30 * 24 * H, dataSince: NOW - 90 * 24 * H }), NOW), null);
  });
  check('démo, coffre verrouillé ou Drive non configuré → rien', () => {
    const old = { pending: 1, pendingSince: NOW - 9 * 24 * H, dataSince: NOW - 9 * 24 * H };
    assert.strictEqual(late(st({ ...old, demo: true }), NOW), null);
    assert.strictEqual(late(st({ ...old, unlocked: false }), NOW), null);
    assert.strictEqual(late(st({ ...old, configured: false }), NOW), null);
    assert.strictEqual(late(null, NOW), null);
  });
  check('date inconnue ou future : jamais une durée inventée', () => {
    assert.strictEqual(late(st({ pending: 1, pendingSince: 0, syncedAt: NOW - H }), NOW), null);
    assert.strictEqual(late(st({ pending: 1, pendingSince: NOW + 72 * H, syncedAt: NOW - H }), NOW), null);
    assert.strictEqual(late(st({ dataSince: NaN }), NOW), null);
    assert(/^Aucune copie vérifiée/.test(late(st({ syncedAt: NOW + H, dataSince: NOW - 49 * H }), NOW).texte), 'copie datée dans le futur prise pour vérifiée');
    assert.strictEqual(late(st({ pending: 1, pendingSince: NOW - 72 * H }), NaN), null);
  });
  check('niveau 3 au-delà de 7 jours seulement', () => {
    assert.strictEqual(late(st({ pending: 1, pendingSince: NOW - 7 * 24 * H, syncedAt: NOW - 8 * 24 * H }), NOW).niveau, 2);
    assert.strictEqual(late(st({ pending: 1, pendingSince: NOW - 7 * 24 * H - 60e3, syncedAt: NOW - 8 * 24 * H }), NOW).niveau, 3);
  });
  check('durées : « 49 h », « 71 h », puis jours entiers jamais arrondis vers le haut', () => {
    assert.strictEqual(age(49 * H + 59 * 60e3), '49 h'); assert.strictEqual(age(71 * H + 59 * 60e3), '71 h');
    assert.strictEqual(age(72 * H), '3 jours'); assert.strictEqual(age(9 * 24 * H + 23 * H), '9 jours');
  });
}
suite(loadPure(src0));
// ---------- Bandeau et entrées, dans le vrai fichier chargé hors navigateur ----------
function loadView(src, { config = {}, demo = false, vault = 'vault', badge = {}, stamps = null, hint = null, prepared = true, now = NOW } = {}) {
  class D extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const store = new Map(), writes = [];
  if (stamps) store.set('twrc.editstamps.v1', JSON.stringify(stamps));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ctx = vm.createContext({ Intl, JSON, Math, Number, String, Object, Array, Error, Date: D, Promise, DEMO: { on: demo },
    navigator: { onLine: true }, document: { getElementById: () => null }, window: { TWRC_VAULT: { mode: vault } },
    lsGet: k => store.has(k) ? store.get(k) : null, lsSet: (k, v) => { writes.push(k); store.set(k, v); }, esc, S: null });
  vm.runInContext(src + ';this.api = { html: driveLateHtml, input: driveLateInput, B: DRIVE_BADGE, UI: DRIVE_UI, RECONNECT: DRIVE_RECONNECT };', ctx);
  Object.assign(ctx.api.UI, { config, hint, prepared, prep: prepared ? 'ready' : 'idle', session: { connected: false } });
  Object.assign(ctx.api.B, { loaded: true, ...badge });
  return { api: ctx.api, writes };
}
function viewSuite(src) {
  check('bandeau : titre, texte du constat, bouton « Ouvrir Sauvegarde » (data-act="drive-late"), rien écrit', () => {
    const { api, writes } = loadView(src, { badge: { pending: 1, pendingSince: NOW - 9 * 24 * H, list: [{ at: NOW - 9 * 24 * H, part: 'réglages' }] } });
    const h = api.html();
    assert(/class="note lv3 drive-late" role="status"/.test(h) && /SAUVEGARDE DRIVE EN RETARD/.test(h) && /1 modification non sauvegardée sur Google Drive depuis 9 jours/.test(h), h);
    assert.strictEqual((h.match(/data-act="/g) || []).length, 1, 'un seul bouton');
    assert(/data-act="drive-late">Ouvrir Sauvegarde</.test(h), h);
    assert.deepStrictEqual(writes, [], 'l’affichage a écrit : ' + writes.join());
  });
  check('Google prêt pour la reprise : le bouton annonce « Reconnecter Google Drive »', () => {
    const { api } = loadView(src, { hint: { folder: 'f' }, badge: { pending: 1, pendingSince: NOW - 50 * H } });
    assert(new RegExp('data-act="drive-late">' + api.RECONNECT + '<').test(api.html()), api.html());
  });
  check('première donnée datée : le plus ancien horodatage de saisie, sinon la file d’attente ; valeurs invalides ignorées', () => {
    assert.strictEqual(loadView(src, { stamps: { 'cars.0.name': NOW - 49 * H, horizon: NOW - 3 * H, bad: 'x', neg: -5 } }).api.input().dataSince, NOW - 49 * H);
    assert.strictEqual(loadView(src, { badge: { pending: 1, pendingSince: NOW - 5 * H, list: [{ at: NOW - 6 * H, part: 'réglages' }] } }).api.input().dataSince, NOW - 6 * H);
    assert.strictEqual(loadView(src).api.input().dataSince, 0);
    assert(/aucune copie vérifiée|Aucune copie vérifiée/.test(loadView(src, { stamps: { horizon: NOW - 49 * H } }).api.html()));
  });
  check('rien à signaler, démo, coffre verrouillé ou Drive non configuré → chaîne vide', () => {
    const old = { pending: 1, pendingSince: NOW - 9 * 24 * H };
    assert.strictEqual(loadView(src, { badge: { syncedAt: NOW - H } }).api.html(), '');
    assert.strictEqual(loadView(src, { badge: old, demo: true }).api.html(), '');
    assert.strictEqual(loadView(src, { badge: old, vault: 'locked' }).api.html(), '');
    assert.strictEqual(loadView(src, { badge: old, config: null }).api.html(), '');
  });
}
viewSuite(src0);
// Contre-tests : chaque mutation doit faire échouer au moins un contrôle.
const mutants = [
  ['48 h pile signalé', s => s.replace('now - since > DRIVE_LATE_MS', 'now - since >= DRIVE_LATE_MS')],
  ['seuil abaissé à 24 h', s => s.replace('DRIVE_LATE_MS = 48 * 3600e3', 'DRIVE_LATE_MS = 24 * 3600e3')],
  ['démo non exclue', s => s.replace(' || b.demo', '')],
  ['Drive non configuré non exclu', s => s.replace('!b || !b.configured ||', '!b ||')],
  ['copie vérifiée ignorée (alerte « jamais » malgré une copie)', s => s.replace('const never = !copy && data', 'const never = data')],
  ['date future acceptée', s => s.replace(' && v <= now ? v : 0', ' ? v : 0')],
  ['niveau 3 jamais atteint', s => s.replace('> DRIVE_LATE_SEVERE_MS ? 3 : 2', '> DRIVE_LATE_SEVERE_MS ? 2 : 2')],
  ['durée arrondie vers le haut', s => s.replace("Math.floor(ms / 864e5) + ' jours'", "Math.ceil(ms / 864e5) + ' jours'")],
  ['reconnexion jamais proposée', s => s.replace("esc(reconnect ? DRIVE_RECONNECT : 'Ouvrir Sauvegarde')", "esc('Ouvrir Sauvegarde')")],
  ['horodatages de saisie ignorés', s => s.replace('if (stamps && typeof stamps === \'object\') dates.push(...Object.values(stamps));', '')],
  ['bandeau sans commande', s => s.replace('data-act="drive-late"', 'data-x="drive-late"')]
];
for (const [label, mut] of mutants) {
  const m = mut(src0); assert(m !== src0, 'mutation sans effet : ' + label);
  const before = fail, nb = n; let caught;
  const log = console.log; console.log = () => {};
  try { suite(loadPure(m)); viewSuite(m); } catch { fail++; } finally { console.log = log; }
  caught = fail > before; fail = before; n = nb;
  check('contre-test rejeté : ' + label, () => assert(caught));
}
console.log(`\n${n} contrôles · ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
