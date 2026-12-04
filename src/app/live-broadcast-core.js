/* LIVE · RETRANSMISSION (04/12/2026) : lectures PURES pour l'onglet Live façon retransmission de course.
 * Aucune donnée nouvelle, aucun réseau, aucun stockage, aucune horloge interne : tout vient du trajet canonique
 * (géométrie OSRM, profil de vitesse prévue, points météo legSeq) et des lectures F1Pure existantes, l'heure est
 * toujours fournie par l'appelant. Valeur absente = null, jamais inventée. Gel GPS (docs/GPS_ASSEZ_BON.md) :
 * aucune limitation de vitesse ni aide à la navigation ; la vitesse affichée est la moyenne PRÉVUE du tronçon. */
const LiveBroadcast = (() => {
  const finite = Number.isFinite, RAD = Math.PI / 180, R = 6371000;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const LABEL = ['RAS', 'VIGILANCE', 'PRUDENCE', 'DANGER'];
  const FLAG = ['PISTE VERTE', 'DRAPEAU JAUNE', 'DOUBLE JAUNE', 'DRAPEAU ROUGE'];
  const levelOf = x => finite(x) ? clamp(Math.floor(x), 0, 3) : null;
  
  // Tracé → plan local en mètres (projection équirectangulaire autour du centre), nord en haut. Fractions de distance
  // le long du tracé pour placer secteurs, kilomètres et voiture. Aucun lissage : la forme est celle de l'itinéraire.
  function circuit(route) {
    if (!route || !Array.isArray(route.pts) || route.pts.length < 2 || !(route.total > 0)) return null;
    const lat0 = route.pts.reduce((s, p) => s + p[0], 0) / route.pts.length, lon0 = route.pts[0][1], k = Math.cos(lat0 * RAD);
    const xy = route.pts.map(p => [R * RAD * (((p[1] - lon0 + 540) % 360) - 180) * k, -R * RAD * (p[0] - lat0)]);
    const f = route.cumulative.map(c => c / route.total);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of xy) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { xy, f, box: [x0, y0, x1, y1], km: route.km };
  }
  // Point du circuit à la fraction de distance d (interpolé entre deux sommets) et indice du sommet précédent.
  function pointAt(c, d) {
    if (!c || !finite(d)) return null;
    const t = clamp(d, 0, 1); let i = 1;
    while (i < c.f.length - 1 && c.f[i] < t) i++;
    const a = c.xy[i - 1], b = c.xy[i], span = c.f[i] - c.f[i - 1], u = span > 0 ? (t - c.f[i - 1]) / span : 0;
    return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, index: i };
  }
  // Sous-tracé entre deux fractions de distance (sommets intermédiaires inclus).
  function slice(c, a, b) {
    if (!c) return [];
    const p = pointAt(c, a), q = pointAt(c, b), out = [[p.x, p.y]];
    for (let i = p.index; i < q.index; i++) out.push(c.xy[i]);
    out.push([q.x, q.y]);
    return out;
  }

  // Niveau des TROIS SECTEURS DE DISTANCE ÉGALE du Live : pire niveau des points météo réels (F1Pure.routeTower, mêmes
  // seuils que le reste de l'app) dont le kilomètre tombe dans le tiers. Tiers sans point : point le plus proche, signalé.
  function sectorLevels(rows, km) {
    const pts = (Array.isArray(rows) ? rows : []).filter(r => r && finite(r.km) && r.level != null);
    if (!pts.length || !(km > 0)) return [0, 1, 2].map(i => ({ index: i + 1, level: null, label: 'INDISPONIBLE', why: 'prévisions du trajet indisponibles', nearest: false, points: [] }));
    return [0, 1, 2].map(i => {
      const a = km * i / 3, b = km * (i + 1) / 3, mid = (a + b) / 2;
      let own = pts.filter(r => r.km >= a - 1e-6 && (i === 2 ? r.km <= b + 1e-6 : r.km < b));
      const nearest = !own.length;
      if (nearest) own = [pts.reduce((m, r) => !m || Math.abs(r.km - mid) < Math.abs(m.km - mid) ? r : m, null)];
      const worst = own.reduce((m, r) => !m || r.level > m.level ? r : m, null);
      const why = worst.level && worst.notes && worst.notes.length ? worst.notes[0].toLowerCase() : 'conditions adaptées';
      return { index: i + 1, level: worst.level, label: LABEL[worst.level], why, nearest, at: worst.at || null,
        road: Math.min(...own.map(r => finite(r.road) ? r.road : Infinity)), points: own };
    }).map(s => ({ ...s, road: finite(s.road) ? s.road : null }));
  }

  // Grille des départs : la MÊME lecture et la MÊME règle que « Meilleur départ » (F1Pure.departureOptions) : un autre horaire
  // n'est la pole que s'il fait BAISSER le niveau du départ prévu ; à égalité, le départ prévu reste en tête (jamais de
  // déplacement pour rien). Départs passés (plus de 5 min) et départs plus tardifs d'un aller agenda exclus, comme les
  // créneaux de Trajet. Départ d'une option : heure du premier point, sinon départ prévu décalé (trajets sans heure par point).
  function grid(opts, { dep = null, now = null, outbound = false } = {}) {
    if (!opts || !Array.isArray(opts.options)) return [];
    const depMs = Date.parse(String(dep).slice(0, 16) + ':00Z'), nowMs = Date.parse(String(now).slice(0, 16) + ':00Z');
    const at = o => typeof o.dep === 'string' && o.dep.length >= 16 ? o.dep.slice(0, 16) : finite(depMs) ? new Date(depMs + o.shift * 3600e3).toISOString().slice(0, 16) : null;
    const rows = opts.options.filter(o => o && o.available).map(o => ({ shift: o.shift, dep: at(o), level: o.level, label: o.label,
      cause: o.cause || null, rain: finite(o.rain) ? o.rain : 0, mine: o.shift === 0 }))
      .filter(r => r.mine || !(outbound && r.shift > 0) && !(finite(nowMs) && r.dep && Date.parse(r.dep + ':00Z') < nowMs - 300e3));
    const planned = rows.find(r => r.mine);
    if (!planned) return [];
    const order = (a, b) => a.level - b.level || Math.abs(a.shift) - Math.abs(b.shift) || a.rain - b.rain || a.shift - b.shift;
    const pole = rows.filter(r => !r.mine && r.level < planned.level).sort(order)[0] || planned;
    const list = [pole, ...rows.filter(r => r !== pole).sort(order)];
    return list.map((r, i) => ({ ...r, at: r.dep ? r.dep.slice(11, 16) : null, pos: i + 1, pole: i === 0,
      gap: i === 0 ? 'POLE' : r.level > pole.level ? '+' + (r.level - pole.level) + ' niv.' : r.rain > pole.rain ? '+' + String(Math.round((r.rain - pole.rain) * 10) / 10).replace('.', ',') + ' mm' : '=' }));
  }

  // Course contre la pluie : première heure de pluie (≥ 0,2 mm/h, seuil unique) au point d'ARRIVÉE, lue dans sa série horaire
  // à partir de l'heure du départ, comparée à l'arrivée prévue. Heures entières : précision affichée à l'heure.
  function rainRace(seq, { dep, arr, horizonH = 8 } = {}) {
    // Point d'ARRIVÉE seulement (f = 1) : legSeq peut omettre des points, le dernier n'est alors pas l'arrivée.
    const q = Array.isArray(seq) && seq.length && seq[seq.length - 1] && seq[seq.length - 1].f >= .999 ? seq[seq.length - 1] : null;
    const depMs = Date.parse(String(dep).slice(0, 16) + ':00Z'), arrMs = Date.parse(String(arr).slice(0, 16) + ':00Z');
    if (!q || !Array.isArray(q.hs) || !Number.isInteger(q.i) || !finite(depMs) || !finite(arrMs)) return { available: false };
    const rainOf = x => finite(x.Pl) ? x.Pl : finite(x.P) && !(finite(x.snow) && x.snow > 0.05) ? x.P : null;
    let start = q.i; while (start > 0 && q.hs[start - 1] && Date.parse(q.hs[start - 1].t.slice(0, 16) + ':00Z') > depMs - 3600e3) start--;
    const hours = [];
    for (let i = start; i < q.hs.length; i++) {
      const h = q.hs[i], ms = h && typeof h.t === 'string' ? Date.parse(h.t.slice(0, 16) + ':00Z') : NaN;
      if (!finite(ms) || ms > depMs + horizonH * 3600e3) break;
      hours.push({ t: h.t.slice(0, 16), ms, mm: rainOf(h) });
    }
    if (!hours.length || hours.every(h => h.mm == null)) return { available: false };
    const wetNow = hours.find(h => h.ms <= depMs && h.ms + 3600e3 > depMs);
    const first = hours.find(h => h.mm != null && h.mm >= 0.2 && h.ms + 3600e3 > depMs) || null;
    const gapMin = first ? Math.round((Math.max(first.ms, depMs) - arrMs) / 60000) : null;
    return { available: true, hours, rainAt: first ? first.t : null, already: !!(wetNow && wetNow.mm >= 0.2), gapMin, beats: first ? gapMin >= 0 : true,
      span: [hours[0].ms, hours[hours.length - 1].ms + 3600e3], until: hours[hours.length - 1].t };
  }

  // Radio de l'ingénieur : phrases courtes composées UNIQUEMENT de lectures existantes (secteurs, meilleur départ, pluie,
  // pneus). Rien d'inventé ; prévisions indisponibles : on le dit.
  function radio({ sectors, best, rain, tyre, frostWord } = {}) {
    const known = (sectors || []).filter(s => s.level != null);
    if (!known.length) return 'Ici ton ingénieur. Pas de prévision lisible sur le parcours pour l’instant : on ne conclut rien, actualise avant de partir.';
    const worst = known.reduce((m, s) => !m || s.level > m.level ? s : m, null);
    let t;
    if (worst.level >= 2) t = 'Ici ton ingénieur. Secteur ' + worst.index + (worst.at ? ' vers ' + worst.at : '') + ' : ' + worst.why + '. ' +
      (best ? 'Si tu peux, décale à ' + best + ', c’est la pole. ' : '') + (worst.level === 3 ? 'Drapeau rouge : on ne part pas à cette heure-là.' : 'On reste prudent, pas d’attaque.');
    else if (worst.level === 1) t = 'Petit point de vigilance : ' + worst.why + ' en secteur ' + worst.index + '. Rien de bloquant, conduite propre.';
    else t = 'Tout est au vert sur le parcours. Fenêtre propre, tu peux y aller.';
    if (rain && rain.available && rain.rainAt && !rain.beats) t += ' Attention, pluie annoncée à l’arrivée vers ' + rain.rainAt.slice(11, 16) + ' : tu la prendras en fin de parcours.';
    if (frostWord) t += ' Gel : ' + frostWord + '.';
    if (tyre && tyre.warn) t += ' ' + tyre.warn;
    return t;
  }

  // Direction de course : messages d'état (niveau, texte) tirés des secteurs, de la pluie, de la fraîcheur et des pneus.
  function raceControl({ sectors, rain, ageMin, tyre } = {}) {
    const out = [];
    (sectors || []).forEach(s => { if (s.level >= 1) out.push([s.level, FLAG[s.level] + ' · SECTEUR ' + s.index + ' · ' + s.why + (s.nearest ? ' (point météo le plus proche)' : '')]); });
    if (rain && rain.available && rain.rainAt && !rain.beats) out.push([1, 'Piste mouillée annoncée à l’arrivée à partir de ' + rain.rainAt.slice(11, 16)]);
    if (!out.length && (sectors || []).some(s => s.level != null)) out.push([0, 'Piste verte · aucun phénomène prévu sur le parcours']);
    if (finite(ageMin)) out.push([ageMin > 60 ? 2 : 0, 'Prévisions du parcours reçues il y a ' + (ageMin < 1 ? 'moins d’une minute' : Math.round(ageMin) + ' min') + (ageMin > 60 ? ' · à actualiser' : '')]);
    if (tyre && tyre.pit) out.push([tyre.pitLevel || 1, 'Arrêt au stand · ' + tyre.pit]);
    return out;
  }

  // Horloge de course : phase et feux. Temps réel = estimation Lot 1 (un feu par minute sur les 5 dernières minutes) ;
  // relecture accélérée = feux à la seconde, comme un départ de course. `now` et `dep` en ms, fournis par l'appelant.
  function lights(phase, countdownSec, replay) {
    if (phase !== 'pre' || !finite(countdownSec)) return 0;
    if (replay) return countdownSec <= 5 ? clamp(5 - Math.floor(countdownSec - 1e-9), 0, 5) : 0;
    return countdownSec <= 300 ? clamp(5 - Math.floor((countdownSec - 1) / 60), 0, 5) : 0;
  }

  return Object.freeze({ LABEL, FLAG, levelOf, circuit, pointAt, slice, sectorLevels, grid, rainRace, radio, raceControl, lights });
})();
