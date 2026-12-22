// Un clic n'est jamais perdu quand la minute change : le rendu périodique attend la fin de l'appui (lifecycle.js).
// Origine : e2e72 en échec sur WebKit le 19/12/2026, le passage à 06:01:00 tombait pendant l'appui sur un repli.
// Données fictives, aucun réseau. Contre-épreuve : protection neutralisée, les mêmes gestes perdent le clic.
'use strict';
const assert = require('node:assert/strict');
const { BR, session, errors } = require('./lib/context-session');
let count = 0;
const check = async (label, fn) => { try { await fn(); } catch (e) { throw new Error(label + ' · ' + (e.message || e)); } count++; console.log('✅ ' + label); };
const fold = (key) => 'details[data-ux="' + key + '"]';
// Une session par bloc : chaque geste avance d'une minute, et l'app recharge la météo (rendu complet) à la cinquième.
async function run(browser, dev, block) {
  const s = await session(browser, { at: '2026-10-07T06:00:00+02:00', dev }), p = s.p, tag = BR.NAME + ' ' + dev;
  const guard = on => p.evaluate(v => { window.__press = window.__press || pressActive; window.pressActive = v ? window.__press : () => false; }, on);
  const show = async view => { await p.evaluate(v => chooseView(v), view); await s.settle(2); };
  // Horloge figée 200 ms avant la minute suivante ; cross() la franchit en 400 ms, par la pulsation de l'app elle-même.
  const beforeMinute = async () => { const now = await p.evaluate(() => Date.now()); await p.clock.pauseAt((Math.floor((now + 1500) / 60e3) + 1) * 60e3 - 200); };
  const cross = () => p.clock.runFor(400);
  const aim = async loc => {   // centre de l'élément, défilement terminé
    await loc.evaluate(x => x.scrollIntoView({ block: 'center', behavior: 'instant' })); await p.waitForTimeout(80);
    const b = await loc.boundingBox(); await p.mouse.move(b.x + Math.min(40, b.width / 2), b.y + b.height / 2);
  };
  const lastMinute = () => p.evaluate(() => LOCAL_CLOCK_MINUTE === Math.floor(Date.now() / 60000));
  // Appui sur le repli, changement de minute avant le relâchement ; rend l'état du repli après le geste.
  const pressFold = async key => {
    const sel = fold(key); await p.evaluate(x => { document.querySelector(x).open = false; }, sel); await s.settle(1);
    await aim(p.locator(sel + ' > summary')); await beforeMinute(); await p.mouse.down(); await cross(); await p.mouse.up(); await p.waitForTimeout(60);
    const open = await p.locator(sel).evaluate(x => x.open); await p.clock.resume(); return open;
  };
  // Saisie en cours au changement de minute, puis appui sur un bouton de la même section ; rend le nombre de clics reçus.
  const typeThenPress = async () => {
    await p.evaluate(() => document.activeElement && document.activeElement.blur()); await s.settle(1);
    await p.locator('#secTrip input:visible:not([type=checkbox]):not([type=radio])').first().focus(); await beforeMinute(); await cross();
    assert.equal(await p.evaluate(() => LOCAL_WEATHER_DEFERRED), true, 'le rendu doit être reporté pendant la saisie');
    await aim(p.locator('#secTrip button:visible:not([disabled])').last());
    await p.evaluate(() => { window.__clicks = 0; window.__spy = e => { if (e.target.closest('button')) window.__clicks++; e.preventDefault(); e.stopImmediatePropagation(); }; document.addEventListener('click', window.__spy, true); });
    await p.mouse.down(); await p.clock.runFor(80); await p.waitForTimeout(60); await p.mouse.up(); await p.waitForTimeout(60);
    const clicks = await p.evaluate(() => { document.removeEventListener('click', window.__spy, true); return window.__clicks; }); await p.clock.resume(); return clicks;
  };
  try {
    await p.evaluate(() => { appSetCar(S.cars[0].id); document.querySelector('#placeBar [data-act=place-confirm][data-place=home]').click(); }); await s.settle(3);
    const folds = { analyse: 'lab-press', meteo: 'wx-forecast' };
    if (folds[block]) {
      const key = folds[block]; await show(block);
      await check(tag + ' · ' + key + ' : la minute change pendant l’appui, le repli s’ouvre', async () => assert.equal(await pressFold(key), true));
      await check(tag + ' · ' + key + ' : le rendu de la minute est fait juste après, repli toujours ouvert', async () => {
        await s.settle(5); assert.equal(await lastMinute(), true, 'minute non rendue'); assert.equal(await p.locator(fold(key)).evaluate(x => x.open), true);
      });
      await check(tag + ' · ' + key + ' : contre-épreuve sans protection, le clic est perdu', async () => { await guard(false); assert.equal(await pressFold(key), false); await guard(true); });
    }
    if (block === 'saisie') {
      await show('trajet');
      await check(tag + ' · après une saisie, le premier appui sur un bouton est reçu', async () => assert.equal(await typeThenPress(), 1));
      await check(tag + ' · après une saisie : contre-épreuve sans protection, le clic est perdu', async () => { await s.settle(3); await guard(false); assert.equal(await typeThenPress(), 0); await guard(true); });
    }
    if (block === 'limites') {
      await check(tag + ' · relâchement jamais reçu : l’horloge et les prévisions repartent seules', async () => {
        await show('meteo'); await beforeMinute(); await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown'))); await cross();
        assert.equal(await lastMinute(), false, 'rendu fait pendant l’appui'); await p.clock.runFor(2500); await p.clock.resume(); assert.equal(await lastMinute(), true, 'écran figé');
      });
      await check(tag + ' · lieu choisi : petit libellé lisible sur le bouton bleu (contraste 4,5 au moins)', async () => {
        const ratios = await p.evaluate(() => {
          if (!UI.locsOpen) { UI.locsOpen = true; renderAll(); }
          const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
          return [...document.querySelectorAll('#locChips .chip.on .loc-copy small, #locChips .chip[aria-pressed="true"] .loc-copy small')].map(x => {
            const a = lum(getComputedStyle(x).color), b = lum(getComputedStyle(x.closest('.chip')).backgroundColor); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); });
        });
        assert(ratios.length >= 2, 'libellés introuvables : ' + ratios.length); assert(ratios.every(r => r >= 4.5), JSON.stringify(ratios));
      });
    }
  } finally { await s.c.close(); }
}
(async () => {
  const browser = await BR.launch();
  try { for (const dev of ['pc', 'iphone']) await Promise.all(['analyse', 'meteo', 'saisie', 'limites'].map(block => run(browser, dev, block))); } finally { await browser.close(); }
  assert.deepEqual(errors, []); console.log(count + '/' + count + ' scénarios clic et minute OK');
})().catch(e => { console.error('❌ Clic et minute · ' + String(e.message || e).split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3).join(' ')); process.exit(1); });
