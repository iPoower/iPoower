// Carte de lecture du trajet : MapLibre CSP et PLAN.IGN déjà utilisés par GPS, jamais de nouveau calcul de route.
// @include app/trip-route-map-core.js
const TRIP_MAP_OPEN_KEY = 'twrc.trip-map.open';
const TRIP_MAP = { slot: null, model: null, map: null, markers: [], gen: 0, signature: null, state: null, timer: null, open: null, offline: false };
const TRIP_MUNICIPALITIES = TripRouteMapCore.createMunicipalityCache((url, ms) => fetchJSON(url, ms));
let tripMunicipalRenderTimer = null;
function tripMunicipalityPoint(p) {
  if (!p?.point) return null;
  // Les coordonnées déjà reçues pour la météo, jamais GEO.raw ni FIX. Départ/arrivée et lieux privés au centième ;
  // autres points de parcours au millième, comme la géométrie existante.
  const privatePoint = !Number.isInteger(p.k) || p.f === 0 || p.f === 1 || (S.locs || []).some(l => locHasCoords(l) && distKm(l,p.point) <= 1.5);
  return TripRouteMapCore.rounded(p.point, privatePoint ? 2 : 3);
}
const tripMunicipality = p => TRIP_MUNICIPALITIES.read(tripMunicipalityPoint(p));
function tripEnsureMunicipalities(points) {
  if (offlineNow()) return;
  for (const p of points) {
    const coord = tripMunicipalityPoint(p);
    if (!TRIP_MUNICIPALITIES.needs(coord)) continue;
    TRIP_MUNICIPALITIES.lookup(coord).then(() => {
      // Le cache reste en mémoire, une réponse tardive ne modifie JAMAIS le trajet ni une ligne d'un autre trajet.
      // Le rendu lit uniquement les points du trajet actuellement affiché.
      if (UI.view !== 'trajet') return;
      clearTimeout(tripMunicipalRenderTimer);
      tripMunicipalRenderTimer = setTimeout(() => { if (UI.view === 'trajet') renderTripView(); }, 50);
    });
  }
}
function tripMapDraftModel(t, rows, origin, dest, current) {
  if (!origin || !dest || !locHasCoords(origin) || !locHasCoords(dest)) return null;
  if (current && current.source === 'manual') {
    if (current.tripKey !== t?.key) return null;
    // Un brouillon modifié ne doit jamais afficher le tracé d'une ancienne intention.
    const from = current.originPoint || locById(current.originId), to = current.destinationPoint || locById(current.placeId);
    if (!TripRouteMapCore.same(from,origin) || !TripRouteMapCore.same(to,dest)) return null;
  }
  const model = TripRouteMapCore.model(t,rows);
  if (!model) return null;
  // Les extrémités du calcul OSRM sont déjà arrondies. Ne pas comparer aux fixes GPS bruts.
  const close = (a,b) => Math.abs(a.lat-b.lat) <= .0051 && Math.abs(a.lon-b.lon) <= .0051;
  if (!close(model.from,origin) || !close(model.to,dest)) return null;
  return { ...model, fromLabel: origin.name || 'Départ', toLabel: dest.name || 'Destination',
    departure: [tripDayTag(t.dep),tripHm(t.dep)].filter(Boolean).join(' ') };
}
function tripMapOpen() {
  if (TRIP_MAP.open == null) TRIP_MAP.open = lsGet(TRIP_MAP_OPEN_KEY) === '1';
  return TRIP_MAP.open;
}
function tripMapDispose() {
  TRIP_MAP.gen++; clearTimeout(TRIP_MAP.timer); TRIP_MAP.timer = null;
  for (const {marker} of TRIP_MAP.markers) try { marker.remove(); } catch (e) { /* déjà retiré */ }
  TRIP_MAP.markers = [];
  TRIP_MAP.slot?.querySelector('.trip-map-leaders')?.replaceChildren();
  if (TRIP_MAP.map) try { TRIP_MAP.map.remove(); } catch (e) { /* déjà retirée */ }
  TRIP_MAP.map = null; TRIP_MAP.signature = null; TRIP_MAP.state = null;
}
function tripMapDetach() {
  tripMapDispose(); TRIP_MAP.slot = null; TRIP_MAP.model = null;
}
function tripMapSignature(m) {
  return m ? JSON.stringify([m.key,m.geometry,m.weather.map(p=>p.point),document.documentElement.dataset.theme]) : null;
}
function tripMapSetMessage(message) {
  const slot = TRIP_MAP.slot, status = slot?.querySelector('.trip-map-status'), canvas = slot?.querySelector('.trip-map-canvas');
  if (status) { status.textContent = message || ''; status.hidden = !message; }
  if (canvas) canvas.hidden = !!message && TRIP_MAP.state !== 'loading';
}
function tripMapNamesHtml(m) {
  if (!m) return '';
  const names = TripRouteMapCore.municipalities(m.weather,tripMunicipality);
  const n = m.weather.filter(p=>p.point).length;
  return '<div class="trip-map-summary"><b>' + esc(f1(m.km)) + ' km par la route · ~' + Math.round(m.min) + ' min</b>' +
    '<span>A · ' + esc(m.fromLabel) + ' → B · ' + esc(m.toLabel) + '</span>' + (m.departure ? '<span>Départ analysé · ' + esc(m.departure) + '</span>' : '') + '<span>Communes aux points du parcours : ' +
    esc(names.length ? names.join(' · ') : 'non renseignées') + '</span><small>' + n + '/' + m.weather.length +
    ' points météo localisés · tracé OSRM conservé · communes indicatives, non exhaustives.</small></div>';
}
function tripMapInset(m) {
  if (!m) return '';
  const points=m.geometry.map(p=>FranceSituation.project({lat:p[0],lon:p[1]})).filter(Boolean);
  const svg=FranceSituation.route(m.geometry);
  if(!points.length || points.some(p=>p.frame!==points[0].frame))return svg;
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  const w=Math.max(19,right-left+6),h=Math.max(19,bottom-top+6),x=(left+right-w)/2,y=(top+bottom-h)/2;
  const fmt=n=>Number(n.toFixed(2));
  return svg.replace('</svg>','<rect class="trip-map-inset-zone" x="'+fmt(x)+'" y="'+fmt(y)+'" width="'+fmt(w)+'" height="'+fmt(h)+'" rx="2"/></svg>');
}
function tripMapHTML() {
  return '<details class="ux-fold trip-route-map" ' + (tripMapOpen() ? 'open' : '') + '><summary><span><b>CARTE DU TRAJET</b><small>Itinéraire analysé · points météo</small></span></summary>' +
    '<div class="ux-fold-body trip-map-body"><div class="trip-map-stage"><div class="trip-map-canvas" role="group" aria-label="Itinéraire et points météo (informations également disponibles dans le Tour du parcours)"></div>' +
    '<div class="trip-map-inset" aria-hidden="true"></div><svg class="trip-map-leaders" aria-hidden="true"></svg><p class="trip-map-status sub" role="status">Carte en préparation…</p></div>' +
    '<div class="trip-map-text"></div><small class="trip-map-credit">Carte © IGN Géoplateforme · PLAN.IGN · itinéraire OSRM · fond de situation IGN ADMIN EXPRESS 2026 (Licence Ouverte 2.0)</small></div></details>';
}
function tripMapRefreshMarkers(m) {
  for (const entry of TRIP_MAP.markers) {
    if (entry.index == null) continue;
    const p = m.weather[entry.index]; if (!p) continue;
    entry.el.dataset.lv = p.level; entry.el.querySelector('span').dataset.lv = p.level;
    entry.el.setAttribute('aria-pressed', String(PW.point === p.index));
    entry.el.setAttribute('aria-label', p.label + ' · ' + TripRouteMapCore.pointName(p,tripMunicipality(p)) + ' · ' + p.verdict);
  }
}
function tripMapLayoutMarkers(m = TRIP_MAP.model) {
  const map = TRIP_MAP.map, slot = TRIP_MAP.slot, node = slot?.querySelector('.trip-map-canvas'), lines = slot?.querySelector('.trip-map-leaders');
  if (!map || !m || !node || !lines || !node.clientWidth || !node.clientHeight) return;
  const items = TRIP_MAP.markers.filter(entry => entry.index != null);
  const anchors = items.map(entry=>map.project(entry.marker.getLngLat()));
  const avoid = TRIP_MAP.markers.filter(entry=>entry.index==null).map(entry=>{
    const a=map.project(entry.marker.getLngLat()), off=entry.marker.getOffset(); return {x:a.x+off.x,y:a.y+off.y};
  });
  // L'encart reste lisible et n'occulte aucun bouton météo.
  if(m.geometry.length)avoid.push({x:node.clientWidth-23,y:22},{x:node.clientWidth-68,y:22});
  const placed = FranceSituation.spread(anchors,{w:node.clientWidth,h:node.clientHeight,size:46,avoid});
  lines.setAttribute('viewBox','0 0 '+node.clientWidth+' '+node.clientHeight);
  lines.replaceChildren();
  const ns='http://www.w3.org/2000/svg';
  items.forEach((entry,i) => {
    const a=anchors[i], b=placed[i]; if (!a || !b) return;
    entry.marker.setOffset([b.x-a.x,b.y-a.y]);
    const line=document.createElementNS(ns,'line'); line.setAttribute('x1',a.x);line.setAttribute('y1',a.y);line.setAttribute('x2',b.x);line.setAttribute('y2',b.y);
    lines.append(line);
  });
}
function tripMapSelect(index) {
  if (!Number.isInteger(index) || !TRIP_MAP.model?.weather[index]) return;
  PW.point = index; renderTripView();
  const row = document.querySelector('#secTrip .pw-row[data-i="' + index + '"]');
  if (row) { row.focus({preventScroll:true}); row.scrollIntoView({block:'nearest',behavior:'auto'}); }
}
function tripMapAddMarkers(map,m) {
  const add = (point, label, index = null) => {
    const el = document.createElement(index == null ? 'div' : 'button');
    el.className = index == null ? 'trip-map-end' : 'trip-map-weather';
    const badge = document.createElement('span'); badge.textContent = label; el.appendChild(badge);
    const options = {element:el, anchor:'center'};
    if (index == null) { el.setAttribute('aria-hidden','true'); options.offset = label === 'A' ? [-14,-20] : [14,-20]; }
    else { el.type='button';el.dataset.index=String(index);el.addEventListener('click',()=>tripMapSelect(index)); }
    const marker = new maplibregl.Marker(options).setLngLat([point.lon,point.lat]).addTo(map);
    TRIP_MAP.markers.push({marker,el,index});
  };
  const first=m.geometry[0], last=m.geometry[m.geometry.length-1];
  add({lat:first[0],lon:first[1]},'A'); add({lat:last[0],lon:last[1]},'B');
  m.weather.forEach(p=>{if(p.point)add(p.point,p.label,p.index);});
  tripMapRefreshMarkers(m); tripMapLayoutMarkers(m);
}
async function tripParamMapMount(m) {
  if (!TRIP_MAP.slot || !tripMapOpen()) return;
  tripMapDispose();
  const sig = tripMapSignature(m), gen = TRIP_MAP.gen, slot = TRIP_MAP.slot,
    node = slot.querySelector('.trip-map-canvas');
  TRIP_MAP.signature = sig;
  const current = () => gen === TRIP_MAP.gen && TRIP_MAP.slot === slot && slot.isConnected && tripMapOpen();
  const fail = () => {
    if (!current()) return;
    tripMapDispose(); TRIP_MAP.signature = sig; TRIP_MAP.state = 'unavailable'; tripMapSetMessage('Carte indisponible');
  };
  if (!m || offlineNow() || !driveWebGL()) { TRIP_MAP.state='unavailable'; tripMapSetMessage('Carte indisponible'); return; }
  TRIP_MAP.state='loading'; node.hidden=false; tripMapSetMessage('Carte en préparation…');
  TRIP_MAP.timer=setTimeout(fail,18000);
  try {
    // Réutilisation exacte du chargeur CSP et du style de l’onglet GPS, sans toucher à ses fichiers.
    await loadMapLibre();
    if (!current()) return;
    const style = await driveGlStyle(document.documentElement.dataset.theme !== 'light','plan');
    if (!current()) return;
    style.layers = style.layers.filter(l=>l.id !== 'dv-b3d');
    const line = m.geometry.map(p=>[p[1],p[0]]), bounds = new maplibregl.LngLatBounds();
    line.forEach(p=>bounds.extend(p)); m.weather.forEach(p=>{if(p.point)bounds.extend([p.point.lon,p.point.lat]);});
    const map = new maplibregl.Map({container:node, style, center:line[0], zoom:9, pitch:0, bearing:0,
      attributionControl:false, fadeDuration:0, interactive:false, antialias:false, pixelRatio:Math.min(2,window.devicePixelRatio||1)});
    TRIP_MAP.map = map;
    map.on('error',()=>{if(current())queueMicrotask(fail);});
    map.once('load',()=>{
      if(!current())return;
      try{
        map.addSource('trip-route',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:line}}});
        map.addLayer({id:'trip-route-case',type:'line',source:'trip-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#184d76','line-width':8}});
        map.addLayer({id:'trip-route-line',type:'line',source:'trip-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#59b7f5','line-width':4}});
        map.fitBounds(bounds,{padding:{top:40,bottom:31,left:30,right:35},maxZoom:15,duration:0});
        // Le verdict peut avoir été rafraîchi pendant le chargement.
        tripMapAddMarkers(map,TRIP_MAP.model || m);
        map.on('resize',()=>{if(current()){map.fitBounds(bounds,{padding:{top:40,bottom:31,left:30,right:35},maxZoom:15,duration:0});tripMapLayoutMarkers();}});
        clearTimeout(TRIP_MAP.timer);TRIP_MAP.timer=null;TRIP_MAP.state='ready';tripMapSetMessage('');
      }catch(e){fail();}
    });
  } catch(e){fail();}
}
function tripMapRender(slot,m,dest) {
  if (!slot) { if(TRIP_MAP.slot)tripMapDetach(); return; }
  if (!dest) { if(TRIP_MAP.slot)tripMapDetach();slot.replaceChildren();return; }
  if (TRIP_MAP.slot !== slot) {
    tripMapDetach(); TRIP_MAP.slot=slot; slot.innerHTML=tripMapHTML();
    const fold=slot.querySelector('details');
    const syncFold = () => {
      if(!fold.isConnected || TRIP_MAP.slot!==slot)return;
      const changed=TRIP_MAP.open!==fold.open;
      TRIP_MAP.open=fold.open;
      if(changed)lsSet(TRIP_MAP_OPEN_KEY,fold.open?'1':'0'); // une préférence booléenne, aucune position ni nom.
      if(!fold.open){if(TRIP_MAP.state)tripMapDispose();return;}
      tripMapRender(slot,TRIP_MAP.model,dest);
    };
    fold.addEventListener('toggle',syncFold);
    // Le geste est synchrone, même si le navigateur diffère l'événement toggle (ou si un rendu intervient entre les deux).
    fold.querySelector('summary').addEventListener('click',e=>{e.preventDefault();fold.open=!fold.open;syncFold();});
  }
  TRIP_MAP.model=m;
  const text=slot.querySelector('.trip-map-text'), inset=slot.querySelector('.trip-map-inset');
  const summary=m?tripMapNamesHtml(m):'<p class="sub">Programme le trajet pour afficher sa géométrie analysée. Aucun autre itinéraire n’est calculé.</p>';
  if(text.innerHTML!==summary)text.innerHTML=summary;
  const insetHTML=tripMapInset(m);
  if(inset._tripHtml!==insetHTML){inset.innerHTML=insetHTML;inset._tripHtml=insetHTML;} inset.hidden=!m;
  if(!tripMapOpen())return;
  const sig=tripMapSignature(m), offline=offlineNow(), reconnect=TRIP_MAP.offline && !offline;
  TRIP_MAP.offline=offline;
  if(offline || !m){
    if(TRIP_MAP.map || TRIP_MAP.state==='loading')tripMapDispose();
    TRIP_MAP.signature=sig;TRIP_MAP.state='unavailable';tripMapSetMessage('Carte indisponible');return;
  }
  if(TRIP_MAP.signature!==sig || !TRIP_MAP.state || reconnect)tripParamMapMount(m);
  else if(TRIP_MAP.state==='ready')tripMapRefreshMarkers(m);
}
