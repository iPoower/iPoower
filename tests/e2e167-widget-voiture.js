// Widget iPhone ↔ app, voiture du jour (19/12/2026) · vraie app construite avec un relais FICTIF (RC_WIDGET_RELAY), vrai code du relais
// (tools/widget-relay/worker.mjs) exécuté par le banc : seules les requêtes du navigateur sont interceptées. Données fictives
// (« Voiture test A », « Voiture test B »). Chromium : profil PC ; WebKit (moteur de Safari) : profil iPhone. Dix contrôles.
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..'), { APP_KEY_TEST, RC_KEY_TEST } = require('./lib/test-keys'), { relay, atTime, BASE } = require('./lib/widget-relay-local');
const ORIGIN = 'https://ipoower.github.io', AT = '2026-12-21T06:10:00+01:00', DAY = '2026-12-21';
// Page de l'app construite par tools/build.js avec l'adresse du relais : CSP réelle, aucune retouche du HTML.
const tmp = fs.mkdtempSync(path.resolve('widget-voiture-')), rel = path.relative(ROOT, tmp);
fs.mkdirSync(tmp + '/fake'); fs.mkdirSync(tmp + '/enc');
for (const f of ['preset', 'relay-config']) fs.copyFileSync(path.join(ROOT, 'tests/fixtures/' + f + '.fake.json'), tmp + '/fake/' + f + '.json');
fs.writeFileSync(tmp + '/fake/.passphrase', APP_KEY_TEST); fs.writeFileSync(tmp + '/fake/.rc_key', RC_KEY_TEST);
const made = spawnSync(process.execPath, [path.join(ROOT, 'tools/build.js')], { cwd: ROOT, encoding: 'utf8', timeout: 120000,
  env: { ...process.env, RC_PRIVATE: rel + '/fake', RC_ENCRYPTED: rel + '/enc', RC_OUT: rel + '/site', RC_WIDGET_RELAY: BASE } });
