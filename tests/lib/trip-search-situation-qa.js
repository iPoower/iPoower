// 10 contrôles de destination par format, sur les deux véritables moteurs de navigateur.
'use strict';
const assert = require('node:assert/strict'), path = require('node:path');
const { session, errors } = require('./context-session');
const { viewport, origin, hits, query, weather, setupTripMapFixture, searchResult } = require('./trip-map-fixture');
async function runSearchSituationQA(b, check) {
  for (const dev of ['iphone','pc']) {
    const s = await session(b,{at:'2026-12-15T15:05:00+01:00',dev,wx:weather}), p = s.p;
    try {
      await p.setViewportSize(viewport[dev]);
      const {calls} = await setupTripMapFixture(s), beforeErrors = errors.length;
      const tap = sel => dev === 'iphone' ? p.locator(sel).tap() : p.locator(sel).click();
      const row = i => '#trip-hit-'+i, pin = i => '#trip-trip-map-pin-'+i, num = i => '#trip-trip-row-number-'+i;
      const choices = () => p.locator('#secTrip [data-act=trip-dest-pick]').allTextContents();
      const start = performance.now(); await searchResult(s);
      const searchMs = Math.round(performance.now()-start);
      await check(dev+' · situation A01 : biais IGN arrondi et tri strict de six homonymes',async()=>{
        assert.deepEqual(calls.search.at(-1),{lat:origin.lat.toFixed(2),lon:origin.lon.toFixed(2)});
        const labels=(await choices()).map(x=>/Commune fictive ([A-F])/.exec(x)?.[1]);
        assert.deepEqual(labels,['A','B','C','D','E','F']);
      });
      await check(dev+' · situation A02 : km, directions, numéro, département et région disponibles en texte',async()=>{
        const text=await choices(); for(const x of text)assert.match(x,/\d+\s*km · (nord|sud|est|ouest)/);
        assert.match(text[0],/62 — Pas-de-Calais · Hauts-de-France/);
        assert.match(text[1],/80 — Somme · Hauts-de-France/);
        assert.match(text[5],/25 — Doubs · Bourgogne-Franche-Comté/);
      });
      await check(dev+' · situation A03 : contours officiels et départ A, six numéros, sans requête de carte',async()=>{
        assert.equal(await p.locator('.trip-situation .fr-depts path').count(),101);
        assert.equal(await p.locator('.trip-situation-origin').count(),1);
        assert.equal(await p.locator('.trip-situation-stage .trip-map-pin').count(),hits.length);
        assert.equal(calls.style,0);
      });
      await tap(pin(2));
      await check(dev+' · situation A04 : toucher le numéro 3 met en évidence la ligne 3',async()=>{
        assert.equal(await p.locator(row(2)).getAttribute('data-selected'),'true');
        assert.equal(await p.locator(pin(2)).getAttribute('aria-pressed'),'true');
        assert.equal(await p.locator(num(2)).getAttribute('aria-pressed'),'true');
        assert.equal(await p.locator('.trip-hit[data-selected=true]').count(),1);
      });
      await tap(num(1));
      await check(dev+' · situation A05 : ligne 2 vers carte 2, sélection unique',async()=>{
        assert.equal(await p.locator(pin(1)).getAttribute('aria-pressed'),'true');
        assert.equal(await p.locator(row(2)).getAttribute('data-selected'),'false');
      });
      await check(dev+' · situation A06 : cibles 44 px, pas de chevauchement ni de débordement',async()=>{
        const data=await p.evaluate(()=>{
          const stage=document.querySelector('.trip-situation-stage').getBoundingClientRect();
          const pins=[...document.querySelectorAll('.trip-map-pin')].map(e=>e.getBoundingClientRect().toJSON());
          return {w:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,stage:stage.toJSON(),pins,
            small:[...document.querySelectorAll('.trip-hit-number')].some(e=>e.getBoundingClientRect().width<43.5||e.getBoundingClientRect().height<43.5)};
        });
        assert(!data.small);assert(data.scrollWidth<=data.w+1);
        for(let i=0;i<data.pins.length;i++)for(let j=i+1;j<data.pins.length;j++){
          const a=data.pins[i],b=data.pins[j];assert(a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1,'cibles superposées');
        }
      });
      await p.locator('#trip-hit-pick-2').focus(); await p.evaluate(()=>renderTripView());
      await check(dev+' · situation A07 : focus du clavier et rafraîchissement conservent la correspondance',async()=>{
        assert.equal(await p.locator(pin(2)).getAttribute('aria-pressed'),'true');
        assert.equal(await p.locator('#trip-hit-pick-2').evaluate(e=>e===document.activeElement),true);
      });
      if(process.env.RC_CAPTURE_DIR){
        await p.locator('.trip-destination').evaluate(e=>e.scrollIntoView({block:'start'}));
        await p.screenshot({path:path.join(process.env.RC_CAPTURE_DIR,'a-after-'+dev+'.png'),scale:'css',animations:'disabled'});
        console.log('MESURE A '+JSON.stringify({dev,searchMs}));
      }
      await tap('#trip-hit-pick-1');
      await check(dev+' · situation A08 : choix de l’adresse inchangé, mini-carte de résultats retirée',async()=>{
        assert.match(await p.locator('.trip-selected').innerText(),/Commune fictive B/);assert.equal(await p.locator('.trip-situation').count(),0);
      });
      await p.selectOption('#tripOriginSel','__manual'); await searchResult(s);
      await check(dev+' · situation A09 : départ inconnu, ordre du fournisseur et aucune coordonnée transmise',async()=>{
        assert.deepEqual(calls.search.at(-1),{lat:null,lon:null});
        assert.deepEqual((await choices()).map(x=>/Commune fictive ([A-F])/.exec(x)?.[1]),['F','D','B','E','A','C']);
        assert.equal(await p.locator('.trip-situation-origin').count(),0);
      });
      await s.c.setOffline(true); await s.settle(3); await p.evaluate(()=>renderTripView());
      await check(dev+' · situation A10 : carte statique hors ligne, saisie efface les résultats, pas d’erreur JS/CSP',async()=>{
        assert(await p.locator('.trip-situation .fr-situation-svg').isVisible());assert.equal(calls.style,0);
        await p.locator('#tripDestQ').focus();
        assert.equal(await p.locator('#tripDestQ').evaluate(e=>e===document.activeElement),true);
        await p.fill('#tripDestQ',query+' fictive');assert.equal(await p.locator('.trip-situation').count(),0);
        assert.equal(await p.locator('#secTrip [data-act=trip-dest-pick]').count(),0);
        assert.equal(await p.locator('#tripDestQ').evaluate(e=>e===document.activeElement),true);
        assert.deepEqual(await p.evaluate(()=>window.__csp),[]);assert.equal(errors.length,beforeErrors);
      });
    } finally { await s.c.close(); }
  }
}
module.exports={runSearchSituationQA};
