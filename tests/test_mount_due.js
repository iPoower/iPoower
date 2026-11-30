// Pose hiver à confirmer (retour du 29/11/2026) : la date de montage prévue est passée mais la monte enregistrée est
// toujours été, donc le briefing du trajet raisonne en pneus été. Vrai code de src/app/season-actions.js, données FICTIVES.
// 1. winterMountDue : même date que le compte à rebours de Saison pneus (rendez-vous confirmé, sinon montage estimé),
//    signalée seulement le lendemain ; jamais pour une monte hiver, un plan désactivé ou une date absente / invalide.
// 2. mountDueHtml : un bandeau par voiture concernée, texte échappé, raccourcis présents, bouton désactivé en démo.
// Contre-tests : chaque régression volontaire doit être rejetée.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src0 = fs.readFileSync(path.join(__dirname, '../src/app/season-actions.js'), 'utf8');
const head = src => { const j = src.indexOf('/* Confirmation du montage'); assert(j > 0, 'section introuvable'); return src.slice(0, j); };
function load(src, demo = false) {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtDay = d => d.slice(8, 10) + '/' + d.slice(5, 7);
  const ctx = { esc, fmtDay, DEMO: { on: demo }, Date, Math, String };
  vm.createContext(ctx); vm.runInContext(head(src) + ';this.api = { winterMountDue, mountDueHtml };', ctx);
  return ctx.api;
}
const car = (over = {}, plan = {}) => ({ id: 'carA', short: 'Voiture A', tire: { type: 'summer', model: 'Modèle Été', ...over },
  plan: { on: 1, brand: 'Marque H', model: 'Modèle Hiver', date: '2026-11-26', appointmentConfirmed: 0, appointmentDate: '', ...plan } });
let n = 0, fail = 0;
function check(label, fn) { try { fn(); n++; console.log('✅ ' + label); } catch (e) { fail++; console.log('❌ ' + label + ' · ' + e.message); } }
function suite(api) {
  const { winterMountDue: due, mountDueHtml: html } = api;
  check('date estimée passée et monte été → à confirmer (J+4)', () => assert.deepStrictEqual({ ...due(car(), '2026-11-30') }, { date: '2026-11-26', confirmed: false, days: 4 }));
  check('jour J et veille : rien (le montage peut avoir lieu dans la journée)', () => { assert.strictEqual(due(car(), '2026-11-26'), null); assert.strictEqual(due(car(), '2026-11-25'), null); });
  check('rendez-vous confirmé prioritaire sur l’estimation', () => {
    assert.strictEqual(due(car({}, { appointmentConfirmed: 1, appointmentDate: '2026-12-03' }), '2026-11-30'), null);
    assert.strictEqual(due(car({}, { appointmentConfirmed: 1, appointmentDate: '2026-11-28', date: '2026-12-10' }), '2026-11-30').confirmed, true);
  });
  check('rendez-vous non confirmé : l’estimation reste la référence', () => assert.strictEqual(due(car({}, { appointmentDate: '2026-12-05' }), '2026-11-30').date, '2026-11-26'));
  check('monte hiver déjà enregistrée, plan désactivé ou absent → rien', () => {
    assert.strictEqual(due(car({ type: 'winter' }), '2026-11-30'), null);
    assert.strictEqual(due(car({}, { on: 0 }), '2026-11-30'), null);
    assert.strictEqual(due({ id: 'x', tire: { type: 'summer' } }, '2026-11-30'), null);
    assert.strictEqual(due(null, '2026-11-30'), null);
  });
  check('4 saisons, inconnu ou aucun pneu avec un plan hiver passé → à confirmer', () => ['allseason', 'unknown', 'none'].forEach(t => assert(due(car({ type: t }), '2026-11-30'))));
  check('date absente ou invalide, aujourd’hui invalide → rien', () => {
    assert.strictEqual(due(car({}, { date: '' }), '2026-11-30'), null);
    assert.strictEqual(due(car({}, { date: '26/11/2026' }), '2026-11-30'), null);
    assert.strictEqual(due(car(), ''), null);
  });
  check('changement de mois et d’année', () => assert.strictEqual(due(car({}, { date: '2026-12-30' }), '2027-01-02').days, 3));
  check('bandeau : voiture, date, monte, raccourcis', () => {
    const h = html([car(), car({ type: 'winter' }, {})], '2026-11-30');
    assert.strictEqual((h.match(/class="note lv2 mount-due"/g) || []).length, 1);
    assert(/POSE HIVER À CONFIRMER · Voiture A/.test(h) && /le 26\/11 \(J\+4\)/.test(h) && /toujours été \(Modèle Été\)/.test(h) && /Marque H Modèle Hiver sont posés/.test(h), h);
    assert(/data-act="mount-due" data-car="carA">Montage effectué/.test(h) && /data-act="mount-due-plan"/.test(h), h);
  });
  check('bandeau : rien à signaler → chaîne vide', () => assert.strictEqual(html([car({ type: 'winter' })], '2026-11-30'), ''));
  check('bandeau : texte saisi échappé', () => { const h = html([car({ model: '<img src=x>' }, { model: '"><script>' })], '2026-11-30'); const text = h.replace(/<\/?(?:div|b|span|button)\b[^>]*>/g, '');   // retire le balisage attendu du bandeau
    assert(!/[<>"]/.test(text) && text.includes('&lt;img src=x&gt;') && text.includes('&quot;&gt;&lt;script&gt;'), h); });
}
suite(load(src0));
const demo = load(src0, true);
check('démo : bouton Montage effectué désactivé', () => assert(/data-act="mount-due" data-car="carA" disabled/.test(demo.mountDueHtml([car()], '2026-11-30'))));
// Contre-tests : chaque mutation doit faire échouer au moins un contrôle.
const mutants = [
  ['jour J signalé', s => s.replace("!(date < today)", "!(date <= today)")],
  ['estimation prioritaire sur le rendez-vous', s => s.replace('date = confirmed ? plan.appointmentDate : plan.date', 'date = plan.date || plan.appointmentDate')],
  ['monte hiver non exclue', s => s.replace(" || tire.type === 'winter'", '')],
  ['texte non échappé', s => s.replace("esc((d.confirmed", "((d.confirmed")]
];
for (const [label, mut] of mutants) {
  const m = mut(src0); assert(m !== src0, 'mutation sans effet : ' + label);
  const before = fail, nb = n; let caught;
  const out = []; const log = console.log; console.log = s => out.push(s);
  try { suite(load(m)); } finally { console.log = log; }
  caught = fail > before; fail = before; n = nb;
  check('contre-test rejeté : ' + label, () => assert(caught));
}
console.log(`\n${n} contrôles · ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
