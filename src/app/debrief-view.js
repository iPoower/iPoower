// @include app/journey-replay-view.js
/* Arrivée et débrief : même transaction canonique pour les quatre onglets. */
function debriefDeparture(t, s) {
  if (DEMO.on || !window.TWRC_VAULT || window.TWRC_VAULT.mode !== 'vault' || window.TWRC_VAULT.journalNeedsRecovery) return;
  const car = labCar(), seq = t.seq || [], hours = seq.map(q => q.hs && q.hs[q.i]).filter(Boolean);
  const sources = [
    ...Object.values(M).filter(Boolean).map(m => ({ m, at: RAW[m.id] && RAW[m.id].t })),
    ...Object.entries(MIDM).filter(([, m]) => m).map(([id, m]) => ({ m, at: MIDP[id] && MIDP[id].t })),
    ...Object.values(CALM).map(c => ({ m: c.m, at: c.t })),
    ...Object.values(LEGM).flatMap(c => (c.models || []).map(m => ({ m, at: c.t })))
  ];
  const fetched = seq.map(q => sources.find(c => c.m && c.m.hs === q.hs && Number.isFinite(c.at)));
  const fetchedAt = fetched.length && fetched.every(Boolean) ? Math.min(...fetched.map(c => c.at)) : null;
  const flags = new Set();
  seq.forEach(q => {
    const x = q.hs && q.hs[q.i]; if (!x) return;
    if ((x.Pl ?? x.P ?? 0) >= 0.1) flags.add('rain');
    const saturated = Number.isFinite(x.RH) && x.RH >= ROAD_POLICY.humidRH
      && (x.Td == null || Number.isFinite(x.T) && x.T - x.Td < ROAD_POLICY.humidSpreadC);
    if (roadWet(q.hs, q.i) || saturated) flags.add('wet');
    if (x.vis != null && x.vis < 1000 || [45, 48].includes(x.code)) flags.add('fog');
    if ((x.snow || 0) > 0.05 || [71, 73, 75, 77, 85, 86].includes(x.code)) flags.add('snow');
    if (x.ice && x.ice.level >= 1 || [56, 57, 66, 67].includes(x.code)) flags.add('ice');
  });
  let evidence = null;
  const ev = EV_FLAG() === 'on' && evInput();
  if (ev && ev.tripKey === t.key) {
    const r = evidenceEngine(ev);
    if (r) {
      if (r.worst.lv >= 1) flags.add('fog');
      evidence = { fogLevel: r.worst.lv, trust: EV_TRUST[r.worst.trust],
        proofs: r.worst.ev.filter(e => e.dir === '+').map(e => e.text).slice(0, 4), contradiction: !!r.contradiction };
    }
  }
  let thermal = null;
  const r = tripLab(t, car), row = r && r.trip && r.trip.rows[r.trip.rows.length - 1];
  if (row && r.confidence) thermal = { s: row.s, range: row.range, conf: r.confidence.level };
  const verdict = t.res && t.res.find(r => car && r.c.id === car.id);
  USER_STORE.state.debrief = Debrief.begin(USER_STORE.state.debrief, { key: t.key, at: s.at,
    name: t.name, from: t.from, to: t.to, carId: car && car.id, car: car && (car.short || car.name),
    prediction: { known: hours.length === seq.length && hours.length > 0, conditions: [...flags], fetchedAt,
      offline: offlineNow(), verdict: verdict ? LV[verdict.w.level].name : '', thermal, evidence } });
}
function journalWritable(notify = true) {
  const VS = window.TWRC_VAULT;
  if (!VS || VS.mode !== 'vault' || VS.journalNeedsRecovery) {
    window.TWRC_JOURNAL_REFUSED = true;
    if (notify) window.alert('Avant de modifier le journal : exporte la copie de récupération dans les paramètres, puis rouvre ce fichier pour la vérifier.');
    return false;
  }
  return true;
}
function closeTrip(t, how = 'confirmé') {
  const record = journalWritable(false);
  return appAction(() => {
    if (DEMO.on || !t || !t.key || !['auto', 'confirmé'].includes(how)) return null;
    const prior = USER_STORE.state.debrief.entries.find(e => e.key === t.key && !e.cancelledAt);
    if (LIVE.done[t.key] && prior) return prior;
    const at = Date.now(), active = LIVE.key === t.key;
    const snapshot = USER_STORE.state.debrief.active;
    const vehicle = snapshot && snapshot.key === t.key ? S.cars.find(c => c.id === snapshot.carId) : labCar();
    const fin = active && LIVE.phase === 'active' && vehicle ? labThermTick(true, vehicle) : null;
    const d = fin && fin.inp.drive, r = fin && fin.r;
    const end = d && r ? { thermal: { s: r.thermal.s, range: r.thermal.range, conf: r.confidence.level }, km: d.km, kmSrc: d.kmSrc } : null;
    // Une arrivée déclarée après coup n'invente ni départ réel ni bilan thermique.
    TRIPEND = d && r ? { key: t.key, carId: vehicle.id, at, name: t.name || '', km: d.km, kmSrc: d.kmSrc,
      min: Math.round((at - d.startTs) / 60e3), range: r.thermal.range, state: r.thermal.state, conf: r.confidence.level } : null;
    if (record) USER_STORE.state.debrief = Debrief.close(USER_STORE.state.debrief, { key: t.key, how,
      name: t.name, from: t.from, to: t.to, end }, at);
    liveDonePersist(t.key, how); LIVE.lastDone = { key: t.key, name: t.name || '', at };
    returnHomeClear(t.key); appArrival(t, how, at);
    if (active) liveReset('arrivé'); else LIVE.done[t.key] = 'arrivé';
    if (TRIPPREVIEW.key === t.key) tripPreviewReset();
    const saved = USER_STORE.state.debrief.entries.find(e => e.key === t.key);
    // Sollicitation unique à l'arrivée, jamais reconstituée au rendu ou au rechargement.
    // Une deuxième arrivée pendant un formulaire n'en ouvre pas un autre en cascade.
    if (!prior && saved && !USER_STORE.state.debrief.quietUntil && !DEBRIEF_FORM &&
      !Debrief.possibleDuplicates(USER_STORE.state.debrief, at).includes(t.key))
      DEBRIEF_FORM = debriefFormFor(saved);
    return saved;
  });
}
let DEBRIEF_FORM = null;
// Arrivée annulée puis reconfirmée : le débrief déjà saisi est proposé dans le formulaire ; seul « Enregistrer » le valide.
function debriefFormFor(e) {
  const f = e.feedback || Debrief.undoneFeedback(USER_STORE.state.debrief, e.key);
  return { key: e.key, conditions: f ? f.conditions.slice() : null, grip: f ? f.grip : 'unknown', field: f && f.field ? { ...f.field } : {}, ...(f && !e.feedback ? { recalled: f.at } : {}) };
}
let DEBRIEF_PENDING = false;
const DEBRIEF_COMPARE = { pending: 'Retour à renseigner', unknown: 'Prévision non comparable', match: 'Concordant',
  missed: 'Phénomène non annoncé', unused: 'Alerte non rencontrée', mixed: 'Écart mixte' };
