// Fond de situation hors ligne, commun aux résultats et à l'encart du parcours.
// @include app/france-situation-data.js
const FranceSituation = (() => {
  const { width, height, frames, departments } = FRANCE_SITUATION_DATA;
  const valid = p => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  const regions = {
    '01': 'Guadeloupe', '02': 'Martinique', '03': 'Guyane', '04': 'La Réunion', '06': 'Mayotte',
    '11': 'Île-de-France', '24': 'Centre-Val de Loire', '27': 'Bourgogne-Franche-Comté', '28': 'Normandie',
    '32': 'Hauts-de-France', '44': 'Grand Est', '52': 'Pays de la Loire', '53': 'Bretagne', '75': 'Nouvelle-Aquitaine',
    '76': 'Occitanie', '84': 'Auvergne-Rhône-Alpes', '93': "Provence-Alpes-Côte d’Azur", '94': 'Corse'
  };
  const deptRegions = new Map(departments.map(([code, region]) => [code, regions[region] || '']));
  function departmentRegion(code) { return deptRegions.get(code) || ''; }
  // Projection identique à celle du fichier pré-calculé ; chaque DROM possède son propre cadre.
  function project(point) {
    if (!valid(point)) return null;
    for (const [key, bounds, box] of frames) {
      const [l, b, r, t] = bounds.map(x => x / 100), [x, y, w, h] = box;
      if (point.lon < l || point.lon > r || point.lat < b || point.lat > t) continue;
      const co = Math.cos((b + t) * Math.PI / 360), s = Math.min(w / ((r - l) * co), h / (t - b));
      return { x: x + w / 2 + (point.lon - (l + r) / 2) * co * s, y: y + h / 2 + ((b + t) / 2 - point.lat) * s, frame: key };
    }
    return null;
  }
  const num = v => Number(v.toFixed(2));
  const back = '<g class="fr-depts" transform="scale(.1)">' + departments.map(([code, , d]) =>
    '<path data-dept="' + code + '" d="' + d + '"/>').join('') + '</g>' +
    frames.filter(f => f[0] !== 'metro').map(([, , [x,y,w,h], code]) =>
      '<rect class="fr-frame" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3"/><text class="fr-frame-label" x="' + (x+3) + '" y="' + (y+h-3) + '">' + code + '</text>').join('');
  function svg(extra = '') {
    return '<svg class="fr-situation-svg" viewBox="0 0 ' + width + ' ' + height + '" aria-hidden="true" focusable="false">' + back + extra + '</svg>';
  }
  // Déplace seulement le badge, jamais le point géographique. Les traits relient les deux.
  // 44 px par cible, séparation conservatrice pour les colonnes étroites.
  function spread(points, { w = width, h = height, size = 54, avoid = [] } = {}) {
    const used = avoid.slice(), clamp = (n,a,b) => Math.max(a, Math.min(b,n)), half = size / 2;
    return points.map(p => {
      if (!p) return null;
      const limit = q => ({ x: clamp(q.x, half, w - half), y: clamp(q.y, half, h - half) });
      const candidates = [limit(p)];
      const step = Math.max(8, size / 3);
      for (let dx = -w; dx <= w; dx += step) for (let dy = -h; dy <= h; dy += step) {
        candidates.push(limit({ x: p.x + dx, y: p.y + dy }));
      }
      const cost = q => (q.x-p.x)**2 + (q.y-p.y)**2 + used.reduce((sum,u) => {
        const overlap = Math.max(0, size-Math.abs(q.x-u.x))*Math.max(0, size-Math.abs(q.y-u.y));
        return sum + overlap*1000;
      },0);
      let chosen = candidates[0], best = cost(chosen);
      for (const q of candidates) { const c = cost(q); if (c < best) { chosen=q; best=c; } }
      used.push(chosen);
      return chosen;
    });
  }
  function route(geometry) {
    let path = '', prev = null;
    const projected = (geometry || []).map(p => project({ lat: p[0], lon: p[1] }));
    for (const p of projected) {
      if (p) path += (prev && prev.frame === p.frame ? 'L' : 'M') + num(p.x) + ',' + num(p.y);
      prev = p;
    }
    const visible = projected.filter(Boolean);
    if (!visible.length) return svg();
    const from = visible[0], to = visible[visible.length-1], shape = '<path class="fr-inset-route" d="' + path + '"/>';
    // Marqueurs suffisamment visibles lorsque le trajet tient dans quelques pixels.
    const anchor = p => '<circle class="fr-inset-anchor" cx="' + num(p.x) + '" cy="' + num(p.y) + '" r="4"/>';
    return svg(shape + anchor(from) + anchor(to));
  }
  return Object.freeze({ width, height, project, svg, spread, route, departmentRegion });
})();
