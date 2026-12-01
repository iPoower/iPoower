// Coffre de session · ordre des écritures à l'expiration (CI après fusion, WebKit, e2e73 « aucune écriture du coffre
// après l'expiration » : sceau n=15 relu 500 ms après un sceau n=16 capturé au moment de l'expiration).
// Cause reproduite ici de façon déterministe : writeVerified pose le nouveau sceau puis le relit (déchiffrement
// asynchrone). Si la session expire pendant cette relecture, l'interruption était traitée comme un échec de
// vérification et le sceau précédent (n plus petit) était réécrit par-dessus le sceau vérifié : écriture après
// l'expiration, et dernière modification retirée du disque. La relecture de WebCrypto est ici retenue par une
// promesse contrôlée, sans minuterie. Contre-tests : le correctif retiré, ou le retour arrière supprimé même pour
// une relecture réellement illisible, doivent être rejetés. Données fictives uniquement.
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict'), { webcrypto } = require('node:crypto');
const sourcePath = path.join(__dirname, '../src/session-vault.js');
const src = n => fs.readFileSync(path.join(__dirname, '../src/' + n + '.js'), 'utf8');
function fakeStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
}
const session = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
// Même contrat que navigator.locks : une seule section critique à la fois sur toute l'origine.
const fakeLocks = () => { let tail = Promise.resolve();
  return { request(name, options, fn) { const task = tail.then(fn); tail = task.catch(() => {}); return task; } }; };
