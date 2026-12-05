// Bulletin pour l'assistant (05/12/2026) · vraie app, vraie session GoogleDriveSession (writeBulletin), vrai DriveSync et vrai
// rappel d'état (driveOnChange). Google simulé dans la page : aucun appel réseau. Données FICTIVES (lieux « Maison test »,
// « Travail test », voiture fictive). Chromium : profil PC ; WebKit (moteur de Safari) : profil iPhone. Dix contrôles :
// option désactivée par défaut (aucun fichier), un seul Google Doc réécrit sur place, jamais dans le dossier de synchronisation,
// même niveau et même chaussée que l'écran, aucun lieu, échec visible sans effet sur la synchro, jamais bloquant, par appareil.
'use strict';
const { session, BR, errors } = require('./lib/context-session');
const activateJournal = require('./lib/journal-activation');
const AT = '2026-11-03T06:00:00+01:00', TOKEN = 'jeton_fictif_bulletin_e2e';
const dev = BR.NAME === 'webkit' ? 'iphone' : 'pc';
let n = 0; const findings = [];
const expect = (label, ok, detail) => { if (ok) { n++; console.log('✅ ' + dev + ' · ' + label); } else { findings.push(label + ' · ' + String(detail || '').slice(0, 600)); console.log('❌ ' + dev + ' · ' + label + ' · ' + String(detail || '').slice(0, 600)); } };
// Drive simulé : fournisseur chiffré de DriveSync (comme e2e104) + API Google du bulletin (fetch de la session) + Google Identity.
const install = (p, token) => p.evaluate(async token => {
  const hex = async u => [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map(x => x.toString(16).padStart(2, '0')).join('');
  const sync = window.__sync = { files: {}, folders: new Set() }; let sid = 0; const profiles = {};
  const download = ref => ({ packet: { copyBytes: () => sync.files[ref.fileId].bytes.slice() }, proof: { ...ref, state: 'verified-bytes', verifiedAt: Date.now() } });
  const syncProvider = { disconnect() {},
    async reserveId() { return 'file_' + (++sid); },
    async profiles() { return Object.values(profiles); },
    async uploadProfile(fileId, folder, bytes) { sync.folders.add(folder); profiles[fileId] = { fileId, bytes: bytes.slice(), sha256: await hex(bytes) }; return profiles[fileId]; },
    async list() { return Object.values(sync.files).map(f => f.ref); },
    async download(ref) { return download(ref); },
    async uploadRevision(fileId, folder, packet, rev) { sync.folders.add(folder); const bytes = packet.copyBytes();
      sync.files[fileId] = { bytes, ref: { fileId, fileSha256: await hex(bytes), cipherSha256: JSON.parse(new TextDecoder().decode(bytes)).sha256, size: bytes.length, revision: JSON.parse(JSON.stringify(rev)), state: 'unverified' } };
      return download(sync.files[fileId].ref); } };
  const B = window.__bul = { calls: [], files: {}, id: 0, mode: null, hold: [] };
  const meta = f => ({ id: f.id, mimeType: f.mimeType, trashed: false, ownedByMe: true, parents: f.parents || [], appProperties: f.appProperties || {} });
  const res = (v, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(v)) });
  const fetch = async (url, init = {}) => {
    B.calls.push({ url: String(url), method: init.method || 'GET', auth: (init.headers || {}).Authorization, body: typeof init.body === 'string' ? init.body : '' });
    if (B.mode === 'fail') return res({}, 500);
    if (B.mode === 'hold') await new Promise(r => B.hold.push(r));
    const u = new URL(url);
    if (u.origin !== 'https://www.googleapis.com') return res({}, 404);
    if (!init.method && u.pathname === '/drive/v3/files') {
      const q = u.searchParams.get('q'), v = /value='([a-z0-9-]+)'/.exec(q)[1], parent = /^'([^']+)' in parents/.exec(q);
      return res({ files: Object.values(B.files).filter(f => f.appProperties.rc_bulletin === v && (!parent || f.parents.includes(parent[1]))).map(meta) });
    }
    if (init.method === 'POST' && u.pathname === '/drive/v3/files') { const f = { ...JSON.parse(init.body), id: 'bul_dossier_' + (++B.id), parents: [] }; B.files[f.id] = f; return res(meta(f)); }
    if (init.method === 'POST' && u.pathname === '/upload/drive/v3/files') {
      const m = JSON.parse(/\r\n\r\n(\{[^\r]+\})\r\n/.exec(init.body)[1]), text = /text\/plain; charset=UTF-8\r\n\r\n([\s\S]*)\r\n--/.exec(init.body)[1];
      const f = { ...m, id: 'bul_doc_' + (++B.id), text }; B.files[f.id] = f; return res(meta(f));
    }
    const pm = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (init.method === 'PATCH' && pm && B.files[pm[1]]) { B.files[pm[1]].text = init.body; return res(meta(B.files[pm[1]])); }
    return res({}, 404);
  };
  const clients = [];
  const host = { location: { origin: 'https://race.example.com' }, crypto, document, fetch, gapi: { load(_, o) { o.callback(); } },
    google: { accounts: { oauth2: { initTokenClient(o) { clients.push(o); return { requestAccessToken() {} }; }, hasGrantedAllScopes: () => true } }, picker: { PickerBuilder: class {} } } };
  const sessionProvider = { connect() {}, disconnect() {}, folder: async () => {}, folders: async () => [], account: async () => 'compte_fictif', identity: async () => ({ id: 'compte_fictif', label: 'fixture@example.invalid' }) };
  const cfg = { approved: true, clientId: '123456-fake.apps.googleusercontent.com', apiKey: 'AIza' + 'a'.repeat(35), appId: '123456', raceOrigin: 'https://race.example.com', vaultOrigin: 'https://vault.example.com' };
  const gs = GoogleDriveSession.create(cfg, sessionProvider, host); await gs.prepare();
  const pending = gs.connect(); clients[0].callback({ access_token: token, scope: GoogleDriveSession.SCOPE, expires_in: 3600 }); await pending; gs.confirmAccount('compte_fictif');
  window.TWRC_DRIVE_CONFIGURED = true; DRIVE_UI.config = DRIVE_UI.config || { raceOrigin: location.origin }; DRIVE_UI.session = gs;
  DRIVE_UI.sync = DriveSync.create({ vault: TWRC_VAULT, provider: syncProvider, version: () => 'prod-999', onChange: driveOnChange, onApplied: () => {} });
  DRIVE_UI.sync.select({ folder: 'dossier-fictif', binding: 'a'.repeat(64) }); DRIVE_UI.selected = true; DRIVE_UI.prepared = true;
}, token);
async function rainyScreen(b) {
  const r = await session(b, { at: AT, dev, scn: 'pluie', geo: { lat: 48.8502, lon: 2.3501, acc: 20 } }), q = r.p;
  try {
    await q.evaluate(() => { appSetCar(S.cars[0].id); saveSettings(); rebuild(); }); await r.settle(8);
    for (const view of ['pneus', 'trajet', 'meteo']) {
      await q.evaluate(v => { UI.view = v; renderAll(); }, view); await r.settle(2);
      const got = await q.evaluate(() => { const g = document.querySelector('#secBrf .brf-global'), d = document.querySelector('#secBrf [data-road-state]'), t = APP_CONTEXT.snapshot.nextTrip;
        if (!g || !d) return null; const text = BulletinPure.build(bulletinInput(), bulletinForbidden()).text;
        return { level: (/Risque global du trajet[^:]*: ([A-ZÉÈ]+)/.exec(g.textContent) || [])[1], road: d.dataset.roadState, same: !APP_CONTEXT.snapshot.activeTrip && !!t, exp: t && riskName(tripRisk(t)),
          bLevel: (/\nNiveau : (.+)\n/.exec(text) || [])[1], bRoad: (/\nÉtat de la chaussée : (.+)\n/.exec(text) || [])[1] }; });
      if (got) return got;
    }
    return null;
  } finally { await r.c.close(); }
}
(async () => {
  const b = await BR.launch();
  try {
    const s = await session(b, { at: AT, dev, geo: { lat: 48.8502, lon: 2.3501, acc: 20 } }), p = s.p;
    await activateJournal(p);
    await p.evaluate(() => { appSetCar(S.cars[0].id); saveSettings(); rebuild(); }); await s.settle(8);
    await install(p, TOKEN); await s.settle(2);
    const runSync = async () => { await p.evaluate(async () => { await DRIVE_UI.sync.run(true); await DRIVE_UI.sync.run(false, true); }); await s.settle(3); };
    const bul = () => p.evaluate(() => ({ calls: window.__bul.calls.length, docs: Object.values(window.__bul.files).filter(f => f.mimeType === 'application/vnd.google-apps.document'),
      folders: Object.values(window.__bul.files).filter(f => f.mimeType === 'application/vnd.google-apps.folder'), state: DRIVE_UI.status && DRIVE_UI.status.state,
      msg: (document.getElementById('bulletinMsg') || {}).textContent || '(statut absent)' }));
    const openSettings = async () => { await p.evaluate(() => { UI.view = 'meteo'; renderAll(); const d = document.getElementById('settings'); d.open = true; renderSettings(true); document.getElementById('bulletinSec').scrollIntoView(); }); await s.settle(2); };
    // 1. Désactivé par défaut : synchro réussie, aucun appel Drive du bulletin, aucun fichier
    await openSettings(); await runSync();
    const v1 = await bul(), pressed1 = await p.evaluate(() => { const b = document.querySelector('#bulletinSec [data-act=bulletin][data-v="0"]'); return b ? b.getAttribute('aria-pressed') : '(bouton absent)'; });
    expect('option désactivée par défaut : synchro SYNCED, zéro appel Drive du bulletin, zéro fichier', v1.state === 'SYNCED' && v1.calls === 0 && !v1.docs.length && !v1.folders.length && pressed1 === 'true' && /Désactivé sur cet appareil/.test(v1.msg), JSON.stringify(v1) + ' · ' + pressed1);
    // 2. Activation par le bouton des Réglages : un dossier, un Google Doc, statut « écrit à »
    await openSettings(); await p.locator('#bulletinSec [data-act=bulletin][data-v="1"]').click(); await s.settle(4);
    const v2 = await bul(), hm = await p.evaluate(() => new Date(Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }));
    expect('activé : UN dossier « Race Control - Bulletin » et UN Google Doc étiquetés, statut « Bulletin écrit à ' + hm + ' »',
      v2.folders.length === 1 && v2.folders[0].name === 'Race Control - Bulletin' && v2.folders[0].appProperties.rc_bulletin === 'folder-v1' && v2.docs.length === 1 && v2.docs[0].appProperties.rc_bulletin === 'doc-v1' && v2.msg.includes('Bulletin écrit à ' + hm), JSON.stringify(v2).slice(0, 600));
    const text = v2.docs[0] ? v2.docs[0].text : '';
    // 3. Jamais dans le dossier de synchronisation
    const sep = await p.evaluate(() => ({ syncFolders: [...window.__sync.folders], syncText: Object.values(window.__sync.files).map(f => new TextDecoder().decode(f.bytes)).join('\n'),
      cite: window.__bul.calls.some(c => c.url.includes('dossier-fictif') || c.body.includes('dossier-fictif')), parents: Object.values(window.__bul.files).filter(f => f.parents.length).map(f => f.parents.join()), folderIds: Object.values(window.__bul.files).filter(f => !f.parents.length).map(f => f.id) }));
    expect('jamais dans le dossier de synchronisation : aucun appel ne le cite, ses paquets ne contiennent pas le bulletin, le Doc est dans le dossier du bulletin',
      sep.syncFolders.join() === 'dossier-fictif' && !sep.cite && !sep.syncText.includes('bulletin pour mon assistant') && sep.parents.length === 1 && sep.folderIds.includes(sep.parents[0]), JSON.stringify({ ...sep, syncText: sep.syncText.length }));
    // 4. Contenu : heure de calcul, voiture active, monte, compteur, prochain départ, validité
    const want = await p.evaluate(() => { const t = APP_CONTEXT.snapshot.nextTrip, car = appActiveCar(), o = car && lastOdo(car), now = nowIn('Europe/Paris').slice(0, 16);
      return { now, dep: t && t.dep && t.dep.slice(0, 16), car: car && (car.name || car.short), mount: car && BulletinPure.MOUNT[car.tire.type], km: o && o.km, until: BulletinPure.validUntil(now, t && t.dep) }; });
    const L = text.split('\n'), dd = v => v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4);
    expect('contenu : « Calculé le … à " + heure + " », voiture active et monte, kilométrage, prochain départ, « Valable jusqu’à … Au-delà, ouvre Race Control. »',
      !!want.dep && L[1].startsWith('Calculé le ') && L[1].includes(dd(want.now)) && L[1].endsWith(want.now.slice(11, 16)) && L.includes('Véhicule actif : ' + want.car) && L.includes('Pneus montés : ' + want.mount) &&
      (want.km == null || text.includes(String(Math.round(want.km)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' km')) && text.includes('Prochain départ prévu : le ') && text.includes(dd(want.dep) + ' à ' + want.dep.slice(11, 16)) &&
      text.includes('Valable jusqu’à ' + want.until.slice(11, 16) + ' le ') && /Au-delà, ouvre Race Control\.\n$/.test(text), JSON.stringify(want) + ' · ' + text);
    // 5. Même niveau et même état de chaussée que l'écran (briefing du prochain départ), mêmes données fictives
    let screen = null;
    for (const view of ['pneus', 'trajet', 'meteo']) {
      await p.evaluate(v => { UI.view = v; renderAll(); }, view); await s.settle(2);
      screen = await p.evaluate(() => { const g = document.querySelector('#secBrf .brf-global'), r = document.querySelector('#secBrf [data-road-state]'), t = APP_CONTEXT.snapshot.nextTrip;
        return g && r ? { level: (/Risque global du trajet[^:]*: ([A-ZÉÈ]+)/.exec(g.textContent) || [])[1], road: r.dataset.roadState, roadTxt: r.textContent, same: !APP_CONTEXT.snapshot.activeTrip && !!t, exp: t && riskName(tripRisk(t)) } : null; });
      if (screen) break;
    }
    const bLevel = (/\nNiveau : (.+)\n/.exec(text) || [])[1], bRoad = (/\nÉtat de la chaussée : (.+)\n/.exec(text) || [])[1];
    // Deuxième jeu de données fictives (pluie froide) : même comparaison, sur le texte que le bulletin écrirait.
    const wet = await rainyScreen(b);
    expect('même niveau et même état de chaussée que le briefing à l’écran (sec : ' + (screen && screen.level) + ' · ' + (screen && screen.road) + ' ; pluie : ' + (wet && wet.level) + ' · ' + (wet && wet.road) + ')',
      !!screen && screen.same && bLevel === screen.level && bLevel === screen.exp && bRoad === screen.road && screen.roadTxt.endsWith(': ' + bRoad) && ['sèche', 'humide', 'inconnue'].includes(bRoad) &&
      !!wet && wet.same && wet.road === 'humide' && wet.bRoad === wet.road && wet.bLevel === wet.level && wet.level === wet.exp, JSON.stringify({ screen, bLevel, bRoad, wet }));
    // 6. Aucun lieu, aucune adresse, aucun itinéraire, aucune coordonnée, aucun jeton
    const priv = await p.evaluate(([t, token]) => { const places = [...S.locs, ...(S.customs || [])].flatMap(l => [l.name, l.label, l.address]).filter(Boolean), nt = APP_CONTEXT.snapshot.nextTrip;
      const named = [...places, nt && nt.name, nt && nt.from, nt && nt.to].filter(x => typeof x === 'string' && x.trim().length >= 3);
      return { leaks: named.filter(x => t.toLowerCase().includes(x.toLowerCase())), guard: BulletinPure.check(t, bulletinForbidden()), coords: /\d+[.,]\d{4,}|→/.test(t), named: named.length,
        token: document.documentElement.outerHTML.includes(token) || Object.keys(localStorage).some(k => String(localStorage.getItem(k)).includes(token)) }; }, [text, TOKEN]);
    expect('aucun lieu (' + priv.named + ' noms de lieux et de trajets cherchés), aucune coordonnée, aucun itinéraire ; jeton absent de la page et du stockage',
      priv.named >= 2 && !priv.leaks.length && !priv.guard.length && !priv.coords && !priv.token, JSON.stringify(priv));
    // 7. Même contenu dans les 10 min : aucune réécriture ; contenu modifié : le MÊME Doc réécrit (PATCH), toujours un seul fichier
    const c0 = (await bul()).calls; await runSync(); const c1 = (await bul()).calls;
    await p.evaluate(async () => { const car = appActiveCar(); car.odo = [...(car.odo || []), { d: nowIn('Europe/Paris').slice(0, 10), km: 123457 }]; saveSettings(); await TWRC_VAULT.flush(); }); await s.settle(2);
    await runSync(); const v7 = await bul(), methods = await p.evaluate(() => window.__bul.calls.map(c => c.method));
    expect('même contenu : aucune réécriture ; nouveau relevé : le même Google Doc réécrit sur place, toujours un seul fichier',
      c1 === c0 && v7.docs.length === 1 && v7.folders.length === 1 && v7.docs[0].text.includes('123 457 km') && methods[methods.length - 1] === 'PATCH' && methods.filter(m => m === 'POST').length === 2, JSON.stringify({ c0, c1, methods }));
    // 8. Échec du bulletin : synchro intacte (SYNCED, dernière copie à jour), erreur visible dans les Réglages
    await openSettings();
    await p.evaluate(async () => { window.__bul.mode = 'fail'; const car = appActiveCar(); car.odo = [...car.odo, { d: nowIn('Europe/Paris').slice(0, 10), km: 123460 }]; saveSettings(); await TWRC_VAULT.flush(); }); await s.settle(2);
    const before8 = await p.evaluate(() => DRIVE_BADGE.syncedAt); await p.clock.fastForward(60e3); await runSync();
    const v8 = await bul(), after8 = await p.evaluate(() => ({ at: DRIVE_BADGE.syncedAt, pending: DRIVE_BADGE.pending }));
    expect('échec Drive du bulletin : synchro SYNCED et dernière copie mise à jour ; « Bulletin : échec à HH:MM (…) » affiché',
      v8.state === 'SYNCED' && after8.at > before8 && after8.pending === 0 && /Bulletin : échec à \d{2}:\d{2} \(réseau ou Google Drive indisponible\)\. La synchronisation n’est pas affectée\./.test(v8.msg), JSON.stringify({ v8: { state: v8.state, msg: v8.msg }, before8, after8 }));
    // 9. Jamais bloquant : driveOnChange ne fait aucun appel synchrone ; Google qui ne répond pas ne retarde pas la synchro
    const v9 = await p.evaluate(async () => {
      window.__bul.mode = 'hold'; const car = appActiveCar(); car.odo = [...car.odo, { d: nowIn('Europe/Paris').slice(0, 10), km: 123470 }]; saveSettings(); await TWRC_VAULT.flush();
      const n0 = window.__bul.calls.length; driveOnChange({ state: 'SYNCED', message: 'Synchronisé (test)' }); const sync0 = window.__bul.calls.length;
      return { n0, sync0 };
    });
    await s.settle(2); const held = await p.evaluate(() => window.__bul.hold.length);
    await runSync(); const v9b = await bul();
    await p.evaluate(() => { window.__bul.mode = null; window.__bul.hold.splice(0).forEach(r => r()); }); await s.settle(3);
    expect('jamais bloquant : aucun appel pendant driveOnChange ; Google en attente, la synchro suivante aboutit quand même (SYNCED)',
      v9.sync0 === v9.n0 && held === 1 && v9b.state === 'SYNCED', JSON.stringify({ v9, held, state: v9b.state }));
    // 10. Par appareil : clé jamais synchronisée, conservée au rechargement de l'écran ; désactivation : plus aucune écriture
    await openSettings();
    await openSettings(); await p.locator('#bulletinSec [data-act=bulletin][data-v="0"]').click(); await s.settle(2);
    const c10 = (await bul()).calls;
    await p.evaluate(async () => { const car = appActiveCar(); car.odo = [...car.odo, { d: nowIn('Europe/Paris').slice(0, 10), km: 123480 }]; saveSettings(); await TWRC_VAULT.flush(); }); await s.settle(2);
    await runSync(); const v10 = await bul();
    const dev10 = await p.evaluate(() => ({ device: SyncMerge.device('twrc.drive.bulletin'), stored: lsGet('twrc.drive.bulletin') }));
    expect('option par appareil (clé jamais synchronisée) ; désactivée : synchro faite, zéro nouvel appel, le Doc existant reste',
      dev10.device === true && dev10.stored === '0' && v10.state === 'SYNCED' && v10.calls === c10 && v10.docs.length === 1 && /plus aucune écriture/.test(v10.msg), JSON.stringify({ dev10, c10, calls: v10.calls, msg: v10.msg }));
    await s.c.close();
  } finally { await b.close(); }
  if (errors.length) findings.push('erreurs de page : ' + errors.join(' | ').slice(0, 600));
  console.log(`\n${n}/10 contrôle(s) conforme(s) · ${findings.length} écart(s)`);
  if (findings.length || n !== 10) { console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); }
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); if (findings.length) console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); });
