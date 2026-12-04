// @include app/live-world-core.js
/* ONGLET LIVE · VUES 3D (04/12/2026) : Embarquée, Hélico, Ensemble. Monde stylisé posé sur le tracé réel de l'itinéraire
 * (distances et virages réels), décor fictif (arbres, villages, champs) reproductible pour un même trajet. Aucun relief,
 * aucune limitation de vitesse (gel GPS), aucune donnée envoyée. three.js r159 auto-hébergé, chargé à la première ouverture
 * d'une vue 3D et contrôlé par empreinte SRI ; sans WebGL ou si le chargement échoue, le plan 2D reprend la main. */
const LIVE_3D_VIEWS = ['emb', 'heli', 'ens'];
const LIVE_3D = { status: 'idle', why: '', node: null, renderer: null, scene: null, camera: null, key: '', world: null, mode: 'emb', az: 0,
  drag: null, raf: null, last: 0, frames: 0, st: null, labels: null, obstacles: [], size: '', skyKey: '', lost: false };
const live3dIs = view => LIVE_3D_VIEWS.includes(view);
function live3dLoad() {
  if (window.THREE && THREE.WebGLRenderer) return Promise.resolve();
  if (live3dLoad.p) return live3dLoad.p;
  live3dLoad.p = new Promise((res, rej) => {
    // Empreinte SRI = octets du paquet npm three@0.159.0 (tools/web-assets.js) : tout fichier modifié est refusé.
    const js = document.createElement('script');
    js.src = 'vendor/three/three.min.js'; js.integrity = 'sha384-Lwojr+0fOVR25P8bdL6E0T2dv0q0ZT4Yy2Ia1dGOz6b5jLSzWZkdqlw0cKTQYKzT'; js.crossOrigin = 'anonymous'; js.referrerPolicy = 'no-referrer';
    js.onload = () => window.THREE && THREE.WebGLRenderer ? res() : (live3dLoad.p = null, rej(new Error('three.js absent')));
    js.onerror = () => { live3dLoad.p = null; js.remove(); rej(new Error('three.js refusé ou injoignable')); };
    document.head.appendChild(js);
  });
  return live3dLoad.p;
}
// Heure murale de Paris codée comme de l'UTC (convention de l'app) → instant UTC réel, pour la hauteur du soleil.
function live3dUtc(wall) {
  const off = u => { try { return Date.parse(new Date(u).toLocaleString('sv-SE', { timeZone: 'Europe/Paris', hour12: false }).replace(' ', 'T') + 'Z') - u; } catch (_) { return 3600e3; } };
  return wall - off(wall - off(wall));
}
function live3dNote(text, fail) {
  const n = liveBcEl('vnote'); if (!n) return;
  if (n.textContent !== text) n.textContent = text;
  n.hidden = !text; n.classList.toggle('xfail', !!fail);
}
// Échec (pas de WebGL, script refusé, contexte perdu) : message, boutons 3D désactivés, plan 2D affiché.
function live3dFail(why) {
  const s = LIVE_3D; s.status = 'failed'; s.why = why || 'WebGL indisponible';
  live3dDispose();
  const root = LIVE_BC.root;
  if (root) root.querySelectorAll('[data-bx-view]').forEach(b => { if (live3dIs(b.dataset.bxView)) { b.disabled = true; b.title = 'Vue 3D indisponible ici : ' + s.why; } });
  if (root && live3dIs(LIVE_BC_VIEW)) liveBcSetView('plan');
  live3dNote('Vue 3D indisponible ici (' + s.why + ') : plan 2D affiché.', true);
}
function live3dDispose() {
  const s = LIVE_3D; live3dStopLoop();
  if (s.scene) s.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { if (x.map) x.map.dispose(); x.dispose(); }); });
  if (s.renderer) { try { s.renderer.dispose(); s.renderer.forceContextLoss(); } catch (_) { /* contexte déjà perdu */ } if (s.renderer.domElement) s.renderer.domElement.remove(); }
  if (s.labels) s.labels.remove();
  Object.assign(s, { renderer: null, scene: null, camera: null, key: '', world: null, labels: null, size: '', skyKey: '', drag: null, node: null });
}
// Détachement de l'onglet : tout est libéré (iOS limite le nombre de contextes WebGL), l'échec éventuel est oublié.
function live3dDetach() { live3dDispose(); if (LIVE_3D.status !== 'loading') LIVE_3D.status = 'idle'; LIVE_3D.why = ''; LIVE_3D.frames = 0; LIVE_3D.az = 0; }
function live3dStopLoop() { const s = LIVE_3D; if (s.raf != null) cancelAnimationFrame(s.raf); s.raf = null; }

