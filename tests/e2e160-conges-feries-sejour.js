// Congés, jours fériés et séjour sur plusieurs jours (28/11/2026, choix du propriétaire), données FICTIVES, iPhone puis PC.
// L'agenda chiffré porte off (#conges) et work (#travail) ; l'app en déduit les jours sans trajet domicile-travail.
// 1. Jeudi 24/12 en congé : aucun trajet domicile-travail, « Congé (agenda #conges) » ; contre-épreuve sans congé : trajets présents.
// 2. Vendredi 25/12 sans congé : « Férié · Noël », aucun trajet ; #travail ou choix manuel « Travail » le rétablit.
// 3. Séjour 24 → 31/12 (agenda, toute la journée) : le retour s'affiche le 31 à 18:00 dans Trajet, pas le 24.
'use strict';
const { session, BR, errors } = require('./lib/context-session');
let fail = 0; const rows = [], check = (n, ok, d) => { rows.push((ok ? '✅ ' : '❌ ') + n + (ok || !d ? '' : ' · ' + String(d).slice(0, 700))); if (!ok) fail++; };
const setDays = (p, off, work) => p.evaluate(([off, work]) => { S.work.days = [1, 2, 3, 4, 5]; S.work.dep = '07:30'; S.work.ret = '17:30'; saveSettings();
  CAL.off = off; CAL.work = work; const d = appDay(); d.dayType = null; UI.view = 'trajet'; rebuild(); renderAll(); }, [off, work]);
const read = p => p.evaluate(() => { const today = liveNow().slice(0, 10), list = tripDayList();
  const sum = document.querySelector('details.day-editor > summary');
  return { today, work: appWorkOn(today), commute: list.filter(x => x.t && x.t.src === 'work').length, label: sum ? sum.innerText : null }; });
const STAY = { id: 'event-' + 'c'.repeat(32), t: 'Séjour fictif', s: '2026-12-24T00:00', e: '2027-01-01T00:00', allDay: true, loc: 'Lieu fictif', label: 'Lieu fictif' };
async function run(b, dev) {
  { const s = await session(b, { at: '2026-12-24T06:00:00+01:00', dev }), p = s.p; await s.settle(5);
    await setDays(p, [], []); await s.settle(3);
    const base = await read(p);
    check(`${dev} · contre-épreuve jeu. 24/12 sans congé : jour de travail, trajets domicile-travail présents`, base.work && base.commute >= 1, JSON.stringify(base));
    await setDays(p, ['2026-12-24', '2026-12-25', '2026-12-31'], []); await s.settle(3);
    const off = await read(p);
    check(`${dev} · jeu. 24/12 en congé (#conges) : aucun trajet domicile-travail, « Congé (agenda #conges) »`, !off.work && off.commute === 0 && /Congé \(agenda #conges\)/.test(off.label || ''), JSON.stringify(off));
    await s.c.close(); }
  { const s = await session(b, { at: '2026-12-25T06:00:00+01:00', dev }), p = s.p; await s.settle(5);
    await setDays(p, [], []); await s.settle(3);
    const h = await read(p);
    check(`${dev} · ven. 25/12 sans congé : « Férié · Noël », aucun trajet domicile-travail`, !h.work && h.commute === 0 && /Férié · Noël/.test(h.label || ''), JSON.stringify(h));
    await setDays(p, [], ['2026-12-25']); await s.settle(3);
    const w = await read(p);
    check(`${dev} · #travail le 25/12 : jour de travail rétabli, trajets présents`, w.work && w.commute >= 1, JSON.stringify(w));
    await setDays(p, ['2026-12-25'], []); await p.evaluate(() => { appDay().dayType = { date: liveNow().slice(0, 10), value: 'work' }; renderAll(); }); await s.settle(3);
    const m = await read(p);
    check(`${dev} · choix manuel « Travail » du jour : l’emporte sur congé et férié`, m.work && m.commute >= 1, JSON.stringify(m));
    await s.c.close(); }
  { const s = await session(b, { at: '2026-12-31T15:00:00+01:00', dev }), p = s.p; await s.settle(5);
    const r = await p.evaluate(st => { const h = S.locs[0], to = { lat: +(h.lat + 1.5).toFixed(4), lon: +(h.lon - 1.2).toFixed(4) };
      const ev = { ...st, ...to, legs: [
        { k: 'go', from: { lat: h.lat, lon: h.lon, label: 'Domicile', city: 'Domicile' }, to: { ...to, label: 'Lieu fictif', city: 'Lieu fictif' }, fromKind: 'home', km: 180, min: 120, dep: '2026-12-24T06:50', arr: '2026-12-24T08:50', pts: [], g: [], routed: false, byTime: false },
        { k: 'ret', from: { ...to, label: 'Lieu fictif', city: 'Lieu fictif' }, to: { lat: h.lat, lon: h.lon, label: 'Domicile', city: 'Domicile' }, fromKind: 'event', km: 180, min: 120, dep: '2026-12-31T18:00', arr: '2026-12-31T20:00', pts: [], g: [], routed: false, byTime: false, assumed: true }] };
      CAL.events = [...CAL.events.filter(e => e.id !== st.id), ev]; CAL.off = ['2026-12-31']; UI.view = 'trajet'; rebuild(); renderAll();
      const list = tripDayList().filter(x => x.t && x.t.src === 'cal').map(x => ({ dep: x.t.dep, name: x.t.name }));
      return { list, commute: tripDayList().filter(x => x.t && x.t.src === 'work').length };
    }, STAY); await s.settle(3);
    check(`${dev} · jeu. 31/12 : retour du séjour à 18:00 dans la journée, aucun trajet domicile-travail`, r.list.some(x => x.dep === '2026-12-31T18:00' && /Retour/.test(x.name)) && r.commute === 0, JSON.stringify(r));
    await s.c.close(); }
}
(async () => {
  const b = await BR.launch();
  try { for (const dev of ['iphone', 'pc']) await run(b, dev); } finally { await b.close(); }
  check('aucune erreur JavaScript', !errors.length, errors.join(' / '));
  console.log(rows.join('\n'));
  console.log(fail ? `❌ ${fail} contrôle(s) en échec` : `✅ ${rows.length} contrôles au vert`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
