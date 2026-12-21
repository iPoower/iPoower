// Présentation de la recherche de destination : aucune nouvelle source de géocodage ni stockage.
// Le clic sur l'adresse choisit toujours la destination ; les deux numéros synchronisent le repère visuel.
function tripClearDestinationResults(clearDom = false) {
  TRIP_FORM.destGen++; TRIP_FORM.destSearching = null; TRIP_FORM.destinationResults = []; TRIP_FORM.destPreview = null;
  if (clearDom) {
    const root = document.querySelector('#secTrip .trip-destination');
    root?.querySelector('.trip-suggestions')?.replaceChildren();
    const b = root?.querySelector('[data-act=trip-dest-search]'); if (b) b.textContent = 'Rechercher';
  }
}
function tripDestinationSuggestions(origin) {
  let hits = TRIP_FORM.destinationResults || [];
  if (!hits.length) return '';
  // Si le GPS validé a évolué pendant l'affichage, le repère et le tri restent alignés.
  const selected = hits[TRIP_FORM.destPreview], ranked = GeoSearch.rank(hits, origin);
  TRIP_FORM.destinationResults = hits = ranked;
  if (selected) TRIP_FORM.destPreview = hits.indexOf(selected);
  const num = v => Number(v.toFixed(2)), start = FranceSituation.project(origin);
  const locations = hits.map(h => FranceSituation.project(h)), pins = FranceSituation.spread(locations, { size: 58, avoid: start ? [start] : [] });
  const button = (i, kind, extra = '') => '<button type="button" class="trip-hit-number ' + kind + '" id="trip-' + kind + '-' + i + '" data-act="trip-dest-locate" data-i="' + i +
    '" aria-controls="trip-hit-' + i + '" aria-label="Situer le résultat ' + (i + 1) + ' : ' + esc(hits[i].name) + '" aria-pressed="false"' + extra + '><span>' + (i + 1) + '</span></button>';
  let overlay = '', markers = '', outside = '';
  if (start) overlay += '<g class="trip-situation-origin"><circle cx="' + num(start.x) + '" cy="' + num(start.y) + '" r="10"/><text x="' + num(start.x) + '" y="' + num(start.y + 4) + '">A</text></g>';
  locations.forEach((p, i) => {
    const pin = pins[i];
    if (!p || !pin) { outside += button(i, 'trip-map-outside'); return; }
    overlay += '<g class="trip-situation-link" data-hit-link="' + i + '"><line x1="' + num(p.x) + '" y1="' + num(p.y) + '" x2="' + num(pin.x) + '" y2="' + num(pin.y) + '"/><circle cx="' + num(p.x) + '" cy="' + num(p.y) + '" r="2.5"/></g>';
    markers += button(i, 'trip-map-pin', ' style="left:' + num(100 * pin.x / FranceSituation.width) + '%;top:' + num(100 * pin.y / FranceSituation.height) + '%"');
  });
  const situation = '<section class="trip-situation" aria-label="Situation des résultats en France"><div class="trip-situation-title"><b>LOCALISER EN FRANCE</b><small>' + hits.length + ' résultats</small></div>' +
    '<div class="trip-situation-stage">' + FranceSituation.svg(overlay) + markers + '</div>' +
    (outside ? '<div class="trip-map-outside-row"><small>Hors cadre France</small>' + outside + '</div>' : '') +
    '<p class="trip-situation-caption">' + (start ? 'A = départ · ' : origin ? 'Départ hors cadre · ' : 'Départ non renseigné · ') + 'Métropole et DROM. Numéros : situer ; adresse : choisir.</p><small class="trip-map-credit">© IGN · ADMIN EXPRESS 2026 · Licence Ouverte 2.0</small></section>';
  const fmt = p => p ? (p.km >= 1 ? Math.round(p.km).toLocaleString('fr-FR') : p.km.toFixed(1).replace('.', ',')) + ' km · ' + p.direction : 'Distance et direction : départ non renseigné';
  return situation + hits.map((h, i) => {
    const departement = [h.deptCode, h.dept].filter(Boolean).join(' — ') || 'Département non renseigné';
    const region = h.region || FranceSituation.departmentRegion(h.deptCode) || 'Région non renseignée';
    return '<div class="trip-hit" id="trip-hit-' + i + '" data-hit-row="' + i + '">' + button(i, 'trip-row-number') +
      '<button type="button" class="trip-suggestion" id="trip-hit-pick-' + i + '" data-act="trip-dest-pick" data-i="' + i + '"><b>' + esc(h.name) +
      '</b><span class="trip-hit-distance">' + esc(fmt(GeoSearch.proximity(origin, h))) + '</span><span>' + esc(departement + ' · ' + region) + '</span>' +
      '<small>' + esc(h.provider || '') + (h.precision ? ' · ' + esc(h.precision) : '') + '</small></button></div>';
  }).join('');
}
function tripApplyDestinationPreview(root) {
  if (!root) return;
  const idx = TRIP_FORM.destPreview;
  root.querySelectorAll('.trip-destination [data-act=trip-dest-locate]').forEach(b => b.setAttribute('aria-pressed', String(idx != null && +b.dataset.i === idx)));
  root.querySelectorAll('.trip-destination [data-hit-row]').forEach(r => r.dataset.selected = String(idx != null && +r.dataset.hitRow === idx));
  root.querySelectorAll('.trip-destination [data-hit-link]').forEach(r => r.dataset.selected = String(idx != null && +r.dataset.hitLink === idx));
}
function tripLocateDestination(button) {
  const i = Number(button.dataset.i);
  if (!Number.isInteger(i) || !TRIP_FORM.destinationResults[i]) return;
  TRIP_FORM.destPreview = i; tripApplyDestinationPreview(button.closest('#secTrip'));
  if (button.classList.contains('trip-map-pin') || button.classList.contains('trip-map-outside')) {
    document.getElementById('trip-hit-' + i)?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }
}
// Le clavier ou le focus d'une adresse permet également de repérer son numéro avant de valider.
document.addEventListener('focusin', e => {
  const b = e.target?.closest('#secTrip .trip-destination [data-act=trip-dest-pick]');
  if (!b) return;
  const i = Number(b.dataset.i);
  if (TRIP_FORM.destinationResults[i]) { TRIP_FORM.destPreview = i; tripApplyDestinationPreview(b.closest('#secTrip')); }
});