// Ouverture d'une vue 3D : chargement paresseux, puis construction du monde pour le tracé courant.
function live3dShow(mode) {
  const s = LIVE_3D; s.mode = mode;
  live3dNote('3D · tracé et distances réels ; arbres, villages et champs fictifs · glisser pour tourner', false);
  if (s.status === 'failed') { live3dFail(s.why); return; }
  if (s.status === 'ready') { live3dUpdate(null, true); return; }
  if (s.status === 'loading') return;
  if (typeof driveWebGL === 'function' ? !driveWebGL() : !window.WebGLRenderingContext) { live3dFail('WebGL absent'); return; }
  s.status = 'loading'; const gen = LIVE_BC.gen;
  live3dLoad().then(() => {
    if (s.status !== 'loading') return;
    s.status = 'ready';
    if (gen === LIVE_BC.gen && LIVE_BC.root && live3dIs(LIVE_BC_VIEW)) live3dUpdate(null, true);
  }, e => { if (s.status === 'loading') { s.status = 'idle'; if (gen === LIVE_BC.gen && LIVE_BC.root) live3dFail(e && /refusé|absent/.test(e.message) ? 'fichier 3D refusé ou injoignable' : 'chargement impossible'); } });
}
function live3dHide() { live3dStopLoop(); if (LIVE_3D.node) LIVE_3D.node.classList.remove('xon'); }

