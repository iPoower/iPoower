// Onglet Trajet · soir (retour du 01/12/2026, iPhone chez soi à 21:52), données FICTIVES, iPhone puis PC. Lundi 16/11 :
// aller 06:30 → 07:10 confirmé tard (14:02), retour 16:00 → 16:40 jamais détecté (pas de GPS en arrière-plan sur iPhone).
// À 21:52 : journée bouclée repliée en une ligne, retour « arrivée présumée vers 16:40 » à l'AFFICHAGE seulement (rien
// n'est écrit), carte « DEMAIN » du trajet de 06:30 en tête avec le briefing complet à un geste ; la feuille complète
// s'ouvre et se replie. Contre-épreuves : 15:00 (retour à venir) et 17:10 (moins d'une heure après l'arrivée prévue) sans repli.
'use strict';
const { session, BR, errors } = require('./lib/context-session');
let fail = 0; const rows = [], check = (n, ok, d) => { rows.push((ok ? '✅ ' : '❌ ') + n + (ok || !d ? '' : ' · ' + String(d).slice(0, 600))); if (!ok) fail++; };
function setup() {
  S.cars.forEach((c, i) => Object.assign(c.tire, { type: i ? 'winter' : 'summer', size: '205/55 R16 91V', tread: 6 }));
  S.work.dep = '06:30'; S.work.ret = '16:00'; S.work.durMin = 40; saveSettings(); appSetCar(S.cars[0].id); rebuild();
  const go = tripDayList().find(x => /\|go$/.test(x.t.key));
  if (go) appAction(() => { USER_STORE.state.done[go.t.key] = { how: 'confirmé', at: Date.parse('2026-11-16T14:02:00+01:00'), exp: Date.now() + 86400e3 }; });
  UI.view = 'trajet'; rebuild(); renderAll();
}
const read = p => p.evaluate(() => {
  const el = document.querySelector('#secTripSummary'), q = s => el && el.querySelector(s);
  const next = q('.fr-next'), done = q('.fr-done'), first = el && el.firstElementChild;
  return { next: next && next.innerText, done: done && done.innerText, nextFirst: !!(first && first.classList.contains('fr-next')), cards: el ? el.querySelectorAll('.fr-card').length : 0,
    states: el ? [...el.querySelectorAll('.fr-card .fr-state')].map(e => e.innerText) : [], doneKeys: JSON.stringify(Object.keys(USER_STORE.state.done || {}).sort()),
    brief: !!q('.fr-next [data-act=fr-focus]'), over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
});
async function run(b, dev) {
  { const s = await session(b, { at: '2026-11-16T21:52:00+01:00', dev }), p = s.p; await s.settle(4); await p.evaluate(setup); await s.settle(6);
    const a = await read(p);
    check(`${dev} · 21:52 : « DEMAIN » en tête, trajet de 06:30, briefing complet à un geste`, a.nextFirst && /DEMAIN/.test(a.next || '') && /06:30/.test(a.next || '') && a.brief, JSON.stringify(a));
    check(`${dev} · 21:52 : journée bouclée en une ligne (2 spéciales), retour « arrivée présumée vers 16:40 », aucune carte détaillée`,
      /JOURNÉE BOUCLÉE/.test(a.done || '') && /2 spéciales/.test(a.done || '') && /arrivée présumée vers 16:40/.test(a.done || '') && a.cards === 0, JSON.stringify(a));
    check(`${dev} · l'arrivée présumée n'écrit rien (retour non clos) et aucun débordement horizontal`, !/\|ret/.test(a.doneKeys) && a.over === false, JSON.stringify(a));
    await p.locator('#secTripSummary [data-act=fr-day]').first().click(); await s.settle(2);
    const o = await read(p);
    check(`${dev} · « Voir la journée » : feuille complète, aller « prévue 07:10 · confirmée à 14:02 », retour « arrivée présumée vers 16:40 »`,
      o.cards === 2 && o.states.some(t => /PRÉVUE 07:10 · CONFIRMÉE À 14:02/.test(t)) && o.states.some(t => /ARRIVÉE PRÉSUMÉE VERS 16:40/.test(t)), JSON.stringify(o));
    await p.locator('#secTripSummary [data-act=fr-day]').first().click(); await s.settle(2);
    const c = await read(p);
    check(`${dev} · « Replier la journée » : retour à la ligne unique`, c.cards === 0 && /JOURNÉE BOUCLÉE/.test(c.done || ''), JSON.stringify(c));
    await p.locator('#secTripSummary .fr-next [data-act=fr-focus]').click(); await s.settle(2);
    const f = await p.evaluate(() => FR.focus);
    check(`${dev} · « Briefing complet » : le mur des stands se place sur le trajet de demain`, /2026-11-17T06:30/.test(f || ''), String(f));
    await s.c.close(); }
  for (const [at, why] of [['2026-11-16T15:00:00+01:00', 'retour encore à venir'], ['2026-11-16T17:10:00+01:00', 'moins d’une heure après l’arrivée prévue']]) {
    const s = await session(b, { at, dev }), p = s.p; await s.settle(4); await p.evaluate(setup); await s.settle(6);
    const r = await read(p);
    check(`${dev} · ${at.slice(11, 16)} (${why}) : pas de repli ni de carte « DEMAIN »${at.includes('17:10') ? ', retour « ARRIVÉE NON CONFIRMÉE »' : ''}`,
      !r.done && !r.next && r.cards === 2 && (!at.includes('17:10') || r.states.some(t => /PARTIE · ARRIVÉE NON CONFIRMÉE/.test(t))), JSON.stringify(r));
    await s.c.close();
  }
}
(async () => {
  const b = await BR.launch();
  try { for (const dev of ['iphone', 'pc']) await run(b, dev); } finally { await b.close(); }
  check('aucune erreur JavaScript', !errors.length, errors.join(' / '));
  console.log(rows.join('\n'));
  console.log(fail ? `❌ ${fail} contrôle(s) en échec` : `✅ ${rows.length} contrôles au vert`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