const debriefConditions = xs => xs.length ? xs.map(k => Debrief.LABELS[k]).join(' · ') : 'Aucun de ces phénomènes';
function debriefSummary(e) {
  const time = at => new Date(at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<p class="sub">${esc(e.from || 'Origine non renseignée')} → ${esc(e.to || 'Destination')} · arrivée ${time(e.at)} (${e.how === 'auto' ? 'GPS' : 'confirmée'})${e.start ? ' · ' + Math.round((e.at - e.start.at) / 60e3) + ' min depuis le départ' : ' · départ réel non renseigné'}</p>`;
}
function debriefDetails(e) {
  const p = e.start && e.start.prediction, cmp = Debrief.compare(e);
  const therm = v => `${v.range[0]} à ${v.range[1]} °C · ${TL_STATES[v.s].toLowerCase()} · confiance ${v.conf}`;
  return `${debriefSummary(e)}
    <dl class="debrief-facts">${e.start && e.start.car ? `<div><dt>Voiture au départ</dt><dd>${esc(e.start.car)}</dd></div>` : ''}<div><dt>Prévision au départ</dt><dd>${p && p.known ? esc(debriefConditions(p.conditions)) : 'Non disponible'}${p && p.verdict ? ' · verdict pneus : ' + esc(p.verdict) : ''}</dd></div>
    ${p ? `<div><dt>Données au départ</dt><dd>${p.fetchedAt ? 'Récupérées ' + Math.max(0, Math.round((e.start.at - p.fetchedAt) / 60e3)) + ' min avant le départ' : 'Âge non disponible'}${p.offline ? ' · hors ligne' : ''}</dd></div>` : ''}
    ${p && p.evidence ? `<div><dt>Preuves brouillard au départ</dt><dd>${['Risque faible', 'Brume possible', 'Risque élevé', 'Brouillard dense possible'][p.evidence.fogLevel]}${p.evidence.trust ? ' · confiance locale ' + p.evidence.trust : ''}${p.evidence.proofs.length ? ' · ' + esc(p.evidence.proofs.join(' · ')) : ''}${p.evidence.contradiction ? ' · contradiction détectée' : ''}</dd></div>` : ''}
    ${e.feedback ? `<div><dt>Rencontré sur la route</dt><dd>${esc(debriefConditions(e.feedback.conditions))}</dd></div><div><dt>Adhérence ressentie</dt><dd>${esc({ normal: 'Habituelle', reduced: 'Moins bonne', slip: 'Glissement ressenti', unknown: 'Non évaluée' }[e.feedback.grip])}</dd></div>` : ''}
    ${debriefFieldText(e) ? `<div><dt>Relevé terrain GPS</dt><dd data-dv-field="1">${esc(debriefFieldText(e))}</dd></div>` : ''}
    ${p && p.thermal ? `<div><dt>Thermique prévue à l’arrivée</dt><dd>${esc(therm(p.thermal))}</dd></div>` : ''}
    ${e.end && e.end.thermal ? `<div><dt>Thermique estimée à l’arrivée</dt><dd>${esc(therm(e.end.thermal))}${e.end.km != null ? ' · ' + f1(e.end.km) + ' km (' + (e.end.kmSrc === 'route' ? 'itinéraire' : 'estimés') + ')' : ''}</dd></div>` : ''}</dl>
    ${e.feedback ? `<p class="debrief-result"><b>${DEBRIEF_COMPARE[cmp.kind]}</b>${cmp.missed.length ? ' · rencontré sans annonce : ' + esc(debriefConditions(cmp.missed)) : ''}${cmp.unused.length ? ' · annoncé sans rencontre : ' + esc(debriefConditions(cmp.unused)) : ''}</p>` : ''}`;
}
function debriefOpen(key) {
  if (DEBRIEF_PENDING) return;
  const e = USER_STORE.state.debrief.entries.find(e => e.key === key); if (!e) return;
  DEBRIEF_FORM = debriefFormFor(e);
  renderDebrief(); $('#secDebrief').scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
}
function debriefPick(kind, value) {
  if (!DEBRIEF_FORM || DEBRIEF_PENDING) return;
  if (kind === 'condition') {
    if (value === 'normal') DEBRIEF_FORM.conditions = [];
    else if (Debrief.CONDITIONS.includes(value)) {
      const selected = DEBRIEF_FORM.conditions || [];
      DEBRIEF_FORM.conditions = selected.includes(value) ? selected.filter(k => k !== value) : [...selected, value];
    }
  } else if (['normal', 'reduced', 'slip', 'unknown'].includes(value)) DEBRIEF_FORM.grip = value;
  renderDebrief();
}
// Relevé terrain du GPS (gel des fonctions GPS, docs/GPS_ASSEZ_BON.md) : compteurs par paliers d'une unité, batterie saisie en %.
const DEBRIEF_FIELD = [['wrong', 'Consignes fausses'], ['late', 'Annonces trop tardives'], ['loss', 'Pertes du GPS']];
function debriefField(k, d) {
  if (!DEBRIEF_FORM || DEBRIEF_PENDING || !DEBRIEF_FIELD.some(x => x[0] === k) || !(d === 1 || d === -1)) return;
  const f = DEBRIEF_FORM.field || (DEBRIEF_FORM.field = {}), v = Number.isInteger(f[k]) ? f[k] : 0;
  f[k] = Math.max(0, Math.min(99, v + d)); renderDebrief();
}
if (typeof document !== 'undefined') document.addEventListener('input', e => {   // absent hors navigateur (tests du coffre)
  const t = e.target; if (!t || !t.dataset || !t.dataset.debriefBat || !DEBRIEF_FORM) return;
  const v = t.value.trim() === '' ? null : Number(t.value), k = t.dataset.debriefBat === 'start' ? 'batStart' : 'batEnd';
  (DEBRIEF_FORM.field || (DEBRIEF_FORM.field = {}))[k] = Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;
});
function debriefFieldText(e) {
  const f = e && e.feedback && e.feedback.field; if (!f) return '';
  const n = (v, one, many) => v == null ? null : v + ' ' + (v > 1 ? many : one), rate = Debrief.batteryRate(e);
  return [n(f.wrong, 'consigne fausse', 'consignes fausses'), n(f.late, 'annonce trop tardive', 'annonces trop tardives'), n(f.loss, 'perte du GPS', 'pertes du GPS'),
    f.batStart != null || f.batEnd != null ? 'batterie ' + (f.batStart != null ? f.batStart + ' %' : '?') + ' → ' + (f.batEnd != null ? f.batEnd + ' %' : '?') + (rate != null ? ' (' + String(rate).replace('.', ',') + ' %/h)' : '') : null].filter(Boolean).join(' · ');
}
async function debriefCommit(change) {
  if (!DEBRIEF_FORM || DEBRIEF_PENDING || !journalWritable()) return;
  const form = DEBRIEF_FORM;
  DEBRIEF_PENDING = true; renderDebrief();
  try {
    appAction(() => { USER_STORE.state.debrief = change(USER_STORE.state.debrief, form); });
    const VS = window.TWRC_VAULT;
    await VS.flush();
    if (USER_STORE.durability().status !== 'durable' || VS.mode !== 'vault' || VS.error || VS.pendingWrites)
      throw new Error('Écriture non confirmée.');
    if (DEBRIEF_FORM === form) DEBRIEF_FORM = null;
  } catch (e) {
    // Une mutation refusée reste éventuellement en mémoire, jamais annoncée
    // comme durable. Ne pas restaurer un ancien état par-dessus un autre onglet.
    window.alert('Action du journal non enregistrée durablement. Les données précédentes sont conservées. Garde cette page ouverte et réessaie après avoir libéré de l’espace.');
  } finally {
    DEBRIEF_PENDING = false; renderDebrief();
  }
}
async function debriefSave() {
  if (!DEBRIEF_FORM || !Array.isArray(DEBRIEF_FORM.conditions)) return;
  // Une interaction conserve son identifiant lors d’un retry ; deux réponses
  // identiques, simultanées dans deux onglets, restent deux versions distinctes.
  return debriefCommit((state, form) => {
    if (!form.id) form.id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    // Relevé terrain : dès qu'une valeur est saisie, les compteurs affichés à 0 sont enregistrés à 0 (ce que l'écran montrait) ;
    // relevé laissé vide : rien n'est enregistré (inconnu, jamais 0).
    const f = form.field || {}, used = Object.values(f).some(v => v != null && v !== 0) || f.batStart != null || f.batEnd != null;
    const field = used ? { ...f, ...Object.fromEntries(DEBRIEF_FIELD.map(([k]) => [k, Number.isInteger(f[k]) ? f[k] : 0])) } : null;
    return Debrief.reply(state, form.key, { ...form, field });
  });
}
async function debriefLater() {
  return debriefCommit((state, form) => Debrief.defer(state, form.key));
}
async function debriefSnooze() {
  return debriefCommit(state => Debrief.snooze(state, DayContext.endOfDay(Date.now())));
}
function renderDebrief() {
  const el = $('#secDebrief'); if (!el) return;
  const state = USER_STORE.state.debrief;
  const open = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.dk));
  const hadForm = !!el.querySelector('.debrief-form');
  if (DEMO.on || !state.entries.length) { el.hidden = true; el.innerHTML = ''; renderDebrief.last = ''; DEBRIEF_FORM = null; return; }
  el.hidden = false;
  if (DEBRIEF_FORM && !state.entries.some(e => e.key === DEBRIEF_FORM.key)) DEBRIEF_FORM = null;
  const e = DEBRIEF_FORM && state.entries.find(e => e.key === DEBRIEF_FORM.key), st = Debrief.stats(state);
  const choice = (act, value, label, on) => `<button class="btn sm" ${act === 'debrief-condition' ? 'data-act="debrief-condition"' : 'data-act="debrief-grip"'} data-v="${value}" aria-pressed="${on}">${label}</button>`;
  const form = e ? `<div class="debrief-form"><div class="mod-h"><h2>🏁 Débrief du trajet</h2><span class="src">${esc(e.name || 'Trajet terminé')}</span></div>${debriefSummary(e)}
    ${DEBRIEF_FORM.recalled ? `<p class="sub" data-debrief-recalled="1" role="status">Débrief saisi à ${hmLocal(DEBRIEF_FORM.recalled)} avant l’annulation de l’arrivée : vérifie-le, puis enregistre-le.</p>` : ''}
    <fieldset><legend>Ce que tu as rencontré</legend><p class="sub">Plusieurs réponses possibles. Renseigne ce que tu as effectivement observé.</p><div class="debrief-choices">${choice('debrief-condition', 'normal', 'Aucun de ces phénomènes', Array.isArray(DEBRIEF_FORM.conditions) && !DEBRIEF_FORM.conditions.length)}${Debrief.CONDITIONS.map(k => choice('debrief-condition', k, Debrief.LABELS[k], (DEBRIEF_FORM.conditions || []).includes(k))).join('')}</div></fieldset>
    <fieldset><legend>Adhérence ressentie · facultatif</legend><div class="debrief-choices">${[['unknown', 'Non évaluée'], ['normal', 'Habituelle'], ['reduced', 'Moins bonne'], ['slip', 'Glissement ressenti']].map(([v, label]) => choice('debrief-grip', v, label, DEBRIEF_FORM.grip === v)).join('')}</div></fieldset>
    <fieldset class="debrief-field"><legend>Relevé terrain GPS · facultatif, rempli par le passager</legend><p class="sub">Mode EN DIRECT seulement. Critères : docs/GPS_ASSEZ_BON.md.</p>${DEBRIEF_FIELD.map(([k, label]) => `<div class="debrief-step"><span>${label}</span><button class="btn sm" data-act="debrief-field" data-f="${k}" data-d="-1" aria-label="${label} : moins">−</button><b data-debrief-count="${k}">${Number.isInteger((DEBRIEF_FORM.field || {})[k]) ? DEBRIEF_FORM.field[k] : 0}</b><button class="btn sm" data-act="debrief-field" data-f="${k}" data-d="1" aria-label="${label} : plus">+</button></div>`).join('')}
      <div class="debrief-bat"><label>Batterie au départ (%)<input type="number" inputmode="numeric" min="0" max="100" step="1" data-debrief-bat="start" value="${(DEBRIEF_FORM.field || {}).batStart ?? ''}"></label><label>Batterie à l’arrivée (%)<input type="number" inputmode="numeric" min="0" max="100" step="1" data-debrief-bat="end" value="${(DEBRIEF_FORM.field || {}).batEnd ?? ''}"></label></div></fieldset>
    <div class="debrief-actions"><button class="btn" data-act="debrief-save"${DEBRIEF_PENDING || DEBRIEF_FORM.conditions == null ? ' disabled' : ''}>Enregistrer le débrief</button><button class="btn sm" data-act="debrief-later"${DEBRIEF_PENDING ? ' disabled' : ''}>Plus tard</button><button class="btn sm" data-act="debrief-snooze"${DEBRIEF_PENDING ? ' disabled' : ''}>Ne plus demander aujourd’hui</button></div><details class="debrief-snapshot" data-dk="snapshot"${open.has('snapshot') ? ' open' : ''}><summary>Prévision au départ et bilan estimé</summary>${debriefDetails(e)}</details></div>` : '';
  const counts = st.comparable ? `${st.comparable} retour${st.comparable > 1 ? 's' : ''} comparable${st.comparable > 1 ? 's' : ''} : ${st.counts.match} concordant${st.counts.match > 1 ? 's' : ''} · ${st.counts.missed} phénomène${st.counts.missed > 1 ? 's' : ''} non annoncé${st.counts.missed > 1 ? 's' : ''} · ${st.counts.unused} alerte${st.counts.unused > 1 ? 's' : ''} non rencontrée${st.counts.unused > 1 ? 's' : ''} · ${st.counts.mixed} écart${st.counts.mixed > 1 ? 's' : ''} mixte${st.counts.mixed > 1 ? 's' : ''}.` : 'Aucun retour comparable pour le moment.';
  const duplicates = new Set(Debrief.possibleDuplicates(state));
  const archivedRows = JournalArchive.collect(state).records.map(r => JSON.parse(r));
  const readonly = !window.TWRC_VAULT || window.TWRC_VAULT.mode !== 'vault' || window.TWRC_VAULT.journalNeedsRecovery;
  const html = `${JOURNEY_REPLAY_STYLE}${form}<details class="debrief-journal" data-dk="journal"${open.has('journal') || !e && hadForm ? ' open' : ''}><summary>Journal des trajets · ${st.total} trajet${st.total > 1 ? 's' : ''} · ${st.answered} débrief${st.answered > 1 ? 's' : ''}${readonly ? ' · lecture seule' : ''}</summary>${readonly ? '<p class="sub" role="status">Journal en lecture seule : exporte puis vérifie la copie de récupération dans les paramètres avant toute modification.</p>' : ''}<p>${counts}</p>
    <p class="sub">Comparaison des phénomènes annoncés avec tes observations, sur cet appareil. Les températures restent estimées. Une prévision absente ou ancienne n’entre pas dans les retours comparables.</p>
    ${state.entries.slice(0, Debrief.LIMIT).map(row => `<details class="debrief-entry" data-dk="entry-${esc(row.key)}"${open.has('entry-' + row.key) ? ' open' : ''}><summary>${esc(row.name || 'Trajet')} · ${new Date(row.at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' })} · ${row.cancelledAt ? 'Arrivée annulée · historique conservé' : DEBRIEF_COMPARE[Debrief.compare(row).kind]}${duplicates.has(row.key) ? ' · Doublon possible' : ''}</summary>${debriefDetails(row)}<details><summary>Versions conservées du retour</summary>${[...new Set(archivedRows.filter(r => r && r.key === row.key && r.feedback).map(r => JSON.stringify(r.feedback)))].map(r => { const f = JSON.parse(r); return `<p>${esc(new Date(f.at).toLocaleString('fr-FR'))} · ${esc(debriefConditions(f.conditions || []))} · ${esc(f.grip || 'unknown')}</p>`; }).join('')}</details>${journeyReplayHtml(row, S.cars, open.has('journey-' + row.key))}<button class="btn sm" data-act="debrief-open" data-key="${esc(row.key)}">${row.feedback ? 'Modifier le débrief' : 'Renseigner le débrief'}</button></details>`).join('')}
    <p class="sub">${Math.min(Debrief.LIMIT, st.total)} trajets affichés sur ${st.total} · archive complète sans expiration. Toutes les versions des retours sont conservées dans la copie de récupération chiffrée.</p></details>`;
  if (renderDebrief.last !== html) {
    const focused = document.activeElement, detail = focused && focused.closest && focused.closest('.jr-replay');
    const key = detail && el.contains(detail) ? detail.dataset.jrKey : null;
    const action = key && focused.dataset.jrAct;
    el.innerHTML = html; renderDebrief.last = html;
    journeyReplayAttach(el);
    if (key && action) {
      const found = [...el.querySelectorAll('.jr-replay')].find(x => x.dataset.jrKey === key);
      const button = found && found.querySelector('[data-jr-act="' + action + '"]');
      if (button) button.focus({preventScroll:true});
    }
  } else journeyReplaySync();
}
