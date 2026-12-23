// Réglages → « Code de déverrouillage » : solidité estimée sur l'appareil, dans la vraie app (PC et iPhone). Rien n'est enregistré,
// envoyé ni affiché du code. Verrouillée, l'app n'évalue rien. Données et codes fictifs.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs');
const { BR, session, errors } = require('./lib/context-session');
const PW = fs.readFileSync('.passphrase', 'utf8').trim(), AT = '2026-12-23T07:00:00+01:00';
let count = 0; const check = async (label, fn) => { try { await fn(); } catch (e) { throw new Error(label + ' · ' + (e.message || e)); } count++; console.log('✅ ' + label); };
const open = async s => { await s.p.evaluate(() => { UI.view = 'meteo'; renderAll(); document.getElementById('settings').open = true; renderSettings(true); document.getElementById('codeSec').scrollIntoView({ block: 'center' }); }); await s.settle(2); };
const stored = c => c.storageState().then(st => st.origins.flatMap(o => o.localStorage.map(x => x.name)).sort());
async function run(b, dev) {
  const tag = BR.NAME + ' ' + dev, s = await session(b, { at: AT, dev }), p = s.p;
  try {
    const before = await stored(s.c), sent = []; p.on('request', r => sent.push(r.url() + (r.postData() || '')));
    await open(s);
    await check(tag + ' · état du code affiché, identique au calcul, visible en entier', async () => {
      const r = await p.evaluate(() => { const e = document.getElementById('codeSec'), q = e.getBoundingClientRect(); return { level: e.dataset.level, want: CodeStrength.level(lsGet('twrc.key')), text: e.innerText, fits: e.scrollWidth <= e.clientWidth && q.left >= 0 && q.right <= innerWidth }; });
      assert.equal(r.level, r.want); assert.match(r.text, /À RENFORCER|CORRECT|SOLIDE/); assert(r.fits, 'débordement');
    });
    await check(tag + ' · le code n’apparaît ni dans la page, ni dans une requête ; aucune clé ajoutée au stockage', async () => {
      assert(!(await p.evaluate(() => document.documentElement.outerHTML)).includes(PW), 'code présent dans la page');
      assert(!sent.some(x => x.includes(PW) || x.includes(encodeURIComponent(PW)))); assert.deepEqual(await stored(s.c), before);
    });
    await check(tag + ' · code court : avertissement et consigne de ne pas le changer seul', async () => {
      const t = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = codeStrengthSettingsHtml('123456'); return d.innerText; });
      assert.match(t, /À RENFORCER/); assert.match(t, /Ne le change pas seul/);
    });
  } finally { await s.c.close(); }
  const l = await session(b, { at: AT, dev, unlock: false });
  try { await open(l); await check(tag + ' · app verrouillée : rien n’est évalué', async () => { const e = l.p.locator('#codeSec'); assert.equal(await e.getAttribute('data-level'), 'none'); assert.match(await e.innerText(), /Déverrouille l’app/); }); }
  finally { await l.c.close(); }
}
(async () => {
  const b = await BR.launch();
  try { await Promise.all(['pc', 'iphone'].map(dev => run(b, dev))); assert.deepEqual(errors, []); } finally { await b.close(); }
  console.log(`\n✅ ${count} contrôles au vert`);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
