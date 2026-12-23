'use strict';
// Solidité du code de déverrouillage : estimation prudente, purement locale. Codes fictifs uniquement.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const SRC = fs.readFileSync(path.join(__dirname, '../src/app/code-strength.js'), 'utf8');
let n = 0; const check = (name, fn) => { fn(); n++; console.log('✅ ' + name); };
const load = ({ locked = false, key = null, sealed = {} } = {}) => {
  const reads = [], box = vm.createContext({ window: { TWRC_SEALED: sealed }, LOCKED: () => locked, lsGet: k => { reads.push(k); return key; } });
  vm.runInContext(SRC + ';globalThis.api = { CodeStrength, html: codeStrengthSettingsHtml };', box); return { ...box.api, reads };
};
const { CodeStrength: C } = load(), level = (want, list) => list.forEach(x => assert.equal(C.level(x), want, x + ' · ' + C.bits(x).toFixed(1)));
check('à renforcer : chiffres, dates, prénoms, suites, répétitions, code court même aléatoire', () => level('weak', [undefined, null, '', '1234', '123456', '19901225', '31-12-1990',
  'motdepasse', 'azertyuiop', 'prenom1990', 'a'.repeat(40), '12345678901234567890', 'abcabcabcabcabcabc', 'cheval cheval cheval cheval cheval', 'cheval-rouge-1990', 'k7x2m9qp', 'k7x2m9qp4tz8']));
check('correct : 4 mots tirés au hasard ou 16 chiffres aléatoires', () => level('fair', ['girafe-lampe-orage-tuile', '4820571639284617']));
check('solide : 16 caractères aléatoires, 5 à 6 mots, avec ou sans séparateur', () => level('strong', ['k7x2m9qp4tz8w3hd', 'qzvtkxwbnrpdfhgm', 'girafe-lampe-orage-tuile-cumin',
  'girafe lampe orage tuile cumin rivet', 'girafelampeoragetuilecuminrivet']));
check('majuscules et accents sans effet ; ajouter un morceau ne baisse jamais l’estimation', () => {
  assert.equal(C.bits('GIRAFE-Lampe'), C.bits('girafe-lampe')); assert.equal(C.bits('été-forêt'), C.bits('ete-foret'));
  let t = '', last = 0; for (const w of ['girafe', '-42', '-lampe', '-!', '-orage', '-7381', '-tuile']) { t += w; const b = C.bits(t); assert(b >= last, t); last = b; }
});
check('affichage : un état par niveau, jamais le code, sa longueur ni l’estimation chiffrée', () => {
  for (const [key, want, title] of [['1234', 'weak', 'À RENFORCER'], ['4820571639284617', 'fair', 'CORRECT'], ['k7x2m9qp4tz8w3hd', 'strong', 'SOLIDE']]) {
    const html = load({ key }).html(); assert(html.includes('data-level="' + want + '"') && html.includes(title), want);
    assert(!html.includes(key) && !/\bbits?\b/i.test(html) && !html.includes(String(Math.round(C.bits(key))) + ' '), 'rien du code dans la page');
  }
  assert.match(load({ key: '1234' }).html(), /Ne le change pas seul/, 'aucune invitation à changer le code sans préparation');
});
check('verrouillé : code jamais lu ; version sans réglages chiffrés : section absente', () => {
  const a = load({ locked: true, key: '1234' }); assert(a.html().includes('data-level="none"')); assert.deepEqual(a.reads, []);
  assert.equal(load({ sealed: null, key: '1234' }).html(), '');
});
check('aucune écriture, aucun réseau, aucun journal ; section absente du diagnostic copiable', () => {
  assert(!/lsSet|localStorage|sessionStorage|indexedDB|fetch|XMLHttp|sendBeacon|console\.|clipboard|RUNTIME_RECORDER/.test(SRC));
  assert(!/CodeStrength|codeStrength/.test(fs.readFileSync(path.join(__dirname, '../src/app/diagnostics.js'), 'utf8')));
});
console.log(n + '/' + n + ' scénarios OK · solidité du code, codes fictifs');
