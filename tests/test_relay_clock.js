// Horloge externe du relais (tools/relay-clock), alerte de secours et mesure de fraîcheur (tools/relay-freshness.js) : réseau simulé, aucun secret réel.
// Un monde simulé déterministe : horloge, GitHub Pages (obs.json, délai de propagation) et GitHub Actions (cycle de vie des runs).
const fs = require('fs'), path = require('path'), assert = require('assert');
const { freshness, parisMinute } = require('../tools/relay-freshness.js');
const TOKEN = 'jeton-de-test-uniquement';
(async () => {
  const W = await import(path.join(__dirname, '../tools/relay-clock/clock.mjs'));
  const T0 = Date.parse('2026-10-05T05:00:00Z');
  let count = 0;
  const test = async (name, fn) => { await fn(); count++; console.log('✅ ' + name); };
  const RUNS_RE = /\/actions\/workflows\/(race-control(?:-watchdog)?\.yml)\/runs/;

  // Monde : obs.updated réel, publié sur Pages 60 s après le commit ; un run met 30 s à démarrer et 90 s à finir.
  // Le relais ne rafraîchit obs.json que s'il le trouve dû (≥ 8 min), comme l'étape « Vérifier si une vraie synchronisation est due ».
  // skewMs : décalage des horodatages renvoyés par l'API (incident du 1er novembre 2026 : +1 h). deferUntil : runs créés avant
  // cette heure différés par le contrôle de confiance (job privilégié sauté). relayWorks=false : le relais échoue (run rouge).
  function world({ updated = T0 - 20 * 60e3, relayWorks = true, obsMode = 'ok', dispatchStatus = 204, runsStatus = 200, cancelStatus = 202, skewMs = 0, deferUntil = -Infinity, jobsStatus = 200 } = {}) {
    const S = { now: T0, updated, published: [{ at: -Infinity, updated }], runs: [], dispatches: 0, cancels: [], calls: [], logs: [], nextId: 1000, jobCalls: 0 };
    const servedObs = () => { const p = S.published.filter(x => x.at <= S.now).pop(); return p && p.updated; };
    const advance = () => S.runs.forEach(r => {
      if (!r.id) r.id = S.nextId++;
      if (r.stuck && r.status !== 'completed') return;   // run coincé (environnement « waiting ») : ne finit jamais seul
      const age = S.now - r.created;
      if (r.status !== 'completed' && age >= 90e3) {
        r.status = 'completed'; r.conclusion = relayWorks || r.created < deferUntil ? 'success' : 'failure';
        const startAt = r.created + 30e3;
        if (r.created < deferUntil) { r.deferred = true; r.pub = false; }
        else if (relayWorks && startAt - S.updated >= 8 * 60e3) { r.pub = true; S.updated = r.created + 90e3; S.published.push({ at: r.created + 150e3, updated: S.updated }); }
        else r.pub = false;
      } else if (r.status === 'queued' && age >= 30e3) r.status = 'in_progress';
    });
    const fetchImpl = async (url, init = {}) => {
      advance(); S.calls.push({ url, init });
      if (url.startsWith(W.OBS_URL)) {
        if (obsMode === 'down') throw new Error('réseau');
        if (obsMode === 'missing') return { ok: false, status: 404, json: async () => null };
        if (obsMode === 'invalid') return { ok: true, status: 200, json: async () => ({ updated: 'pas une date' }) };
        // contenu réaliste : stations et relais publics, plus des champs que le Worker ne doit jamais journaliser
        return { ok: true, status: 200, json: async () => ({ updated: new Date(servedObs()).toISOString(), stations: { LFAQ: { lat: 49.9715, lon: 2.6976 } }, relay: { cfg: 'ok' }, morning: { sent: 0 } }) };
      }
      const m = RUNS_RE.exec(url);
      if (m && (!init.method || init.method === 'GET')) {
        if (runsStatus !== 200) return { ok: false, status: runsStatus, json: async () => ({}) };
        const list = S.runs.filter(r => r.wf === m[1]).slice().reverse().map(r => ({ id: r.id, status: r.status, conclusion: r.conclusion || null,
          created_at: new Date(r.created + skewMs).toISOString(), run_started_at: new Date(r.created + 30e3 + skewMs).toISOString(), event: r.event }));
        return { ok: true, status: 200, json: async () => ({ total_count: list.length, workflow_runs: list }) };
      }
      const jm = /\/actions\/runs\/(\d+)\/jobs\?per_page=10$/.exec(url);
      if (jm && (!init.method || init.method === 'GET')) {
        S.jobCalls++;
        if (jobsStatus !== 200) return { ok: false, status: jobsStatus, json: async () => ({}) };
        const r = S.runs.find(x => x.id === +jm[1]);
        if (!r) return { ok: false, status: 404, json: async () => ({}) };
        const name = r.wf === 'race-control.yml' ? 'relay' : 'watchdog', done = r.status === 'completed';
        const priv = r.deferred ? { name, status: 'completed', conclusion: 'skipped', steps: [] }
          : { name, status: r.status, conclusion: done ? r.conclusion : null, steps: [{ name: 'Vérifier la fraîcheur sans exécuter la production', conclusion: 'success' },
            { name: 'Publier seulement les sorties JSON (aucun secret applicatif)', conclusion: done ? (r.pub === false ? 'skipped' : 'success') : null }] };
        return { ok: true, status: 200, json: async () => ({ total_count: 2, jobs: [{ name: 'approved', status: 'completed', conclusion: 'success', steps: [] }, priv] }) };
      }
      const cm = /\/actions\/runs\/(\d+)\/cancel$/.exec(url);
      if (cm && init.method === 'POST') {
        S.cancels.push(+cm[1]);
        const r = S.runs.find(x => x.id === +cm[1]);
        const st = r && r.cancelStatus || cancelStatus;   // par run : fantôme que GitHub refuse d'annuler (409)
        if (r && st >= 200 && st < 300) { r.status = 'completed'; r.conclusion = 'cancelled'; }
        return { ok: st < 300, status: st };
      }
      if (url.endsWith('/dispatches') && init.method === 'POST') {
        S.dispatches++;
        if (dispatchStatus >= 200 && dispatchStatus < 300) S.runs.push({ wf: 'race-control.yml', created: S.now + 2e3, status: 'queued', event: 'workflow_dispatch' });
        return { ok: dispatchStatus < 300, status: dispatchStatus };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const log = (...a) => S.logs.push(a.map(String).join(' '));
    const tick = async () => { const r = await W.tick({ GH_TOKEN: TOKEN }, { fetchImpl, now: S.now, log }); return r; };
    const minutes = async n => { const out = []; for (let i = 0; i < n; i++) { out.push(await tick().catch(e => ({ error: e.message }))); S.now += 60e3; } return out; };
    return { S, tick, minutes, fetchImpl };
  }

  // — décisions de base
  await test('obs frais (< 8 min) : aucun dispatch, aucun appel à GitHub', async () => {
    const w = world({ updated: T0 - 3 * 60e3 }), r = await w.tick();
    assert.equal(r.decision, 'fresh'); assert.equal(w.S.dispatches, 0); assert(!w.S.calls.some(c => { try { return new URL(c.url).hostname === 'api.github.com'; } catch (e) { return false; } }), 'aucun appel GitHub quand tout est frais');
  });
  await test('obs vieux (≥ 8 min) : un seul dispatch de race-control.yml sur main, source=horloge', async () => {
    const w = world({ updated: T0 - 8 * 60e3 }), r = await w.tick();
    assert.equal(r.decision, 'stale'); assert.equal(r.action, 'dispatched'); assert.equal(w.S.dispatches, 1);
    const d = w.S.calls.find(c => c.url.endsWith('/dispatches'));
    assert.equal(d.url, 'https://api.github.com/repos/iPoower/iPoower/actions/workflows/race-control.yml/dispatches');
    assert.equal(d.init.headers.authorization, 'Bearer ' + TOKEN); assert.deepEqual(JSON.parse(d.init.body), { ref: 'main', inputs: { source: 'horloge' } });
  });
  await test('obs absent, invalide ou injoignable : dispatch', async () => {
    for (const obsMode of ['missing', 'invalid', 'down']) {
      const w = world({ obsMode }), r = await w.tick();
      assert.equal(w.S.dispatches, 1, obsMode); assert.equal(r.decision, obsMode === 'invalid' ? 'invalid' : 'unreachable', obsMode);
    }
  });

  // — anti-tempête
  await test('retard : ticks chaque minute jusqu’au retour au frais, un seul dispatch', async () => {
    const w = world({ updated: T0 - 9 * 60e3 }), out = await w.minutes(8);
    assert.equal(w.S.dispatches, 1, 'dispatches : ' + w.S.dispatches);
    assert.equal(out[out.length - 1].decision, 'fresh', 'obs.json frais après le relais');
    assert(out.some(o => o.action === 'skipped' && /en cours|cooldown/.test(o.reason)), 'les ticks suivants sont retenus par la garde');
  });
  await test('3 h sans cron GitHub : le Worker seul maintient obs.json, un dispatch par épisode, jamais deux à moins de 6 min', async () => {
    const w = world({ updated: T0 - 9 * 60e3 }), out = await w.minutes(180), at = [];
    out.forEach((o, i) => { if (o.action === 'dispatched') at.push(i); });
    assert(at.every((m, k) => k === 0 || m - at[k - 1] >= W.COOLDOWN_MIN), 'écarts : ' + at.join(','));
    const staleTicks = out.filter(o => o.decision === 'stale').length, maxAge = Math.max(...out.map(o => o.age || 0));
    assert(maxAge < 13, 'âge maximal observé ' + maxAge.toFixed(1) + ' min'); assert(at.length >= 15 && at.length <= 20, at.length + ' dispatches en 3 h');
    console.log('   ↳ 3 h simulées : ' + at.length + ' dispatches, âge max ' + maxAge.toFixed(1) + ' min, ' + staleTicks + ' ticks « stale » sur 180');
  });
  await test('données revenues fraîches : plus aucun dispatch pendant 7 min', async () => {
    const w = world({ updated: T0 - 9 * 60e3 }); await w.minutes(6); const before = w.S.dispatches;
    w.S.updated = w.S.now; w.S.published.push({ at: w.S.now, updated: w.S.now });
    const out = await w.minutes(7);
    assert.equal(w.S.dispatches, before); assert(out.every(o => o.decision === 'fresh'));
  });
  await test('relais cassé (obs ne se rafraîchit jamais) : au plus un dispatch par période de garde, jamais de tempête', async () => {
    const w = world({ relayWorks: false }), out = await w.minutes(60);
    assert(w.S.dispatches >= 5 && w.S.dispatches <= Math.ceil(60 / W.COOLDOWN_MIN) + 1, 'dispatches en 60 min : ' + w.S.dispatches);
    assert(out.every(o => !o.error), 'aucune erreur');
  });
  await test('run du watchdog GitHub déjà en cours : aucun dispatch supplémentaire', async () => {
    const w = world({ updated: T0 - 12 * 60e3 }); w.S.runs.push({ wf: 'race-control-watchdog.yml', created: T0 - 20e3, status: 'in_progress', event: 'schedule' });
    const r = await w.tick();
    assert.equal(w.S.dispatches, 0); assert.equal(r.action, 'skipped'); assert.match(r.reason, /en cours/);
  });
  await test('run ancien (avant que les données vieillissent) : ignoré par la garde, dispatch', async () => {
    const w = world({ updated: T0 - 12 * 60e3 }); w.S.runs.push({ wf: 'race-control.yml', created: T0 - 6 * 60e3, status: 'completed', conclusion: 'success', event: 'schedule' });
    w.S.runs[0].created = T0 - 5 * 60e3 - (12 - 8) * 60e3 - 60e3;   // créé avant le passage à « dû »
    await w.tick(); assert.equal(w.S.dispatches, 1);
  });

  // — auto-réparation : run bloqué (incident du 7 octobre 2026)
  await test('run bloqué « waiting » depuis 25 min et données dues : annulé, puis relais relancé au tick suivant', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); w.S.runs.push({ wf: 'race-control-watchdog.yml', created: T0 - 25 * 60e3, status: 'waiting', event: 'push', stuck: true, id: 42 });
    const a = await w.tick(); assert.equal(a.action, 'cancelled'); assert.deepEqual(w.S.cancels, [42]); assert.equal(w.S.dispatches, 0);
    const c = w.S.calls.find(x => x.url.endsWith('/runs/42/cancel'));
    assert.equal(c.url, 'https://api.github.com/repos/iPoower/iPoower/actions/runs/42/cancel'); assert.equal(c.init.headers.authorization, 'Bearer ' + TOKEN);
    w.S.now += 60e3; const b = await w.tick(); assert.equal(b.action, 'dispatched'); assert.equal(w.S.dispatches, 1);
  });
  await test('run actif depuis moins de 20 min : jamais annulé (relais lent ou démarrage tardif)', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); w.S.runs.push({ wf: 'race-control.yml', created: T0 - 19 * 60e3, status: 'waiting', event: 'push', stuck: true });
    const r = await w.tick(); assert.equal(r.action, 'skipped'); assert.equal(w.S.cancels.length, 0);
  });
  await test('données fraîches : un run bloqué n’est pas touché (aucun appel GitHub)', async () => {
    const w = world({ updated: T0 - 2 * 60e3 }); w.S.runs.push({ wf: 'race-control-watchdog.yml', created: T0 - 90 * 60e3, status: 'waiting', stuck: true });
    await w.tick(); assert.equal(w.S.cancels.length, 0); assert(!w.S.calls.some(c => { try { return new URL(c.url).hostname === 'api.github.com'; } catch (e) { return false; } }));
  });
  await test('rejeu du 7 octobre : watchdog coincé juste après un relais → relais rétabli en moins de 25 min (au lieu de 1 h 36)', async () => {
    const w = world({ updated: T0 - 60e3 }); w.S.runs.push({ wf: 'race-control-watchdog.yml', created: T0, status: 'waiting', event: 'push', stuck: true });
    const out = await w.minutes(120), maxAge = Math.max(...out.map(o => o.age || 0));
    assert.equal(w.S.cancels.length, 1, 'une seule annulation'); assert(maxAge < 25, 'âge maximal ' + maxAge.toFixed(1) + ' min');
    assert(out.every(o => !o.error)); console.log('   ↳ incident rejoué : âge max ' + maxAge.toFixed(1) + ' min, ' + w.S.dispatches + ' dispatches en 2 h');
  });
  await test('annulation refusée par GitHub : erreur propre, sans secret, et aucun dispatch', async () => {
    const w = world({ updated: T0 - 30 * 60e3, cancelStatus: 403 }); w.S.runs.push({ wf: 'race-control-watchdog.yml', created: T0 - 40 * 60e3, status: 'waiting', stuck: true });
    await assert.rejects(w.tick(), e => /HTTP 403/.test(e.message) && !e.message.includes(TOKEN)); assert.equal(w.S.dispatches, 0);
    const o = JSON.parse(w.S.logs[w.S.logs.length - 1]); assert.equal(o.action, 'error'); assert.equal(o.status, 403);
  });

  // — run fantôme (incident du 7 décembre 2026) : « queued » plus de 24 h, annulation refusée (409), suppression refusée (403)
  const ghost = extra => ({ wf: 'race-control.yml', created: T0 - 24 * 3600e3, status: 'queued', event: 'workflow_dispatch', stuck: true, cancelStatus: 409, id: 47899916291, ...extra });
  await test('fantôme seul (annulation refusée 409) : ignoré, le relais est relancé dans le même tick', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); w.S.runs.push(ghost());
    const r = await w.tick(); assert.equal(r.action, 'dispatched'); assert.deepEqual(w.S.cancels, [47899916291]); assert.equal(w.S.dispatches, 1);
    const o = JSON.parse(w.S.logs[w.S.logs.length - 1]); assert.equal(o.action, 'dispatched');
  });
  await test('fantôme + vrai run coincé : le run coincé est annulé, le fantôme ignoré, relance au tick suivant', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); w.S.runs.push(ghost(), { wf: 'race-control-watchdog.yml', created: T0 - 40 * 60e3, status: 'waiting', stuck: true, id: 42 });
    const r = await w.tick(); assert.equal(r.action, 'cancelled'); assert.match(r.reason, /1 run bloqué .* annulé · 1 fantôme ignoré/); assert.equal(w.S.dispatches, 0);
    w.S.now += 60e3; const r2 = await w.tick(); assert.equal(r2.action, 'dispatched'); assert.equal(w.S.dispatches, 1);
  });
  await test('fantôme + relais déjà en file : pas de second dispatch (anti-tempête conservé)', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); w.S.runs.push(ghost(), { wf: 'race-control.yml', created: T0 - 10e3, status: 'queued', event: 'schedule' });
    const r = await w.tick(); assert.equal(r.action, 'skipped'); assert.equal(r.reason, 'relais déjà en cours'); assert.equal(w.S.dispatches, 0);
  });
  await test('autre refus que 409 (ex. 500) : toujours une erreur, aucun dispatch à l’aveugle', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); w.S.runs.push(ghost({ cancelStatus: 500 }));
    await assert.rejects(w.tick(), /HTTP 500/); assert.equal(w.S.dispatches, 0);
  });
  await test('rejeu du 7 décembre : fantôme présent 6 h → relais tenu à jour, sans erreur ni tempête', async () => {
    const w = world({ updated: T0 - 60e3 }); w.S.runs.push(ghost());
    const out = await w.minutes(360), maxAge = Math.max(...out.map(o => o.age || 0));
    assert(out.every(o => !o.error), 'aucune erreur'); assert(maxAge < 12, 'âge maximal ' + maxAge.toFixed(1) + ' min');
    assert(w.S.dispatches <= 360 / 8 + 1, w.S.dispatches + ' dispatches');
    console.log('   ↳ fantôme rejoué : âge max ' + maxAge.toFixed(1) + ' min, ' + w.S.dispatches + ' dispatches en 6 h, ' + w.S.cancels.length + ' tentatives d’annulation refusées');
  });
  await test('unkillable : retire seulement les runs refusés', async () => {
    assert.deepEqual(W.unkillable([{ id: 1 }, { id: 2 }, { id: 3 }], new Set([2])).map(r => r.id), [1, 3]);
  });

  // — horodatages futurs et runs sans publication (incident du 1er novembre 2026)
  // Scénarios rejouables sur un module donné (le vrai, puis des mutants) : renvoie le nom du premier scénario en défaut.
  async function clockSafe(M) {
    let failed = null;
    const check = (name, ok) => { if (!ok && !failed) failed = name; };
    const at = (wf, created, extra = {}) => ({ wf, created, status: 'completed', conclusion: 'success', event: 'workflow_dispatch', ...extra });
    const run = async (opts, runs) => {
      const w = world(opts); runs.forEach(r => w.S.runs.push(r));
      const r = await M.tick({ GH_TOKEN: TOKEN }, { fetchImpl: w.fetchImpl, now: w.S.now, log: () => {} }).catch(e => ({ error: e.message }));
      return { r, w };
    };
    check('runTime futur', M.runTime(new Date(T0 + 3600e3).toISOString(), T0) === T0 && M.runTime(new Date(T0 + 30e3).toISOString(), T0) === T0 + 30e3 &&
      M.runTime(new Date(T0 - 60e3).toISOString(), T0) === T0 - 60e3 && Number.isNaN(M.runTime('pas une date', T0)));
    // run différé (job relais sauté) daté +1 h : ne bloque pas
    let x = await run({ updated: T0 - 12 * 60e3, skewMs: 3600e3 }, [at('race-control.yml', T0 - 2 * 60e3, { deferred: true })]);
    check('différé futur', x.r.action === 'dispatched');
    // run différé à l'heure : ne compte pas dans le refroidissement
    x = await run({ updated: T0 - 12 * 60e3 }, [at('race-control-watchdog.yml', T0 - 2 * 60e3, { deferred: true })]);
    check('différé', x.r.action === 'dispatched');
    // run réussi mais données pas encore dues (étape Publier sautée) : ne compte pas
    x = await run({ updated: T0 - 12 * 60e3 }, [at('race-control.yml', T0 - 2 * 60e3, { pub: false })]);
    check('non dû', x.r.action === 'dispatched');
    // run qui a publié il y a 2 min : refroidissement conservé
    x = await run({ updated: T0 - 9 * 60e3 }, [at('race-control.yml', T0 - 60e3, { pub: true })]);
    check('publié', x.r.action === 'skipped' && /cooldown/.test(x.r.reason));
    // run publié daté +1 h : retient au plus COOLDOWN_MIN après le passage à « dû »
    x = await run({ updated: T0 - 9 * 60e3, skewMs: 3600e3 }, [at('race-control.yml', T0 - 60e3, { pub: true })]);
    check('publié futur récent', x.r.action === 'skipped');
    x = await run({ updated: T0 - 20 * 60e3, skewMs: 3600e3 }, [at('race-control.yml', T0 - 60e3, { pub: true })]);
    check('publié futur borné', x.r.action === 'dispatched');
    // run rouge récent : espacement anti-tempête conservé
    x = await run({ updated: T0 - 12 * 60e3 }, [at('race-control.yml', T0 - 2 * 60e3, { conclusion: 'failure', pub: false })]);
    check('échec', x.r.action === 'skipped' && /espacement|cooldown/.test(x.r.reason));
    // liste des jobs illisible : prudence, le run compte (comportement antérieur)
    x = await run({ updated: T0 - 12 * 60e3, jobsStatus: 403 }, [at('race-control.yml', T0 - 2 * 60e3, { deferred: true })]);
    check('jobs illisibles', x.r.action === 'skipped');
    // budget : au plus MAX_JOB_LOOKUPS appels jobs ; aucun si un run est actif ou si obs.json est frais
    x = await run({ updated: T0 - 12 * 60e3 }, Array.from({ length: 5 }, (_, i) => at(i % 2 ? 'race-control.yml' : 'race-control-watchdog.yml', T0 - (i + 1) * 30e3, { deferred: true })));
    check('budget', x.w.S.jobCalls === 3 && x.r.action === 'skipped');
    x = await run({ updated: T0 - 12 * 60e3 }, [at('race-control.yml', T0 - 2 * 60e3, { deferred: true }), at('race-control-watchdog.yml', T0 - 10e3, { status: 'in_progress', conclusion: null })]);
    check('actif', x.w.S.jobCalls === 0 && x.r.action === 'skipped');
    x = await run({ updated: T0 - 2 * 60e3 }, [at('race-control.yml', T0 - 60e3, { deferred: true })]);
    check('frais', x.w.S.jobCalls === 0 && !x.w.S.calls.some(c => { try { return new URL(c.url).hostname === 'api.github.com'; } catch (e) { return false; } }));
    return failed;
  }
  await test('horodatage futur, runs différés ou non dus : l’horloge n’est plus bloquée ; publiés, rouges et inconnus comptent', async () => {
    assert.equal(await clockSafe(W), null);
  });
  await test('contre-tests (mutations de clock.mjs) : chaque protection retirée fait échouer un scénario', async () => {
    const src = fs.readFileSync(path.join(__dirname, '../tools/relay-clock/clock.mjs'), 'utf8');
    for (const [from, to] of [
      ['return t > now + SKEW_TOLERANCE_MS ? now : t;', 'return t;'],
      ["r.conclusion === 'success' && r.published !== false && inCooldown", "r.conclusion === 'success' && inCooldown"],
      ['if (Date.parse(r.created_at) > now + SKEW_TOLERANCE_MS) return staleSince != null && now < staleSince + COOLDOWN_MIN * 60e3;', 'if (Date.parse(r.created_at) > now + SKEW_TOLERANCE_MS) return true;'],
      ["if (recent.some(r => r.conclusion !== 'success')) return { go: false, reason: 'espacement : run récent sans succès' };", ''],
      ['if (!r.ok) return null;', 'if (!r.ok) return false;'],
      ['.slice(0, MAX_JOB_LOOKUPS);', ';'],
      ["if (priv[0].status === 'completed' && priv[0].conclusion === 'skipped') return false;", ''],
      ["return pub[0].conclusion === 'success' ? true : pub[0].conclusion === 'skipped' ? false : null;", 'return true;']]) {
      assert.equal(src.split(from).length, 2, 'mutation introuvable : ' + from);
      const M = await import('data:text/javascript;base64,' + Buffer.from(src.replace(from, to)).toString('base64'));
      assert.notEqual(await clockSafe(M), null, 'mutation non détectée : ' + from);
    }
  });
  await test('rejeu du 1er novembre : horodatages +1 h et CI en cours 20 min sans SHA vert → relais rétabli dès la fin de la CI', async () => {
    const replay = async M => {
      const w = world({ updated: T0 - 9 * 60e3, skewMs: 3600e3, deferUntil: T0 + 20 * 60e3 }), out = [];
      for (let i = 0; i < 90; i++) { out.push(await M.tick({ GH_TOKEN: TOKEN }, { fetchImpl: w.fetchImpl, now: w.S.now, log: () => {} }).catch(e => ({ error: e.message }))); w.S.now += 60e3; }
      return { maxAge: Math.max(...out.map(o => o.age || 0)), dispatches: w.S.dispatches, errors: out.filter(o => o.error).length, jobCalls: w.S.jobCalls };
    };
    const after = await replay(W);
    assert.equal(after.errors, 0); assert(after.maxAge < 35, 'âge maximal ' + after.maxAge.toFixed(1) + ' min');
    assert(after.dispatches <= 20, after.dispatches + ' dispatches en 90 min');
    // Ancienne garde (tout run récent compte, sans borne pour les dates futures) : l'horloge restait bloquée ~1 h.
    const src = fs.readFileSync(path.join(__dirname, '../tools/relay-clock/clock.mjs'), 'utf8');
    const old = src.replace("r.conclusion === 'success' && r.published !== false && inCooldown", "r.conclusion === 'success' && inCooldown")
      .replace('if (Date.parse(r.created_at) > now + SKEW_TOLERANCE_MS) return staleSince != null && now < staleSince + COOLDOWN_MIN * 60e3;', 'if (Date.parse(r.created_at) > now + SKEW_TOLERANCE_MS) return true;');
    const before = await replay(await import('data:text/javascript;base64,' + Buffer.from(old).toString('base64')));
    assert(before.maxAge > 60, 'ancienne garde : âge maximal ' + before.maxAge.toFixed(1) + ' min');
    console.log(`   ↳ 1er novembre rejoué : âge max ${after.maxAge.toFixed(1)} min (ancienne garde ${before.maxAge.toFixed(1)} min), ${after.dispatches} dispatches, ${after.jobCalls} appels jobs en 90 min`);
  });

  // — pannes et sécurité
  await test('panne GitHub au dispatch (401/403/404/422/500) : erreur propre, sans secret', async () => {
    for (const status of [401, 403, 404, 422, 500]) {
      const w = world({ updated: T0 - 30 * 60e3, dispatchStatus: status });
      await assert.rejects(w.tick(), e => new RegExp('HTTP ' + status).test(e.message) && !e.message.includes(TOKEN));
    }
  });
  await test('liste des runs indisponible : erreur propre et AUCUN dispatch (pas de tempête à l’aveugle)', async () => {
    const w = world({ updated: T0 - 30 * 60e3, runsStatus: 503 });
    await assert.rejects(w.tick(), /HTTP 503/); assert.equal(w.S.dispatches, 0);
  });
  await test('secret GH_TOKEN absent : erreur explicite, aucun appel réseau', async () => {
    const calls = [], logs = []; await assert.rejects(W.tick({}, { fetchImpl: async u => { calls.push(u); }, now: T0, log: l => logs.push(l) }), /GH_TOKEN/); assert.equal(calls.length, 0);
    // vécu en production : secret placé dans les variables de build → l'exception seule ne disait rien dans Workers Logs
    assert.equal(logs.length, 1, 'une ligne de journal lisible'); const o = JSON.parse(logs[0]);
    assert.equal(o.action, 'error'); assert.match(o.reason, /GH_TOKEN absent/); assert.equal(o.decision, null);
  });
  await test('lecture d’obs.json sans jeton ni cache CDN', async () => {
    const w = world({ updated: T0 - 30 * 60e3 }); await w.tick();
    const read = w.S.calls.find(c => c.url.startsWith(W.OBS_URL));
    assert.equal(read.url, W.OBS_URL + '?t=' + T0); assert(!JSON.stringify(read.init).includes(TOKEN));
  });
  await test('journal : une ligne JSON par tick, sans jeton, URL, coordonnées ni contenu d’obs.json', async () => {
    const w = world({ updated: T0 - 9 * 60e3 }); await w.minutes(12);
    const w2 = world({ updated: T0 - 30 * 60e3, dispatchStatus: 403 }); await w2.minutes(1);
    const all = [...w.S.logs, ...w2.S.logs];
    assert(all.length >= 12, 'au moins un journal par tick');
    for (const l of all) {
      const o = JSON.parse(l);
      assert.deepEqual(Object.keys(o).filter(k => !['t', 'decision', 'age_min', 'action', 'reason', 'status'].includes(k)), [], l);
      assert(!l.includes(TOKEN) && !/https?:|49\.97|2\.69|LFAQ|morning|stations/.test(l), l);
    }
  });

  // — configuration de production
  await test('point d’entrée Cloudflare : worker.mjs n’exporte que default (workerd refuse les exports nommés non gestionnaires)', async () => {
    const src = fs.readFileSync(path.join(__dirname, '../tools/relay-clock/worker.mjs'), 'utf8');
    assert(!/^export\s+(?!default\b)/m.test(src), 'export nommé interdit dans worker.mjs');
    assert.match(fs.readFileSync(path.join(__dirname, '../tools/relay-clock/wrangler.toml'), 'utf8'), /^main = "worker\.mjs"$/m);
  });
  await test('wrangler.toml : cron chaque minute, Workers Logs activés, aucun secret', async () => {
    const t = fs.readFileSync(path.join(__dirname, '../tools/relay-clock/wrangler.toml'), 'utf8');
    assert.match(t, /crons = \["\* \* \* \* \*"\]/); assert.match(t, /\[observability\][^[]*enabled = true/);
    assert(!/GH_TOKEN\s*=|ghp_|github_pat_/.test(t), 'aucun secret dans wrangler.toml');
  });
  await test('workflow : même seuil (8 min), source=horloge soumise au contrôle de fraîcheur, source visible dans le nom du run', async () => {
    const wf = fs.readFileSync(path.join(__dirname, '../.github/workflows/race-control.yml'), 'utf8');
    assert.match(wf, /relay-data\.js due relay-data 8/); assert.equal(W.DUE_MIN, 8);
    // La fraîcheur a quitté le script inline : contrôler le vrai lecteur de
    // données, aux deux côtés du seuil, sans retirer le contrôle de l'horloge.
    const { due } = require('../tools/relay-data');
    const d = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'rc-relay-age-'));
    try {
      fs.writeFileSync(path.join(d, 'obs.json'), JSON.stringify({ updated: new Date(T0 - 7.99 * 60000).toISOString() }));
      assert.equal(due(d, W.DUE_MIN, false, T0), false);
      fs.writeFileSync(path.join(d, 'obs.json'), JSON.stringify({ updated: new Date(T0 - 8 * 60000).toISOString() }));
      assert.equal(due(d, W.DUE_MIN, false, T0), true);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
    assert.match(wf, /github\.event\.inputs\.source != 'horloge'/);
    assert.match(wf, /^run-name: .*inputs\.source/m); assert.match(wf, /concurrency:\s*\n\s*group: race-control-relay/);
  });

  // — alerte de secours (outage-alert.mjs) : indépendante de GitHub Actions, sans stockage, sans donnée personnelle
  const A = await import(path.join(__dirname, '../tools/relay-clock/outage-alert.mjs'));
  const TOPIC = 'sujet-ntfy-de-test-uniquement';
  // Rejoue une suite de ticks (une par minute, heure planifiée) contre un obs.json figé à `updated` ; renvoie les alertes envoyées.
  async function replay({ updated, from, to, env = {}, obsMode = 'ok', ntfyStatus = 200, rereadMode }) {
    const sent = [], logs = [];
    const obsFor = mode => mode === 'down' ? undefined : mode === 'invalid' ? null : { updated: new Date(updated).toISOString(), stations: { LFAQ: { lat: 49.9715, lon: 2.6976 } } };
    const fetchImpl = async (url, init = {}) => {
      assert.equal(url, A.NTFY_URL); assert.equal(init.method, 'POST');
      sent.push(JSON.parse(init.body)); return { ok: ntfyStatus < 300, status: ntfyStatus };
    };
    let rereads = 0;
    for (let now = from; now <= to; now += 60e3) {
      await A.outageAlert({ NTFY_TOPIC: TOPIC, ...env }, { obs: obsFor(obsMode), now, fetchImpl, log: l => logs.push({ now, l }),
        reread: async () => { rereads++; return obsFor(rereadMode || obsMode); } }).catch(e => logs.push({ now, error: e.message }));
    }
    return { sent, logs, rereads };
  }
  const at = s => Date.parse(s);
  await test('alerte : réglages par défaut (semaine 05:00–09:30), valeurs invalides ramenées au défaut, lien https seulement', async () => {
    assert.deepEqual(A.alertConfig({}), { start: 300, end: 570, everyDay: false, click: null });
    assert.deepEqual(A.alertConfig({ ALERT_WINDOW: '06:15-08:00', ALERT_DAYS: 'Tous', ALERT_CLICK: 'https://exemple.test/rc/' }),
      { start: 375, end: 480, everyDay: true, click: 'https://exemple.test/rc/' });
    for (const w of ['9:30-05:00', '25:00-26:00', '05h00-09h30', '', 'n importe quoi']) assert.deepEqual(A.alertConfig({ ALERT_WINDOW: w }).start, 300, w);
    assert.equal(A.alertConfig({ ALERT_CLICK: 'http://exemple.test/' }).click, null);
    assert.equal(A.alertConfig({ ALERT_CLICK: 'javascript:alert(1)' }).click, null);
  });
  await test('alerte : heure de Paris, hiver comme été', async () => {
    assert.deepEqual(A.parisClock(at('2026-11-11T20:10:00Z')), { weekday: true, min: 21 * 60 + 10, hhmm: '21h10' });
    assert.deepEqual(A.parisClock(at('2026-07-06T03:00:00Z')), { weekday: true, min: 5 * 60, hhmm: '05h00' });
    assert.equal(A.parisClock(at('2026-11-14T06:00:00Z')).weekday, false);
  });
  await test('alerte : rejeu du 11 novembre (relais figé à 21h09, panne GitHub 54 min) → une seule alerte, discrète, à 21h40', async () => {
    const r = await replay({ updated: at('2026-11-11T20:09:03Z'), from: at('2026-11-11T20:10:00Z'), to: at('2026-11-11T21:04:00Z') });
    assert.equal(r.sent.length, 1);
    const m = r.sent[0];
    assert.equal(m.topic, TOPIC); assert.equal(m.priority, 2);
    assert.equal(m.title, '⚠️ Race Control : relais en panne depuis 21h09');
    assert.match(m.message, /depuis 30 min\./); assert.match(m.message, /verglas et brouillard ne partent plus/);
    const sentAt = r.logs.find(x => x.l && JSON.parse(x.l).alert).now; assert.equal(sentAt, at('2026-11-11T20:40:00Z'));
  });
  await test('alerte : panne commencée la nuit → message discret puis 3 rappels prioritaires avant le départ (05h00, 06h30, 08h00)', async () => {
    const r = await replay({ updated: at('2026-11-12T01:00:00Z'), from: at('2026-11-12T01:01:00Z'), to: at('2026-11-12T09:00:00Z') });
    assert.deepEqual(r.sent.map(m => m.priority), [2, 4, 4, 4]);
    const times = r.logs.filter(x => x.l && JSON.parse(x.l).alert).map(x => A.parisClock(x.now).hhmm);
    assert.deepEqual(times, ['02h30', '05h00', '06h30', '08h00']);
    assert.match(r.sent[3].message, /depuis 6 h 00\./);
  });
  await test('alerte : panne pendant la fenêtre → priorité haute dès 30 min ; heure d\'été respectée', async () => {
    const r = await replay({ updated: at('2026-07-06T04:12:00Z'), from: at('2026-07-06T04:13:00Z'), to: at('2026-07-06T08:00:00Z') });
    const times = r.logs.filter(x => x.l && JSON.parse(x.l).alert).map(x => A.parisClock(x.now).hhmm);
    assert.deepEqual(times, ['06h42', '08h00']); assert.deepEqual(r.sent.map(m => m.priority), [4, 4]);
  });
  await test('alerte : week-end → pas de rappel par défaut ; ALERT_DAYS=tous les active', async () => {
    const base = { updated: at('2026-11-14T01:00:00Z'), from: at('2026-11-14T01:01:00Z'), to: at('2026-11-14T09:00:00Z') };
    assert.equal((await replay(base)).sent.length, 1);
    assert.equal((await replay({ ...base, env: { ALERT_DAYS: 'tous' } })).sent.length, 4);
  });
  await test('alerte : relais en bonne santé (publication toutes les 10 min) → aucun message, même pendant la fenêtre', async () => {
    let n = 0;
    for (let now = at('2026-11-12T03:00:00Z'); now <= at('2026-11-12T09:00:00Z'); now += 60e3) {
      const updated = now - (now % 600e3) - 30e3;
      const r = await A.outageAlert({ NTFY_TOPIC: TOPIC }, { obs: { updated: new Date(updated).toISOString() }, now, fetchImpl: async () => { n++; return { status: 200 }; }, log: () => {} });
      assert.equal(r.alert, null);
    }
    assert.equal(n, 0);
  });
  await test('alerte : obs.json inaccessible → seulement aux minutes de rappel, après une seconde lecture qui confirme', async () => {
    const win = { updated: 0, from: at('2026-11-12T03:30:00Z'), to: at('2026-11-12T08:59:00Z') };
    const down = await replay({ ...win, obsMode: 'down' });
    assert.equal(down.sent.length, 3); assert.equal(down.rereads, 3);
    assert(down.sent.every(m => m.title === '⚠️ Race Control : données météo inaccessibles' && m.priority === 4));
    const blip = await replay({ updated: at('2026-11-12T03:55:00Z'), from: at('2026-11-12T03:56:00Z'), to: at('2026-11-12T04:20:00Z'), obsMode: 'down', rereadMode: 'ok' });
    assert.equal(blip.rereads, 1); assert.equal(blip.sent.length, 0, 'incident passager de Pages à 05h00, données fraîches : aucune fausse alerte');
    const night = await replay({ updated: 0, from: at('2026-11-12T00:00:00Z'), to: at('2026-11-12T03:59:00Z'), obsMode: 'invalid' });
    assert.equal(night.sent.length, 0); assert.equal(night.rereads, 0);
  });
  await test('alerte : sans NTFY_TOPIC → désactivée, aucun appel réseau', async () => {
    let n = 0;
    const r = await A.outageAlert({}, { obs: { updated: new Date(at('2026-11-12T04:30:00Z')).toISOString() }, now: at('2026-11-12T05:00:00Z'),
      fetchImpl: async () => { n++; return { status: 200 }; }, log: () => {} });
    assert.equal(n, 0); assert.match(r.reason, /désactivée/);
  });
  await test('alerte : confidentialité — ni lieu ni coordonnée dans le message, sujet jamais journalisé, refus ntfy visible', async () => {
    const r = await replay({ updated: at('2026-11-12T01:00:00Z'), from: at('2026-11-12T01:01:00Z'), to: at('2026-11-12T09:00:00Z'), env: { ALERT_CLICK: 'https://exemple.test/rc/' } });
    for (const m of r.sent) {
      assert.deepEqual(Object.keys(m).sort(), ['click', 'message', 'priority', 'tags', 'title', 'topic']);
      assert(!/LFAQ|49\.97|2\.69|lat|lon/.test(m.title + m.message), 'aucune donnée de lieu');
    }
    const ko = await replay({ updated: at('2026-11-11T20:09:03Z'), from: at('2026-11-11T20:40:00Z'), to: at('2026-11-11T20:40:00Z'), ntfyStatus: 500 });
    assert(ko.logs.some(x => /ntfy : HTTP 500/.test(x.error || '')), 'refus ntfy : invocation en échec');
    const leak = []; await A.outageAlert({ NTFY_TOPIC: TOPIC }, { obs: { updated: '2026-11-11T20:09:03Z' }, now: at('2026-11-11T20:40:00Z'), log: l => leak.push(l),
      fetchImpl: async () => { throw new Error('réseau coupé pendant l envoi vers ' + TOPIC); } }).catch(() => {});
    assert.equal(leak.length, 1); assert(!leak[0].includes(TOPIC) && leak[0].includes('***'), 'sujet masqué même dans une erreur réseau');
    for (const x of [...r.logs, ...ko.logs]) {
      const s = x.l || x.error; assert(!s.includes(TOPIC), 'sujet ntfy absent des journaux');
      if (x.l) assert.deepEqual(Object.keys(JSON.parse(x.l)), ['t', 'alert', 'priority', 'status', 'reason']);
    }
  });
  await test('worker : API GitHub en panne → le chien de garde échoue, l\'alerte de secours part quand même (une seule lecture d\'obs.json)', async () => {
    const realFetch = globalThis.fetch, realLog = console.log, calls = [];
    const now = at('2026-11-11T20:40:00Z');
    globalThis.fetch = async (url, init = {}) => {
      calls.push(String(url).split('?')[0]);
      if (String(url).startsWith(W.OBS_URL)) return { ok: true, status: 200, json: async () => ({ updated: '2026-11-11T20:09:03.024Z' }) };
      if (String(url).startsWith('https://api.github.com/')) return { ok: false, status: 503, json: async () => ({}) };
      if (url === A.NTFY_URL) return { ok: true, status: 200 };
      return { ok: false, status: 404, json: async () => ({}) };
    };
    console.log = () => {};
    const realNow = Date.now; Date.now = () => now + 2e3;
    try {
      const worker = (await import(path.join(__dirname, '../tools/relay-clock/worker.mjs'))).default;
      await assert.rejects(worker.scheduled({ scheduledTime: now }, { GH_TOKEN: TOKEN, NTFY_TOPIC: TOPIC }, {}), /Liste des runs indisponible/);
    } finally { globalThis.fetch = realFetch; console.log = realLog; Date.now = realNow; }
    assert.equal(calls.filter(u => u === W.OBS_URL).length, 1, 'obs.json lu une seule fois');
    assert.equal(calls.filter(u => u === A.NTFY_URL).length, 1, 'alerte envoyée malgré la panne GitHub');
  });

  // — mesure de fraîcheur
  await test('heure de Paris : semaine et minute locale, été comme hiver', async () => {
    assert.deepEqual(parisMinute(Date.parse('2026-10-05T05:00:00Z')), { weekday: true, min: 7 * 60 });
    assert.deepEqual(parisMinute(Date.parse('2026-12-07T05:00:00Z')), { weekday: true, min: 6 * 60 });
    assert.equal(parisMinute(Date.parse('2026-10-04T05:00:00Z')).weekday, false);
  });
  await test('relais toutes les 10 min : matinée 100 % fraîche ; trou de 3 h détecté', async () => {
    const from = Date.parse('2026-10-05T00:00:00Z'), to = Date.parse('2026-10-05T10:00:00Z');
    const times = []; for (let t = from - 600e3; t < to; t += 600e3) times.push(t);
    const r = freshness(times, from, to); assert.equal(r.p50, 10); assert.equal(r.morningFresh, 1);
    const g = freshness([Date.parse('2026-10-05T03:00:00Z'), Date.parse('2026-10-05T06:00:00Z')], from, to);
    assert.equal(g.max, 180); assert(g.morningFresh < 0.2);
  });
  console.log(count + '/' + count + ' scénarios OK');
})().catch(e => { console.error('❌', e && e.stack || e); process.exit(1); });
