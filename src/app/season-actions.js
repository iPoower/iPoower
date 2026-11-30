// Pose hiver à confirmer (retour du 29/11/2026) : la date prévue est passée (rendez-vous confirmé, sinon montage estimé,
// même règle que le compte à rebours de Saison pneus) et la monte enregistrée n'est toujours pas hiver. Lecture seule :
// rien n'est déduit ni modifié, l'utilisateur confirme le montage ou corrige la date prévue.
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
function winterMountDue(car, today) {
  const plan = car && car.plan, tire = car && car.tire;
  if (!plan || !plan.on || !tire || tire.type === 'winter' || !ISO_DAY.test(String(today || ''))) return null;
  const confirmed = !!plan.appointmentConfirmed && !!plan.appointmentDate, date = confirmed ? plan.appointmentDate : plan.date;
  if (!ISO_DAY.test(String(date || '')) || !(date < today)) return null;
  return { date, confirmed, days: Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(date + 'T12:00:00Z')) / 864e5) };
}
function mountDueHtml(cars, today) {
  const due = (cars || []).map(car => ({ car, d: winterMountDue(car, today) })).filter(x => x.d);
  if (!due.length) return '';
  const type = { summer: 'été', allseason: '4 saisons', unknown: 'type inconnu', none: 'aucun pneu' };
  return due.map(({ car, d }) => {
    const name = car.short || car.name || 'Voiture', model = [car.plan.brand, car.plan.model].filter(Boolean).join(' ') || 'pneus hiver';
    return '<div class="note lv2 mount-due" role="status" data-car="' + esc(car.id) + '"><b>POSE HIVER À CONFIRMER · ' + esc(name) + '</b><span>' +
      esc((d.confirmed ? 'Rendez-vous confirmé' : 'Montage prévu') + ' le ' + fmtDay(d.date) + ' (J+' + d.days + '), mais la monte enregistrée est toujours ' +
        (type[car.tire.type] || car.tire.type) + (car.tire.model ? ' (' + car.tire.model + ')' : '') + '. Le briefing et les alertes utilisent cette monte. Si les ' +
        model + ' sont posés, confirme le montage ; sinon, mets à jour la date prévue.') +
      '</span><div class="chips"><button class="btn sm pri" data-act="mount-due" data-car="' + esc(car.id) + '"' + (DEMO.on ? ' disabled' : '') + '>Montage effectué</button>' +
      '<button class="btn sm" data-act="mount-due-plan">Pas encore posés</button></div></div>';
  }).join('');
}
// Raccourci : Saison pneus (onglet Analyse) avec le formulaire de confirmation déjà ouvert.
function mountDueOpen(carId) {
  chooseView('analyse');
  if (carId) mountOpen(carId);
  else { const el = $('#secSeason'); if (el) el.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }); }
}
/* Confirmation du montage : les champs restent un brouillon jusqu'au clic final. */
let MOUNT_FORM = null;
const mountIdentity = car => JSON.stringify([tyreStateOf(car).sig, car.plan, car.sets && car.sets.winter]);
function mountOpen(carId) {
  const car = S.cars.find(c => c.id === carId);
  if (DEMO.on || !car || !car.plan.on || car.tire.type === 'winter') return;
  const preview = clone(car); switchTire(preview, 'winter');
  MOUNT_FORM = { carId, date: nowIn('Europe/Paris').slice(0, 10), km: '', msg: '', sig: mountIdentity(car),
    target: [preview.tire.brand, preview.tire.model, preview.tire.size].filter(Boolean).join(' · ') || 'Pneus hiver, modèle non renseigné' };
  renderSeason();
  const form = $('#secSeason .mount-form'); if (form) form.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
}
function mountDraft(car) {
  if (!MOUNT_FORM || MOUNT_FORM.carId !== car.id) return '';
  return `<div class="mount-form" data-car="${esc(car.id)}" role="group" aria-label="Confirmer le montage hiver">
    <p class="sub">Jeu hiver à activer : <b>${esc(MOUNT_FORM.target)}</b>. Le jeu démonté et ses relevés seront conservés.</p>
    <div class="frow"><div class="fld"><label for="mountDate">Date réelle du montage</label><input id="mountDate" type="date" data-mount-field="date" value="${esc(MOUNT_FORM.date)}" max="${nowIn('Europe/Paris').slice(0, 10)}"></div>
    <div class="fld"><label for="mountKm">Compteur au montage · facultatif</label><input id="mountKm" type="number" min="0" step="1" inputmode="numeric" data-mount-field="km" value="${esc(MOUNT_FORM.km)}" placeholder="ex. 42150"></div></div>
    <p class="sub">Renseigne le compteur relevé le jour du montage. La profondeur et la pression restent à contrôler.</p>
    <p class="sub mount-message" role="status">${esc(MOUNT_FORM.msg)}</p>
    <div class="chips"><button class="btn pri" data-act="mount-save">Confirmer le montage</button><button class="btn" data-act="mount-cancel">Annuler</button></div></div>`;
}
function mountSave() {
  if (!MOUNT_FORM || DEMO.on) return;
  const ci = S.cars.findIndex(c => c.id === MOUNT_FORM.carId), car = S.cars[ci];
  const result = !car || mountIdentity(car) !== MOUNT_FORM.sig ? { error: 'La monte ou le montage prévu a changé. Annule puis rouvre la confirmation.' }
    : LIVE.phase === 'active' ? { error: 'Termine le trajet avant d’enregistrer le montage.' }
    : confirmWinterMount(car, { date: MOUNT_FORM.date, km: MOUNT_FORM.km, today: nowIn('Europe/Paris').slice(0, 10) });
  if (result.error) { MOUNT_FORM.msg = result.error; renderSeason(); return; }
  S.cars[ci] = result.car;
  ['tire', 'sets', 'odo', 'plan.on'].forEach(k => markEdit(`cars.${ci}.${k}`));
  const memory = ttLoad(); delete memory[car.id]; lsSet(TT_KEY, JSON.stringify(memory));
  MOUNT_FORM = null; saveSettings();
  // Le débrief conserve son historique ; le bilan temporaire de l'ancien jeu ne sert plus de point de départ.
  if (TRIPEND && (!TRIPEND.carId || TRIPEND.carId === car.id)) appAction(() => { TRIPEND = null; });
  rebuild(); renderSettings(); renderAll();
}
document.addEventListener('input', e => {
  const t = e.target;
  if (MOUNT_FORM && t.dataset.mountField && ['date', 'km'].includes(t.dataset.mountField)) MOUNT_FORM[t.dataset.mountField] = t.value;
});
