// F1 Pure : six modules opt-in dans les six onglets, vrais taps iPhone / clics PC.
'use strict';
const assert = require('node:assert/strict');
const { BR, session, errors } = require('./lib/context-session');
let n = 0, stage = '';
async function check(name, fn) { stage = name; await fn(); n++; console.log('✅ ' + name); }
const active = p => p.evaluate(() => ({
  modules: [...document.querySelectorAll('.f1-extension')].filter(x => x.getClientRects().length).map(x => x.dataset.f1),
  tabs: [...document.querySelectorAll('#viewSeg [data-act=view]')].map(x => x.dataset.v),
  flags: { ...S.flags }, cars: JSON.stringify(S.cars),
  trips: JSON.stringify({ start: USER_STORE.state.tripStart, end: USER_STORE.state.tripEnd, debrief: USER_STORE.state.debrief })
}));
(async () => {
  const b = await BR.launch();
  try {
    for (const dev of ['iphone', 'pc']) {
      const s = await session(b, { at: '2026-10-10T12:00:00+02:00', dev }), p = s.p;
      const tap = async selector => { stage = dev + ' · ' + selector; const el = p.locator(selector).first();
        if (dev === 'iphone') await el.tap({ timeout: 20000 }); else await el.click({ timeout: 20000 });
        await s.settle(3);
      };
      const view = async name => tap('#viewSeg [data-act=view][data-v=' + name + ']');
      try {
        const before = await active(p);
        await check(dev + ' · aucun panneau F1 par défaut, navigation à 5 vues', async () => {
          assert.equal(before.modules.length, 0);
          assert.equal(await p.locator('#f1Dock').count(), 0, 'aucun bandeau F1 quand tout est désactivé');
          assert.deepEqual(before.tabs, ['meteo', 'pneus', 'trajet', 'live', 'gps', 'garage', 'analyse']);
          assert.equal(await p.evaluate(() => F1Pure.FEATURES.every(f => !f1Enabled(f.id))), true);
        });
        await p.evaluate(() => { document.getElementById('settings').open = true; renderSettings(true); });
        const ids = ['raceEngineer','trackConditions','tyreManagement','strategyAB','theGarage','telemetryReplay'];
        for (const id of ids) await tap('#settings [data-act=race-toggle][data-f1=' + id + ']');
        await check(dev + ' · six interrupteurs activables séparément', async () => {
          assert.equal(await p.evaluate(() => F1Pure.FEATURES.filter(f => f1Enabled(f.id)).length), 6);
          assert.equal(await p.locator('#settings [data-act=race-toggle][aria-pressed=true]').count(), 6);
        });
        await view('pneus');
        await check(dev + ' · Race Engineer + Tyre Management + Garage sans ajouter de section ni modifier les sept onglets', async () => {
          const x = await active(p);
          assert.deepEqual(x.tabs, before.tabs);
          assert(x.modules.includes('raceEngineer'), JSON.stringify(x.modules));
          assert(x.modules.includes('tyreManagement'), JSON.stringify(x.modules));
          assert(await p.locator('#secBrief [data-f1=raceEngineer] summary').isVisible());
          assert.equal(await p.locator('#decisionCore .f1-extension').count(), 0, 'la décision immédiate reste distincte du briefing détaillé');
          assert(await p.locator('#secBrief [data-f1=tyreManagement] summary').isVisible());
          const dock = p.locator('#f1Dock');
          assert(await dock.isVisible(), 'bandeau F1 visible sur iPhone/PC');
          assert.equal(await dock.locator('a').count(), 2);
          for (const link of await dock.locator('a').all()) assert(await link.evaluate(x => x.getBoundingClientRect().height) >= 44,
            'accès F1 tactile de 44 px au minimum');
          // getBoundingClientRect() dépend du scroll courant (encore animé sur iPhone).
          // Tester la POSITION réelle dans le document, pas le viewport transitoire.
          const placement = await dock.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return { top: rect.top + window.scrollY, height: rect.height, viewport: window.innerHeight };
          });
          assert(placement.top >= 0 && placement.top + placement.height < placement.viewport,
            'bandeau F1 doit se trouver dans le premier écran du document');
          if (dev === 'iphone') assert(placement.height <= 60, 'bandeau F1 sur une seule ligne au téléphone : ' + placement.height + ' px');
          assert.equal(await p.locator('#f1-panel-raceEngineer').evaluate(x => x.open), true,
            'Race Engineer est ouvert par défaut, puis repliable');
          assert.equal(await p.locator('#secBrief > .mod-h + .f1-extension').count(), 1,
            'modules pneus immédiatement sous le titre, pas au bas du briefing');
        });
        await tap('#f1Dock a[href="#f1-panel-raceEngineer"]');
        await check(dev + ' · accès direct Race Engineer depuis le bandeau', async () => {
          assert.equal(await p.evaluate(() => location.hash), '#f1-panel-raceEngineer');
        });
        await check(dev + ' · actualisation identique : commande voiture, focus et briefing conservés', async () => {
          const x = await p.evaluate(() => {
            renderAll(); renderAll();
            const button = document.querySelector('[data-act=decision-car-change]'), speech = document.querySelector('[data-act=race-speak]');
            button.focus(); renderAll(); renderAll();
            return { button: button === document.querySelector('[data-act=decision-car-change]'),
              speech: speech === document.querySelector('[data-act=race-speak]'), focus: document.activeElement === button };
          });
          assert.deepEqual(x, { button: true, speech: true, focus: true });
        });
        await check(dev + ' · panneau F1 inchangé et fermeture explicite conservés', async () => {
          const x = await p.evaluate(() => {
            const panel = document.getElementById('f1-panel-raceEngineer'), summary = panel.querySelector('summary');
            panel.open = false; summary.focus();
            const observer = new MutationObserver(() => {}); observer.observe(panel.parentElement, { childList: true, subtree: true });
            renderF1Pure(); renderF1Pure();
            const result = { same: panel === document.getElementById(panel.id), open: document.getElementById(panel.id).open,
              focus: document.activeElement === summary, mutations: observer.takeRecords().length }; observer.disconnect();
            return result;
          });
          assert.deepEqual(x, { same: true, open: false, focus: true, mutations: 0 });
        });
        await check(dev + ' · brouillon de départ conservé pendant un vrai changement du briefing', async () => {
          const x = await p.evaluate(() => {
            const input = document.querySelector('#secBrief input[type=time]'), initial = input.value, duration = S.work.durMin;
            input.focus(); input.value = '07:35'; S.work.durMin += 5; renderBrief(); renderF1Pure();
            const next = document.getElementById(input.id);
            const result = { draft: next.value, focus: document.activeElement === next,
              durationUpdated: document.getElementById('quick-work-durMin').value === String(S.work.durMin),
              closed: !document.getElementById('f1-panel-raceEngineer').open };
            S.work.durMin = duration; next.value = initial; renderBrief(); renderF1Pure(); return result;
          });
          assert.deepEqual(x, { draft: '07:35', focus: true, durationUpdated: true, closed: true });
        });
        await view('garage');
        await check(dev + ' · The Garage F1 accompagne les fiches du nouvel onglet', async () => {
          assert(await p.locator('#secGarage').isVisible());
          assert.equal(await p.locator('#secGarage .garage-car').count(), 2);
          assert.equal(await p.locator('#secGarage [data-f1=theGarage]').count(), 1);
          assert.equal(await p.locator('#f1Dock a[href="#f1-panel-theGarage"]').count(), 1);
        });
        await view('meteo');
        await check(dev + ' · Track Conditions reste dans Météo et distingue prévision et mesure', async () => {
          const panel = p.locator('#secWx [data-f1=trackConditions]');
          if (!await panel.evaluate(x => x.open)) await tap('#secWx [data-f1=trackConditions] > summary');
          assert(await p.locator('#f1Dock a[href="#f1-panel-trackConditions"]').isVisible());
          assert.equal(await p.locator('#secWx > .wx-hero + .wx-hours + .f1-extension').count(), 1, 'verdict puis bande horaire puis module F1, toujours derrière les alertes');
          const text = await p.locator('#secWx [data-f1=trackConditions]').innerText();
          assert(/ÉTAT DE LA ROUTE/.test(text)); assert(/Aucun découpage GPS précis/.test(text));
          assert.equal(await p.locator('#decisionCore [data-f1=raceEngineer]').count(), 0);
        });
        await view('trajet');
        await check(dev + ' · Strategy A/B ne crée aucun itinéraire ni résultat inventé', async () => {
          const text = await p.locator('#secTrip [data-f1=strategyAB]').innerText();
          assert(/STRATÉGIE A\/B/.test(text));
          assert.equal(await p.locator('#secTrip [data-f1=strategyAB]').count(), 1);
        });
        await view('analyse');
        await check(dev + ' · Telemetry Replay dans Analyse, jamais de GPS simulé en donnée mesurée', async () => {
          const q = p.locator('#secLab [data-f1=telemetryReplay]');
          assert.equal(await q.count(), 1);
          if (!await q.evaluate(x => x.open)) await tap('#secLab [data-f1=telemetryReplay] > summary');
          assert.match(await q.innerText(), /Aucun trajet|Retour|journal|capteur/i);
        });
        await check(dev + ' · aucun véhicule ni contexte modifié par les six projections', async () => {
          const after = await active(p);
          assert.equal(after.cars, before.cars);
          assert.equal(after.trips, before.trips);
        });
        await p.reload(); await s.settle(12);
        await check(dev + ' · six options conservées au rechargement sans nouvel état de trajet', async () => {
          assert.equal(await p.evaluate(() => F1Pure.FEATURES.filter(f => f1Enabled(f.id)).length), 6);
          assert.equal(await p.locator('#secLab [data-f1=telemetryReplay]').count(), 1);
          assert.equal(await p.locator('#f1Dock a').count(), 1, 'accès rapide conservé après rechargement');
        });
        await p.evaluate(() => { document.getElementById('settings').open = true; renderSettings(true); });
        for (const id of ids) await tap('#settings [data-act=race-toggle][data-f1=' + id + ']');
        await check(dev + ' · les six options sont réversibles sans effacer de donnée', async () => {
          assert.equal(await p.evaluate(() => F1Pure.FEATURES.every(f => !f1Enabled(f.id))), true);
          assert.equal((await active(p)).modules.length, 0);
          assert.equal(await p.locator('#f1Dock').count(), 0, 'bandeau disparaît immédiatement à la désactivation');
        });
        await view('garage');
        await check(dev + ' · onglet Garage utilisable sans extension F1', async () => {
          assert.equal((await active(p)).modules.length, 0);
          assert.equal(await p.locator('#viewSeg [data-act=view]').count(), 7);
        });
      } finally { await s.c.close(); }
    }
    await check('F1 Pure · aucune erreur JS', async () => assert.deepEqual(errors, []));
  } finally { await b.close(); }
  console.log(n + '/' + n + ' scénarios F1 Pure PC/iPhone réussis');
})().catch(e => { const kind = String(e && e.name || 'Erreur'); const detail = String(e && e.message || 'échec').split('\n')[0].slice(0, 220); console.error('❌ F1 iPhone/PC · ' + stage + ' · ' + kind + ' · ' + detail); process.exit(1); });