function live3dRenderer(node) {
  const s = LIVE_3D;
  if (s.renderer && s.node === node && node.contains(s.renderer.domElement)) return true;
  live3dDispose();
  let r;
  try { r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power', alpha: false }); } catch (e) { live3dFail('WebGL refusé'); return false; }
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const cv = r.domElement; cv.setAttribute('aria-hidden', 'true'); cv.className = 'bx-3dc';
  cv.addEventListener('webglcontextlost', ev => { ev.preventDefault(); if (LIVE_3D.renderer === r) live3dFail('contexte graphique perdu'); });
  // Glisser horizontalement fait tourner la caméra ; le défilement vertical de la page reste libre (touch-action: pan-y).
  cv.addEventListener('pointerdown', ev => { if (ev.button) return; s.drag = { x: ev.clientX, az: s.az, id: ev.pointerId }; try { cv.setPointerCapture(ev.pointerId); } catch (_) { /* pointeur déjà relâché */ } live3dKick(); });
  cv.addEventListener('pointermove', ev => { if (!s.drag || ev.pointerId !== s.drag.id) return; s.az = s.drag.az + (ev.clientX - s.drag.x) * .008; live3dKick(); });
  const end = ev => { if (s.drag && ev.pointerId === s.drag.id) s.drag = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('dblclick', () => { s.az = 0; live3dKick(); });
  const labels = document.createElement('div'); labels.className = 'bx-3dl'; labels.setAttribute('aria-hidden', 'true');
  node.replaceChildren(cv, labels);
  s.renderer = r; s.node = node; s.labels = labels; s.size = '';
  return true;
}

// Monde 3D du tracé : route, bords colorés par secteur, ligne médiane, bornes, portique de départ, damier, voiture, décor.
function live3dBuild(c, levels) {
  const T = THREE, P3 = Live3DPure, km = c.km || 1, P = P3.path(c, Math.max(10, km * 1000 / 9000)); if (!P) return null;
  const scene = new T.Scene(), [x0, z0, x1, z1] = P.box, span = Math.max(400, x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const rnd = P3.prng(P3.seed(c.xy.length + ':' + Math.round(c.km * 1000) + ':' + c.xy[0].map(v => Math.round(v)).join(','))), G = P3.grid(P, 60);
  const SEC = ['#2fcf7a', '#f2c230', '#ff8c2b', '#ff4a4a'], secColor = f => { const l = levels[Math.min(2, Math.floor(f * 3))]; return new T.Color(Number.isInteger(l) ? SEC[l] : '#5a5e69'); };
  const lam = (color, extra) => new T.MeshLambertMaterial({ color, ...(extra || {}) });
  // Ruban le long du tracé (largeur w, décalage latéral off, hauteur y), couleurs par sommet facultatives.
  const ribbon = (w, off, y, colorOf, from, to) => {
    const a = from || 0, b = to == null ? P.pts.length - 1 : to, pos = [], col = [], idx = [];
    for (let i = a; i <= b; i++) {
      const p = P.pts[i], nx = -p.tz, nz = p.tx;
      pos.push(p.x + nx * (off - w / 2), y, p.z + nz * (off - w / 2), p.x + nx * (off + w / 2), y, p.z + nz * (off + w / 2));
      if (colorOf) { const k = colorOf(p.f); col.push(k.r, k.g, k.b, k.r, k.g, k.b); }
      if (i > a) { const j = (i - a) * 2; idx.push(j - 2, j - 1, j, j - 1, j + 1, j); } // faces vers le haut
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); if (colorOf) g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const mesh = (g, m) => { const o = new T.Mesh(g, m); o.matrixAutoUpdate = false; o.updateMatrix(); scene.add(o); return o; };
  // Ciel en dôme (dégradé horizon → zénith), sol, lumières.
  const dome = new T.Mesh(new T.SphereGeometry(1, 24, 12), new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
  dome.geometry.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(dome.geometry.attributes.position.count * 3), 3)); dome.renderOrder = -1; scene.add(dome);
  const ground = mesh(new T.PlaneGeometry(Math.max(12000, span * 8), Math.max(12000, span * 8)).rotateX(-Math.PI / 2).translate(cx, -.6, cz), lam('#5c8046', { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }));
  const hemi = new T.HemisphereLight('#cfe3ff', '#3d4a2c', 1.2), sun = new T.DirectionalLight('#fff3dc', 2); scene.add(hemi, sun, sun.target);
  // Champs fictifs : grandes parcelles de teintes variées le long du tracé, sous la route.
  const nf = Math.min(420, Math.round(km * 7) + 30), fields = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lam('#ffffff', { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }), nf), M = new T.Object3D();
  const FIELD = ['#6f9a4f', '#86a957', '#a7a25a', '#c2ad6a', '#4f7d43', '#93b46a'];
  for (let i = 0; i < nf; i++) {
    const p = P.pts[Math.floor(rnd() * P.pts.length)], side = rnd() < .5 ? -1 : 1, off = 40 + rnd() * 700;
    M.position.set(p.x - p.tz * off * side, -.3, p.z + p.tx * off * side); M.rotation.set(0, Math.atan2(p.tx, p.tz) + (rnd() - .5) * .5, 0);
    M.scale.set(70 + rnd() * 180, 1, 70 + rnd() * 220); M.updateMatrix(); fields.setMatrixAt(i, M.matrix); fields.setColorAt(i, new T.Color(FIELD[Math.floor(rnd() * FIELD.length)]));
  }
  scene.add(fields);
  // Route : chaussée, bas-côtés colorés par secteur (pire niveau météo du tiers), tirets médians tous les 12 m.
  // Écarts de hauteur nets (sol −0,6 m, champs −0,3 m, chaussée 0,05 m) : aucun scintillement de profondeur en vue Embarquée.
  mesh(ribbon(7, 0, .05, null), lam('#2b2d33'));
  [-1, 1].forEach(sd => mesh(ribbon(.9, sd * 4.2, .07, secColor), lam('#ffffff', { vertexColors: true, emissive: '#111111' })));
  const wide = mesh(ribbon(Math.max(8, span / 110), 0, 1.5, secColor), new T.MeshBasicMaterial({ vertexColors: true }));
  const dash = [], didx = [];
  for (let d = 0; d < km * 1000 - 4; d += 12) {
    const a = P3.frameAt(P, d / (km * 1000), 0), b = P3.frameAt(P, (d + 4) / (km * 1000), 0), nx = -a.tz * .09, nz = a.tx * .09, j = dash.length / 3;
    dash.push(a.x - nx, .09, a.z - nz, a.x + nx, .09, a.z + nz, b.x - nx, .09, b.z - nz, b.x + nx, .09, b.z + nz); didx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    if (dash.length > 240000) break;
  }
  const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.Float32BufferAttribute(dash, 3)); dg.setIndex(didx); dg.computeVertexNormals();
  const dashes = mesh(dg, lam('#e8e8e8', { emissive: '#222222' }));
  // Bornes kilométriques : poteau blanc à tête rouge, à droite de la chaussée.
  const nk = Math.max(0, Math.floor(km)), posts = new T.InstancedMesh(new T.BoxGeometry(.35, 1.2, .2).translate(0, .6, 0), lam('#f2f2f2'), Math.max(1, nk));
  for (let k = 1; k <= nk; k++) { const f = P3.frameAt(P, k / km, 0); M.position.set(f.x - f.tz * 5.6, 0, f.z + f.tx * 5.6); M.rotation.set(0, Math.atan2(f.tx, f.tz), 0); M.scale.set(1, 1, 1); M.updateMatrix(); posts.setMatrixAt(k - 1, M.matrix); }
  posts.count = nk; scene.add(posts);
  // Décor fictif : villages au départ et à l'arrivée, bosquets ailleurs.
  const vil = [0, 1].map(f => { const fr = P3.frameAt(P, f, 0); return { x: fr.x, z: fr.z, r: 520 }; });
  const hs = P3.houses(P, G, rnd, 0, 26).concat(P3.houses(P, G, rnd, 1, 26));
  const walls = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), lam('#ffffff'), Math.max(1, hs.length)), roofs = new T.InstancedMesh(new T.ConeGeometry(.75, 1, 4).rotateY(Math.PI / 4).translate(0, .5, 0), lam('#a5483a'), Math.max(1, hs.length));
  const WALL = ['#e9e1d3', '#d9cbb2', '#f1ece2', '#cfc6b8'];
  hs.forEach((h, i) => {
    M.position.set(h.x, 0, h.z); M.rotation.set(0, h.a, 0); M.scale.set(h.w, h.h, h.d); M.updateMatrix(); walls.setMatrixAt(i, M.matrix); walls.setColorAt(i, new T.Color(WALL[i % 4]));
    M.position.y = h.h; M.scale.set(h.w * 1.45, h.h * .55, h.d * 1.45); M.updateMatrix(); roofs.setMatrixAt(i, M.matrix);
  });
  walls.count = roofs.count = hs.length; scene.add(walls, roofs);
  const ts = P3.trees(P, G, rnd, Math.min(2600, Math.round(km * 45) + 120), vil);
  const leafy = ts.filter(t => !t.kind), firs = ts.filter(t => t.kind);
  const crowns = new T.InstancedMesh(new T.IcosahedronGeometry(3.6, 0).translate(0, 6, 0), lam('#3f7a35', { flatShading: true }), Math.max(1, leafy.length));
  const cones = new T.InstancedMesh(new T.ConeGeometry(3, 9, 6).translate(0, 5.5, 0), lam('#2f5e36', { flatShading: true }), Math.max(1, firs.length));
  const trunks = new T.InstancedMesh(new T.CylinderGeometry(.35, .45, 3, 5).translate(0, 1.5, 0), lam('#6b4a32'), Math.max(1, ts.length));
  [[leafy, crowns], [firs, cones]].forEach(([list, im]) => { list.forEach((t, i) => { M.position.set(t.x, 0, t.z); M.rotation.set(0, t.s * 7, 0); M.scale.set(t.s, t.s, t.s); M.updateMatrix(); im.setMatrixAt(i, M.matrix); }); im.count = list.length; });
  ts.forEach((t, i) => { M.position.set(t.x, 0, t.z); M.rotation.set(0, 0, 0); M.scale.set(t.s, t.s, t.s); M.updateMatrix(); trunks.setMatrixAt(i, M.matrix); });
  trunks.count = ts.length; scene.add(crowns, cones, trunks);
  // Portique de départ à 12 m (cinq feux synchronisés avec ceux du HUD) et damier d'arrivée en travers de la chaussée.
  const g0 = P3.frameAt(P, Math.min(.5, 12 / (km * 1000)), 0), gantry = new T.Group(), dark = lam('#1d1f25');
  gantry.add(new T.Mesh(new T.BoxGeometry(.4, 6.2, .4).translate(-5.4, 3.1, 0), dark), new T.Mesh(new T.BoxGeometry(.4, 6.2, .4).translate(5.4, 3.1, 0), dark), new T.Mesh(new T.BoxGeometry(11.2, 1.1, .5).translate(0, 6.2, 0), dark));
  const lamps = [];
  for (let i = 0; i < 5; i++) { const m = new T.MeshBasicMaterial({ color: '#3a0d12' }), l = new T.Mesh(new T.CircleGeometry(.36, 16), m); l.position.set(-2.4 + i * 1.2, 6.2, -.27); l.rotation.y = Math.PI; gantry.add(l); lamps.push(m); }
  gantry.position.set(g0.x, 0, g0.z); gantry.rotation.y = Math.atan2(g0.tx, g0.tz); scene.add(gantry);
  const chk = document.createElement('canvas'); chk.width = 64; chk.height = 16; const cx2 = chk.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { cx2.fillStyle = (i + j) % 2 ? '#111' : '#fff'; cx2.fillRect(i * 4, j * 4, 4, 4); }
  const tex = new T.CanvasTexture(chk); tex.magFilter = T.NearestFilter; tex.colorSpace = T.SRGBColorSpace;
  const g1 = P3.frameAt(P, 1, 0), fin = new T.Mesh(new T.PlaneGeometry(7, 1.75).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: tex }));
  fin.position.set(g1.x, .1, g1.z); fin.rotation.y = Math.atan2(g1.tx, g1.tz); scene.add(fin);
  // Voiture stylisée (rouge, sans marque) et balise haute visible de loin dans les vues Hélico et Ensemble.
  const car = new T.Group(), red = lam('#e0182f'), glass = lam('#14161c'), tyre = lam('#0b0b0d');
  car.add(new T.Mesh(new T.BoxGeometry(1.8, .62, 4.3).translate(0, .55, 0), red), new T.Mesh(new T.BoxGeometry(1.5, .5, 2).translate(0, 1.1, -.25), glass), new T.Mesh(new T.BoxGeometry(1.9, .12, .5).translate(0, .95, -2.05), red));
  [[-.85, 1.35], [.85, 1.35], [-.85, -1.35], [.85, -1.35]].forEach(([x, z]) => car.add(new T.Mesh(new T.CylinderGeometry(.34, .34, .3, 12).rotateZ(Math.PI / 2).translate(x, .34, z), tyre)));
  const beacon = new T.Mesh(new T.CylinderGeometry(.5, .5, 1, 8).translate(0, .5, 0), new T.MeshBasicMaterial({ color: '#f0162e' }));
  scene.add(car, beacon);
  // Pluie : particules autour de la caméra, visibles seulement quand la pluie prévue à l'arrivée a commencé.
  // Gouttes en traits obliques de 1,4 m (et non en points, qui ressemblaient à des étoiles).
  const rp = new Float32Array(1400 * 6); for (let i = 0; i < rp.length; i += 6) { const x = (rnd() - .5) * 90, y = rnd() * 50, z = (rnd() - .5) * 90; rp.set([x, y, z, x + .25, y + 1.4, z], i); }
  const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute(rp, 3));
  const rain = new T.LineSegments(rg, new T.LineBasicMaterial({ color: '#b9cbff', transparent: true, opacity: .55, fog: false })); rain.visible = false; rain.frustumCulled = false; scene.add(rain);
  scene.fog = new T.Fog('#c4d6e6', 300, 3000);
  const at = f => P3.frameAt(P, f, 0);
  return { scene, P, span, cx, cz, dome, ground, hemi, sun, car, beacon, lamps, rain, wide, dashes, posts, at,
    marks: [['Départ', 0, ''], ['S1', 1 / 6, 'xsec'], ['S2', .5, 'xsec'], ['S3', 5 / 6, 'xsec'], ['Arrivée · ' + f1(km) + ' km', 1, '']].map(([t, f, cls], i) => ({ t, cls, lv: i >= 1 && i <= 3 ? levels[i - 1] : null, p: at(f) })) };
}
// Couleurs du ciel et lumières d'après la hauteur du soleil au lieu et à l'heure affichés (jour, crépuscule, nuit).
function live3dSky(w, st) {
  const s = LIVE_3D, r = LIVE_BC.route, a = r && r.pts && r.pts[0], wall = st && Number.isFinite(st.now) ? st.now : null;
  const el = a && wall != null ? Live3DPure.sunElevation(live3dUtc(wall), a[0], a[1]) : null, key = el == null ? 'x' : String(Math.round(el * 2));
  if (key === s.skyKey) return; s.skyKey = key;
  const T = THREE, k = Live3DPure.sky(el), rgb = v => new T.Color('rgb(' + v.join(',') + ')'), top = rgb(k.top), hor = rgb(k.horizon);
  const col = w.dome.geometry.attributes.color, pos = w.dome.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) { const c = hor.clone().lerp(top, Math.max(0, Math.min(1, pos.getY(i) * 1.6))); col.setXYZ(i, c.r, c.g, c.b); }
  col.needsUpdate = true; w.scene.fog.color.copy(hor);
  w.hemi.intensity = .8 + .8 * k.k; w.sun.intensity = .25 + 2.1 * k.sun;
  w.ground.material.color.copy(rgb(k.ground));
}
function live3dCamera(w, f) {
  // Voiture sur la voie de droite (1,75 m à droite de l'axe), caméra liée à elle.
  const s = LIVE_3D, c0 = w.at(f), fr = { ...c0, x: c0.x - c0.tz * 1.75, z: c0.z + c0.tx * 1.75 }, box = w.P.box, c = s.camera, fov = s.mode === 'emb' ? 62 : 50;
  const band = s.band || { t: 0, b: 1 }, cam = Live3DPure.camera(s.mode, fr, box, s.az, { fov, aspect: c.aspect, frac: band.b - band.t }, w.P.pts);
  c.near = cam.near; c.far = cam.far; c.fov = fov;
  c.position.set(cam.pos[0], cam.pos[1], cam.pos[2]); c.lookAt(cam.look[0], cam.look[1], cam.look[2]);
  // Hélico et Ensemble : le centre de l'image est déplacé au milieu de la zone libre entre les encarts du haut et le chrono.
  const W = s.px.w, H = s.px.h, shift = s.mode === 'emb' ? 0 : Math.round(H / 2 - (band.t + band.b) / 2 * H);
  if (shift) c.setViewOffset(W, H, 0, shift, W, H); else c.clearViewOffset();
  c.updateProjectionMatrix();
  w.dome.position.copy(c.position); w.dome.scale.setScalar(cam.far * .9);
  const fog = w.scene.fog;
  const wet = w.rain.visible ? .6 : 1;
  if (s.mode === 'ens') { fog.near = cam.dist * 1.2; fog.far = cam.dist * 4; } else if (s.mode === 'heli') { fog.near = 500 * wet; fog.far = 3600 * wet; } else { fog.near = 220 * wet; fog.far = 2400 * wet; }
  w.car.position.set(fr.x, 0, fr.z); w.car.rotation.y = Math.atan2(fr.tx, fr.tz);
  const bh = s.mode === 'ens' ? cam.dist / 25 : 0, bw = s.mode === 'ens' ? cam.dist / 700 : 1;
  w.beacon.visible = s.mode === 'ens'; w.beacon.position.set(fr.x, 0, fr.z); w.beacon.scale.set(bw, Math.max(1, bh), bw);
  w.wide.visible = s.mode === 'ens'; w.dashes.visible = w.posts.visible = s.mode !== 'ens';
  w.sun.position.set(fr.x + 400, 900, fr.z + 300); w.sun.target.position.set(fr.x, 0, fr.z); w.sun.target.updateMatrixWorld();
  w.rain.visible = w.rain.visible && s.mode !== 'ens';
  if (w.rain.visible) {
    w.rain.position.set(c.position.x, s.mode === 'heli' ? 20 : 0, c.position.z);
    const p = w.rain.geometry.attributes.position.array, dt = s.drop || 0;
    for (let i = 0; i < p.length; i += 6) { p[i + 1] -= dt; p[i + 4] -= dt; if (p[i + 1] < 0) { p[i + 1] += 50; p[i + 4] += 50; } }
    w.rain.geometry.attributes.position.needsUpdate = true;
  }
  fr.dist = cam.dist;
  return fr;
}
// Étiquettes HTML projetées (Départ, S1–S3, Arrivée, TOI) : masquées derrière la caméra, hors cadre ou sur un encart.
function live3dLabels(w, fr, W, H) {
  const s = LIVE_3D, T = THREE, v = new T.Vector3(), out = [], items = w.marks.map(m => ({ ...m, y: s.mode === 'ens' ? fr.dist / 70 : 9 }));
  if (s.mode !== 'emb') items.push({ t: 'TOI', cls: 'xme', p: fr, y: s.mode === 'ens' ? fr.dist / 25 + fr.dist / 60 : 9 });
  let html = '';
  for (const m of items) {
    v.set(m.p.x, m.y, m.p.z).project(s.camera);
    if (v.z > 1 || v.z < -1) continue;
    const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, bw = Math.max(28, m.t.length * 7.4 + 14), r = { x: x - bw / 2, y: y - 22, w: bw, h: 22 };
    if (r.x < 4 || r.y < 4 || r.x + r.w > W - 4 || r.y + r.h > H - 4) continue;
    const hit = q => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y;
    if (s.obstacles.some(hit) || out.some(hit)) continue;
    out.push(r);
    html += '<span class="' + m.cls + ' ' + (m.lv != null ? liveBcLv(m.lv) : '') + '" style="transform:translate(' + r.x.toFixed(0) + 'px,' + r.y.toFixed(0) + 'px)">' + esc(m.t) + '</span>';
  }
  if (s.labels && s.labels._h !== html) { s.labels.innerHTML = html; s.labels._h = html; }
}
// Image suivante : position (relecture, trajet en cours) interpolée à chaque image, sinon rendu au tick d'une seconde.
function live3dFrame() {
  const s = LIVE_3D; s.raf = null;
  if (!LIVE_BC.root || !live3dIs(LIVE_BC_VIEW) || s.status !== 'ready' || !liveBcAllowed()) return;
  // Relecture et glisser : chaque image ; trajet en cours en temps réel : 30 images/s au plus (batterie).
  const t = performance.now(), fast = !!(s.drag || LIVE_BC.replay), moving = fast || !!(s.st && s.st.ph === 'run');
  if (fast || (moving && t - s.last >= 32)) live3dRender(LIVE_BC.data ? liveBcState() : null, t);
  if (!liveBcReduced() && (s.drag || moving)) s.raf = requestAnimationFrame(live3dFrame);
}
function live3dKick() { if (LIVE_3D.raf == null && LIVE_3D.status === 'ready') LIVE_3D.raf = requestAnimationFrame(live3dFrame); }
function live3dRender(st, t) {
  const s = LIVE_3D, w = s.world; if (!w || !s.renderer) return;
  const box = liveBcEl('track'), W = box ? box.clientWidth : 0, H = box ? box.clientHeight : 0; if (!W || !H) return;
  const size = W + 'x' + H;
  if (s.size !== size) {
    s.size = size; s.px = { w: W, h: H }; s.renderer.setSize(W, H, false); s.camera.aspect = W / H;
    const ov = liveBcOverlays(box); s.obstacles = ov.map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
    // Zone libre verticale (fractions de la hauteur) : sous les encarts du haut, au-dessus du chrono.
    const t = Math.max(0, ...ov.filter(r => r.top).map(r => r.y + r.h)), b = Math.min(H, ...ov.filter(r => !r.top).map(r => r.y));
    s.band = b - t > H * .3 ? { t: t / H, b: b / H } : { t: 0, b: 1 };
  }
  if (st) s.st = st;
  const cur = s.st, f = cur && cur.valid ? cur.f : 0, d = LIVE_BC.data, rainAt = d && d.rain && d.rain.rainAt ? Date.parse(d.rain.rainAt + ':00Z') : NaN;
  w.rain.visible = !!(cur && cur.valid && Number.isFinite(rainAt) && cur.now >= rainAt);
  s.drop = s.last ? Math.min(3, ((t || performance.now()) - s.last) / 1000 * 28) : 0; s.last = t || performance.now();
  live3dSky(w, cur);
  const on = cur && cur.valid ? LiveBroadcast.lights(cur.ph, cur.countdown, !!LIVE_BC.replay) : 0;
  w.lamps.forEach((m, i) => m.color.set(i < on ? '#ff1a2e' : '#3a0d12'));
  const fr = live3dCamera(w, f);
  s.renderer.render(w.scene, s.camera); s.frames++;
  live3dLabels(w, fr, W, H);
  if (s.node) s.node.dataset.frames = String(s.frames);
}
// Appelé à chaque tick du Live (et à l'ouverture) : construit le monde si le tracé ou les couleurs de secteur ont changé.
function live3dUpdate(st, force) {
  const s = LIVE_3D, bc = LIVE_BC; if (!live3dIs(LIVE_BC_VIEW)) return;
  const node = liveBcEl('v3'); if (!node) return;
  node.classList.add('xon');
  if (s.status !== 'ready') { if (s.status === 'idle') live3dShow(LIVE_BC_VIEW); return; }
  s.mode = LIVE_BC_VIEW;
  if (!bc.circuit || !bc.data) { live3dDispose(); node.innerHTML = '<p class="bx-3dm">' + (bc.loading ? 'Tracé du trajet en cours de chargement…' : 'Tracé routier indisponible : pas de vue 3D sans itinéraire calculé.') + '</p>'; return; }
  if (!live3dRenderer(node)) return;
  const levels = bc.data.sectors.map(x => x.level), key = bc.route.signature + '|' + levels.join(',');
  if (s.key !== key) {
    s.scene && s.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { if (x.map) x.map.dispose(); x.dispose(); }); });
    let w; try { w = live3dBuild(bc.circuit, levels); } catch (e) { live3dFail('rendu 3D impossible'); return; }
    if (!w) { live3dFail('tracé inexploitable'); return; }
    s.world = w; s.scene = w.scene; s.key = key; s.skyKey = ''; s.camera = s.camera || new THREE.PerspectiveCamera(55, 1, 1, 9000); s.size = '';
  }
  // Boucle d'images active (relecture, trajet en cours, glisser) : c'est elle qui rend, pas de double rendu.
  if (s.raf == null || force) live3dRender(st || liveBcState());
  if (st && (st.ph === 'run' || bc.replay)) live3dKick();
}
