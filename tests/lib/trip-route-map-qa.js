// 10 contrôles par format : vrai MapLibre, géocodage, tuiles, OSRM et météo simulés.
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {session,errors}=require('./context-session');
const {viewport,query,weather,setupTripMapFixture,searchResult,waitForRoute}=require('./trip-map-fixture');

async function select(s, name) {
  await searchResult(s);
  await s.p.locator('#secTrip [data-act=trip-dest-pick]').filter({hasText:'Commune fictive '+name}).click();
}
async function program(s) {
  const p=s.p;
  await p.locator('#secTrip input[name=tripWhen][value=later]').check();
  await p.fill('#tripTime','16:00');
  await p.selectOption('#tripCar',await p.evaluate(()=>S.cars[0].id));
  await p.locator('#secTrip [data-act=trip-plan]').click();
}
async function until(s, fn, label, steps=45) {
  for(let i=0;i<steps;i++){if(await s.p.evaluate(fn))return;await s.settle(1);}
  throw Error(label);
}
async function runRouteMapQA(b,check) {
  const verify=async (dev,id,label,fn)=>{
    try {await fn();check(dev+' · carte '+id+' : '+label,true);}
    catch(e){check(dev+' · carte '+id+' : '+label,false,e.message);throw e;}
  };
  for(const dev of ['iphone','pc']){
    const s=await session(b,{at:'2026-12-15T15:05:00+01:00',dev,wx:weather}),p=s.p;
    try{
      await p.setViewportSize(viewport[dev]);
      const {calls,state}=await setupTripMapFixture(s),errBefore=errors.length,consoleErrors=[],networkDiagnostics=[];
      p.on('console',m=>{
        if(m.type()!=='error')return;
        const msg=m.text();
        // Le harnais coupe réellement le réseau, y compris les preconnect de la page historique.
        // Ce diagnostic précis de WebKit n'est pas une exception JS ; il est comptabilisé séparément.
        const fonts=/^Failed to preconnect to https:\/\/fonts\.(?:googleapis|gstatic)\.com\/\. Error: Could not connect to proxy server 127\.0\.0\.1: Connection refused$/.test(msg);
        if(fonts||/Failed to load resource|Fetch API cannot load|network connection was lost|Internet connection appears to be offline/i.test(msg))networkDiagnostics.push(1);
        else consoleErrors.push(msg.split('?')[0].slice(0,200));
      });
      const tap=sel=>dev==='iphone'?p.locator(sel).tap():p.locator(sel).click();
      const fold='#secTrip .trip-route-map', summary=fold+' > summary';
      const gl=await p.evaluate(()=>driveWebGL());
      // Certains workers CI WebKit n'exposent pas WebGL. Dans cette situation la dégradation
      // est vérifiée explicitement et les assertions spécifiques au rendu ne prétendent pas l'avoir exercé.
      if(!gl)console.log('ℹ️ '+dev+' : moteur de test sans WebGL, repli vérifié (rendu réel à vérifier sur un moteur WebGL).');
      await select(s,'B');
      await verify(dev,'B01','destination choisie, panneau replié, aucun chargement MapLibre/IGN',async()=>{
        assert.equal(await p.locator(fold).count(),1);assert.equal(await p.locator(fold).evaluate(e=>e.open),false);
        assert.equal(calls.style,0);assert.equal(await p.evaluate(()=>!!TRIP_MAP.map),false);
      });
      await program(s);const startRoute=performance.now();await waitForRoute(s);
      const routeMs=Math.round(performance.now()-startRoute);
      await verify(dev,'B02','trajet programmé : géométrie existante et météo disponibles avant ouverture',async()=>{
        const ready=await p.evaluate(()=>({model:!!TRIP_MAP.model,points:TRIP_MAP.model?.weather.length,geo:TRIP_MAP.model?.geometry.length,rows:document.querySelectorAll('.pw-row').length,open:document.querySelector('.trip-route-map').open}));
        assert(ready.model&&ready.geo>2&&ready.points>=5&&ready.rows===ready.points);assert.equal(ready.open,false);assert.equal(calls.style,0);
      });
      const previousRoutes=calls.osrm, startMap=performance.now();
      await tap(summary);
      await until(s,()=>['ready','unavailable'].includes(TRIP_MAP.state),'Carte non stabilisée');
      const openMs=Math.round(performance.now()-startMap);
      await verify(dev,'B03','carte chargée à l’ouverture, tracé exact, A/B, cadrage et encart',async()=>{
        if(!gl){assert.match(await p.locator('.trip-map-status').innerText(),/Carte indisponible/);return;}
        const actual=await p.evaluate(()=>{
          const m=TRIP_MAP.model,map=TRIP_MAP.map;
          const line=map&&map.getStyle().sources['trip-route']?.data?.geometry?.coordinates;
          const bounds=map?.getBounds();
          return {state:TRIP_MAP.state,line,expected:m.geometry.map(p=>[p[1],p[0]]),bounds:!!bounds&&m.geometry.every(p=>bounds.contains([p[1],p[0]])),
            ends:[...document.querySelectorAll('.trip-map-end')].map(x=>x.textContent),points:[...document.querySelectorAll('.trip-map-weather')].map(x=>x.textContent),
            expectedPoints:m.weather.filter(x=>x.point).map(x=>x.label),
            inset:!!document.querySelector('.trip-map-inset .fr-inset-route')};
        });
        assert.equal(actual.state,'ready');assert.deepEqual(actual.line,actual.expected);assert(actual.bounds);assert.deepEqual(actual.ends,['A','B']);
        assert.deepEqual(actual.points,actual.expectedPoints);assert(actual.inset);assert.equal(calls.style,1);assert(calls.tiles>0);
        assert.equal(calls.osrm,previousRoutes,'aucun calcul de route par la carte');
      });
      await verify(dev,'B04','différentiel de tous les niveaux et des couleurs avec le Tour du parcours',async()=>{
        const values=await p.evaluate(()=>({rows:[...document.querySelectorAll('#secTrip .pw-row')].map(x=>({lv:x.querySelector('i').dataset.lv,color:getComputedStyle(x.querySelector('i')).backgroundColor,id:x.querySelector('i').textContent})),
          map:[...document.querySelectorAll('.trip-map-weather')].map(x=>({lv:x.querySelector('span').dataset.lv,color:getComputedStyle(x.querySelector('span')).backgroundColor,id:x.textContent})),
          model:TRIP_MAP.model.weather.map(x=>({lv:x.level,id:x.label}))}));
        assert.deepEqual(values.model,values.rows.map(({lv,id})=>({lv,id})));
        assert(new Set(values.rows.map(x=>x.lv)).size>=2,'fixture avec des niveaux différents');
        if(gl)assert.deepEqual(values.map,values.rows);
      });
      await verify(dev,'B05','sélection carte vers ligne et ligne vers carte, même instance conservée',async()=>{
        const gen=await p.evaluate(()=>TRIP_MAP.gen);
        if(gl){await tap('.trip-map-weather[data-index="2"]');assert.equal(await p.locator('.pw-row[data-i="2"]').getAttribute('aria-pressed'),'true');}
        await tap('.pw-row[data-i="1"]');
        assert.equal(await p.evaluate(()=>PW.point),1);
        if(gl){assert.equal(await p.locator('.trip-map-weather[data-index="1"]').getAttribute('aria-pressed'),'true');assert.equal(await p.evaluate(()=>TRIP_MAP.gen),gen);}
      });
      await until(s,()=>{const rows=[...document.querySelectorAll('.pw-pt b')];return rows.length&&rows.every(e=>/Commune fictive (Alpha|Beta|Gamma)/.test(e.textContent))},'Noms non reçus');
      await verify(dev,'B06','communes et résumé textuel, cache mémoire sans adresse ni nouvelle requête au rendu',async()=>{
        const names=await p.locator('.pw-pt b').allTextContents(),txt=await p.locator('.trip-map-text').innerText();
        assert(names.every(n=>n.includes('Commune fictive')));assert.match(txt,/42(?:,0)? km par la route · ~\d+ min/);
        assert.match(txt,/Départ analysé · .*16:00/);assert.match(txt,/Commune fictive Alpha/);assert.match(txt,/Commune fictive Gamma/);
        assert.doesNotMatch(txt,/Adresse fictive à ne pas afficher/);
        const previous=calls.reverse.length;assert(previous>0);
        await p.evaluate(()=>{renderTripView();renderTripView()});await s.settle(2);assert.equal(calls.reverse.length,previous);
        assert(calls.reverse.every(v=>/^-?\d+(?:\.\d{1,3})?$/.test(v.lat)&&/^-?\d+(?:\.\d{1,3})?$/.test(v.lon)));
      });
      await verify(dev,'B07','200 px, cibles météo de 44 px et texte accessible',async()=>{
        const layout=await p.evaluate(()=>({height:document.querySelector('.trip-map-stage').getBoundingClientRect().height,scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,
          small:[...document.querySelectorAll('.trip-map-weather')].some(e=>e.getBoundingClientRect().width<43.5||e.getBoundingClientRect().height<43.5||!e.getAttribute('aria-label')),
          rects:[...document.querySelectorAll('.trip-map-weather')].map(e=>e.getBoundingClientRect().toJSON())}));
        assert(Math.abs(layout.height-200)<=2);assert(layout.scroll<=layout.width+1);assert(!layout.small);
        for(let i=0;i<layout.rects.length;i++)for(let j=i+1;j<layout.rects.length;j++){
          const a=layout.rects[i],b=layout.rects[j];assert(a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1,'cibles météo superposées');
        }
        assert.match(await p.locator('.trip-map-summary').innerText(),/A · .*→ B ·/);
      });
      if(process.env.RC_CAPTURE_DIR&&gl) {
        if(dev==='pc')await p.locator('.trip-route-state').evaluate(e=>e.scrollIntoView({block:'center'}));
        else await p.locator(fold).evaluate(e=>e.scrollIntoView({block:'start'}));
        await s.settle(1);
        await p.screenshot({path:path.join(process.env.RC_CAPTURE_DIR,'b-after-'+dev+'.png'),scale:'css',animations:'disabled'});
        console.log('MESURE B '+JSON.stringify({dev,routeMs,openMs}));
      }
      await tap(summary); await s.settle(1);
      await verify(dev,'B08','panneau fermé, instance libérée et préférence conservée au rechargement',async()=>{
        assert.equal(await p.evaluate(()=>TRIP_MAP.map),null);assert.equal(await p.evaluate(()=>lsGet('twrc.trip-map.open')),'0');
        await p.evaluate(async()=>{await TWRC_VAULT.flush();if(TWRC_VAULT.pendingWrites||TWRC_VAULT.error)throw Error('écriture non confirmée')});
        await p.reload();await s.settle(5);
        await p.evaluate(()=>{UI.view='trajet';renderAll()});await waitForRoute(s);
        assert.equal(await p.locator(fold).evaluate(e=>e.open),false);assert.equal(await p.evaluate(()=>!!TRIP_MAP.map),false);
      });
      await verify(dev,'B09','service de carte indisponible et hors ligne : reste du trajet fonctionnel',async()=>{
        state.styleFail=true; await tap(summary);
        await until(s,()=>TRIP_MAP.state==='unavailable','Message indisponible absent');
        assert.match(await p.locator('.trip-map-status').innerText(),/Carte indisponible/);
        assert(await p.locator('#tripDestQ').isVisible());assert(await p.locator('.pw-tower').isVisible());
        await s.c.setOffline(true);await s.settle(2);
        assert.match(await p.locator('.trip-map-status').innerText(),/Carte indisponible/);
        assert(await p.locator('#secTrip [data-act=trip-plan]').isVisible());
        await s.c.setOffline(false);state.styleFail=false;await s.settle(3);
      });
      await verify(dev,'B10','nouvelle destination : aucun ancien tracé ; repli Point N si géocodage échoue et JS/CSP intacts',async()=>{
        state.reverseFail=true;await p.fill('#tripDestQ',query);
        assert.equal(await p.locator(fold).count(),0,'ancien panneau retiré dès la saisie');
        await select(s,'C');
        assert.equal(await p.evaluate(()=>TRIP_MAP.model),null,'ancien tracé interdit pour un autre brouillon');
        await program(s);await waitForRoute(s);
        await until(s,()=>TRIP_MAP.model?.toLabel?.includes('Commune fictive C'),'Nouvelle géométrie absente');
        await s.settle(6);
        assert((await p.locator('.pw-pt b').allTextContents()).some(n=>/^Point \d+$/.test(n)),'points intermédiaires sans commune : repli');
        assert.deepEqual(await p.evaluate(()=>window.__csp),[]);assert.equal(errors.length,errBefore);assert.deepEqual(consoleErrors,[]);
        if(networkDiagnostics.length)console.log('ℹ️ '+dev+' : '+networkDiagnostics.length+' diagnostics réseau attendus dans le scénario simulé (coupure/refus).');
      });
    } finally {await s.c.close();}
  }
}
module.exports={runRouteMapQA};
