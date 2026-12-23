'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const sourcePath = require('node:path').resolve(__dirname, '../src/debrief.js');
function runTests(source = fs.readFileSync(sourcePath, 'utf8'), { quiet = false } = {}) {
  const ctx = { Date, Math, JSON, Set }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(require('node:path').resolve(__dirname, '../src/journal-archive.js'), 'utf8') + source + ';this.api=Debrief;', ctx);
  const D = ctx.api, json = v => JSON.parse(JSON.stringify(v)), at = Date.parse('2026-10-07T08:00:00+02:00');
  let n = 0; const check = (name, fn) => { fn(); n++; if (!quiet) console.log('✅ ' + name); };
  const departure = (extra = {}) => ({ key: 'aller', at: at - 30 * 60e3, name: 'Travail test', from: 'Maison test', to: 'Travail test',
    carId: 'carA', car: 'Test A', prediction: { known: true, conditions: [], fetchedAt: at - 35 * 60e3, verdict: 'GO',
      thermal: { s: 2, range: [20, 30], conf: 'moyenne' } }, ...extra });
  const arrived = (conditions = [], start = departure()) => D.reply(D.close(D.begin(null, start, at), { key: 'aller', how: 'confirmé' }, at), 'aller', { conditions }, at + 1000);
  check('prévision et voiture figées au départ, aucun alias vers la saisie', () => {
    const input = departure(), state = D.begin(null, input, at); input.prediction.conditions.push('fog'); input.car = 'autre';
    assert.deepEqual(json(state.active.prediction.conditions), []); assert.equal(state.active.car, 'Test A');
    const twice = D.begin(state, { ...departure(), car: 'autre' }, at); assert.equal(twice.active.car, 'Test A');
  });
  check('arrivée manuelle : un trajet terminé et le départ retiré', () => {
    const state = D.close(D.begin(null, departure(), at), { key: 'aller', how: 'confirmé' }, at);
    assert.equal(state.entries.length, 1); assert.equal(state.active, null); assert.equal(state.entries[0].start.at, at - 30 * 60e3);
  });
  check('deux appels de clôture : une seule entrée et première arrivée conservée', () => {
    const state = D.close(arrived(['fog']), { key: 'aller', how: 'auto' }, at + 5000);
    assert.equal(state.entries.length, 1); assert.equal(state.entries[0].at, at); assert.deepEqual(json(state.entries[0].feedback.conditions), ['fog']); assert(!state.archive.records.some(r => JSON.parse(r).at === at + 5000));
  });
  check('GPS et confirmation manuelle donnent le même journal', () => {
    for (const how of ['auto', 'confirmé']) { const state = D.close(D.begin(null, departure(), at), { key: 'aller', how }, at); assert.equal(state.entries[0].how, how); }
  });
  check('annulation, expiration, coupe-circuit et mode inconnu ne sont pas des arrivées', () => {
    for (const how of ['annulé', 'expiré', 'coupe-circuit', 'cancel', null]) assert.equal(D.close(null, { key: 'aller', how }, at).entries.length, 0);
  });
  check('arrivée après coup : aucune prévision et aucun départ inventés', () => {
    const state = D.reply(D.close(null, { key: 'aller', how: 'confirmé' }, at), 'aller', { conditions: [] }, at);
    assert.equal(state.entries[0].start, null); assert.equal(D.compare(state.entries[0]).kind, 'unknown'); assert.equal(D.stats(state, at).comparable, 0);
  });
  check('brume rencontrée après route normale : phénomène non annoncé, jamais concordant', () => {
    const cmp = D.compare(arrived(['fog']).entries[0]); assert.equal(cmp.kind, 'missed'); assert.deepEqual(json(cmp.missed), ['fog']);
  });
  check('neige, verglas et cumul de dangers gardent leur identité', () => {
    for (const observed of [['snow'], ['ice'], ['fog', 'ice', 'snow']]) {
      const cmp = D.compare(arrived(observed).entries[0]); assert.equal(cmp.kind, 'missed'); assert.equal(cmp.missed.length, observed.length);
    }
  });
  check('phénomène annoncé puis non rencontré : alerte non rencontrée, pas faux négatif', () => {
    const s = departure(); s.prediction.conditions = ['fog']; const cmp = D.compare(arrived([], s).entries[0]);
    assert.equal(cmp.kind, 'unused'); assert.deepEqual(json(cmp.unused), ['fog']);
  });
  check('écart mixte : annoncé verglas, rencontré brume', () => {
    const s = departure(); s.prediction.conditions = ['ice']; assert.equal(D.compare(arrived(['fog'], s).entries[0]).kind, 'mixed');
  });
  check('pluie et humidité restent comparables sans masquer un brouillard', () => {
    const s = departure(); s.prediction.conditions = ['rain'];
    assert.equal(D.compare(arrived(['wet'], s).entries[0]).kind, 'match'); assert.equal(D.compare(arrived(['wet', 'fog'], s).entries[0]).kind, 'missed');
  });
  // Constat du 23/12/2026 : un débrief saisi à 07:40 affiché « Retour à renseigner » après une seconde confirmation du même trajet.
  const M = 60e3, closed = t => D.close({}, { key: 'aller', how: 'confirmé' }, t), union = (a, b, t) => D.clean({ entries: [...a.entries, ...b.entries] }, t);
  check('seconde arrivée venue d’un autre appareil : le débrief reste affiché, dans les deux ordres de fusion, rien n’est effacé', () => {
    const phone = D.reply(closed(at), 'aller', { conditions: ['wet'], grip: 'normal' }, at + 5 * M), desk = closed(at + 280 * M);
    for (const [a, b] of [[phone, desk], [desk, phone]]) {
      const m = union(a, b, at + 300 * M), e = m.entries[0]; assert.equal(m.entries.length, 1); assert.equal(e.at, at); assert.deepEqual(json(e.feedback.conditions), ['wet']);
      assert(m.archive.records.some(r => JSON.parse(r).at === at + 280 * M), 'seconde arrivée conservée dans l’archive');
      assert.deepEqual(json(D.clean(m, at + 301 * M).entries), json(m.entries), 'résultat stable à la relecture');
    }
  });
  check('un débrief saisi sur la seconde arrivée reste le plus récent', () => {
    const phone = D.reply(closed(at), 'aller', { conditions: ['wet'] }, at + 5 * M), desk = D.reply(closed(at + 280 * M), 'aller', { conditions: ['fog'] }, at + 281 * M);
    assert.deepEqual(json(union(phone, desk, at + 300 * M).entries[0].feedback.conditions), ['fog']);
  });
  check('arrivée annulée puis reconfirmée : jamais de réponse automatique, l’ancien débrief est seulement proposé', () => {
    const undone = D.undo(D.reply(closed(at), 'aller', { conditions: ['wet'], grip: 'reduced' }, at + 5 * M), 'aller', at + 9 * M);
    assert(D.clean(undone, at + 10 * M).entries[0].cancelledAt, 'annulation respectée');
    const again = D.close(undone, { key: 'aller', how: 'confirmé' }, at + 11 * M), e = again.entries[0];
    assert.equal(e.at, at + 11 * M); assert.equal(e.feedback, null); assert.equal(D.compare(e).kind, 'pending');
    assert.equal(D.undoneFeedback(again, 'aller', at + 12 * M).grip, 'reduced'); assert.equal(D.undoneFeedback(again, 'autre', at + 12 * M), null);
    assert.equal(D.undoneFeedback(closed(at), 'aller', at + M), null);
  });
  check('route normale explicitement renseignée : concordant', () => assert.equal(D.compare(arrived([]).entries[0]).kind, 'match'));
  check('sans réponse, « Plus tard » ne compte jamais comme retour concordant', () => {
    const state = D.defer(D.close(D.begin(null, departure(), at), { key: 'aller', how: 'auto' }, at), 'aller', at);
    assert.equal(state.entries[0].deferred, true); assert.equal(D.stats(state, at).answered, 0); assert.equal(D.compare(state.entries[0]).kind, 'pending');
    assert.equal(D.reply(state, 'aller', { conditions: [] }, at).entries[0].deferred, false);
  });
  check('une réponse modifiée remplace la précédente sans gonfler l’échantillon', () => {
    const state = D.reply(arrived(['fog']), 'aller', { conditions: [], grip: 'normal' }, at + 2000), stats = D.stats(state, at + 2000);
    assert.equal(stats.answered, 1); assert.equal(stats.counts.match, 1); assert.equal(stats.counts.missed, 0);
  });
  check('météo absente, âge inconnu ou > 60 min : prévision non comparable', () => {
    for (const override of [{ known: false }, { fetchedAt: null }, { fetchedAt: at - 121 * 60e3 }]) {
      const s = departure(); Object.assign(s.prediction, override); const state = arrived([], s);
      assert.equal(D.compare(state.entries[0]).kind, 'unknown'); assert.equal(D.stats(state, at + 1000).comparable, 0);
    }
  });
  check('la limite de fraîcheur est exacte, hors ligne seul ne dégrade pas une prévision fraîche', () => {
    const s = departure(); s.prediction.fetchedAt = s.at - 60 * 60e3; s.prediction.offline = true;
    assert.equal(D.compare(arrived([], s).entries[0]).kind, 'match');
    for (const age of [61, 75, 90]) {
      s.prediction.fetchedAt = s.at - age * 60e3;
      assert.equal(D.compare(arrived([], s).entries[0]).kind, 'unknown', 'prévision ancienne à ' + age + ' min');
    }
  });
  check('cinq états thermiques dont signal chaud 3 et très chaud 4, confiance limitée à faible/moyenne', () => {
    for (const s of [0, 1, 2, 3, 4]) for (const conf of ['faible', 'moyenne']) assert.equal(D.thermal({ s, range: [10, 30], conf }).s, s);
    for (const conf of ['élevée', 0.92, null]) assert.equal(D.thermal({ s: 2, range: [10, 30], conf }), null);
    assert.equal(D.thermal({ s: 5, range: [10, 30], conf: 'moyenne' }), null);
  });
  check('intervalle thermique invalide et fausse précision rejetés', () => {
    for (const range of [[30, 10], [NaN, 20], [10], [-200, 300]]) assert.equal(D.thermal({ s: 2, range, conf: 'faible' }), null);
  });
  check('confidentialité : aucun GPS, tracé, payload ou champ libre ne traverse le journal', () => {
    const extra = { lat: 48.123456, lon: 2.654321, gps: { trace: 'secret' }, payload: 'secret' }, input = { ...departure(), ...extra };
    input.prediction = { ...input.prediction, ...extra }; input.prediction.thermal = { s: 4, range: [60, 80], conf: 'faible', ...extra };
    const state = D.reply(D.close(D.begin(null, input, at), { key: 'aller', how: 'auto', ...extra, end: { ...extra, thermal: input.prediction.thermal } }, at), 'aller', { conditions: ['fog'], ...extra }, at);
    assert(!/48\.123456|2\.654321|secret|"lat"|"lon"|"payload"|"gps"/.test(JSON.stringify(state)));
  });
  check('120 trajets conservés, y compris après 91 et 365 jours', () => {
    let state = null;
    for (let i = 0; i < 120; i++) state = D.close(state, { key: 'trip' + i, how: 'auto' }, at + i * 1000);
    assert.equal(state.entries.length, 120); assert.equal(state.entries[0].key, 'trip119'); assert.equal(state.entries.at(-1).key, 'trip0');
    for (const days of [91, 365]) assert.equal(D.clean(state, at + days * 86400000).entries.length, 120);
  });
  check('annuler une arrivée conserve le débrief et ses statistiques', () => {
    const state = D.undo(arrived(['fog']), 'aller', at + 1000); assert.equal(state.entries.length, 1); assert.equal(state.entries[0].cancelledAt, at + 1000); assert.equal(D.stats(state, at + 1000).answered, 1);
  });
  check('rechargement : mêmes prévisions, retours et intervalles sans mutation', () => {
    const state = arrived(['fog']), loaded = D.clean(json(state), at + 3600e3); assert.deepEqual(json(loaded), json(state));
  });
  check('document corrompu, futur, mauvais trajet ou réponse inconnue ne deviennent pas une observation', () => {
    assert.throws(() => D.clean('corrompu', at), /Journal incomplet/);
    assert.equal(D.begin(null, departure({ at: at + 120000 }), at).active, null);
    const state = D.reply(arrived(['fog']), 'aller', { conditions: ['inconnu'] }, at + 1000); assert.deepEqual(json(state.entries[0].feedback.conditions), ['fog']);
    assert.equal(D.reply(null, 'absent', { conditions: [] }, at).entries.length, 0);
    const wrong = json(arrived([])); delete wrong.archive; wrong.entries[0].start.key = 'autre'; assert.equal(D.clean(wrong, at).entries[0].start, null);
  });
  check('silence des questionnaires pendant la journée sans supprimer les anciens retours', () => {
    const initial = arrived(['fog']), until = at + 16 * 3600e3;
    const quiet = D.snooze(initial, until, at + 2000);
    assert.equal(quiet.quietUntil, until);
    assert.equal(quiet.entries.length, 1);
    assert.deepEqual(json(quiet.entries[0].feedback), json(initial.entries[0].feedback));
    const again = D.close(quiet, { key: 'second', how: 'confirmé', name: 'Autre trajet' }, at + 3000);
    assert.equal(again.quietUntil, until);
    assert.equal(again.entries.length, 2);
    assert.equal(D.clean(json(again), at + 4000).quietUntil, until);
    assert.equal(D.clean(json(again), until + 1000).quietUntil, null);
  });
  check('silence invalide ou excessif refusé et retour manuel toujours possible', () => {
    for (const until of [NaN, -1, at - 1000, at + 3 * 86400000]) {
      assert.equal(D.snooze(arrived([]), until, at).quietUntil, null);
    }
    const quiet = D.snooze(D.close(null, { key: 'pending', how: 'auto' }, at), at + 3600e3, at);
    const answered = D.reply(quiet, 'pending', { conditions: ['rain'] }, at + 1000);
    assert.deepEqual(json(answered.entries[0].feedback.conditions), ['rain']);
    assert.equal(answered.quietUntil, at + 3600e3);
  });
  check('doubles trajets suspects repérés sans aucune suppression automatique', () => {
    let state = D.close(null, { key: 'cal|one', name: 'Aller · Piano', from: 'Maison', to: 'École', how: 'confirmé' }, at);
    state = D.close(state, { key: 'cal|two', name: 'Aller · Piano', from: 'Maison', to: 'École', how: 'confirmé' }, at + 5 * 60e3);
    state = D.close(state, { key: 'cal|different', name: 'Retour · Piano', from: 'École', to: 'Maison', how: 'confirmé' }, at + 6 * 60e3);
    assert.deepEqual(json(D.possibleDuplicates(state, at + 6 * 60e3)).sort(), ['cal|one', 'cal|two']);
    assert.equal(state.entries.length, 3);
    assert.equal(D.clean(state, at + 7 * 60e3).entries.length, 3);
    const far = D.close(state, { key: 'cal|later', name: 'Aller · Piano', from: 'Maison', to: 'École', how: 'confirmé' }, at + 30 * 60e3);
    assert(!D.possibleDuplicates(far, at + 30 * 60e3).includes('cal|later'));
  });
  check('relevé terrain GPS : compteurs 0 à 99 et batterie 0 à 100 % gardés ; hors bornes ou absent = inconnu (jamais 0) ; aucun lieu', () => {
    const base = D.close(D.begin(null, departure(), at), { key: 'aller', how: 'confirmé' }, at);
    const st = D.reply(base, 'aller', { conditions: [], field: { wrong: 1, late: 2, loss: 0, batStart: 92, batEnd: 80, lieu: 'X', lat: 48 } }, at + 1000);
    assert.deepEqual(json(st.entries[0].feedback.field), { wrong: 1, late: 2, loss: 0, batStart: 92, batEnd: 80 });
    const bad = D.reply(base, 'aller', { conditions: [], field: { wrong: -1, late: 100, loss: 1.5, batStart: 101, batEnd: '50' } }, at + 1000);
    assert.equal(bad.entries[0].feedback.field, undefined);
    const part = D.reply(base, 'aller', { conditions: [], field: { batEnd: 70 } }, at + 1000);
    assert.deepEqual(json(part.entries[0].feedback.field), { wrong: null, late: null, loss: null, batStart: null, batEnd: 70 });
    assert.equal(D.reply(base, 'aller', { conditions: [] }, at + 1000).entries[0].feedback.field, undefined);
  });
  check('relevé terrain GPS : consommation %/h sur la durée réelle du trajet ; incalculable si recharge, < 10 min ou batterie inconnue', () => {
    const e = st => st.entries[0], base = D.close(D.begin(null, departure(), at), { key: 'aller', how: 'confirmé' }, at);   // 30 min de trajet
    assert.equal(D.batteryRate(e(D.reply(base, 'aller', { conditions: [], field: { batStart: 92, batEnd: 86 } }, at + 1000))), 12);
    assert.equal(D.batteryRate(e(D.reply(base, 'aller', { conditions: [], field: { batStart: 80, batEnd: 85 } }, at + 1000))), null);
    assert.equal(D.batteryRate(e(D.reply(base, 'aller', { conditions: [], field: { batStart: 92 } }, at + 1000))), null);
    const short = D.close(D.begin(null, departure({ at: at - 5 * 60e3 }), at), { key: 'aller', how: 'confirmé' }, at);
    assert.equal(D.batteryRate(e(D.reply(short, 'aller', { conditions: [], field: { batStart: 92, batEnd: 90 } }, at + 1000))), null);
  });
  check('relevé terrain GPS jamais perdu à la fusion : une copie du même retour sans relevé (ancienne version de l’app) ne l’efface pas', () => {
    const base = D.close(D.begin(null, departure(), at), { key: 'aller', how: 'confirmé' }, at);
    const withField = D.reply(base, 'aller', { conditions: ['wet'], grip: 'normal', id: 'a'.repeat(32), field: { wrong: 0, late: 1, batStart: 90, batEnd: 84 } }, at + 1000);
    const raw = withField.archive.records.map(r => JSON.parse(r)), legacy = raw.map(r => r.feedback ? { ...r, feedback: { at: r.feedback.at, conditions: r.feedback.conditions, grip: r.feedback.grip, id: r.feedback.id } } : r);
    for (const order of [[...legacy, ...raw], [...raw, ...legacy]]) {
      const merged = D.clean({ entries: order, archive: { v: 1, records: order.map(r => JSON.stringify(r)) } }, at + 2000);
      assert.deepEqual(json(merged.entries[0].feedback.field), { wrong: 0, late: 1, loss: null, batStart: 90, batEnd: 84 });
    }
  });
  return n;
}
if (require.main === module) { const n = runTests(); console.log(`${n}/${n} scénarios OK`); }
module.exports = { sourcePath, runTests };

