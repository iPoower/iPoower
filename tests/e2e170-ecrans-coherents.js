// Écrans qui se contredisaient (relecture de l'app en ligne du 23/12/2026) : pressions avant ET arrière, valeurs mesurées, voitures
// comparées sur le même trajet, verdict du moment et du trajet, heure d'arrivée, jours, vigilance interrompue, débrief repris.
// Vraie app, PC et iPhone. Données fictives.
'use strict';
const assert = require('node:assert/strict');
const { BR, session, errors } = require('./lib/context-session');
const AT = '2026-12-23T09:05:00+01:00', PRESS = '2,4 AV / 2,2 AR (en charge : 2,5 AV / 3,1 AR)';
let count = 0; const check = async (label, fn) => { try { await fn(); } catch (e) { throw new Error(label + ' · ' + (e.message || e)); } count++; console.log('✅ ' + label); };
const J = o => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
const EXPIRED = { records: [{ fields: { domain_id: '01', phenomenon: 'vent', color: 'vert', echeance: 'J', product_datetime: '2026-12-17T15:30:00+00:00', begin_time: '2026-12-17T15:00:00+00:00', end_time: '2026-12-18T23:00:00+00:00' } }] };
async function run(b, dev) {
  const tag = BR.NAME + ' ' + dev, s = await session(b, { at: AT, dev }), p = s.p, sent = [];
  const view = async v => { await p.evaluate(v => { UI.view = v; renderAll(); }, v); await s.settle(3); };
  const text = sel => p.evaluate(sel => [...document.querySelectorAll(sel)].map(e => e.textContent.replace(/\s+/g, ' ').trim()), sel);
  try {
    let free; const held = new Promise(r => { free = r; });
    await s.c.route('**/public.opendatasoft.com/**', r => { sent.push('vigilance'); return r.fulfill(J(EXPIRED)); });
    await s.c.route('**/race-control/obs.json*', async r => { sent.push('météo'); await held; return r.fulfill(J({ stations: {} })); });
    await p.evaluate(press => {
      S.dept = { code: '01', name: 'Département test' };
      for (const f of ['f1RaceEngineer', 'f1TyreManagement']) S.flags = { ...S.flags, [f]: true };
      const sheet = { type: 'winter', brand: 'Marque test', model: 'Modèle test', size: '205/55 R16', tread: 6, treadEst: 0, treads: [{ d: '2026-12-20', mm: 6, km: null, ax: 'both' }], press, dot: '2025' };
      S.cars.slice(0, 2).forEach((c, i) => Object.assign(c.tire, sheet, { treads: [...sheet.treads], pchk: { date: '2026-12-20', T: 5, av: i ? 2.52 : 2.34, ar: i ? null : 2.21 } }));
      appSetCar(S.cars[0].id); rebuild(); renderAll(); refreshAll();
    }, PRESS);
    await check(tag + ' · la vigilance est demandée sans attendre la météo', async () => {
      for (let i = 0; i < 60 && !sent.includes('vigilance'); i++) await p.waitForTimeout(50);
      assert(sent.includes('vigilance'), 'aucune demande pendant que la météo est retenue : ' + sent); assert.equal(sent.filter(x => x === 'vigilance').length, 1);
    });
    free(); await s.settle(8);
    await check(tag + ' · source interrompue : nommée à l’accueil et datée dans les alertes, sans niveau affiché', async () => {
      await view('pneus');
      const g = await p.evaluate(() => { const e = document.querySelector('#decisionCore [data-vigi-gap]'), q = e.getBoundingClientRect(); return { t: e.textContent, h: q.height, fits: q.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth, href: e.href }; });
      assert.match(g.t, /Vigilance Météo-France non reçue depuis le 17\/12/); assert(g.h >= 44 && g.fits, JSON.stringify(g)); assert.match(g.href, /^https:\/\/vigilance\.meteofrance\.fr\//);
      const block = await p.evaluate(() => vigiBlock()); assert.match(block, /Source interrompue : dernier bulletin reçu le 17\/12\/2026/); assert.doesNotMatch(block, /VERTE/);
    });
    await check(tag + ' · Ingénieur de course : « maintenant » et « trajet » séparés ; Gestion des pneus : avant et arrière', async () => {
      const [eng] = await text('[data-f1=raceEngineer]'), [mgt] = await text('[data-f1=tyreManagement]');
      const want = await p.evaluate(() => { const n = ['RAS', 'VIGILANCE', 'PRUDENCE', 'DANGER'], t = APP_CONTEXT.snapshot.nextTrip, r = tripRisk(t); return { now: DECISION_LAST.decision.label, trip: r.indet ? 'à confirmer' : n[r.lv] }; });
      assert(eng.includes('Maintenant ' + want.now + ' · trajet ' + want.trip), eng); assert(eng.includes('Verdict du trajet : ' + want.trip), eng); assert.match(mgt, /AV 2,4 \/ AR 2,2 bar/);
    });
    await check(tag + ' · Stratégie pneus : pressions de charge affichées en entier, sans débordement', async () => {
      await view('trajet'); const r = await p.evaluate(() => { const e = document.querySelector('.pw-tyre small'); return { t: e.textContent, fits: e.scrollWidth <= e.clientWidth + 1 }; });
      assert(r.t.includes(PRESS), r.t); assert(r.fits, 'débordement');
    });
    await view('garage');
    await check(tag + ' · Garage : pression arrière et valeurs mesurées affichées', async () => {
      const cards = (await text('.garage-data > div')).filter(x => x.startsWith('Pression recommandée')); assert.equal(cards.length, 2); assert(cards.every(x => x.includes('AV 2,4 / AR 2,2 bar')), cards.join('|'));
      const cmp = await text('.twin-compare'); assert.match(cmp[0], /mesuré AV 2,34 bar \/ AR 2,21 bar/); assert.match(cmp[1], /mesuré AV 2,52 bar \/ AR non mesuré/);
    });
    await check(tag + ' · comparaison : la voiture non choisie est évaluée sur le même trajet ; le trajet partagé garde la seule voiture confirmée', async () => {
      const labels = await text('.twin-compare > .decision-confidence'); assert.equal(labels.length, 2); assert(labels.every(x => ['RAS', 'VIGILANCE', 'PRUDENCE', 'DANGER'].includes(x)), labels.join('|'));
      assert.equal(await p.evaluate(() => APP_CONTEXT.snapshot.nextTrip.res.length), 1);
    });
    await check(tag + ' · point d’arrivée : heure d’arrivée prévue, météo lue nommée à part', async () => {
      const pts = await text('.twin-samples li small'), to = pts.filter(x => /ARRIVÉE/.test(x)); assert(pts.some(x => /DÉPART · 16:00$/.test(x)), pts.join('|')); assert(to.some(x => /ARRIVÉE · 16:40 · MÉTÉO DE 16:00$/.test(x)), pts.join('|'));
    });
    await check(tag + ' · jours du calendrier : deux départs du même jour, même compte à rebours', async () => {
      assert.deepEqual(await p.evaluate(() => ['2026-12-26T08:00', '2026-12-26T14:00', '2026-12-24T09:05', '2026-12-24T09:04'].map(x => cdText(x).t)), ['départ dans 3 j', 'départ dans 3 j', 'départ dans 1 j', 'départ dans 23 h 59']);
    });
    await check(tag + ' · prochains départs du matin : seulement les jours de travail ; congés expliqués sans accuser les réglages', async () => {
      const r = await p.evaluate(() => { const days = bilanMornings('2026-12-23').map(x => x.date), real = appDayOffReason;
        appDayOffReason = () => 'congés'; const off = tripData('go', 'auto').err, none = bilanMornings('2026-12-23').length; appDayOffReason = real; return { ticked: S.work.days, days, off, none }; });
      assert(r.days.length >= 2 && r.days.every(d => r.ticked.includes(new Date(d + 'T12:00:00Z').getUTCDay() || 7)), JSON.stringify(r)); assert(!r.days.includes('2026-12-25'));
      assert.equal(r.none, 0); assert.match(r.off, /Aucun trajet domicile-travail prévu dans les 8 prochains jours/);
    });
    await check(tag + ' · arrivée annulée puis reconfirmée : débrief proposé, enregistré seulement au clic', async () => {
      const entry = () => p.evaluate(() => { const e = USER_STORE.state.debrief.entries[0]; return { fb: e.feedback && e.feedback.conditions, grip: e.feedback && e.feedback.grip, total: USER_STORE.state.debrief.entries.length }; });
      const click = async sel => { await p.locator(sel).first().click({ timeout: 12000 }); await s.settle(3); };
      await require('./lib/journal-activation')(p); await view('meteo'); await p.evaluate(() => { const t = APP_CONTEXT.snapshot.nextTrip; window.__t = t; closeTrip(t); renderAll(); }); await s.settle(3);
      assert.equal(await p.locator('[data-debrief-recalled]').count(), 0); await click('#secDebrief [data-act=debrief-condition][data-v=wet]'); await click('#secDebrief [data-act=debrief-grip][data-v=reduced]'); await click('#secDebrief [data-act=debrief-save]');
      assert.deepEqual(await entry(), { fb: ['wet'], grip: 'reduced', total: 1 });
      await view('pneus'); await click('[data-act=trip-undo]:visible'); assert((await p.evaluate(() => USER_STORE.state.debrief.entries[0])).cancelledAt, 'arrivée annulée'); await view('meteo');
      await p.evaluate(() => { closeTrip(__t); renderAll(); }); await s.settle(3);
      assert.equal((await entry()).fb, null, 'rien n’est validé à la place du conducteur'); assert.match((await text('[data-debrief-recalled]'))[0], /vérifie-le, puis enregistre-le/);
      await click('#secDebrief [data-act=debrief-save]'); assert.deepEqual(await entry(), { fb: ['wet'], grip: 'reduced', total: 1 });
    });
  } finally { await s.c.close(); }
}
(async () => {
  const b = await BR.launch();
  try { await Promise.all(['pc', 'iphone'].map(dev => run(b, dev))); assert.deepEqual(errors, []); } finally { await b.close(); }
  console.log(`\n✅ ${count} contrôles au vert`);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
