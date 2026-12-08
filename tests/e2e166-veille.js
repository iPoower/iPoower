// Écran de veille météo (08/12/2026) · vraie app, onglet « Veille » (ex-Live, identifiant de vue « live »). Données FICTIVES :
// météo de démonstration, lieux de test, position simulée. Chromium : profil PC ; WebKit (moteur de Safari) : profil iPhone.
// Dix contrôles : onglet renommé, même température que Météo, position de ce PC, mise à jour automatique sans geste, fraîcheur,
// pluie à 2 h et courbe 12 h, fond animé (et coupé si l'animation réduite est demandée), ancienne retransmission jamais chargée,
// aucun nom de lieu de trajet dans la carte départ, mise en page sans défilement horizontal, aucune erreur de page.
'use strict';
const { session, BR, errors } = require('./lib/context-session');
const AT = '2026-11-03T06:00:00+01:00';
const dev = BR.NAME === 'webkit' ? 'iphone' : 'pc';
let n = 0; const findings = [];
const expect = (label, ok, detail) => { if (ok) { n++; console.log('✅ ' + dev + ' · ' + label); } else { findings.push(label + ' · ' + String(detail || '').slice(0, 600)); console.log('❌ ' + dev + ' · ' + label + ' · ' + String(detail || '').slice(0, 600)); } };
const norm = s => String(s || '').replace(/−/g, '-').replace(/\s+/g, ' ').trim();
(async () => {
  const b = await BR.launch();
  try {
    const s = await session(b, { at: AT, dev, scn: 'pluie', geo: { lat: 48.8502, lon: 2.3501, acc: 20 } }), p = s.p;
    const requested = []; p.on('request', r => requested.push(r.url()));
    // Position du PC connue (« Ma position ») puis température de Météo pour ce même lieu.
    await p.evaluate(() => { locate(true); }); await s.settle(10);
    await p.evaluate(() => { UI.view = 'meteo'; renderAll(); }); await s.settle(4);
    const meteoT = norm(await p.locator('#secWx .wx-now-v').first().innerText().catch(() => ''));
    // 1. Onglet renommé, même position dans la barre et même raccourci
    const tab = p.locator('#viewSeg [data-act=view][data-v=live]');
    const tabTxt = norm(await tab.innerText());
    await tab.click(); await s.settle(6);
    const sec = await p.evaluate(() => ({ view: UI.view, hidden: $('#secLive').hidden, label: $('#secLive').getAttribute('aria-label'), title: $('#veille h2') && $('#veille h2').textContent, key: $('#viewSeg [data-v=live]').getAttribute('aria-keyshortcuts') }));
    expect('onglet « Veille » (raccourci 4) ouvre l’écran de veille', /Veille/.test(tabTxt) && !/Live/.test(tabTxt) && sec.view === 'live' && !sec.hidden && /Veille/.test(sec.label) && sec.title === 'Écran de veille météo' && sec.key === '4', JSON.stringify({ tabTxt, sec }));
    // 2. Même température que Météo, lieu = position de ce PC
    const v = await p.evaluate(() => ({ temp: $('#veille [data-vl=temp]').textContent, place: $('#veille [data-vl=place]').textContent, loc: UI.loc }));
    expect('même température que Météo, pour la position de ce PC', meteoT && norm(v.temp).replace('°C', '') === meteoT && v.loc === 'gps' && /Position de ce PC/.test(v.place), JSON.stringify({ meteoT, v }));
    // 3. Fraîcheur affichée avec la prochaine échéance
    const fresh1 = norm(await p.locator('#veille [data-vl=fresh]').innerText());
    expect('fraîcheur : heure de mise à jour et prochaine échéance', /^Mis à jour à \d{2}:\d{2} · (prochaine vers \d{2}:\d{2}|actualisation en cours)$/.test(fresh1), fresh1);
    // 4. Mise à jour automatique : sans aucun geste, l'horloge avance, la météo est redemandée et la fraîcheur suit
    const c0 = s.S.calls, clk0 = await p.locator('#veille [data-vl=clock]').innerText();
    await p.clock.runFor(11 * 60e3); await s.settle(8);
    const clk1 = await p.locator('#veille [data-vl=clock]').innerText(), fresh2 = norm(await p.locator('#veille [data-vl=fresh]').innerText());
    expect('mise à jour toute seule : horloge, nouvelle requête météo, fraîcheur renouvelée', clk1 !== clk0 && s.S.calls > c0 && /^Mis à jour à/.test(fresh2) && fresh2 !== fresh1, JSON.stringify({ clk0, clk1, c0, c1: s.S.calls, fresh1, fresh2 }));
    // 5. Pluie à 2 h (8 barres de 15 min) et courbe 12 h dessinée
    const rain = await p.evaluate(() => ({ title: $('#veille [data-vl=rainTitle]').textContent, bars: document.querySelectorAll('#veille [data-vl=bars] i').length, path: !!$('#veille [data-vl=fig] svg path'), labels: document.querySelectorAll('#veille [data-vl=fig] text').length }));
    expect('pluie des 2 prochaines heures et courbe des 12 heures', /^(Pluie|Neige)/.test(rain.title) && (rain.bars === 8 || /indisponible/.test(rain.title)) && rain.path && rain.labels >= 6, JSON.stringify(rain));
    // 6. Fond animé selon la météo (scénario pluie), sur transformations et opacité seulement
    const sky = await p.evaluate(() => { const r = $('#veille'); const an = r.getAnimations({ subtree: true }).filter(a => a.animationName); return { scene: r.dataset.scene, phase: r.dataset.phase, n: an.length, names: [...new Set(an.map(a => a.animationName))] }; });
    expect('fond animé selon la météo', ['rain', 'snow', 'cloudy', 'fog', 'clear'].includes(sky.scene) && sky.n > 0 && sky.names.every(x => /^vl(Drift|Fall|Twinkle|Sway)$/.test(x)), JSON.stringify(sky));
    // 7. Animation réduite demandée : plus aucune animation
    await p.emulateMedia({ reducedMotion: 'reduce' }); await s.settle(2);
    const reduced = await p.evaluate(() => $('#veille').getAnimations({ subtree: true }).filter(a => a.animationName).length);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    expect('animation réduite respectée : aucune animation', reduced === 0, reduced);
    // 8. L'ancienne retransmission n'est ni rendue ni chargée (aucun three.js, aucune carte du cockpit)
    const old = await p.evaluate(() => ({ bx: !!document.querySelector('#secLive .bx'), cockpit: !!document.getElementById('garageLiveRoute'), three: typeof THREE !== 'undefined' }));
    expect('ancienne vue Live jamais rendue ni chargée', !old.bx && !old.cockpit && !old.three && !requested.some(u => /vendor\/three\//.test(u)), JSON.stringify(old));
    // 9. Carte « Prochain départ » : heure et niveau seulement, jamais de lieu
    const dep = norm(await p.evaluate(() => $('#veille [data-vl=dep]').textContent + ' ' + $('#veille [data-vl=depWhy]').textContent));
    const names = await p.evaluate(() => [...(S.locs || []), ...(S.customs || [])].map(l => l && l.name).filter(x => x && x.length >= 3));
    expect('carte départ sans aucun nom de lieu', dep.length > 0 && !names.some(x => dep.includes(x)) && !/→/.test(dep), JSON.stringify({ dep, names }));
    // 10. Mise en page : aucun défilement horizontal (largeur réelle, puis 320 px), commandes de 44 px au moins, aucune erreur
    const lay = async () => p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, small: [...document.querySelectorAll('#veille .vl-tools button')].filter(x => x.getBoundingClientRect().height < 44).length }));
    const l1 = await lay(); await p.setViewportSize({ width: 320, height: 640 }); await s.settle(2); const l2 = await lay();
    const csp = await p.evaluate(() => window.__csp || []);
    expect('aucun défilement horizontal (largeur réelle et 320 px), cibles ≥ 44 px, aucune erreur ni violation CSP', l1.sw <= l1.cw && l2.sw <= l2.cw && !l1.small && !l2.small && !errors.length && !csp.length, JSON.stringify({ l1, l2, errors, csp }));
    await s.c.close();
  } finally { await b.close(); }
  console.log(`\n${n}/10 contrôle(s) conforme(s) · ${findings.length} écart(s)`);
  if (findings.length || n !== 10) { console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); }
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); if (findings.length) console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); });
