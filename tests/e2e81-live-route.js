// Vrai onglet Live (après Trajet) + Leaflet, uniquement sur route, météo et positions fictives.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { session, BR, errors } = require('./lib/context-session');
let n=0, stage=''; const check=async(label,fn)=>{stage=label;await fn();n++;console.log('✅ '+label);};
(async()=>{
 const browser=await BR.launch();
 try {
  for(const dev of ['iphone','pc']){
   const s=await session(browser,{at:'2026-10-20T08:00:00+02:00',dev}),p=s.p;
   try{
    // Fond explicitement fictif : la géométrie et Leaflet sont réellement rendus.
    await s.c.route(/arcgisonline|tile\.openstreetmap/,r=>r.fulfill({status:200,contentType:'image/svg+xml',body:
     '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#131c26"/><path d="M0 110H256M100 0V256M0 220L256 15" stroke="#283847" stroke-width="6"/><text x="12" y="40" fill="#637487" font-size="10">FOND FICTIF · ESSAI</text></svg>'}));
    await p.evaluate(()=>{
     UI.view='live';renderAll();APP_CONTEXT.rendering=true;
     const hs=[{t:'2026-10-20T08:00',T:9,P:0,vis:10000,wind:8,gust:12,code:3},
      {t:'2026-10-20T08:00',T:7,P:1.5,vis:800,wind:18,gust:30,code:45}];
     M.liveRouteFixture={hs,mode:'live',days:[]};RAW.liveRouteFixture={t:Date.now()};
     const dep='2026-10-20T08:00';
     window.__lrTrip={key:'live-route-fixture',src:'local',from:'Lieu A',to:'Lieu B',dep,arr:addMin(dep,30),running:false,
      l:{routed:true,byTime:true,km:8,min:30,from:{lat:48,lon:2},to:{lat:48.02,lon:2.06},g:[[48,2],[48.02,2],[48.02,2.06]],pts:[{f:.25,km:1},{f:.5,km:4},{f:.75,km:7}]},
      seq:[{hs,i:0,f:0,lat:48,lon:2,t:dep},{hs,i:1,f:.65,lat:48.02,lon:2.02,t:addMin(dep,20)},{hs,i:0,f:1,lat:48.02,lon:2.06,t:addMin(dep,30)}]};
     window.__lrRender=()=>{APP_CONTEXT.snapshot=Object.freeze({...APP_CONTEXT.snapshot,nextTrip:__lrTrip,activeTrip:__lrTrip&&__lrTrip.running?__lrTrip:null});renderLive();};
     __lrRender();
    });
    await check(dev+' · retransmission (vue Plan) : circuit réel, feux, HUD, grille, secteurs, télémétrie, pluie, radio, direction de course',async()=>{
     assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),'plan');
     assert.equal(await p.locator('#secLive [data-bx-view=plan]').getAttribute('aria-pressed'),'true');
     assert(!(await p.locator('#garageLiveRoute').isVisible()),'le cockpit Carte reste masqué en vue Plan');
     assert.equal(await p.locator('#secLive .bx-lamp').count(),5);
     assert.match(await p.locator('#secLive .bx-lim').innerText(),/non disponible/i);assert.match(await p.locator('#secLive .bx-lim').getAttribute('aria-label'),/Limitation non disponible/);
     assert.equal(await p.locator('#secLive .bx-track .tk-sec').count(),3);
     // Étiquettes du circuit : aucune ne recouvre une autre étiquette ni un encart (feux, état, vitesse, chrono) ; la pastille TOI mobile est à part.
     const bxOverlaps=()=>p.evaluate(()=>{const box=document.querySelector('#secLive .bx-track'),o=box.getBoundingClientRect(),R=r=>({x:r.left-o.left,y:r.top-o.top,w:r.width,h:r.height,});
      const hit=(a,b)=>a.x<b.x+b.w-.5&&b.x<a.x+a.w-.5&&a.y<b.y+b.h-.5&&b.y<a.y+a.h-.5;
      const labels=[...box.querySelectorAll('svg text')].filter(t=>!t.closest('[data-bx=car]')).map(t=>({t:t.textContent,...R(t.getBoundingClientRect())}));
      const panes=[...box.querySelectorAll('.bx-lights,.bx-lstate,.bx-spd,.bx-hud')].map(n=>({t:n.className,...R(n.getBoundingClientRect())}));
      const bad=[];labels.forEach((a,i)=>{labels.slice(i+1).forEach(b=>{if(hit(a,b))bad.push(a.t+' × '+b.t);});panes.forEach(b=>{if(hit(a,b))bad.push(a.t+' × '+b.t);});});
      return{bad,n:labels.length,h:box.clientHeight,title:document.querySelector('[data-bx=title]').textContent};});
     // Trajet fictif plus riche (Lieu A → Lieu B, coordonnées génériques) : heures entières pour la grille et la pluie.
     await p.evaluate(()=>{
      window.__lrSaved=__lrTrip;
      const dep='2026-10-20T08:10',hours=Array.from({length:14},(_,k)=>'2026-10-20T'+String(4+k).padStart(2,'0')+':00');
      const mk=(b)=>hours.map((t,k)=>({t,T:b+k*.6,Tr:b-1+k*.7,P:k>=6?1.4:0,vis:9000,gust:20,code:k>=6?61:3}));
      const g=[];for(let i=0;i<=60;i++){const u=i/60;g.push([48+.18*u+.025*Math.sin(u*9),2+.22*u+.03*Math.sin(u*5+1)]);}
      const seq=[[0,1.5,0],[.25,.6,8],[.5,-1.2,16],[.75,1.8,24],[1,2.6,32]].map(([f,b,km],j)=>{const hs=mk(b);M['bx'+j]={hs,mode:'live',days:[]};RAW['bx'+j]={t:Date.now()-6e4};return{hs,i:4,f,km,name:'Point '+(j+1),lat:48+.18*f,lon:2+.22*f,t:dep};});
      __lrTrip={key:'live-bx-fixture',src:'local',from:'Lieu A',to:'Lieu B',dep,arr:addMin(dep,38),running:false,seq,
       l:{routed:true,byTime:true,km:32,min:38,from:{lat:48,lon:2},to:{lat:48.18,lon:2.22},g,pts:[{f:.3,km:8},{f:.6,km:19},{f:.85,km:28}]}};
      __lrRender();
     });
     await p.clock.runFor(1100);
     const st=await p.evaluate(()=>({rows:LIVE_BC.data.grid.length,shift:LIVE_BC.data.shift,route:!!LIVE_BC.route,secs:document.querySelectorAll('#secLive .bx-sb').length,
      tow:document.querySelectorAll('#secLive .bx-row').length,mine:document.querySelector('#secLive .bx-row[aria-pressed=true] .xtag').textContent,
      hud:document.querySelector('[data-bx=hud-big]').textContent,ls:document.querySelector('[data-bx=lstate]').textContent,
      radio:document.querySelector('[data-bx=radio]').textContent,iv:document.querySelector('[data-bx=iv]').textContent,rc:LIVE_BC.log.length,
      chart:document.querySelectorAll('[data-bx=fig] svg path').length,speed:document.querySelectorAll('[data-bx=vfig] svg path').length}));
     // 08:00 pour un départ à 08:10 : −1 h à −3 h sont passés et exclus (règle des créneaux de Trajet), 0 à +3 h restent.
     assert.equal(st.rows,4,JSON.stringify(st));assert.equal(st.tow,4);
     assert.deepEqual(await p.evaluate(()=>LIVE_BC.data.grid.map(r=>r.shift).sort((a,b)=>a-b)),[0,1,2,3]);assert.equal(st.mine,'TOI');assert.equal(st.shift,0);assert(st.route);assert.equal(st.secs,3);
     assert.match(st.hud,/^T−00:(09|10):\d\d$/);assert.equal(st.ls,'SUR LA GRILLE');assert.match(st.radio,/^« .+ »$/);assert.match(st.iv,/^(\+|−|SEC|MOUILLÉ)/);
     assert(st.rc>=1);assert(st.chart>=1);assert(st.speed>=1);
     // Titre du circuit : phase réelle, jamais « en direct » avant le départ ; départ et destination restent dans l'en-tête du Live.
     {const t=await bxOverlaps();assert.match(t.title,/^Circuit du trajet · .+ km · sur la grille$/,t.title);assert.doesNotMatch(t.title,/en direct|Lieu A/,t.title);assert.deepEqual(t.bad,[],JSON.stringify(t));assert(t.n>=6,JSON.stringify(t));}
     assert.match(await p.locator('#secLive .bx-sb').first().innerText(),/PRÉVU/);
     assert.doesNotMatch(await p.locator('#secLive .bx-secs').innerText(),/\b\d\d:\d\d\b/,'durées de secteur jamais écrites comme une heure');
     // Une ligne de la grille teste un autre départ à l'écran : rien n'est enregistré.
     const before=await p.evaluate(()=>JSON.stringify([__lrTrip.dep,appDay().nextDestination]));
     const pick=await p.locator('#secLive .bx-row[aria-pressed=false]').first().getAttribute('data-bx-shift');
     await p.locator('#secLive .bx-row[data-bx-shift="'+pick+'"]').click();
     assert.equal(await p.locator('#secLive .bx-row[data-bx-shift="'+pick+'"]').getAttribute('aria-pressed'),'true');
     assert.equal(await p.locator('#secLive .bx-row[aria-pressed=true]').count(),1);
     assert.match(await p.locator('[data-bx=dep-sub]').innerText(),/départ testé · non enregistré/);
     assert(await p.locator('#secLive [data-bx-act=reset]').isVisible());
     assert.equal(await p.evaluate(()=>JSON.stringify([__lrTrip.dep,appDay().nextDestination])),before);
     await p.locator('#secLive [data-bx-act=reset]').click();assert.equal(await p.evaluate(()=>LIVE_BC.shift),0);
     assert(!(await p.locator('#secLive [data-bx-act=reset]').isVisible()));
     // Relecture accélérée : feux à la seconde, puis secteurs, puis drapeau à damier, retour au temps réel.
     await p.locator('#secLive [data-bx-act=replay]').click();assert(await p.locator('#secLive [data-bx-act=replay]').isDisabled());
     assert.match(await p.locator('[data-bx=title]').innerText(),/relecture accélérée$/i);
     await p.clock.runFor(3500);assert.equal(await p.locator('[data-bx=lstate]').innerText(),'FEUX');
     assert(Number(await p.locator('[data-bx=lights]').getAttribute('data-on'))>=1);
     await p.clock.runFor(4000);assert.match(await p.locator('[data-bx=lstate]').innerText(),/^S[123] EN COURS$/);
     await p.clock.runFor(52000);
     const log=await p.evaluate(()=>LIVE_BC.log.map(m=>m.text).join(' | '));
     assert.match(log,/Feux éteints/);assert.match(log,/Secteur 1 bouclé/);assert.match(log,/Drapeau à damier/);
     assert.equal(await p.evaluate(()=>LIVE_BC.replay),null);assert(!(await p.locator('#secLive [data-bx-act=replay]').isDisabled()));
     assert.equal(await p.locator('[data-bx=lstate]').innerText(),'SUR LA GRILLE');
     // Mouvement réduit : pas de relecture animée, bouton grisé avec la raison.
     await p.emulateMedia({reducedMotion:'reduce'});await p.clock.runFor(1100);
     assert(await p.locator('#secLive [data-bx-act=replay]').isDisabled());
     assert.match(await p.locator('#secLive [data-bx-act=replay]').getAttribute('title')||'',/Réduire les animations/);
     await p.emulateMedia({reducedMotion:'no-preference'});await p.clock.runFor(1100);
     for(const width of [320,375,414,1280]){
      await p.setViewportSize({width,height:896});await p.clock.runFor(1100);
      const o=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,small:[...document.querySelectorAll('#secLive .bx button')].filter(b=>b.offsetParent&&b.getBoundingClientRect().height<36).map(b=>b.textContent)}));
      assert(o.scroll<=o.width+1,JSON.stringify(o));assert.deepEqual(o.small,[],JSON.stringify(o));
      const lb=await bxOverlaps();assert.deepEqual(lb.bad,[],width+' '+JSON.stringify(lb));
     }
     // Route presque rectiligne nord-sud (cas réel le plus courant, coordonnées fictives) : le circuit gagne de la hauteur sur téléphone
     // au lieu de devenir un trait fin, et ses étiquettes restent lisibles à toutes les largeurs.
     await p.evaluate(()=>{const g=[];for(let i=0;i<=60;i++){const u=i/60;g.push([48+.24*u,2+.012*Math.sin(u*7)]);}
      __lrTrip={...__lrTrip,key:'live-bx-straight',l:{...__lrTrip.l,to:{lat:48.24,lon:2},g}};__lrRender();});
     // Le circuit est redessiné au plus tard au battement suivant (1 s) si l'observateur de taille ne l'a pas signalé (WebKit et horloge simulée).
     for(const width of [320,375,414,1280]){
      await p.setViewportSize({width,height:896});await p.clock.runFor(1100);
      const lb=await bxOverlaps();assert.deepEqual(lb.bad,[],width+' '+JSON.stringify(lb));assert(lb.n>=6,width+' '+JSON.stringify(lb));
      if(width<560)assert(lb.h>520&&lb.h<=660,width+' hauteur '+lb.h+' '+await p.evaluate(()=>JSON.stringify([LIVE_BC.trip&&LIVE_BC.trip.key,LIVE_BC.circuit&&LIVE_BC.circuit.box,document.querySelector('#secLive .bx-track').style.height,LIVE_BC.route&&LIVE_BC.route.signature.slice(0,80)])));
     }
     await p.setViewportSize({width:dev==='iphone'?414:1280,height:896});await p.clock.runFor(300);
     await p.locator('#secLive .bx').screenshot({path:path.join(process.env.SP,'place-live-broadcast-'+BR.NAME+'-'+dev+'.png'),scale:'css',animations:'disabled'});
     // Les 50 s de relecture laissent tourner les cycles météo de l'app : la source fictive d'origine est reposée telle quelle.
     await p.evaluate(()=>{__lrTrip=window.__lrSaved;M.liveRouteFixture={hs:__lrTrip.seq[0].hs,mode:'live',days:[]};RAW.liveRouteFixture={t:Date.now()};__lrRender();});
    });
    // Le cockpit cartographique historique vit dans la vue Carte (choix retenu pour la session).
    await p.locator('#secLive [data-bx-view=carte]').click();
    assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),'carte');
    await p.locator('#garageLiveRoute').scrollIntoViewIfNeeded();
    await p.waitForFunction(()=>!!GARAGE_LIVE.map&&!!GARAGE_LIVE.marker);
    await check(dev+' · onglet Live dédié après Trajet : carte Leaflet et même silhouette',async()=>{
     assert.equal(await p.locator('#viewSeg [data-act=view]').count(),7);
     assert.deepEqual(await p.locator('#viewSeg [data-act=view]').evaluateAll(b=>b.map(x=>x.dataset.v)),['meteo','pneus','trajet','live','gps','garage','analyse']);
     assert.equal(await p.locator('#viewSeg [data-v=live]').getAttribute('aria-pressed'),'true');
     assert.equal(await p.locator('#secLive #garageLiveRoute').count(),1);
     assert.equal(await p.locator('#secGarage #garageLiveRoute').count(),0);
     assert(await p.locator('#secLive').isVisible());assert(!(await p.locator('#secGarage').isVisible()));
     assert.match(await p.locator('#secLive .live-route').innerText(),/Lieu A[\s\S]*Lieu B/);
     assert.equal(await p.locator('#garageLiveRoute .leaflet-container').count(),1);
     assert.equal(await p.locator('#garageLiveRoute .lr-vehicle-icon .twin-car-svg').count(),1);
     assert.equal(await p.locator('#garageLiveRoute .lr-sectors span').count(),3);
     // Mode par défaut : position estimée (départ prévu 08:00 = maintenant), jamais une position GPS.
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-mode'),'estimate');
     assert.equal(await p.locator('[data-lr=estimate]').getAttribute('aria-pressed'),'true');
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-signal'),'estimate');
     assert.match(await p.locator('.lr-mode').innerText(),/ESTIMÉE · EN ROUTE/);
     assert.match(await p.locator('.lr-signal').innerText(),/POSITION ESTIMÉE.*aucune position GPS réelle/);
     assert(await p.locator('#garageRouteTime').isDisabled());
     await p.locator('[data-lr=simulation]').click();
     assert.match(await p.locator('#garageLiveRoute').innerText(),/SIMULATION.*PRÉPARATION/s);
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-signal'),'simulation');
     assert.match(await p.locator('.lr-signal').innerText(),/sans position GPS réelle/);
     assert.match(await p.locator('[data-lr-value=weather]').innerText(),/Visibilité réduite prévue/);
     assert.equal(await p.locator('.lr-weather-icon').count(),3);
    });
    await check(dev+' · curseur réel, distance, durée et lecture indépendante du GPS',async()=>{
     await p.locator('#garageRouteTime').focus();await p.keyboard.press('Home');
     for(let i=0;i<5;i++)await p.keyboard.press('ArrowRight');
     const before=await p.evaluate(()=>({f:GARAGE_LIVE.fraction,gps:FIX&&{...FIX},car:appDay().activeCarId,dest:JSON.stringify(appDay().nextDestination),network:performance.getEntriesByType('resource').filter(x=>/open-meteo|project-osrm/.test(x.name)).length}));
     assert(before.f>0);
     await p.locator('[data-lr=play]').click();await p.clock.runFor(1700);
     await p.locator('[data-lr=play]').click();
     const after=await p.evaluate(()=>({f:GARAGE_LIVE.fraction,gps:FIX&&{...FIX},car:appDay().activeCarId,dest:JSON.stringify(appDay().nextDestination),network:performance.getEntriesByType('resource').filter(x=>/open-meteo|project-osrm/.test(x.name)).length}));
     assert(after.f>before.f);assert.deepEqual(after.gps,before.gps);assert.equal(after.car,before.car);assert.equal(after.dest,before.dest);assert.equal(after.network,before.network);
     assert.match(await p.locator('[data-lr-value=clock]').innerText(),/Durée simulée.*passage simulé/);
    });
    await check(dev+' · rerendus et météo actualisée préservent carte, zoom, curseur et focus',async()=>{
     const result=await p.evaluate(()=>{
      const root=GARAGE_LIVE.root,map=GARAGE_LIVE.map,slider=root.querySelector('input');slider.focus();const f=GARAGE_LIVE.fraction;
      map.setZoom(12);const zoom=map.getZoom();const original=JSON.stringify(__lrTrip);
      for(let i=0;i<12;i++)renderLive();const unchanged=original===JSON.stringify(__lrTrip);
      M.liveRouteFixture.hs[0].T=10;const updated=JSON.stringify(__lrTrip);__lrRender();
      return{sameRoot:root===GARAGE_LIVE.root,sameMap:map===GARAGE_LIVE.map,focus:document.activeElement===slider,f:GARAGE_LIVE.fraction,expected:f,zoom:map.getZoom(),expectedZoom:zoom,unchanged:unchanged&&updated===JSON.stringify(__lrTrip)};
     });
     assert(result.sameRoot&&result.sameMap&&result.focus&&result.unchanged,JSON.stringify(result));assert.equal(result.f,result.expected);assert.equal(result.zoom,result.expectedZoom);
    });
    await check(dev+' · vue compacte et thèmes sans débordement sur 320, 375, 414 et PC',async()=>{
     await p.locator('[data-lr=compact]').click();assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-compact'),'true');
     await p.evaluate(()=>{UI.view='meteo';renderLive();UI.view='live';__lrRender();});
     await p.locator('#garageLiveRoute').scrollIntoViewIfNeeded();await p.waitForFunction(()=>!!GARAGE_LIVE.map);
     assert.equal(await p.locator('[data-lr=compact]').getAttribute('aria-pressed'),'true');
     await p.locator('[data-lr=compact]').click();
     for(const theme of ['dark','light'])for(const width of [320,375,414,1280]){
      await p.setViewportSize({width,height:896});await p.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      await p.evaluate(()=>garageLiveEnsure());
      const sizes=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,targets:[...document.querySelectorAll('#garageLiveRoute .btn,#garageRouteTime')].map(x=>x.getBoundingClientRect().height)}));
      assert(sizes.scroll<=sizes.width+1,JSON.stringify(sizes));assert(sizes.targets.every(h=>h>=44),JSON.stringify(sizes));
     }
     await p.setViewportSize({width:dev==='iphone'?414:1280,height:896});await p.evaluate(()=>{document.documentElement.dataset.theme='dark';});await p.evaluate(()=>garageLiveEnsure());
     await p.locator('#garageLiveRoute').screenshot({path:path.join(process.env.SP,'place-live-route-'+BR.NAME+'-'+dev+'.png'),scale:'css',animations:'disabled'});
    });
    await check(dev+' · mouvement réduit et hors écran arrêtent la lecture sans saut temporel',async()=>{
     // Retour au Live (vue compacte ci-dessus) : mode par défaut rétabli, la lecture exige la Simulation.
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-mode'),'estimate');
     await p.locator('#garageLiveRoute').scrollIntoViewIfNeeded();await p.waitForFunction(()=>GARAGE_LIVE.visible,null,{timeout:5000});
     await p.locator('[data-lr=simulation]').click();assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-mode'),'simulation');
     await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(150);await p.clock.runFor(1200);
     await p.waitForFunction(()=>document.querySelector('#garageLiveRoute [data-lr=play]').disabled,null,{timeout:5000});
     assert(await p.locator('[data-lr=play]').isDisabled());
     assert.match(await p.locator('[data-lr=play]').getAttribute('title')||'',/Réduire les animations/,'bouton grisé sans explication');
     await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForTimeout(150);await p.clock.runFor(1200);
     await p.waitForFunction(()=>!document.querySelector('#garageLiveRoute [data-lr=play]').disabled,null,{timeout:5000});
     await p.locator('[data-lr=play]').click();await p.clock.runFor(250);
     const viewport=p.viewportSize();
     // Un viewport court garantit un vrai passage hors écran, y compris sur PC.
     // Attendre la géométrie puis IntersectionObserver, pas un délai fixe de 150 ms.
     // Dans l'onglet Live, le cockpit est en haut de page : on le fait sortir par le haut (marge de défilement d'essai).
     await p.setViewportSize({...viewport,height:360});
     await p.evaluate(()=>{document.body.style.paddingBottom='300vh';const r=document.querySelector('#garageLiveRoute').getBoundingClientRect();scrollTo({top:scrollY+r.bottom+20,behavior:'instant'});});
     await p.waitForFunction(()=>{const r=document.querySelector('#garageLiveRoute').getBoundingClientRect();return r.top>=innerHeight||r.bottom<=0;},null,{timeout:5000});
     await p.waitForFunction(()=>!GARAGE_LIVE.visible&&!GARAGE_LIVE.playing,null,{timeout:5000});
     assert.equal(await p.evaluate(()=>GARAGE_LIVE.playing),false);
     const f=await p.evaluate(()=>GARAGE_LIVE.fraction);await p.clock.runFor(3000);assert.equal(await p.evaluate(()=>GARAGE_LIVE.fraction),f);
     await p.setViewportSize(viewport);await p.evaluate(()=>{document.body.style.paddingBottom='';});
     await p.locator('#garageLiveRoute').scrollIntoViewIfNeeded();
     await p.waitForFunction(()=>GARAGE_LIVE.visible,null,{timeout:5000});
    });
    await check(dev+' · position estimée : feux, compte à rebours, vitesse prévue par tronçon, aucun GPS ni réseau',async()=>{
     const watch=()=>p.evaluate(()=>({gps:FIX&&{...FIX},auto:S.gpsAuto,live:[LIVE.key,LIVE.phase],network:performance.getEntriesByType('resource').filter(x=>/open-meteo|project-osrm/.test(x.name)).length}));
     const before=await watch();
     // Départ fictif dans 2 à 3 min (heure murale de Paris, convention de l'app) : trois feux allumés.
     const dep0=await p.evaluate(()=>{const d=__lrTrip.dep,dep=addMin(localTs(Date.now()),3);__lrTrip={...__lrTrip,dep,arr:addMin(dep,30)};__lrRender();return d;});
     await p.locator('[data-lr=estimate]').click();
     const root=p.locator('#garageLiveRoute'),text=k=>p.locator('[data-lr-value='+k+']').innerText(),lit=()=>p.locator('.lr-lights i[data-on=true]').count();
     assert.equal(await root.getAttribute('data-mode'),'estimate');assert.equal(await root.getAttribute('data-signal'),'estimate');assert.equal(await root.getAttribute('data-live'),'false');
     assert.equal(await p.locator('[data-lr=estimate]').getAttribute('aria-pressed'),'true');
     assert.match(await p.locator('.lr-signal').innerText(),/POSITION ESTIMÉE.*vitesse prévue par tronçon \(OSRM\).*aucune position GPS réelle/);
     assert.match(await p.locator('.lr-mode').innerText(),/ESTIMÉE · AVANT LE DÉPART/);
     assert.equal(await text('start-label'),'DÉPART DANS');assert.match(await text('start'),/^0[23]:\d\d$/);
     assert.equal(await lit(),3);assert.equal(await text('speed'),'0');assert.equal(await text('pk'),'0,0');
     assert(await p.locator('#garageRouteTime').isDisabled());assert(await p.locator('[data-lr=play]').isDisabled());
     for(const k of ['s1','s2','s3'])assert.match(await text(k),/^≈ \d+ min \d\d s$/);
     const start=await p.evaluate(()=>{const m=GARAGE_LIVE.marker.getLatLng();return[m.lat,m.lng];});assert.deepEqual(start,[48,2]);
     // Dernière minute : cinq feux.
     const c0=await p.evaluate(()=>garageLivePose().est.countdown);await p.clock.fastForward((c0-30)*1000);await p.clock.runFor(1100);
     assert.equal(await lit(),5);assert.match(await text('start'),/^00:[23]\d$/);
     // Extinction des feux puis 4 min de route : 1er tronçon prévu à 8 km/h (1 km en 7 min 30 s).
     await p.clock.fastForward(30000+240000);await p.clock.runFor(1100);
     assert.equal(await lit(),0);assert.match(await p.locator('.lr-mode').innerText(),/ESTIMÉE · EN ROUTE/);
     assert.equal(await text('start-label'),'EN ROUTE DEPUIS');assert.match(await text('start'),/^04:0\d$/);assert.equal(await text('speed'),'8');
     assert.match(await text('pk'),/^0,5$/);assert.match(await text('clock'),/Écoulé depuis le départ prévu · 4 min.*estimation/);
     const arr=await p.evaluate(()=>__lrTrip.arr.slice(11,16));assert.equal(await text('eta'),arr);assert.equal(await text('eta-label'),'ARRIVÉE ESTIMÉE');
     const moved=await p.evaluate(()=>{const m=GARAGE_LIVE.marker.getLatLng();return[m.lat,m.lng,GARAGE_LIVE.marker.options.opacity];});
     assert(moved[0]>48&&moved[2]===1,JSON.stringify(moved));
     // 2e tronçon : 24 km/h ; puis arrivée estimée.
     await p.clock.fastForward(6*60000);await p.clock.runFor(1100);assert.equal(await text('speed'),'24');
     await p.clock.fastForward(22*60000);await p.clock.runFor(1100);
     assert.match(await p.locator('.lr-mode').innerText(),/ESTIMÉE · ARRIVÉE/);assert.equal(await text('pk'),'8,0');assert.equal(await text('speed'),'0');
     assert.equal(await text('percent'),'100%');assert.equal(await text('start-label'),'ARRIVÉE ESTIMÉE');
     const w=p.viewportSize();await p.setViewportSize({width:320,height:896});await p.evaluate(()=>garageLiveEnsure());
     const sizes=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,targets:[...document.querySelectorAll('#garageLiveRoute .btn')].map(x=>x.getBoundingClientRect().height)}));
     assert(sizes.scroll<=sizes.width+1,JSON.stringify(sizes));assert(sizes.targets.every(h=>h>=44),JSON.stringify(sizes));
     await p.setViewportSize(w);await p.evaluate(()=>garageLiveEnsure());
     await p.evaluate(()=>{const dep=addMin(localTs(Date.now()),-12);__lrTrip={...__lrTrip,dep,arr:addMin(dep,30)};__lrRender();});
     await p.locator('#garageLiveRoute').screenshot({path:path.join(process.env.SP,'place-live-route-estimee-'+BR.NAME+'-'+dev+'.png'),scale:'css',animations:'disabled'});
     const after=await watch();assert.deepEqual(after,before);
     await p.locator('[data-lr=simulation]').click();assert.equal(await root.getAttribute('data-mode'),'simulation');
     await p.evaluate(d=>{__lrTrip={...__lrTrip,dep:d,arr:addMin(d,30)};__lrRender();},dep0);
    });
    await check(dev+' · vrai mode GPS alimenté par les fixes canoniques, simulation désactivée',async()=>{
     await p.evaluate(()=>{
      S.gpsAuto=1;PLACE_HOLD=false;PLACE_PENDING=null;PLACE.conf=null;USER_STORE.state.lastDeparture=null;
      __lrTrip.planL=__lrTrip.l;__lrTrip.running=true;LIVE.key=__lrTrip.key;LIVE.phase='active';LIVE.manual=Date.now()-300000;
      FIX={lat:48.005,lon:2,acc:10,ts:Date.now(),speed:null};__lrRender();garageLiveRefresh();
     });
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-live'),'true');
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-signal'),'active');
     assert.match(await p.locator('.lr-signal').innerText(),/GPS ACTIF/);
     assert.match(await p.locator('.lr-mode').innerText(),/GPS LIVE/);
     assert(await p.locator('[data-lr=simulation]').isDisabled());assert(await p.locator('[data-lr=estimate]').isDisabled());assert(await p.locator('#garageRouteTime').isDisabled());
     assert(!(await p.locator('.lr-f1').isVisible()));
     const initial=await p.evaluate(()=>GARAGE_LIVE.gps.fraction);await p.clock.runFor(10000);
     await p.evaluate(()=>{FIX={...FIX,lat:48.008,ts:Date.now()};garageLiveRefresh();});
     assert((await p.evaluate(()=>GARAGE_LIVE.gps.fraction))>initial);
     assert.match(await p.locator('[data-lr-value=gps-trust]').innerText(),/±10 m.*position projetée/);
    });
    await check(dev+' · position périmée : véhicule figé, distance et ETA courantes absentes',async()=>{
     const point=await p.evaluate(()=>{const p=GARAGE_LIVE.marker.getLatLng();return[p.lat,p.lng];});
     await p.clock.runFor(16000);
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-live'),'false');
     assert.match(await p.locator('.lr-mode').innerText(),/Position non actualisée/);
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-signal'),'stale');
     assert.match(await p.locator('.lr-signal').innerText(),/position figée.*ETA courantes masquées/);
     assert.equal(await p.locator('[data-lr-value=distance]').innerText(),'—');assert.equal(await p.locator('[data-lr-value=eta]').innerText(),'—');
     const later=await p.evaluate(()=>{const p=GARAGE_LIVE.marker.getLatLng();return[p.lat,p.lng];});assert.deepEqual(later,point);
    });
    await check(dev+' · GPS imprécis et hors route restent explicites',async()=>{
     await p.evaluate(()=>{FIX={...FIX,acc:2000,ts:Date.now()};garageLiveRefresh();});assert.match(await p.locator('.lr-mode').innerText(),/imprécis/);
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-signal'),'unavailable');
     await p.clock.runFor(3000);await p.evaluate(()=>{GARAGE_LIVE.lastGood=null;FIX={...FIX,acc:10,lat:48.01,lon:2.03,ts:Date.now()};garageLiveRefresh();});
     assert.match(await p.locator('.lr-mode').innerText(),/hors du tracé/);assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-live'),'false');
    });
    await check(dev+' · reprise : un nouveau fix est requis après suspension',async()=>{
     await p.evaluate(()=>{FIX={...FIX,lat:48.01,lon:2,ts:Date.now()};garageLiveRefresh();});
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-live'),'true');
     await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await p.clock.runFor(100);
     await p.evaluate(()=>window.dispatchEvent(new Event('pageshow')));await p.evaluate(()=>__lrRender());
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-live'),'false');
     await p.evaluate(()=>{FIX={...FIX,ts:Date.now()};garageLiveRefresh();});
     assert.equal(await p.locator('#garageLiveRoute').getAttribute('data-live'),'true');
    });
    await check(dev+' · GPS effacé : dernière position du cockpit supprimée et marqueur masqué',async()=>{
     await p.evaluate(()=>{S.gpsAuto=0;FIX=null;garageLiveRefresh();});
     const state=await p.evaluate(()=>{const m=GARAGE_LIVE.marker.getLatLng();return{last:GARAGE_LIVE.lastGood,opacity:GARAGE_LIVE.marker.options.opacity,valid:GARAGE_LIVE.gps.valid,marker:[m.lat,m.lng],start:GARAGE_LIVE.route.pts[0]};});
     assert.equal(state.last,null);assert.equal(state.opacity,0);assert.equal(state.valid,false);
     assert.deepEqual(state.marker,state.start);
     assert.equal(await p.locator('[data-lr-value=distance]').innerText(),'—');
    });
    await check(dev+' · annulation, trajet sans géométrie et sortie du Live nettoient la carte',async()=>{
     await p.evaluate(()=>{LIVE.phase='idle';LIVE.key=null;__lrTrip={...__lrTrip,key:'route-remplacée',running:false,l:{routed:false},planL:null,seq:[]};__lrRender();});
     assert.equal(await p.locator('#garageLiveRoute .lr-vehicle-icon').count(),0);
     await p.evaluate(()=>{__lrTrip=null;__lrRender();});assert.equal(await p.locator('#garageLiveRoute').count(),0);
     const clean=await p.evaluate(()=>({map:GARAGE_LIVE.map,observer:GARAGE_LIVE.observer,timer:GARAGE_LIVE.timer,raf:GARAGE_LIVE.raf,trip:GARAGE_LIVE.trip}));
     assert.deepEqual(clean,{map:null,observer:null,timer:null,raf:null,trip:null});
     assert.deepEqual(await p.evaluate(()=>({root:LIVE_BC.root,timer:LIVE_BC.timer,raf:LIVE_BC.raf,replay:LIVE_BC.replay,trip:LIVE_BC.trip})),{root:null,timer:null,raf:null,replay:null,trip:null});
     assert.match(await p.locator('#secLive .garage-empty').innerText(),/Aucun prochain trajet/);
     // Le Garage n'héberge plus le cockpit : un bouton y ouvre l'onglet Live.
     await p.evaluate(()=>{APP_CONTEXT.rendering=false;chooseView('garage');});assert.equal(await p.locator('.garage-car').count(),2);
     assert.equal(await p.locator('#secGarage #garageLiveRoute').count(),0);assert.equal(await p.locator('#secLive').innerHTML(),'');
     await p.locator('#secGarage .twin-intro [data-v=live]').click();
     assert.equal(await p.evaluate(()=>UI.view),'live');assert(await p.locator('#secLive').isVisible());
    });
    await check(dev+' · aucune violation CSP',async()=>assert.deepEqual(await p.evaluate(()=>window.__csp),[]));
   }finally{await s.c.close();}
  }
  await check('aucune erreur JavaScript',async()=>assert.deepEqual(errors,[],errors.join(' | ').slice(0,800)));
  console.log(n+'/'+n+' scénarios LIVE ROUTE OK');
 }finally{await browser.close();}
})().catch(e=>{console.error('❌ '+stage+' · '+e.stack);process.exit(1);});