if (made.status !== 0) { console.error('❌ Build fictif avec relais en échec'); process.exit(1); }
for (const f of ['engine.js', 'demo.js', '.passphrase']) fs.copyFileSync(f, tmp + '/' + f);
process.chdir(tmp); process.on('exit', () => { try { process.chdir(ROOT); fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* dossier temporaire */ } });
const { session, BR, errors } = require('./lib/context-session');
const dev = BR.NAME === 'webkit' ? 'iphone' : 'pc', SHOT = process.env.WIDGET_SHOT;
let n = 0; const findings = [];
const expect = (label, ok, detail) => { if (ok) { n++; console.log('✅ ' + dev + ' · ' + label); } else { findings.push(label + ' · ' + String(detail || '').slice(0, 600)); console.log('❌ ' + dev + ' · ' + label + ' · ' + String(detail || '').slice(0, 600)); } };
(async () => {
  const b = await BR.launch();
  try {
    const R = await relay(ORIGIN), s = await session(b, { at: AT, dev, geo: { lat: 48.8502, lon: 2.3501, acc: 20 } }), p = s.p, net = { down: false, calls: [] };
    // Le relais tourne à l'heure de la page (horloge du test) ; chaque requête est relue telle que le navigateur l'a envoyée.
    const atPage = async fn => atTime(await p.evaluate(() => Date.now()), fn);
    await s.c.route(BASE + '**', async r => {
      const q = r.request(), h = await q.allHeaders(), op = q.url().slice(BASE.length); net.calls.push({ m: q.method(), op, body: q.postData() || '', auth: h.authorization || '' });
      if (net.down) return r.abort();
      const a = await atPage(() => R.ask(q.method(), op, { id: (h.authorization || '').slice(7) || undefined, raw: q.postData() || '', from: ORIGIN }));
      await r.fulfill({ status: a.status, headers: Object.fromEntries(a.headers), body: a.body ? JSON.stringify(a.body) : '' });
    });
    const w = (m, op, id, body) => atPage(() => R.ask(m, op, { id, body })), seen = async id => (await w('GET', 'state', id)).body.days.find(d => d.day === DAY);
    const app = () => p.evaluate(() => ({ car: appDay().activeCarId, bar: (document.querySelector('#dayContext .wl-bar') || {}).textContent || '', msg: (document.getElementById('widgetLinkMsg') || {}).textContent || '' }));
    const settings = async () => { await p.evaluate(() => { const d = document.getElementById('settings'); d.open = true; renderSettings(true); document.getElementById('widgetLinkSec').scrollIntoView({ block: 'center' }); }); await s.settle(2); };
    const back = async () => { await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }); await s.settle(4); };
    const press = async v => { await p.locator(`[data-act="widget-link"][data-v="${v}"]`).first().click(); await s.settle(4); };
    await p.evaluate(() => { appSetCar('carA'); UI.view = 'pneus'; renderAll(); }); await s.settle(4);
    // 1. Non relié : aucune requête au relais, section visible, CSP ouverte au seul relais
    await back(); await settings();
    const c1 = await p.evaluate(() => ({ csp: (/connect-src ([^;]*)/.exec(document.querySelector('meta[http-equiv="Content-Security-Policy"]').content) || [])[1], msg: document.getElementById('widgetLinkMsg').textContent, stored: lsGet('twrc.drive.widget') }));
    expect('non relié : aucune requête au relais, rien d’enregistré ; CSP : relais ajouté à connect-src', net.calls.length === 0 && c1.stored === null && c1.csp.split(' ').includes(BASE.slice(0, -1)) && /aucune donnée envoyée/.test(c1.msg), JSON.stringify({ calls: net.calls.length, ...c1 }));
    // 2. Code faux refusé ; voitures à choisir (jamais devinées ici : noms fictifs)
    await p.fill('#wlCode', '0000 0000'); await press('pair'); const noCar = (await app()).msg;
    await p.selectOption('#wlCar-i20n', 'carA'); await p.selectOption('#wlCar-308', 'carB'); await press('pair'); const wrong = (await app()).msg;
    expect('voitures demandées d’abord, puis code inconnu refusé avec un message clair, toujours rien d’enregistré', /Choisis d’abord une voiture/.test(noCar) && /code inconnu ou expiré/.test(wrong) && await p.evaluate(() => lsGet('twrc.drive.widget')) === null, noCar + ' | ' + wrong);
    // 3. Association avec le code du widget
    const pair = (await w('POST', 'pair')).body; await p.fill('#wlCode', pair.code.slice(0, 4) + ' ' + pair.code.slice(4)); await press('pair');
    const v3 = await app(); if (SHOT) await p.locator('#widgetLinkSec').screenshot({ path: SHOT + '-reglages-' + dev + '.png' });
    expect('association avec le code à 8 chiffres : « Relié », widget prévenu, voiture active inchangée', /^Relié · dernier échange à 06:/.test(v3.msg) && v3.car === 'carA' && (await w('GET', 'state', pair.id)).body.linked === true, JSON.stringify(v3));
    // 4. Choix du widget → voiture active, bandeau visible sans rien ouvrir, confirmation
    await w('PUT', 'choice', pair.id, { day: DAY, car: '308', ago: 0 }); await back(); await p.evaluate(() => window.scrollTo(0, 0)); await s.settle(1);
    const v4 = await app(), ui = await p.evaluate(() => { const e = document.querySelector('#dayContext .wl-bar'), r = e && e.getBoundingClientRect(), k = e && e.querySelector('button').getBoundingClientRect(); return r && { wide: document.documentElement.scrollWidth <= innerWidth, h: Math.round(k.height), vis: r.width > 0 && r.height > 0, sum: document.querySelector('#dayContext .day-editor > summary').textContent }; });
    if (SHOT) await p.locator('#dayContext').screenshot({ path: SHOT + '-bandeau-' + dev + '.png' });
    expect('308 choisie sur le widget : voiture active de l’app, bandeau « choisie depuis le widget à 06:xx » avec « Annuler » (44 pt), widget confirmé', v4.car === 'carB' && /Test B · choisie depuis le widget à 06:\d\d/.test(v4.bar) && ui && ui.vis && ui.wide && ui.h >= 44 && ui.sum.includes('Test B') && !!(await seen(pair.id)).ack, JSON.stringify({ v4, ui, row: await seen(pair.id) }));
    // 5. Conservé au rechargement, sans nouvelle écriture
    const changes = net.calls.filter(c => c.op === 'choice').length; await p.reload(); await s.settle(10); const v5 = await app();
    expect('rechargement : voiture et bandeau conservés, aucun choix renvoyé', v5.car === 'carB' && /choisie depuis le widget/.test(v5.bar) && net.calls.filter(c => c.op === 'choice').length === changes, JSON.stringify(v5));
    // 6. Annuler
    await press('undo'); const v6 = await app(), r6 = await seen(pair.id);
    expect('« Annuler » : voiture précédente remise, bandeau parti, widget prévenu', v6.car === 'carA' && v6.bar === '' && r6.car === 'none' && r6.by === 'app', JSON.stringify({ v6, r6 }));
    // 7. Choix dans l'app → widget (vraie puce « Voiture active »)
    await p.clock.fastForward(5000); await p.evaluate(() => { document.querySelector('#dayContext details.day-editor').open = true; }); await p.locator('#dayContext [data-act=day-car][data-id=carB]').click(); await s.settle(4); const r7 = await seen(pair.id);
    expect('voiture choisie dans l’app : le widget l’affiche', r7.car === '308' && r7.by === 'app' && (await app()).car === 'carB', JSON.stringify(r7));
    // 8. Relais en panne : l'app reste utilisable, le dernier choix part à la reprise
    net.down = true; await p.locator('#dayContext [data-act=day-car][data-id=carA]').click(); await s.settle(4); await settings(); const v8 = await app(); net.down = false; await back(); const r8 = await seen(pair.id);
    expect('relais injoignable : choix gardé dans l’app et annoncé, envoyé tout seul à la reprise', v8.car === 'carA' && /Échec à .*relais injoignable/.test(v8.msg) && r8.car === 'i20n' && r8.by === 'app', JSON.stringify({ v8, r8 }));
    // 9. Trajet en cours : rien ne change sans accord
    await p.clock.fastForward(5000); await p.evaluate(() => { TRIPSTART = { key: 'local|fictif', at: Date.now(), trip: { fromId: S.locs[0].id } }; renderAll(); }); await w('PUT', 'choice', pair.id, { day: DAY, car: '308', ago: 0 }); await p.evaluate(() => widgetLinkSync(true)); await s.settle(4); const v9 = await app(); await press('keep'); const r9 = await seen(pair.id);
    expect('trajet en cours : l’app demande, ne change rien ; « Garder » : le widget suit l’app', v9.car === 'carA' && /Trajet en cours avec Test A : rien n’a changé/.test(v9.bar) && (await app()).car === 'carA' && r9.car === 'i20n', JSON.stringify({ v9, r9 }));
    // 10. Confidentialité et fin de liaison
    await settings(); const id = JSON.parse(await p.evaluate(() => lsGet('twrc.drive.widget'))).id, priv = await p.evaluate(id => ({ page: document.documentElement.outerHTML.includes(id), device: SyncMerge.device('twrc.drive.widget'), csp: window.__csp }), id);
    priv.raw = JSON.stringify(await s.c.storageState()).includes(id); priv.sealed = /twrc\.vault\.v2/.test(JSON.stringify(await s.c.storageState()));   // stockage RÉEL du navigateur, hors app
    const bodies = net.calls.map(c => c.body).filter(Boolean).map(x => Object.keys(JSON.parse(x))).flat(); await press('unlink'); const v10 = await app(), gone = (await w('GET', 'state', pair.id)).status;
    expect('identifiant chiffré au repos, absent de la page et des adresses, jamais synchronisé ; seuls voiture, date et âge envoyés ; « Délier » efface tout', !priv.raw && priv.sealed && !priv.page && priv.device === true && !priv.csp.length && net.calls.every(c => !c.op.includes('?')) && bodies.every(k => ['code', 'day', 'car', 'ago', 'seq'].includes(k)) && /^Délié/.test(v10.msg) && gone === 401 && v10.car === 'carA', JSON.stringify({ priv, v10, gone }));
    await s.c.close();
  } finally { await b.close(); }
  if (errors.length) findings.push('erreurs de page : ' + errors.join(' | ').slice(0, 600));
  console.log(`\n${n}/10 contrôle(s) conforme(s) · ${findings.length} écart(s)`);
  if (findings.length || n !== 10) { console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); }
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); if (findings.length) console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); });
