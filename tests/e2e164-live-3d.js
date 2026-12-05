// Vues 3D de l'onglet Live (Embarquée, Hélico, Ensemble) : vrai three.js auto-hébergé, tracé et météo fictifs.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { session, BR, errors } = require('./lib/context-session');
let n=0, stage=''; const check=async(label,fn)=>{stage=label;await fn();n++;console.log('✅ '+label);};
// Trajet fictif « Lieu A → Lieu B » : route sinueuse de 14 km, départ 10 min avant l'heure simulée (voiture en course).
const setup=p=>p.evaluate(()=>{
 UI.view='live';renderAll();APP_CONTEXT.rendering=true;
 const hs=[{t:'2026-10-20T13:00',T:12,P:0,vis:10000,wind:8,gust:12,code:3},{t:'2026-10-20T13:00',T:11,P:1.5,vis:3000,wind:18,gust:30,code:61}];
 M.liveRouteFixture={hs,mode:'live',days:[]};RAW.liveRouteFixture={t:Date.now()};
 const dep='2026-10-20T12:50',g=[];for(let i=0;i<=80;i++){const u=i/80;g.push([48+.12*u,2+.03*Math.sin(u*9)+.02*u]);}
 window.__lrTrip={key:'live-3d-fixture',src:'local',from:'Lieu A',to:'Lieu B',dep,arr:addMin(dep,30),running:false,
  l:{routed:true,byTime:true,km:14,min:30,from:{lat:48,lon:2},to:{lat:48.12,lon:2.02},g,pts:[{f:.25,km:3},{f:.5,km:7},{f:.75,km:10}]},
  seq:[{hs,i:0,f:0,lat:48,lon:2,t:dep},{hs,i:1,f:.65,lat:48.08,lon:2.01,t:addMin(dep,20)},{hs,i:1,f:1,lat:48.12,lon:2.02,t:addMin(dep,30)}]};
 window.__lrRender=()=>{APP_CONTEXT.snapshot=Object.freeze({...APP_CONTEXT.snapshot,nextTrip:__lrTrip,activeTrip:null});renderLive();};
 __lrRender();
});
// Attente d'un état stable de la 3D (images rendues ou échec), horloge simulée comprise.
const settle=async p=>{for(let i=0;i<40;i++){await p.clock.runFor(250);const st=await p.evaluate(()=>({s:LIVE_3D.status,f:LIVE_3D.frames}));if(st.s==='failed'||st.f>0)return st;}return p.evaluate(()=>({s:LIVE_3D.status,f:LIVE_3D.frames}));};
// Étiquettes 3D : jamais sur un encart (feux, état, vitesse, chrono), jamais l'une sur l'autre, jamais hors du cadre.
const overlaps=p=>p.evaluate(()=>{const box=document.querySelector('#secLive .bx-track'),o=box.getBoundingClientRect(),R=r=>({x:r.left-o.left,y:r.top-o.top,w:r.width,h:r.height});
 const hit=(a,b)=>a.x<b.x+b.w-.5&&b.x<a.x+a.w-.5&&a.y<b.y+b.h-.5&&b.y<a.y+a.h-.5;
 const labels=[...box.querySelectorAll('.bx-3dl span')].map(t=>({t:t.textContent,...R(t.getBoundingClientRect())}));
 const panes=[...box.querySelectorAll('.bx-lights,.bx-lstate,.bx-spd,.bx-hud')].map(n=>({t:n.className,...R(n.getBoundingClientRect())}));
 const bad=[];labels.forEach((a,i)=>{if(a.x<0||a.y<0||a.x+a.w>o.width+.5||a.y+a.h>o.height+.5)bad.push(a.t+' hors cadre');labels.slice(i+1).forEach(b=>{if(hit(a,b))bad.push(a.t+' × '+b.t);});panes.forEach(b=>{if(hit(a,b))bad.push(a.t+' × '+b.t);});});
 return{bad,labels:labels.map(l=>l.t)};});
