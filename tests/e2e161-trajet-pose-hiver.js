// Pose hiver à confirmer dans Trajet (retour du 29/11/2026), données FICTIVES, iPhone puis PC. Montage hiver prévu le 26/11,
// monte enregistrée toujours été le 30/11 : le briefing raisonne en pneus été. L'onglet Trajet l'annonce (bandeau + check des
// stands) avec deux raccourcis : « Montage effectué » ouvre la confirmation dans Saison pneus, « Pas encore posés » y mène
// pour corriger la date. L'affichage n'écrit rien ; après confirmation, le bandeau disparaît. Contre-épreuves : date à venir,
// monte déjà hiver.
'use strict';
const { session, BR, errors } = require('./lib/context-session');
let fail = 0; const rows = [], check = (n, ok, d) => { rows.push((ok ? '✅ ' : '❌ ') + n + (ok || !d ? '' : ' · ' + String(d).slice(0, 700))); if (!ok) fail++; };
const setCar = (p, plan) => p.evaluate(pl => { const c = S.cars[0];
  Object.assign(c.tire, { type: 'summer', brand: 'Michelin', model: 'Pilot Sport 4S' });
  c.plan = Object.assign(c.plan || {}, { on: 1, brand: 'Goodyear', model: 'UltraGrip Performance 3', appointmentConfirmed: 0, appointmentDate: '' }, pl);
  saveSettings(); rebuild(); UI.view = 'trajet'; renderAll(); return c.id; }, plan);
const read = p => p.evaluate(() => {
  const b = [...document.querySelectorAll('#secTrip .mount-due')];
  return { n: b.length, text: b.map(e => e.innerText).join(' | '), visible: b.length ? b[0].getBoundingClientRect().height > 0 : false,
    over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, cars: JSON.stringify(S.cars.map(c => [c.tire, c.plan, c.sets || null])) };
});
async function run(b, dev) {
  const s = await session(b, { at: '2026-11-30T18:00:00+01:00', dev }), p = s.p; await s.settle(4);
  const id = await setCar(p, { date: '2026-11-26' }); await s.settle(3);
  const a = await read(p);
  check(`${dev} · Trajet : bandeau « Pose hiver à confirmer » (26/11, J+4, monte été Pilot Sport 4S, Goodyear UltraGrip Performance 3)`,
    a.n === 1 && a.visible && /POSE HIVER À CONFIRMER/.test(a.text) && /J\+4/.test(a.text) && /toujours été \(Pilot Sport 4S\)/.test(a.text) && /Goodyear UltraGrip Performance 3 sont posés/.test(a.text), JSON.stringify(a));
  check(`${dev} · aucun débordement horizontal`, a.over === false, JSON.stringify(a));
  await p.evaluate(cid => { TRIP_FORM.carId = cid; renderAll(); }, id); await s.settle(2);
  const pre = await p.evaluate(() => (document.querySelector('#secTrip [data-preflight="pneus"]') || {}).innerText || '');
  check(`${dev} · check des stands : pneus « pose hiver à confirmer », date prévue citée`, /pose hiver à confirmer/.test(pre) && /non confirmé/.test(pre), pre);
  const after = await read(p);
  check(`${dev} · l'affichage n'écrit rien (monte et plan inchangés)`, after.cars === a.cars, after.cars);
  await p.locator('#secTrip [data-act="mount-due-plan"]').click(); await s.settle(2);
  const plan = await p.evaluate(() => ({ view: UI.view, season: !document.querySelector('#secSeason').hidden, form: !!document.querySelector('.mount-form'), type: S.cars[0].tire.type }));
  check(`${dev} · « Pas encore posés » : Saison pneus (Analyse), sans formulaire ni changement de monte`, plan.view === 'analyse' && plan.season && !plan.form && plan.type === 'summer', JSON.stringify(plan));
  await p.evaluate(() => { UI.view = 'trajet'; renderAll(); }); await s.settle(2);
  await p.locator(`#secTrip [data-act="mount-due"][data-car="${id}"]`).click(); await s.settle(2);
  const open = await p.evaluate(() => ({ view: UI.view, form: !!document.querySelector('#secSeason .mount-form'), target: (document.querySelector('.mount-form b') || {}).innerText, type: S.cars[0].tire.type }));
  check(`${dev} · « Montage effectué » : confirmation ouverte sur le jeu Goodyear, rien d'enregistré avant le clic final`, open.view === 'analyse' && open.form && /UltraGrip Performance 3/i.test(open.target || '') && open.type === 'summer', JSON.stringify(open));
  await p.fill('#mountDate', '2026-11-26'); await p.locator('[data-act=mount-save]').click(); await s.settle(2);
  await p.evaluate(() => { UI.view = 'trajet'; renderAll(); }); await s.settle(2);
  const done = await read(p), type = await p.evaluate(() => [S.cars[0].tire.type, S.cars[0].tire.mounted, S.cars[0].plan.on]);
  check(`${dev} · après confirmation : monte hiver du 26/11, bandeau retiré`, done.n === 0 && type[0] === 'winter' && type[1] === '2026-11-26' && type[2] === 0, JSON.stringify([done, type]));
  await s.c.close();
  // Contre-épreuve : montage prévu demain → aucun bandeau.
  const s2 = await session(b, { at: '2026-11-30T18:00:00+01:00', dev }), p2 = s2.p; await s2.settle(4);
  await setCar(p2, { date: '2026-12-01' }); await s2.settle(2);
  const soon = await read(p2);
  check(`${dev} · contre-épreuve : montage prévu demain → aucun bandeau`, soon.n === 0, JSON.stringify(soon));
  await setCar(p2, { date: '2026-11-20', appointmentConfirmed: 1, appointmentDate: '2026-12-02' }); await s2.settle(2);
  const appt = await read(p2);
  check(`${dev} · contre-épreuve : rendez-vous confirmé à venir prime sur l'estimation passée → aucun bandeau`, appt.n === 0, JSON.stringify(appt));
  await s2.c.close();
}
(async () => {
  const b = await BR.launch();
  try { for (const dev of ['iphone', 'pc']) await run(b, dev); } finally { await b.close(); }
  check('aucune erreur JavaScript', !errors.length, errors.join(' / '));
  console.log(rows.join('\n'));
  console.log(fail ? `❌ ${fail} contrôle(s) en échec` : `✅ ${rows.length} contrôles au vert`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
