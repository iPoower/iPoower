// Agenda · jours et séjours (28/11/2026), données FICTIVES, vrai code du relais sans réseau (itinéraire simulé).
// 1. Lecture : un séjour ou un week-end déjà commencé reste présent ; récurrences mensuelles et annuelles ; une série
//    hebdomadaire ancienne ne disparaît plus ; COUNT, UNTIL, EXDATE et INTERVAL respectés.
// 2. Séjour « toute la journée » sur plusieurs jours : aller le premier jour, retour le DERNIER jour (relais et app).
// 3. #conges / #travail et jours fériés : alerte domicile-travail du matin décidée comme dans l'app.
// Contre-tests : chaque régression volontaire doit être rejetée.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
const slice = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i >= 0 && j > i, 'section introuvable : ' + a); return src.slice(i, j); };
function load(relay = read('relay.js'), trip = read('trip-cancel.js')) {
  const ctx = { console, Date, Intl, Map, Set, JSON, Math, crypto: require('crypto') }; vm.createContext(ctx);
  vm.runInContext(read('engine.js') + ';this.E={distKm,isCommuteDay,frHoliday};', ctx);
  vm.runInContext(slice(relay, 'const PARIS = ', 'async function geocodeLoc(') + ';this.parse=parseIcs;this.expand=expand;', ctx);
  // itinéraire simulé : 15 min pour tout trajet, aucun appel réseau
  vm.runInContext('const rc = v => Math.round(v * 100) / 100, cityOf = l => String(l || ""); async function routeLeg() { return { km: 12, min: 15, pts: [], g: [], routed: true, byTime: true }; }\n'
    + slice(relay, 'const shift = ', 'function calendarEventId(') + ';this.plan=planLegs;this.daysOf=daysOf;', ctx);
  vm.runInContext(slice(relay, 'function commuteToday(', '// Jours de congé / travaillés') + ';this.commute=commuteToday;', ctx);
  vm.runInContext(trip + ';this.TC=TripCancel;', ctx);
  return ctx;
}
const ev = o => ['BEGIN:VEVENT', ...Object.entries(o).map(([k, v]) => k + ':' + v), 'END:VEVENT'].join('\r\n');
const ICS = list => ['BEGIN:VCALENDAR', ...list.map(ev), 'END:VCALENDAR'].join('\r\n');
const T = (d, h) => `${d.replace(/-/g, '')}T${h.replace(':', '')}00`;
const FROM = '2026-11-28T00:00', TO = '2026-12-06T09:00';
const HOME = { lat: 48.85, lon: 2.35 }, FAR = { lat: 47.2, lon: -1.55 };   // domicile et destination fictifs (≈ 340 km)
async function run(ctx) {
  let n = 0; const ok = (label, cond, d) => { assert(cond, label + ' · ' + String(JSON.stringify(d)).slice(0, 700)); n++; };
  const titles = occ => occ.map(o => o.title);
  const occ = ctx.expand(ctx.parse(ICS([
    { UID: 'a', SUMMARY: 'Séjour A', 'DTSTART;VALUE=DATE': '20261127', 'DTEND;VALUE=DATE': '20261130', LOCATION: 'Lieu A' },
    { UID: 'b', SUMMARY: 'Week-end B', 'DTSTART;TZID=Europe/Paris': T('2026-11-27', '18:00'), 'DTEND;TZID=Europe/Paris': T('2026-11-29', '17:00'), LOCATION: 'Lieu B' },
    { UID: 'c', SUMMARY: 'Mensuel C', 'DTSTART;TZID=Europe/Paris': T('2026-10-03', '10:00'), 'DTEND;TZID=Europe/Paris': T('2026-10-03', '11:00'), RRULE: 'FREQ=MONTHLY;BYMONTHDAY=3', LOCATION: 'Lieu C' },
    { UID: 'd', SUMMARY: 'Hebdo ancien D', 'DTSTART;TZID=Europe/Paris': T('2023-01-02', '18:00'), 'DTEND;TZID=Europe/Paris': T('2023-01-02', '19:00'), RRULE: 'FREQ=WEEKLY;BYDAY=MO', LOCATION: 'Lieu D' },
    { UID: 'e', SUMMARY: 'Dernier vendredi E', 'DTSTART;TZID=Europe/Paris': T('2026-01-30', '09:00'), 'DTEND;TZID=Europe/Paris': T('2026-01-30', '10:00'), RRULE: 'FREQ=MONTHLY;BYDAY=-1FR', LOCATION: 'Lieu E' },
    { UID: 'f', SUMMARY: 'Annuel F', 'DTSTART;VALUE=DATE': '20201203', 'DTEND;VALUE=DATE': '20201204', RRULE: 'FREQ=YEARLY', LOCATION: 'Lieu F' },
    { UID: 'g', SUMMARY: 'Quinzaine G', 'DTSTART;TZID=Europe/Paris': T('2026-11-02', '08:00'), 'DTEND;TZID=Europe/Paris': T('2026-11-02', '09:00'), RRULE: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', LOCATION: 'Lieu G' },
    { UID: 'h', SUMMARY: 'Compté H', 'DTSTART;TZID=Europe/Paris': T('2026-11-20', '07:00'), 'DTEND;TZID=Europe/Paris': T('2026-11-20', '08:00'), RRULE: 'FREQ=DAILY;COUNT=10', LOCATION: 'Lieu H' },
    { UID: 'i', SUMMARY: 'Jusqu’au I', 'DTSTART;TZID=Europe/Paris': T('2026-11-25', '12:00'), 'DTEND;TZID=Europe/Paris': T('2026-11-25', '13:00'), RRULE: 'FREQ=DAILY;UNTIL=20261201T225959Z', EXDATE: T('2026-11-30', '12:00'), LOCATION: 'Lieu I' },
    { UID: 'j', SUMMARY: 'Fini hier J', 'DTSTART;VALUE=DATE': '20261126', 'DTEND;VALUE=DATE': '20261128', LOCATION: 'Lieu J' },
    { UID: 'k', SUMMARY: 'Le 31 K', 'DTSTART;TZID=Europe/Paris': T('2026-10-31', '10:00'), 'DTEND;TZID=Europe/Paris': T('2026-10-31', '11:00'), RRULE: 'FREQ=MONTHLY', LOCATION: 'Lieu K' },
  ])), FROM, TO);
  const at = t => occ.filter(o => o.title === t).map(o => o.s);
  ok('séjour « toute la journée » commencé hier : présent', at('Séjour A').join() === '2026-11-27T00:00', titles(occ));
  ok('week-end horaire commencé hier : présent', at('Week-end B').join() === '2026-11-27T18:00', titles(occ));
  ok('mensuel le 3 : 03/12', at('Mensuel C').join() === '2026-12-03T10:00', at('Mensuel C'));
  ok('hebdo créé en 2023 : lundi 30/11 toujours présent', at('Hebdo ancien D').join() === '2026-11-30T18:00', at('Hebdo ancien D'));
  ok('mensuel « dernier vendredi » : aucun dans la fenêtre (27/11 passé, 25/12 hors fenêtre)', at('Dernier vendredi E').length === 0, at('Dernier vendredi E'));
  ok('annuel le 03/12 depuis 2020', at('Annuel F').join() === '2026-12-03T00:00', at('Annuel F'));
  ok('toutes les 2 semaines lundi et mercredi (depuis le 02/11) : 30/11 et 02/12 seulement', at('Quinzaine G').join() === '2026-11-30T08:00,2026-12-02T08:00', at('Quinzaine G'));
  ok('COUNT=10 depuis le 20/11 : 28 et 29/11 seulement', at('Compté H').join() === '2026-11-28T07:00,2026-11-29T07:00', at('Compté H'));
  ok('UNTIL 01/12 et EXDATE 30/11 : 28, 29/11 et 01/12', at('Jusqu’au I').join() === '2026-11-28T12:00,2026-11-29T12:00,2026-12-01T12:00', at('Jusqu’au I'));
  ok('séjour fini hier : absent', at('Fini hier J').length === 0, at('Fini hier J'));
  ok('mensuel le 31 : aucun en novembre (30 jours), rien d’inventé', at('Le 31 K').length === 0, at('Le 31 K'));
  const monthEnd = ctx.expand(ctx.parse(ICS([{ UID: 'e2', SUMMARY: 'Dernier vendredi', 'DTSTART;TZID=Europe/Paris': T('2026-01-30', '09:00'), 'DTEND;TZID=Europe/Paris': T('2026-01-30', '10:00'), RRULE: 'FREQ=MONTHLY;BYDAY=-1FR', LOCATION: 'Lieu E' }])), '2026-12-20T00:00', '2026-12-28T00:00');
  ok('mensuel « dernier vendredi » de décembre : 25/12', monthEnd.map(o => o.s).join() === '2026-12-25T09:00', monthEnd.map(o => o.s));
  // 2. séjour sur plusieurs jours (vacances fictives 24 → 31/12 inclus, DTEND exclusif le 01/01)
  const stay = ctx.expand(ctx.parse(ICS([{ UID: 's', SUMMARY: 'Vacances #conges', 'DTSTART;VALUE=DATE': '20261224', 'DTEND;VALUE=DATE': '20270101', LOCATION: 'Lieu fictif' }])), '2026-12-23T00:00', '2026-12-31T23:00');
  const S = stay.map(o => ({ id: 'event-' + 's'.repeat(32), t: o.title, s: o.s, e: o.e, allDay: true, loc: o.loc, ...FAR, label: 'Lieu fictif', mode: null }));
  await ctx.plan(S, HOME);
  const legs = S[0].legs.map(l => l.k + ' ' + l.dep + (l.assumed ? ' (supposé)' : ''));
  ok('vacances 24 → 31/12 : aller le 24 (arrivée 09:00), retour le 31 à 18:00, rien entre les deux', S[0].legs.length === 2 && S[0].legs[0].k === 'go' && S[0].legs[0].dep.startsWith('2026-12-24') && S[0].legs[1].k === 'ret' && S[0].legs[1].dep === '2026-12-31T18:00', legs);
  const one = [{ t: 'Journée', s: '2026-12-05T00:00', e: '2026-12-06T00:00', allDay: true, ...FAR, mode: null }]; await ctx.plan(one, HOME);
  ok('journée unique « toute la journée » : retour le jour même (inchangé)', one[0].legs[1].dep === '2026-12-05T18:00', one[0].legs);
  // même règle dans l'app (reconstruction locale après une annulation du même jour)
  const ev2 = { ...S[0], legs: S[0].legs }, other = { id: 'event-' + 'o'.repeat(32), t: 'Autre', s: '2026-12-24T15:00', e: '2026-12-24T16:00', allDay: false, ...FAR, mode: null, legs: [] };
  const state = ctx.TC.cancel({}, ctx.TC.eventId(other), Date.parse('2026-12-25T00:00:00Z'), Date.parse('2026-12-20T00:00:00Z'));
  const map = ctx.TC.rebuild([ev2, other], HOME, {}, state, Date.parse('2026-12-20T00:00:00Z'), {});
  const rl = (map.get(ev2) || []).map(l => l.k + ' ' + l.dep);
  ok('app : séjour reconstruit, retour toujours le 31 à 18:00', rl.includes('ret 2026-12-31T18:00') && !rl.some(x => x.startsWith('ret 2026-12-24')), rl);
  // 3. congés, jours fériés, #travail
  const tags = ctx.parse(ICS([
    { UID: 't1', SUMMARY: 'Congés #congés', 'DTSTART;VALUE=DATE': '20261224', 'DTEND;VALUE=DATE': '20270101' },
    { UID: 't2', SUMMARY: 'Astreinte', DESCRIPTION: 'note #travail', 'DTSTART;VALUE=DATE': '20261228', 'DTEND;VALUE=DATE': '20261229' },
    { UID: 't3', SUMMARY: 'Réunion #congestion', 'DTSTART;VALUE=DATE': '20261230', 'DTEND;VALUE=DATE': '20261231' },
  ]));
  ok('#congés (accent) reconnu, #travail lu dans la description, #congestion ignoré', tags[0].dayOff && tags[1].dayWork && !tags[2].dayOff, tags.map(x => [x.title, !!x.dayOff, !!x.dayWork]));
  const tOcc = ctx.expand(tags, '2026-12-23T00:00', '2026-12-31T23:00'), off = new Set(), work = new Set();
  tOcc.forEach(o => { if (o.dayOff) ctx.daysOf(o, '2026-12-23', '2026-12-31').forEach(d => off.add(d)); if (o.dayWork) ctx.daysOf(o, '2026-12-23', '2026-12-31').forEach(d => work.add(d)); });
  ok('jours de congé du 24 au 31 inclus (DTEND exclusif), jour travaillé le 28', [...off].sort().join() === '2026-12-24,2026-12-25,2026-12-26,2026-12-27,2026-12-28,2026-12-29,2026-12-30,2026-12-31' && [...work].join() === '2026-12-28', { off: [...off], work: [...work] });
  const cfg = { days: [1, 2, 3, 4, 5] }, W = { off: [...off], work: [...work] }, C = d => ctx.commute(cfg, d, W, ctx.E);
  ok('alerte du matin : mer. 23/12 oui ; jeu. 24 (congé) non ; ven. 25 (congé, Noël) non ; lun. 28 (#travail) oui ; mar. 29 non',
    C('2026-12-23') && !C('2026-12-24') && !C('2026-12-25') && C('2026-12-28') && !C('2026-12-29'), ['23', '24', '25', '28', '29'].map(d => C('2026-12-' + d)));
  ok('jour férié sans congé (mer. 11/11) : pas d’alerte ; vendredi 1er janvier : pas d’alerte ; sans agenda lu : fériés quand même',
    !ctx.commute(cfg, '2026-11-11', null, ctx.E) && !ctx.commute(cfg, '2027-01-01', null, ctx.E) && ctx.commute(cfg, '2026-11-12', null, ctx.E));
  ok('sans configuration du relais : jamais d’alerte', !ctx.commute(null, '2026-12-23', W, ctx.E));
  return n;
}
(async () => {
  const n = await run(load());
  const relay = read('relay.js'), trip = read('trip-cancel.js');
  const muts = [
    ['séjour commencé avant la fenêtre écarté', 'relay', 'if (s <= to && end > from &&', 'if (s <= to && s >= from &&'],
    ['mensuel non géré', 'relay', "if (FREQ !== 'MONTHLY' && FREQ !== 'YEARLY') return;", 'return;'],
    ['ancienne limite de 800 jours', 'relay', 'const k0 = count ? 0 : Math.max(0, Math.floor(gap / step) * step - step);', 'const k0 = 0; if (gap > 800) return;'],
    ['retour du séjour le premier jour (relais)', 'relay', "e.legs.push(await mkRet(e, lastDayOf(e) + 'T18:00', true))", "e.legs.push(await mkRet(e, d + 'T18:00', true))"],
    ['retour du séjour le premier jour (app)', 'trip', "add(e, 'ret', P, H, 'event', lastDayOf(e, day) + 'T18:00', true)", "add(e, 'ret', P, H, 'event', day + 'T18:00', true)"],
    ['congés ignorés le matin', 'relay', "!dayIn('off') && !E.frHoliday(today)", '!E.frHoliday(today)'],
    ['jours fériés ignorés le matin', 'relay', "!dayIn('off') && !E.frHoliday(today)", "!dayIn('off')"],
    ['#travail ignoré', 'relay', "dayIn('work') || E.isCommuteDay", 'E.isCommuteDay'],
  ];
  for (const [label, which, a, b] of muts) {
    const src = which === 'relay' ? relay : trip; assert(src.includes(a), 'mutation introuvable : ' + label);
    let caught = false; try { await run(which === 'relay' ? load(src.replace(a, b), trip) : load(relay, src.replace(a, b))); } catch (e) { caught = true; }
    assert(caught, 'contre-test non détecté : ' + label);
  }
  console.log(`✅ ${n} contrôles · ${muts.length} contre-tests rejetés`);
})().catch(e => { console.error('❌ ' + (e && e.message || e)); process.exit(1); });