// WebCrypto réel de Node ; seul le prochain déchiffrement qui satisfait `when` est retenu jusqu'à `release()`.
// `fail` : la relecture retenue échoue comme un coffre illisible (OperationError).
function controlledCrypto() {
  const subtle = webcrypto.subtle; let gate = null;
  const decrypt = (...a) => {
    const g = gate;
    if (g && g.when()) { gate = null; return g.hold(() => subtle.decrypt(...a)); }
    return subtle.decrypt(...a);
  };
  return {
    getRandomValues: a => webcrypto.getRandomValues(a),
    subtle: new Proxy(subtle, { get: (t, p) => p === 'decrypt' ? decrypt : typeof t[p] === 'function' ? t[p].bind(t) : t[p] }),
    arm(when, fail = false) {
      let reached, release; const atGate = new Promise(r => { reached = r; }), opened = new Promise(r => { release = r; });
      gate = { when, hold: run => { reached(); return opened.then(() => fail ? Promise.reject(Object.assign(new Error('relecture illisible'), { name: 'OperationError' })) : run()); } };
      return { reached: atGate, release: () => release() };
    }
  };
}
async function runTests(source = fs.readFileSync(sourcePath, 'utf8'), options = {}) {
  const ctx = { console, indexedDB: require('./lib/indexeddb.fake')(), setTimeout, clearTimeout, TextEncoder, TextDecoder, atob, btoa, JSON, Proxy, Reflect, Map, Set, Object, Array, Uint8Array, Promise, Error,
    Event: class { constructor(t) { this.type = t; } } };
  vm.createContext(ctx);
  vm.runInContext(src('journal-archive') + '\n' + src('device-storage') + '\n' + src('remember-device') + '\n' + source + ';this.SV=SessionVault;this.RD=RememberDevice;', ctx);
  const { SV, RD } = ctx, PASS = 'code-fictif-de-test-1234', KEY = 'twrc.settings.v1';
  const INITIAL = JSON.stringify({ cars: [{ name: 'Voiture A' }] }), DRAFT = JSON.stringify({ cars: [{ name: 'Voiture A', odo: [{ d: '2026-11-30', km: 12345 }] }] });
  const nOf = sealed => JSON.parse(sealed).n;
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 2)); };
  let count = 0;
  const test = async (name, fn) => { try { await fn(); } catch (error) { error.scenario = name; throw error; } count++; if (!options.quiet) console.log('✅ ' + name); };
  // Coffre déverrouillé (horloge de session contrôlée), puis une modification dont la relecture est retenue.
  async function opened() {
    let current = Date.now();
    const raw = fakeStorage(), crypto = controlledCrypto(), locks = fakeLocks();
    const vs = SV.create({ raw, session: session(), crypto, target: null, sessionKeys: RD.sessions, locks, now: () => current });
    await vs.boot(); await vs.unlock(PASS, { [KEY]: INITIAL }, false);
    assert.equal(vs.mode, 'vault', 'montage : coffre déverrouillé'); await vs.flush(); assert.equal(vs.error, null, 'montage : coffre sain');
    return { raw, crypto, locks, vs, at: t => { current = t; } };
  }
  async function editHeldInReadback(fail = false) {
    const o = await opened(), before = o.raw.getItem(SV.VAULT);
    const gate = o.crypto.arm(() => o.raw.getItem(SV.VAULT) !== before, fail);   // relecture du NOUVEAU sceau, pas lecture préalable
    o.vs.store.setItem(KEY, DRAFT);
    await gate.reached;
    const written = o.raw.getItem(SV.VAULT);
    assert.equal(nOf(written), nOf(before) + 1, 'montage : le nouveau sceau est posé, sa relecture est en cours');
    return { ...o, before, written, gate };
  }
  const reopen = async raw => {
    const B = SV.create({ raw, session: session(), crypto: webcrypto, target: null, sessionKeys: RD.sessions, locks: fakeLocks() });
    assert.equal(await B.boot(), 'locked', 'page rechargée sans session : code demandé'); await B.unlock(PASS); return B;
  };

  await test('expiration pendant la relecture d’un sceau : aucune écriture du coffre après l’expiration, jamais un sceau plus ancien', async () => {
    const { raw, vs, at, written, gate } = await editHeldInReadback();
    at(vs.expiresAt + 1000); assert.equal(vs.expired(), true, 'expiration constatée (checkSessionExpiry)');
    const atExpiry = raw.getItem(SV.VAULT); assert.equal(atExpiry, written);
    gate.release(); await vs.flush(); await settle();
    const after = raw.getItem(SV.VAULT);
    assert(nOf(after) >= nOf(atExpiry), 'sceau plus ancien réécrit après l’expiration : n=' + nOf(after) + ' après n=' + nOf(atExpiry));
    assert.equal(after, atExpiry, 'aucune écriture du coffre après l’expiration');
    assert.equal(vs.mode, 'expired'); assert.equal(vs.pendingRecovery, true, 'la modification reste aussi en mémoire jusqu’au code');
  });
  await test('page fermée sur l’écran d’expiration : la dernière modification déjà scellée n’est pas perdue', async () => {
    const { raw, vs, at, gate } = await editHeldInReadback();
    at(vs.expiresAt + 1000); assert.equal(vs.expired(), true);
    gate.release(); await vs.flush(); await settle();
    const B = await reopen(raw);
    assert.equal(B.store.getItem(KEY), DRAFT, 'modification retrouvée après rechargement et code');
  });
  await test('code ressaisi sur l’écran d’expiration : modification reprise et scellée après le sceau vérifié (n jamais réutilisé)', async () => {
    const { raw, vs, at, written, gate } = await editHeldInReadback();
    at(vs.expiresAt + 1000); assert.equal(vs.expired(), true);
    gate.release(); await vs.flush(); await settle();
    await vs.unlock(PASS, {}, false);
    assert.equal(vs.mode, 'vault'); assert.equal(vs.pendingRecovery, false); assert.equal(vs.store.getItem(KEY), DRAFT);
    assert(nOf(raw.getItem(SV.VAULT)) > nOf(written), 'nouveau sceau après le sceau vérifié');
    assert.equal((await reopen(raw)).store.getItem(KEY), DRAFT);
  });
  await test('verrouillage par un ancien onglet sans Web Locks pendant la relecture : plus aucune écriture du coffre', async () => {
    const { raw, vs, written, gate } = await editHeldInReadback();
    raw.setItem(SV.LOCK_SIGNAL, '1:ancien-onglet-fictif');
    gate.release(); await vs.flush(); await settle();
    assert.equal(raw.getItem(SV.VAULT), written, 'aucune écriture du coffre après le verrouillage');
    assert.equal(vs.mode, 'locked');
  });
  await test('contrôle (doit rester vrai) : relecture réellement illisible, session active → retour aux octets précédents', async () => {
    const { raw, vs, before, gate } = await editHeldInReadback(true);
    gate.release(); await settle();   // pas de flush() ici : en session active, il programmerait un nouvel essai
    assert.equal(raw.getItem(SV.VAULT), before, 'sceau non vérifié retiré, coffre précédent rétabli');
    assert(vs.error, 'échec signalé'); assert.equal(vs.pendingWrites, true, 'modification gardée en mémoire');
    assert.equal(vs.store.getItem(KEY), DRAFT);
    await vs.flush(); assert.equal(vs.error, null, 'nouvel essai confirmé'); assert(nOf(raw.getItem(SV.VAULT)) > nOf(before));
    assert.equal((await reopen(raw)).store.getItem(KEY), DRAFT);
  });
  return count;
}
module.exports = { runTests, sourcePath };
if (require.main === module) (async () => {
  const original = fs.readFileSync(sourcePath, 'utf8'), count = await runTests(original);
  const mutations = [
    { name: 'retour arrière même après la fin de session (correctif retiré)', from: "if (raw.getItem(VAULT) === out.sealed && !(verified && ended())) {", to: "if (raw.getItem(VAULT) === out.sealed) {" },
    { name: 'retour arrière supprimé, même pour une relecture illisible', from: "if (raw.getItem(VAULT) === out.sealed && !(verified && ended())) {", to: "if (false) {" }
  ];
  for (const m of mutations) {
    assert(original.includes(m.from), 'Mutation introuvable : ' + m.name);
    let rejection; try { await runTests(original.replace(m.from, m.to), { quiet: true }); } catch (e) { rejection = e; }
    assert(rejection && rejection.scenario, 'La mutation doit être rejetée : ' + m.name + (rejection ? ' · ' + rejection.message : ''));
    console.log('✅ Contre-test rejeté : ' + m.name + ' → ' + rejection.scenario);
  }
  console.log(`${count}/${count} scénarios OK · ${mutations.length}/${mutations.length} régressions rejetées`);
})().catch(e => { console.error(e); process.exit(1); });