(async()=>{
 const browser=await BR.launch();
 try {
  for(const dev of ['iphone','pc']){
   const s=await session(browser,{at:'2026-10-20T13:00:00+02:00',dev}),p=s.p;
   try{
    await setup(p);await p.clock.runFor(1200);
    const webgl=await p.evaluate(()=>driveWebGL());
    await check(dev+' · Plan reste la vue par défaut : aucun octet 3D chargé tant qu’on ne le demande pas',async()=>{
     assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),'plan');
     assert.deepEqual(await p.locator('#secLive [data-bx-view]').evaluateAll(b=>b.map(x=>x.dataset.bxView)),['emb','heli','ens','plan','carte']);
     assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(x=>/vendor\/three/.test(x.name)).length),0);
     assert.equal(await p.evaluate(()=>typeof window.THREE),'undefined');
     assert(await p.locator('#secLive [data-bx=vnote]').isHidden());
    });
    for(const view of ['emb','heli','ens']){
     if(!webgl&&view!=='emb')continue; // les boutons 3D sont désactivés après le premier échec
     await check(dev+' · vue '+view+(webgl?' : monde 3D rendu sur le tracé réel, encarts lisibles':' : WebGL absent, plan 2D et message'),async()=>{
      await p.locator('#secLive [data-bx-view='+view+']').click();
      const st=await settle(p);
      if(!webgl){
       assert.equal(st.s,'failed');assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),'plan');
       assert.match(await p.locator('#secLive [data-bx=vnote]').innerText(),/Vue 3D indisponible ici.*plan 2D affiché/);return;
      }
      assert.equal(st.s,'ready',JSON.stringify(st));assert(st.f>0,'aucune image rendue');
      assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),view);
      assert.equal(await p.locator('#secLive [data-bx-view='+view+']').getAttribute('aria-pressed'),'true');
      assert.equal(await p.locator('#secLive .bx-3d canvas').count(),1);
      assert(await p.locator('#secLive .bx-3d canvas').isVisible());
      assert.equal(await p.locator('#secLive .bx-track > svg').evaluate(n=>getComputedStyle(n).visibility),'hidden');
      assert(await p.locator('#secLive .bx-hud').isVisible());assert(await p.locator('#secLive .bx-spd').isVisible());
      assert.match(await p.locator('#secLive .bx-lim').innerText(),/non disponible/i,'aucune limitation affichée en 3D (gel GPS)');
      assert.match(await p.locator('#secLive [data-bx=vnote]').innerText(),/tracé et distances réels.*fictifs/);
      const lb=await overlaps(p);assert.deepEqual(lb.bad,[],JSON.stringify(lb));
      if(view==='ens')assert(lb.labels.includes('Départ')&&lb.labels.some(t=>/^Arrivée/.test(t)),JSON.stringify(lb));
      if(view!=='emb')assert(lb.labels.includes('TOI'),JSON.stringify(lb));
      // Le monde suit la position estimée : de nouvelles images arrivent pendant la course.
      const f0=await p.evaluate(()=>LIVE_3D.frames);await p.clock.runFor(1100);assert(await p.evaluate(()=>LIVE_3D.frames)>f0);
     });
    }
    if(webgl)await check(dev+' · glisser fait tourner la caméra, le défilement vertical reste libre',async()=>{
     assert.equal(await p.locator('#secLive .bx-3d canvas').evaluate(n=>getComputedStyle(n).touchAction),'pan-y');
     const box=await p.locator('#secLive .bx-3d canvas').boundingBox(),az0=await p.evaluate(()=>LIVE_3D.az);
     await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+box.width/2+120,box.y+box.height/2,{steps:6});await p.mouse.up();
     await p.clock.runFor(100);assert.notEqual(await p.evaluate(()=>LIVE_3D.az),az0);
     await p.locator('#secLive .bx-3d canvas').dblclick();await p.clock.runFor(100);assert.equal(await p.evaluate(()=>LIVE_3D.az),0);
    });
    await check(dev+' · sélecteur à cinq vues sans débordement, cibles de 44 px, sur 320, 375, 414 et PC',async()=>{
     for(const width of [320,375,414,1280]){
      await p.setViewportSize({width,height:896});await p.clock.runFor(1100);
      const m=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,btn:[...document.querySelectorAll('#secLive [data-bx-view]')].map(b=>{const r=b.getBoundingClientRect(),q=b.closest('.bx-pan').getBoundingClientRect();return{h:r.height,in:r.left>=q.left-.5&&r.right<=q.right+.5,font:parseFloat(getComputedStyle(b).fontSize)};})}));
      assert(m.scroll<=m.width+1,JSON.stringify(m));assert(m.btn.every(b=>b.h>=44&&b.in&&b.font>=11),JSON.stringify(m));
      if(webgl){const lb=await overlaps(p);assert.deepEqual(lb.bad,[],width+' '+JSON.stringify(lb));}
     }
     await p.setViewportSize({width:dev==='iphone'?414:1280,height:896});await p.clock.runFor(1100);
     if(webgl)await p.locator('#secLive .bx-main > section').first().screenshot({path:path.join(process.env.SP,'place-live-3d-'+BR.NAME+'-'+dev+'.png'),scale:'css'});
    });
    await check(dev+' · retour au Plan puis sortie du Live : boucle arrêtée, carte graphique libérée',async()=>{
     await p.locator('#secLive [data-bx-view=plan]').click();await p.clock.runFor(300);
     assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),'plan');
     assert.equal(await p.locator('#secLive .bx-track > svg').evaluate(n=>getComputedStyle(n).visibility),'visible');
     assert.equal(await p.evaluate(()=>LIVE_3D.raf),null);
     if(webgl){const f=await p.evaluate(()=>LIVE_3D.frames);await p.clock.runFor(2100);assert.equal(await p.evaluate(()=>LIVE_3D.frames),f,'aucun rendu 3D en vue Plan');}
     await p.evaluate(()=>{__lrTrip=null;__lrRender();});
     assert.deepEqual(await p.evaluate(()=>({r:LIVE_3D.renderer,sc:LIVE_3D.scene,raf:LIVE_3D.raf,root:LIVE_BC.root})),{r:null,sc:null,raf:null,root:null});
    });
    await check(dev+' · aucune violation CSP',async()=>assert.deepEqual(await p.evaluate(()=>window.__csp),[]));
   }finally{await s.c.close();}
  }
  // three.min.js altéré (un octet ajouté) : l'empreinte SRI le refuse, la 3D se désactive et le plan 2D reprend la main.
  const s=await session(browser,{at:'2026-10-20T13:00:00+02:00',dev:'iphone'}),p=s.p;
  try{
   const bytes=fs.readFileSync('site/vendor/three/three.min.js');
   await s.c.route(/\/vendor\/three\/three\.min\.js/,r=>r.fulfill({status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:Buffer.concat([bytes,Buffer.from('\n')])}));
   await setup(p);await p.clock.runFor(1200);
   await check('iphone · fichier 3D altéré refusé (SRI) : message, boutons 3D désactivés, plan 2D affiché',async()=>{
    await p.locator('#secLive [data-bx-view=emb]').click();const st=await settle(p);
    assert.equal(st.s,'failed');assert.equal(await p.evaluate(()=>typeof window.THREE),'undefined');
    assert.equal(await p.locator('#secLive .bx').getAttribute('data-view'),'plan');
    assert.equal(await p.locator('#secLive [data-bx-view=plan]').getAttribute('aria-pressed'),'true');
    assert.match(await p.locator('#secLive [data-bx=vnote]').innerText(),/Vue 3D indisponible ici.*plan 2D affiché/);
    for(const v of ['emb','heli','ens'])assert(await p.locator('#secLive [data-bx-view='+v+']').isDisabled());
    assert.equal(await p.locator('#secLive .bx-track .tk-sec').count(),3,'le plan 2D reste complet');
   });
   // L'erreur de chargement attendue (SRI) est une ressource refusée, jamais une exception JavaScript.
  }finally{await s.c.close();}
  await check('aucune erreur JavaScript',async()=>assert.deepEqual(errors,[],errors.join(' | ').slice(0,800)));
  console.log(n+'/'+n+' scénarios LIVE 3D OK');
 }finally{await browser.close();}
})().catch(e=>{console.error('❌ '+stage+' · '+e.stack);process.exit(1);});