if (require.main === module) {
  const at = Date.parse('2026-10-07T08:00:00Z');
  const FixedDate = class extends Date { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } };
  const hours = [{ t: '2026-10-07T09:00', T: 20, Td: 14, RH: 70, P: 1, Pl: 1 }, { t: '2026-10-07T10:00', T: 20, Td: 14, RH: 70, P: 0, Pl: 0 }];
  const model = { id: 'test', hs: hours }, c = { Date: FixedDate, Intl, Math, JSON, Set, Map,
    DEMO: { on: false }, labCar: () => ({ id: 'car', name: 'Auto test' }), M: { test: model }, RAW: { test: { t: at - 300000 } },
    MIDM: {}, MIDP: {}, CALM: {}, LEGM: {}, USER_STORE: { state: { debrief: null } }, EV_FLAG: () => 'off', tripLab: () => null, offlineNow: () => false };
  c.window = { TWRC_VAULT: { mode: 'vault', journalNeedsRecovery: false } };
  vm.createContext(c);
  const app = fs.readFileSync(require('node:path').resolve(__dirname, '../src/app/debrief-view.js'), 'utf8').split('function closeTrip(')[0];
  vm.runInContext(fs.readFileSync(require('node:path').resolve(__dirname, '../src/journal-archive.js'), 'utf8') + fs.readFileSync(require('node:path').resolve(__dirname, '../src/engine.js'), 'utf8') + fs.readFileSync(sourcePath, 'utf8') + app + ';this.depart=debriefDeparture;', c);
  c.depart({ key: 'trip-test', seq: [{ hs: hours, i: 1 }] }, { at });
  assert(c.USER_STORE.state.debrief.active.prediction.conditions.includes('wet'), 'la pluie passée qui humidifie la route figure dans la prévision figée');
  console.log('✅ Débrief : snapshot humide après pluie passée, même politique que le verdict du trajet');
}
