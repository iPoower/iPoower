// Rendu et vrais gestes sur les fixtures existantes. Aucun profil réel, GPS ou réseau externe.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { BR, session, errors } = require('./lib/context-session');
let stage = '', count = 0;
const check = async (label, fn) => { stage = label; await fn(); count++; console.log('✅ ' + label); };
const views = ['meteo', 'pneus', 'trajet', 'live', 'gps', 'garage', 'analyse'];
const root = { meteo: '#secWx', pneus: '#secCars', trajet: '#secTrip', live: '#secLive', gps: '#secGps', garage: '#secGarage', analyse: '#secLab' };
async function overflow(p) {
  const size = await p.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth }));
  assert(size.document <= size.width + 1, JSON.stringify(size));
}
async function run(browser, width, dev) {
  const s = await session(browser, { at: '2026-10-07T06:00:00+02:00', dev }), p = s.p;
  const label = BR.NAME + ' ' + width;
  const press = selector => dev === 'iphone' ? p.locator(selector).first().tap() : p.locator(selector).first().click();
  try {
    await p.setViewportSize({ width, height: dev === 'iphone' ? 896 : 900 });
    await p.evaluate(() => { appSetCar(S.cars[0].id); document.querySelector('#placeBar [data-act=place-confirm][data-place=home]').click(); });
    await s.settle(4);
    const source = await p.evaluate(() => JSON.stringify({ cars: S.cars, work: S.work }));
    await check(label + ' · navigation familière', async () => {
      assert.deepEqual(await p.locator('#viewSeg [data-v]:not([hidden])').evaluateAll(xs => xs.map(x => x.dataset.v)), ['meteo', 'pneus', 'trajet', 'garage', 'analyse']);
      assert(await p.locator('#viewSeg [data-v=live]').isHidden());
      assert(await p.locator('#viewSeg [data-v=gps]').isHidden());
    });
    const metrics = [];
    await check(label + ' · détails de confiance au toucher, commande stable après ouverture', async () => {
      await press('#viewSeg [data-v=pneus]'); await s.settle(1);
      const fold = p.locator('#decisionCore [data-ux=decision-confidence]');
      if (await fold.count()) {
        await press('#decisionCore [data-ux=decision-confidence] > summary'); await s.settle(1);
        assert(await fold.evaluate(x => x.open));
        const stable = await p.evaluate(() => {
          const button = document.querySelector('#decisionCore [data-act=decision-car-change]'); button.focus();
          renderAll(); renderAll();
          return button === document.querySelector('#decisionCore [data-act=decision-car-change]') && document.activeElement === button;
        });
        assert(stable);
        await press('#decisionCore [data-ux=decision-confidence] > summary'); await s.settle(1);
      }
    });
    for (const view of views) {
      if (['live', 'gps'].includes(view)) await p.evaluate(v => chooseView(v), view);
      else await press('#viewSeg [data-v=' + view + ']'); await s.settle(2);
      // Le défilement doux CSS est asynchrone sur WebKit : mesurer le haut de page au repos.
      await p.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await p.waitForFunction(() => Math.abs(window.scrollY) <= 1);
      await check(label + ' · ' + view + ' essentiel visible, détails repliés et aucun débordement', async () => {
        assert(await p.locator(root[view]).isVisible()); await overflow(p);
        const folds = p.locator(root[view] + ' details[data-ux]');
        assert.equal(await folds.evaluateAll(xs => xs.filter(x => x.open).length), 0);
        if (view === 'meteo') assert(await p.locator('#secWx .wx-hero').isVisible());
        if (view === 'pneus') {
          assert(await p.locator('#decisionCore .decision-mount').isVisible());
          assert(await p.locator('#secCars .car-active .tirebox').first().isVisible());
        }
        if (view === 'garage') {
          assert(await p.locator('#secGarage .garage-mounted').first().isVisible());
          assert(await p.locator('#secGarage .garage-meter').first().isVisible());
        }
        if (view === 'analyse') {
          assert.match(await p.locator('#secLab .lab-hero').innerText(), /Confiance/i);
          assert.equal(await p.locator('#decisionCore [data-ux=analysis-context]').evaluate(x => x.open), false);
        }
        if (view === 'trajet') {
          assert(await p.locator('#secTripSummary').isVisible());
          const pos = await p.evaluate(() => ({ summary: document.getElementById('secTripSummary').getBoundingClientRect().top, form: document.getElementById('secTrip').getBoundingClientRect().top }));
          assert(pos.summary < pos.form, JSON.stringify(pos));
          assert.equal(await p.locator('#secTripSummary a').innerText(), 'Modifier le trajet');
        }
        if (view === 'gps') assert(await p.locator('#secGps .gps-go').first().isVisible());   // action principale (Démarrer ou Rouler sans destination)
        if (view === 'live') assert.equal(await p.locator('#secLive #veille h2').textContent(), 'Écran de veille météo');   // onglet Veille (08/12, ex-cockpit Live)
        if (width === 414) {
          const key = { pneus: '#decisionCore .decision-mount', meteo: '#decisionCore .decision-trip', garage: '#secGarage .garage-edit', analyse: '#secLab .lab-hero', trajet: '#secTripSummary a', live: '#secLive [data-vl=temp]', gps: '#secGps .gps-go' }[view];
          const screen = await p.evaluate(selector => {
            const box = document.querySelector(selector).getBoundingClientRect(), nav = document.getElementById('viewSeg').getBoundingClientRect();
            return { top: box.top, bottom: box.bottom, nav: nav.top };
          }, key);
          assert(screen.top >= 0 && (view === 'analyse' ? screen.top < screen.nav - 120 : screen.bottom <= screen.nav), JSON.stringify({ view, ...screen }));
          // Lot 1 UX : le verdict météo le plus courant tient sur une ligne à 414 pt.
          if (view === 'meteo') {
            const verdict = await p.evaluate(() => { const h = document.querySelector('#secWx .wx-ht'); if (!h || !/CONDITIONS NORMALES/i.test(h.textContent)) return null; const lh = parseFloat(getComputedStyle(h).lineHeight) || parseFloat(getComputedStyle(h).fontSize) * 1.05; return { lines: Math.round(h.getBoundingClientRect().height / lh), text: h.textContent.trim() }; });
            if (verdict) assert.equal(verdict.lines, 1, JSON.stringify(verdict));
          }
        }
        const size = await p.evaluate(id => {
          const r = document.querySelector(id).getBoundingClientRect();
          return { top: Math.round(r.top), height: Math.round(r.height), documentHeight: document.documentElement.scrollHeight };
        }, root[view]);
        metrics.push({ view, ...size });
        if (width === 414 || dev === 'pc') await p.screenshot({ path: path.join(process.env.SP, 'place-ux-' + dev + '-' + view + '.png') });
      });
      const keys = await p.locator(root[view] + ' details[data-ux]').evaluateAll(xs => xs.map(x => x.dataset.ux));
      for (const key of keys) {
        const selector = root[view] + ' details[data-ux="' + key + '"]';
        // État lu en une seule évaluation dans la page : un locator retrouve l'élément puis l'interroge en deux temps, et le rendu
        // de la minute peut le remplacer entre les deux (ancien repli détaché, focus déjà remis sur le nouveau).
        const state = () => p.evaluate(sel => { const x = document.querySelector(sel); return { open: !!x && x.open, focus: !!x && document.activeElement === x.firstElementChild }; }, selector);
        await check(label + ' · ouvrir ' + key + ', actualiser sans perdre le focus', async () => {
          // Repli imbriqué (ex. dans « Laboratoire pneus ») : l'utilisateur ouvre d'abord le repli parent.
          // Relu dans la page au moment de l'action : un rendu peut remplacer le repli entre la recherche et l'évaluation
          // (WebKit, 20/11/2026 : élément détaché, parentElement nul). Trois essais bornés, jamais d'attente infinie.
          let opened = false;
          for (let k = 0; k < 3 && !opened; k++) {
            opened = await p.evaluate(sel => { const x = document.querySelector(sel); if (!x || !x.isConnected) return false;
              for (let d = x.parentElement && x.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; return true; }, selector);
            await s.settle(1);
          }
          assert(opened, 'repli introuvable après trois essais : ' + selector);
          await press(selector + ' > summary'); await s.settle(1);
          assert.equal((await state()).open, true, 'repli fermé après l’appui'); await overflow(p);
          await p.evaluate(sel => document.querySelector(sel).focus(), selector + ' > summary');
          await p.evaluate(() => { renderAll(); renderAll(); });
          assert.deepEqual(await state(), { open: true, focus: true }, 'ouverture ou focus perdu après actualisation : ' + JSON.stringify(await state()));
          await press(selector + ' > summary'); await s.settle(1);
          assert.equal((await state()).open, false, 'repli ouvert après le second appui');
        });
      }
      if (dev === 'iphone') await check(label + ' · ' + view + ' cibles tactiles et champs iOS', async () => {
        const bad = await p.evaluate(id => [...document.querySelectorAll(id + ' button, ' + id + ' details[data-ux] > summary, ' + id + ' input:not([type=radio]):not([type=checkbox]):not([type=file]), ' + id + ' select')]
          .filter(x => x.getBoundingClientRect().height > 0).filter(x => x.getBoundingClientRect().height < 43.5)
          .map(x => x.id || x.dataset.act || x.tagName), root[view]);
        assert.deepEqual(bad, []);
      });
    }
    await check(label + ' · données inchangées par le rendu', async () => {
      assert.equal(await p.evaluate(() => JSON.stringify({ cars: S.cars, work: S.work })), source);
    });
    await check(label + ' · rechargement et hors ligne', async () => {
      await p.evaluate(() => window.TWRC_VAULT.flush()); await p.reload(); await s.settle(10);
      assert.equal(await p.evaluate(() => UI.view), 'analyse');
      assert.equal(await p.evaluate(() => JSON.stringify({ cars: S.cars, work: S.work })), source);
      await s.c.setOffline(true);
      for (const view of views) {
        if (['live', 'gps'].includes(view)) await p.evaluate(v => chooseView(v), view);
        else await press('#viewSeg [data-v=' + view + ']');
        await s.settle(1); assert(await p.locator(root[view]).isVisible()); await overflow(p);
      }
    });
    fs.writeFileSync(path.join(process.env.SP, 'place-ux-' + width + '.json'), JSON.stringify({ browser: BR.NAME, width, metrics, physicalDevice: false }, null, 2));
  } finally { await s.c.close(); }
}
(async () => {
  const browser = await BR.launch();
  try { for (const [width, dev] of [[414, 'iphone'], [375, 'iphone'], [320, 'iphone'], [1280, 'pc']]) await run(browser, width, dev); }
  finally { await browser.close(); }
  assert.deepEqual(errors, []); console.log(count + '/' + count + ' scénarios UX mobile OK');
})().catch(e => { console.error('❌ UX · ' + stage + ' · ' + String(e.message || e).split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3).join(' ')); process.exit(1); });
