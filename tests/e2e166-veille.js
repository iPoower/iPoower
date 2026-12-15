// Écran de veille météo (08/12/2026) · vraie app, vue « live » conservée, onglet « Veille » masqué. Données FICTIVES :
// météo de démonstration, lieux de test, position simulée. Chromium : profil PC ; WebKit (moteur de Safari) : profil iPhone.
// Douze contrôles : onglet masqué, même température que Météo, position de ce PC, mise à jour automatique sans geste, fraîcheur,
// horloge-pluie et ruban 12 h, ruban du temps (heure choisie puis retour seul), lecture à 3 m, fond animé (et coupé si l'animation réduite est demandée), ancienne retransmission jamais chargée,
// prévision du trajet et aucun nom de lieu dans la grille de départ ni la phrase, mise en page sans défilement horizontal, aucune erreur de page.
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
    // 1. Onglet masqué : la vue conservée reste vérifiable en accès direct.
    const tab = p.locator('#viewSeg [data-act=view][data-v=live]');
    const tabTxt = norm(await tab.innerText());
    const tabHidden = await tab.isHidden();
    await p.evaluate(() => chooseView('live')); await s.settle(6);
    const sec = await p.evaluate(() => ({ view: UI.view, hidden: $('#secLive').hidden, label: $('#secLive').getAttribute('aria-label'), title: $('#veille h2') && $('#veille h2').textContent, key: $('#viewSeg [data-v=live]').getAttribute('aria-keyshortcuts') }));
    expect('onglet « Veille » masqué, écran conservé en accès direct', tabHidden && await tab.isHidden() && /Veille/.test(tabTxt) && !/Live/.test(tabTxt) && sec.view === 'live' && !sec.hidden && /Veille/.test(sec.label) && sec.title === 'Écran de veille météo' && sec.key === '4', JSON.stringify({ tabTxt, tabHidden, sec }));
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
    // 5. Horloge-pluie (8 arcs de 15 min autour de l'heure) et ruban des 12 heures
    const rain = await p.evaluate(() => ({ title: $('#veille [data-vl=rainTitle]').textContent, arcs: document.querySelectorAll('#veille [data-vl=dial] path').length, hours: document.querySelectorAll('#veille [data-act=veille-hour]').length, first: ($('#veille [data-act=veille-hour]') || {}).textContent, sent: $('#veille [data-vl=sentence]').textContent }));
    expect('horloge-pluie (radar 2 h) et ruban des 12 heures', /^(Pluie|Neige|Radar)/.test(rain.title) && (rain.arcs === 8 || /indisponible/.test(rain.title)) && rain.hours === 12 && /^Maint\./.test(rain.first) && rain.sent.length > 10, JSON.stringify(rain));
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
    const dep = norm(await p.evaluate(() => $('#veille [data-vl=dep]').textContent + ' ' + $('#veille [data-vl=depWhy]').textContent + ' ' + $('#veille [data-vl=advice]').textContent + ' ' + $('#veille [data-vl=sentence]').textContent + ' ' + $('#veille [data-vl=tripFc]').textContent));
    const names = await p.evaluate(() => [...(S.locs || []), ...(S.customs || [])].map(l => l && l.name).filter(x => x && x.length >= 3));
    expect('grille de départ avec prévision du trajet (départ, arrivée), sans aucun nom de lieu', /PRÉVISION DU TRAJET/.test(dep) && (/Au départ \(\d{2}:\d{2}\) : .*À l’arrivée \(\d{2}:\d{2}\) : /.test(dep) || /Sur le trajet|En cours de calcul|Indisponible/.test(dep)) && dep.length > 0 && !names.some(x => dep.includes(x)) && !/→/.test(dep), JSON.stringify({ dep, names }));
    // 11. Ruban du temps : une heure choisie recale l'horloge, la phrase et l'anneau, puis retour seul à maintenant après 1 min
    await p.locator('#veille [data-act=veille-hour][data-i="3"]').click(); await s.settle(2);
    const fut = await p.evaluate(() => ({ clock: $('#veille [data-vl=clock]').textContent, pill: $('#veille [data-vl=pill]').textContent, sent: $('#veille [data-vl=sentence]').textContent, pressed: $('#veille [data-act=veille-hour][data-i="3"]').getAttribute('aria-pressed'), legend: $('#veille [data-vl=legend]').textContent }));
    await p.clock.runFor(61e3); await s.settle(3);
    const back = await p.evaluate(() => ({ pill: $('#veille [data-vl=pill]').textContent, sent: $('#veille [data-vl=sentence]').textContent, pressed: $('#veille [data-act=veille-hour][data-i="0"]').getAttribute('aria-pressed') }));
    expect('ruban du temps : heure choisie puis retour automatique à maintenant', /^\d{2}:00$/.test(fut.clock) && fut.pill === 'PRÉVISION' && /^À \d{1,2} h : /.test(fut.sent) && fut.pressed === 'true' && /prévision horaire/.test(fut.legend) && back.pill === '' && !/^À \d/.test(back.sent) && back.pressed === 'true', JSON.stringify({ fut, back }));
    // 12. Lecture à 3 m : détails masqués (ruban, stations, mesures), phrase et température gardées ; réversible
    await p.locator('#veille [data-act=veille-far]').click(); await s.settle(2);
    const far = await p.evaluate(() => ({ cls: $('#veille').classList.contains('far'), ribbon: !!$('#veille [data-vl=ribbon]').offsetParent, sent: !!$('#veille [data-vl=sentence]').offsetParent, temp: !!$('#veille [data-vl=temp]').offsetParent, pressed: $('#veille [data-act=veille-far]').getAttribute('aria-pressed') }));
    await p.locator('#veille [data-act=veille-far]').click(); await s.settle(2);
    const near = await p.evaluate(() => ({ cls: $('#veille').classList.contains('far'), ribbon: !!$('#veille [data-vl=ribbon]').offsetParent }));
    expect('lecture à 3 m : vue épurée puis vue complète', far.cls && !far.ribbon && far.sent && far.temp && far.pressed === 'true' && !near.cls && near.ribbon, JSON.stringify({ far, near }));
    // 10. Mise en page : aucun défilement horizontal (largeur réelle, puis 320 px), commandes de 44 px au moins, aucune erreur
    const lay = async () => p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, small: [...document.querySelectorAll('#veille .vl-tools button, #veille .vl-ribbon button')].filter(x => x.getBoundingClientRect().height < 44).length }));
    const l1 = await lay(); await p.setViewportSize({ width: 320, height: 640 }); await s.settle(2); const l2 = await lay();
    const csp = await p.evaluate(() => window.__csp || []);
    expect('aucun défilement horizontal (largeur réelle et 320 px), cibles ≥ 44 px, aucune erreur ni violation CSP', l1.sw <= l1.cw && l2.sw <= l2.cw && !l1.small && !l2.small && !errors.length && !csp.length, JSON.stringify({ l1, l2, errors, csp }));
    await s.c.close();
  } finally { await b.close(); }
  console.log(`\n${n}/12 contrôle(s) conforme(s) · ${findings.length} écart(s)`);
  if (findings.length || n !== 12) { console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); }
})().catch(e => { console.error('❌ ' + (e && e.stack || e)); if (findings.length) console.log('ÉCARTS :\n- ' + findings.join('\n- ')); process.exit(1); });
