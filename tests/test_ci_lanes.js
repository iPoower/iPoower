// Contre-tests du runner : une omission, un doublon, une erreur ou des fixtures périmées ne peuvent produire du vert.
'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { SUITE } = require('./ci/suites'), { select, shards } = require('./ci/plan'), { verdict } = require('./ci/verdict'), { verifyReports, verifyGates } = require('./ci/reports');
const { sourceHash, payload, validatePrepared, workspace } = require('./ci/workspace');
let n = 0; const check = (label, fn) => { fn(); n++; console.log('✅ ' + label); };
const historical = [["dayplan-countertests.js",false],["e2e17.js",false],["e2e18.js",false],["e2e24.js",false],["e2e25.js",false],["e2e26.js",false],["e2e27.js",false],["e2e28.js",false],["e2e29.js",false],["e2e30.js",false],["e2e31.js",false],["e2e32.js",false],["e2e33.js",false],["e2e34.js",false],["e2e35.js",false],["e2e36.js",false],["e2e37-sw.js",true],["e2e37.js",false],["e2e38-resume.js",false],["e2e39-layout.js",false],["e2e40-network.js",false],["e2e41-sw-coldstart.js",true],["e2e42-meteo.js",false],["e2e43-analyse.js",false],["e2e44-place.js",false],["e2e45-evidence.js",false],["e2e46-tyrelink.js",false],["e2e47-autorefresh.js",false],["e2e48-tripstart.js",false],["engine-countertests.js",false],["test_calendar_ids.js",false],["test_dayplan.js",false],["test_engine.js",false],["test_engine_verdicts.js",false],["test_evidence.js",false],["test_examples.js",false],["test_gps_requests.js",false],["test_placectx.js",false],["test_relay_clock.js",false],["test_settings_work.js",false],["test_tripcancel.js",false],["test_tyrelab.js",false],["test_tyrestate.js",false],["test_wardrobe.js",false],["test_weather_requests.js",false],["test_widget.js",false],["test_wxdesk.js",false]];
const hash = sourceHash(), copy = value => JSON.parse(JSON.stringify(value));
const roles = [{ lane: 'unit', browser: 'chromium', index: 1, total: 1 }];
for (const [browser, total] of Object.entries({ chromium: 3, webkit: 4 })) {
  for (let index = 1; index <= total; index++) roles.push({ lane: 'browser', browser, index, total });
}
const reports = roles.map(role => ({ schema: 1, selection: 'full', sourceHash: hash, ...role, durationMs: 100, results: select(role).map(s => ({ file: s[0], ok: true, ms: 1 })) }));
check('toutes les suites historiques et leurs navigateurs restent dans le registre', () => { assert.equal(SUITE.length, 271); assert.equal(new Set(SUITE.map(s => s[0] )).size, 271); assert.deepEqual(SUITE.filter(s => !['test_code_strength.js', 'e2e169-code-solidite.js', 'e2e168-clic-et-minute.js', 'test_widget_relay.js', 'test_widget_link.js', 'e2e167-widget-voiture.js', 'test_bulletin.js', 'e2e165-bulletin.js', 'test_veille.js', 'e2e166-veille.js', 'e2e132-drive-prolongation.js', 'test_drive_session_renew.js', 'test_metar_trend.js', 'e2e163-trajet-soir.js', 'test_drive_late.js', 'e2e162-sauvegarde-en-retard.js', 'test_relay_texts.js', 'test_vault_write_order.js', 'test_mount_due.js', 'e2e161-trajet-pose-hiver.js', 'test_calendar_places.js', 'e2e160-conges-feries-sejour.js', 'test_calendar_days.js', 'e2e159-pression-predictive.js', 'test_pressure_forecast.js', 'e2e158-arrivee-minuit-deux-retours.js', 'e2e157-retour-du-soir.js', 'e2e156-releve-compteur-guide.js', 'e2e155-verdict-voiture-du-jour.js', 'e2e154-onglet-depart.js', 'e2e153-synchro-preferences-appareil.js', 'e2e152-releve-terrain-gps.js', 'e2e151-guider-avec.js', 'test_guide_links.js', 'e2e150-onglet-gps.js', 'e2e149-en-direct-altitude.js', 'test_drive_alt.js', 'e2e148-gps-voiture-libre.js', 'e2e147-en-direct-guidage.js', 'test_drive_guide.js', 'e2e146-en-direct-carte-3d-ign.js', 'e2e145-en-direct-cockpit.js', 'e2e143-en-direct-recalcul.js', 'test_drive_nav.js', 'e2e142-mode-en-direct.js', 'e2e141-repartition-voitures.js', 'e2e140-trajet-imprevu.js', 'test_loans.js', 'e2e139-carte-pneus-gel-24h.js', 'e2e138-verdict-chargement.js', 'e2e137-trajet-feuille-creneau-briefing.js', 'e2e136-trajet-bien-arrive.js', 'e2e135-pneus-epreuve-speciale.js', 'test_stage_notes.js', 'e2e134-trajet-mur-des-stands.js', 'test_route_tower.js', 'e2e133-etat-route.js', 'test_route_depart.js', 'e2e132-analyse-bilan.js', 'test_bilan.js', 'e2e131-pneus-v2.js', 'test_tyre_v2.js', 'test_engine_tyre_golden.js', 'e2e118-base-pneus-a-la-demande.js', 'e2e117-agenda-plusieurs-jours.js', 'e2e130-coffre-demarrage-ferme.js', 'test_vault_boot_failclosed.js', 'e2e129-audit-brave-1611.js', 'test_odo_correction.js', 'e2e128-garage-correction-releve.js', 'e2e127-bureau-arriere-plan.js', 'test_odo_trend.js', 'e2e126-garage-kilometrage.js', 'e2e125-audit-navigateurs-1511.js', 'e2e124-coherence-mesures.js', 'test_display_safe.js', 'e2e123-affichage-donnees-1411.js', 'test_trip_coherence.js', 'e2e122-trajet-coherence-1411.js', 'test_frost_option_a.js', 'e2e121-gel-une-verite-1411.js', 'test_inbox.js', 'e2e120-boite-depot.js', 'test_garage_economics.js', 'e2e119-garage-couts.js', 'e2e117-depart-annonce-reste.js', 'e2e116-lisibilite-accueil.js', 'test_audit_20261112.js', 'test_tire_catalog.js', 'e2e115-pneus-etiquette-ue.js', 'e2e114-direct-depart-travail.js', 'e2e112-agenda-disponible.js', 'e2e113-arome-degrade.js', 'e2e111-meteo-une-source.js', 'test_relay_publish.js', 'test_datex_publish.js', 'test_trip_risk.js', 'e2e110-verdict-global.js', 'test_frost_chain.js', 'test_frost_truth.js', 'e2e105-gel-une-verite.js', 'test_backup_visible.js', 'e2e104-sauvegarde-visible.js', 'e2e106-reconnexion-un-geste.js', 'e2e107-file-envoi-sans-drive.js', 'e2e108-historique-navigation.js', 'e2e109-hors-ligne-vue.js', 'test_tread_provenance.js', 'e2e102-profondeur-provenance.js', 'test_tread_wheels.js', 'e2e90-profondeur-par-pneu.js', 'e2e101-profondeur-prod-compat.js', 'test_vehicle_coherence.js', 'e2e100-voitures-coherence.js', 'test_tread_guard.js', 'e2e99-profondeur-garde-fou.js', 'e2e98-verdict-voiture-affichee.js', 'e2e95-saisie-verrouillee.js', 'test_evidence_journal.js', 'e2e94-proprete-affichage.js', 'e2e96-brouillard-deux-episodes.js', 'e2e93-position-vraisemblance.js', 'e2e93-agenda-a-reserver.js', 'e2e92-preuves-espacement.js', 'e2e91-export-horodatage.js', 'test_vault_sync_device_writes.js', 'e2e89-agenda-sablier.js', 'e2e88-car-add.js', 'e2e87-drive-badge-count.js', 'test_path_guard.js', 'test_sw_cache_boundaries.js', 'test_drive_store_reopen.js', 'test_sync_three_way.js', 'test_data_coverage.js', 'test_key_recovery_matrix.js', 'test_drive_sync.js', 'test_google_drive_session.js', 'test_drive_build.js', 'e2e85-drive-runtime.js', 'e2e86-html-security.js', 'test_ci_browser_install.js', 'test_sync_outbox.js', 'test_sync_revisions.js', 'test_sync_key.js', 'e2e83-sync-key-resume.js', 'test_origin_build.js', 'e2e84-sw-data-origin.js', 'test_control_vault_packet.js', 'e2e82-control-vault-packet.js', 'test_sync_merge.js', 'test_ux_mobile.js', 'test_live_route.js', 'test_mission_control.js', 'test_journey_replay.js', 'e2e80-journey-replay.js', 'test_route_radar.js', 'e2e80-route-radar.js', 'test_live_status.js', 'e2e79-live-status.js', 'test_tyre_intelligence.js', 'e2e78-tyre-intelligence.js', 'test_road_policy.js', 'e2e77-provider-limited.js', 'test_config_import.js', 'e2e76-config-import.js', 'test_web_security.js', 'e2e75-fortress-web.js', 'test_weather_watch.js', 'e2e74-weather-watch.js', 'test_offline_weather.js', 'test_live_engine.js', 'e2e74-live-offline.js', 'e2e73-weekly-login.js', 'e2e72-mobile-ux.js', 'test_vigilance.js', 'test_trip_projection.js', 'test_garage.js', 'e2e71-garage.js', 'test_f1_pure.js', 'e2e70-f1-pure.js', 'test_wear_consistency.js', 'e2e69-wear.js', 'test_calendar_origin.js', 'e2e68-calendar-origin.js', 'test_branch_protection.js', 'e2e67-controls-safety.js', 'e2e65-cockpit.js', 'test_no_plain_secrets.js', 'e2e64-security.js', 'test_session_vault.js', 'e2e63-generic-profile.js', 'test_profile_check.js', 'test_montagne.js', 'e2e62-montagne.js', 'e2e61-rain-signal.js', 'e2e60-lock.js', 'test_device_storage.js', 'e2e59-trip-tab.js', 'test_geosearch.js', 'e2e59-brief-gum.js', 'test_decision.js', 'e2e58-import-journal.js', 'test_backup.js', 'test_reliability.js', 'e2e57-place-compact.js', 'test_calib.js', 'test_debrief.js', 'debrief-countertests.js', 'e2e56-debrief.js', 'test_day_context.js', 'e2e55-day-context.js', 'test_app_source.js', 'test_ci_lanes.js', 'test_geolocation.js', 'e2e49-interactions.js', 'e2e50-geolocation.js', 'test_road_intelligence.js', 'test_road_providers.js', 'test_road_datex.js', 'e2e51-road.js', 'e2e52-road-sw.js', 'test_userctx.js', 'e2e53-global-context.js', 'e2e54-context-sw.js'].includes(s[0])).map(s => [s[0], s[3] === 'chromium']).sort((a, b) => a[0].localeCompare(b[0])), historical.slice().sort((a, b) => a[0].localeCompare(b[0]))); });
check('Pneus (étiquette UE EPREL) : une suite unitaire et un vrai E2E pour chacun des deux moteurs', () => { assert.equal(select({ lane: 'unit', browser: 'chromium' }).filter(s => s[0] === 'test_tire_catalog.js').length, 1); for (const browser of ['chromium', 'webkit']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === 'e2e115-pneus-etiquette-ue.js').length, 1); });
check('Lot 2 R2 (agenda « Disponible », message #direct) : E2E sur Chromium et sur WebKit', () => { for (const browser of ['chromium', 'webkit']) for (const file of ['e2e112-agenda-disponible.js', 'e2e114-direct-depart-travail.js']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === file).length, 1); });
check('Lot 1 R2 (une seule température par lieu et par heure) : E2E sur Chromium et sur WebKit', () => { for (const browser of ['chromium', 'webkit']) for (const file of ['e2e111-meteo-une-source.js', 'e2e113-arome-degrade.js']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === file).length, 1); });
check('frontières du cache SW : le contre-test est exécuté dans la lane unitaire', () => { assert.equal(select({ lane: 'unit', browser: 'chromium' }).filter(s => s[0] === 'test_sw_cache_boundaries.js').length, 1); });
check('chaque E2E applicable appartient exactement à un shard', () => { for (const browser of ['chromium', 'webkit']) { const wanted = select({ lane: 'browser', browser }).map(s => s[0]).sort(), actual = shards(browser).flatMap(s => s.suites.map(t => t[0])).sort(); assert.deepEqual(actual, wanted); assert.equal(new Set(actual).size, actual.length); } });
check('les deux suites R2 ajoutent une unité et un vrai E2E pour chacun des deux moteurs', () => {
  assert.equal(select({ lane: 'unit', browser: 'chromium' }).filter(s => s[0] === 'test_config_import.js').length, 1);
  for (const browser of ['chromium', 'webkit']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === 'e2e76-config-import.js').length, 1);
});
check('incident 429 du 14/10 : la suite de régression tourne sur Chromium et sur WebKit', () => {
  for (const browser of ['chromium', 'webkit']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === 'e2e77-provider-limited.js').length, 1);
});
check('Route Radar : une suite unitaire et deux navigateurs E2E', () => {
  assert.equal(select({ lane: 'unit', browser: 'chromium' }).filter(s => s[0] === 'test_route_radar.js').length, 1);
  for (const browser of ['chromium', 'webkit']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === 'e2e80-route-radar.js').length, 1);
});
check('raccord Drive : trois unités et le vrai coffre navigateur sur les deux moteurs', () => {
  for (const file of ['test_drive_sync.js', 'test_google_drive_session.js', 'test_drive_build.js']) assert.equal(select({ lane: 'unit', browser: 'chromium' }).filter(s => s[0] === file).length, 1);
  // NOESIS 13.4 : fusion à trois voies, couverture des données et récupération des clés, obligatoires en CI.
  for (const file of ['test_sync_three_way.js', 'test_data_coverage.js', 'test_key_recovery_matrix.js']) assert.equal(select({ lane: 'unit', browser: 'chromium' }).filter(s => s[0] === file).length, 1);
  for (const browser of ['chromium', 'webkit']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === 'e2e85-drive-runtime.js').length, 1);
});
check('la couverture complète converge vers le verdict', () => assert.equal(verifyReports(reports).count, 415));   // +3 : solidité du code (une unité + Chromium + WebKit)   // +2 : clic et changement de minute (Chromium + WebKit) ;   // +4 : voiture du jour du widget iPhone (deux unités + Chromium + WebKit) ;   // −4 +3 : écran de veille (unité + Chromium + WebKit) à la place du cockpit Live et du Live 3D (Chromium + WebKit chacun) ;   // +3 : bulletin pour l’assistant (unité + Chromium + WebKit) ;   // +2 : Live 3D (Chromium + WebKit) ;   // +3 : prolongation Drive (unité + Chromium + WebKit) ;   // +1 : METAR partie observée (unité) ;   // +2 : Trajet le soir (Chromium + WebKit) ;   // +3 : sauvegarde Drive en retard (unité + Chromium + WebKit) ;   // +1 : textes des notifications du relais (unité) ;   // +1 : ordre des écritures du coffre à l’expiration (unité) ;   // +3 : pose hiver à confirmer dans Trajet (unité + Chromium + WebKit) ;   // +1 : lieux de l'agenda (unité) ;   // +3 : congés, fériés et séjours (unité + Chromium + WebKit) ;   // +3 : pression prédictive (unité + Chromium + WebKit) ;   // +2 : arrivée après minuit et deux retours (Chromium + WebKit) ; +2 : retour du soir (Chromium + WebKit) ; +2 : relevé guidé du compteur (Chromium + WebKit) ; +2 : recette R4-04c, verdict limité à la voiture du jour (Chromium + WebKit) ; +2 : onglet Départ, CarPlay (Chromium + WebKit) ; +2 : préférences EN DIRECT propres à l’appareil (Chromium + WebKit) ; +2 : relevé terrain GPS (Chromium + WebKit) ; +3 : « Guider avec… » (unité + Chromium + WebKit) ; +2 : onglet GPS (Chromium + WebKit)   // +3 : EN DIRECT, altitude du parcours (unité + Chromium + WebKit) ; +2 : GPS, choix de la voiture et trajet libre (Chromium + WebKit) ; +3 : EN DIRECT v2 lot 3, guidage (unité + Chromium + WebKit) ; +2 : EN DIRECT v2 lot 2, carte 3D IGN (Chromium + WebKit) ; +2 : EN DIRECT v2 lot 1, cockpit (Chromium + WebKit) ; +3 : EN DIRECT, recalcul immédiat, feux et arrivée (unité + Chromium + WebKit) ; +2 : mode « EN DIRECT » (Chromium + WebKit) ; +2 : répartition des voitures (Chromium + WebKit) ; +3 : trajets imprévus (unité + Chromium + WebKit) ; +2 : CLARA R3-03, carte voiture et gel 24 h (Chromium + WebKit) ; +2 : CLARA R3-02, aucun verdict pendant le chargement (Chromium + WebKit) ; +2 : lot 1 de l’onglet Trajet du 20/11, feuille de route, créneau et briefing (Chromium + WebKit) ; +2 : « Bien arrivé » dans l’onglet Trajet du 19/11 (Chromium + WebKit) ; +3 : « épreuve spéciale » de l’onglet Pneus du 19/11 (unité + Chromium + WebKit) ; +3 : « mur des stands » de l’onglet Trajet du 19/11 (unité + Chromium + WebKit) ; +3 : « État de la route » du 19/11 (unité + Chromium + WebKit) ; +3 : « Mon bilan » de l’onglet Analyse du 16/11 (unité + Chromium + WebKit) ; +4 : intelligence pneumatique V2 (2 unités + Chromium + WebKit) ; +2 : base pneus à la demande (Chromium + WebKit) ; +2 : agenda de plusieurs jours daté (Chromium + WebKit) ; +3 : lot A, coffre fail closed (unité + Chromium + WebKit) ; +2 : audit dans Brave du 16/11 (Chromium + WebKit) ; +3 : correction d’un relevé du 16/11 (unité + Chromium + WebKit) ; +2 : ordinateur en arrière-plan du 16/11 (Chromium + WebKit) ; +3 : évolution du kilométrage du 16/11 (unité + Chromium + WebKit) ; +2 : audit navigateurs du 15/11 (Chromium + WebKit) ; +2 : cohérence des mesures du 15/11 (Chromium + WebKit) ; +3 : affichage sans risque du 14/11 (unité + Chromium + WebKit) ; +3 : cohérence trajet du 14/11 (unité + Chromium + WebKit) ; +3 : cohérence gel du 14/11 (unité + Chromium + WebKit) ; +3 : coûts et pleins du garage (unité + Chromium + WebKit) ; +2 : départ annoncé resté à la maison (Chromium + WebKit) ; +2 : lisibilité de l’accueil (Chromium + WebKit) ; +1 : audit du 12/11 (unité) ; +3 : pneus, étiquette UE EPREL (unité + Chromium + WebKit) ; +2 : lot 2 R2, #direct avec départ au travail et itinéraire abouti (Chromium + WebKit) ; +2 : lot 2 R2, agenda « Disponible » et message #direct (Chromium + WebKit) ; +2 : lot 1 R2, AROME en échec pendant un cycle automatique (Chromium + WebKit) ; +2 : lot 1 R2, une seule température par lieu et par heure (Chromium + WebKit) ; +1 : relais météo et watchdog, publication fiable (unité) ; +1 : DATEX, publication fiable (unité) ; +3 : lot V, risque global du trajet (unité + Chromium + WebKit) ; +4 : lot G, une seule vérité pour le gel (2 unités + Chromium + WebKit) ; +2 : lot S, rechargement hors ligne sur une vue (Chromium + WebKit) ; +6 : lot S, complément (reconnexion en un geste, file d’envoi et données sans Drive, historique de navigation : Chromium + WebKit) ; +3 : lot S, sauvegarde visible (unité + Chromium + WebKit) ; +3 : provenance de l’historique de profondeur (unité + Chromium + WebKit) ; +5 : profondeur par pneu (unité + saisie Chromium/WebKit + compatibilité build de production Chromium/WebKit) ; +3 : cohérence des véhicules (unité + Chromium + WebKit) ; +3 : sécurité pneumatique, garde-fou de profondeur (unité + Chromium + WebKit) ; +2 : verdict limité à la voiture affichée (Chromium + WebKit) ; +2 : D1 page verrouillée (Chromium + WebKit) ; +1 : journal de preuves D2 (unité) ; +2 : propreté de l’affichage (Chromium + WebKit) ; +2 : acceptation #290, brouillard en deux épisodes (Chromium + WebKit) ; +2 : vraisemblance de la position (Chromium + WebKit) ; +2 : réservation « [À réserver] » (Chromium + WebKit) ; +2 : espacement du journal de preuves (Chromium + WebKit) ; +2 : export horodaté (Chromium + WebKit) ; +1 : constat C (lane unitaire) ; +2 : sablier agenda (Chromium + WebKit) ; +2 : ajout de voiture (Chromium + WebKit) ; +2 : compteur du badge de sauvegarde (Chromium + WebKit) ; +3 : NOESIS 13.4 (fusion à trois voies, couverture des données, clés) ; +1 : garde des chemins (unité) ; +5 : raccord Drive (3 unités + Chromium + WebKit) ; +1 : installation navigateur CI (unité) ; +1 : file D3 (unité) ; +1 : révisions D2 (unité) ; +3 : clé de synchronisation D1 (unité + Chromium + WebKit) ; +2 : origine dédiée (unité + Chromium) ; +1 : UX mobile lot 1 (unité) ; +3 : horloge LIVE (unité + Chromium + WebKit) ; +1 : fusion PC ↔ iPhone (unité)
check('NOESIS HTML : le nouveau test DOM est obligatoire sur Chromium et WebKit', () => { for (const browser of ['chromium', 'webkit']) assert.equal(select({ lane: 'browser', browser }).filter(s => s[0] === 'e2e86-html-security.js').length, 1); });
check('shard manquant refusé', () => assert.throws(() => verifyReports(reports.slice(1)), /manquant/));
check('le quatrième shard WebKit et toutes ses suites sont requis', () => {
  const fourth = reports.findIndex(r => r.browser === 'webkit' && r.index === 4);
  assert.notEqual(fourth, -1);
  assert.throws(() => verifyReports(reports.filter((_, i) => i !== fourth)), /manquant/);
  const incomplete = copy(reports);
  incomplete[fourth].results.pop();
  assert.throws(() => verifyReports(incomplete), /incomplète/);
});
check('shard dupliqué refusé', () => assert.throws(() => verifyReports([...reports, reports[0]]), /dupliqué/));
check('suite absente refusée', () => { const r = copy(reports); r[1].results.pop(); assert.throws(() => verifyReports(r), /incomplète/); });
check('suite dupliquée refusée', () => { const r = copy(reports); r[1].results.push(r[1].results[0]); assert.throws(() => verifyReports(r), /dupliquée/); });
check('suite en erreur refusée', () => { const r = copy(reports); r[1].results[0].ok = false; assert.throws(() => verifyReports(r), /échec/); });
check('sélection ciblée exclue du verdict complet', () => { const r = copy(reports); r[1].selection = 'targeted'; assert.throws(() => verifyReports(r), /ciblée/); });
check('rapports issus de commits différents refusés', () => { const r = copy(reports); r[1].sourceHash = '0'.repeat(64); assert.throws(() => verifyReports(r), /différentes/); });
check('rapport cohérent mais périmé refusé', () => assert.throws(() => verifyReports(reports, '0'.repeat(64)), /autre version/));
check('une erreur même avec code zéro reste bloquante', () => { for (const out of ['❌ scénario', 'Error: arrêt', 'TimeoutError: délai', '2/3 scénarios OK', 'errors ["x"]', 'erreurs JS : exception', 'réglages perdus 1']) assert.notEqual(verdict(0, out), null); assert.equal(verdict(0, '3/3 scénarios OK · erreurs JS : aucune'), null); assert.notEqual(verdict(1, ''), null); });
check('sélection et navigateur invalides refusés', () => { assert.throws(() => select({ browser: 'unknown' })); assert.throws(() => select({ lane: 'browser', index: 4, total: 3 })); assert.throws(() => select({ files: ['missing.js'] })); });
const needs = { version: { result: 'success' }, 'relay-smoke': { result: 'success' }, confidentialite: { result: 'skipped' }, unit: { result: 'success' }, tests: { result: 'success' }, 'tests-rollback': { result: 'skipped' } };
check('aucun saut inattendu autorisé en validation normale', () => { verifyGates(needs, false, false); const bad = copy(needs); bad.tests.result = 'skipped'; assert.throws(() => verifyGates(bad, false, false)); assert.throws(() => verifyGates(needs, false, true)); });
check('rollback ancien : contrôles historiques et sécurité requis', () => { const old = copy(needs); old.unit.result = old.tests.result = 'skipped'; old['tests-rollback'].result = old.confidentialite.result = 'success'; verifyGates(old, true, true); old['tests-rollback'].result = 'failure'; assert.throws(() => verifyGates(old, true, true)); });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-ci-isolation-')), prep = path.join(temp, 'prepared');
try {
  const names = ['w/site/index.html', 'w/site/sw.js', 'w/site/vendor/leaflet/leaflet.js', 'w/site/vendor/leaflet/leaflet.css', 'w/engine.js', 'w/demo.js', 'w/relay.js', 'w/widget.js', 'w/preset.json', 'out/cal.fake.json'];
  for (const f of names) { const p = path.join(prep, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'fixture CI fictive'); }
  const save = () => fs.writeFileSync(path.join(prep, 'meta.json'), JSON.stringify({ schema: 1, sourceHash: hash, files: payload(prep) })); save();
  check('workspaces séparés : mutation locale sans effet sur un autre shard', () => { const a = workspace('one', prep, temp), b = workspace('two', prep, temp); fs.writeFileSync(path.join(a.w, 'site/index.html'), 'modifié'); assert.equal(fs.readFileSync(path.join(b.w, 'site/index.html'), 'utf8'), 'fixture CI fictive'); assert.equal(fs.readFileSync(path.join(prep, 'w/site/index.html'), 'utf8'), 'fixture CI fictive'); });
  check('fixture corrompue refusée avant le lancement des tests', () => { fs.writeFileSync(path.join(prep, 'out/cal.fake.json'), 'corrompu'); assert.throws(() => validatePrepared(prep), /modifiées/); save(); });
  check('lien dans un artifact refusé', () => { fs.symlinkSync(path.join(prep, 'w/engine.js'), path.join(prep, 'w/linked.js')); assert.throws(() => validatePrepared(prep), /non régulière/); fs.unlinkSync(path.join(prep, 'w/linked.js')); });
  check('fixture d’une autre version refusée', () => { const meta = JSON.parse(fs.readFileSync(path.join(prep, 'meta.json'))); meta.sourceHash = '0'.repeat(64); fs.writeFileSync(path.join(prep, 'meta.json'), JSON.stringify(meta)); assert.throws(() => validatePrepared(prep), /autre version/); });
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8');
check('unitaires et E2E épinglés au SHA du run, retour arrière sur le tag vérifié', () => {
  const expected = { unit: '${{ github.sha }}', tests: '${{ github.sha }}', 'tests-rollback': '${{ needs.version.outputs.ref }}' };
  for (const [job, ref] of Object.entries(expected)) {
    const block = workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  [\w-]+:\n/, 1)[0];
    assert(block, 'Job CI introuvable : ' + job);
    assert.deepEqual([...block.matchAll(/^          ref: (.+)$/gm)].map(match => match[1]), [ref], job);
  }
});

// Exécuter la vraie fin de l'étape de publication avec un Git fictif : aucun dépôt ni réseau.
const publishBlock = workflow.split('      - name: Publier sur gh-pages\n')[1].split('      - name: Étiquette de version')[0];
const publishScript = publishBlock.split('        run: |\n')[1].split('\n').map(line => line.slice(10)).join('\n');
const publishTail = publishScript.slice(publishScript.indexOf('git config user.name'));
assert(publishScript.includes('git config user.name'), 'étape de publication introuvable');
const deployTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-deploy-push-'));
let caseNo = 0;
try {
  const bin = path.join(deployTemp, 'bin'); fs.mkdirSync(bin);
  const fakeGit = [
    "'use strict';",
    "const fs = require('node:fs');",
    "const stateFile = process.env.RC_DEPLOY_TEST_STATE, state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));",
    "const args = process.argv.slice(2); state.calls.push(args);",
    "const cmd = args[0]; if (cmd === 'push') state.pushes++;",
    "fs.writeFileSync(stateFile, JSON.stringify(state));",
    "process.exit(cmd === 'diff' ? (state.noChanges ? 0 : 1) : cmd === 'push' ? (state.pushes <= state.failPushes ? 1 : 0) : cmd === 'pull' && state.rebaseFail || cmd === 'commit' && state.commitFail ? 1 : 0);"
  ].join('\n');
  fs.writeFileSync(path.join(bin, 'git'), '#!' + process.execPath + '\n' + fakeGit + '\n', { mode: 0o700 });
  fs.writeFileSync(path.join(bin, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  const runPublish = (options = {}) => {
    const dir = path.join(deployTemp, String(++caseNo)); fs.mkdirSync(dir);
    const stateFile = path.join(dir, 'state.json'), output = path.join(dir, 'output');
    fs.writeFileSync(stateFile, JSON.stringify({ calls: [], pushes: 0, failPushes: 0, ...options }));
    const run = spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', publishTail], {
      cwd: dir, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, MSG: 'publication fictive', GITHUB_OUTPUT: output, RC_DEPLOY_TEST_STATE: stateFile }
    });
    assert(!run.error, String(run.error));
    return { ...JSON.parse(fs.readFileSync(stateFile, 'utf8')), status: run.status, stdout: run.stdout, output: fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : '' };
  };
  check('publication : succès réel du premier push autorise done=1', () => {
    const r = runPublish(); assert.equal(r.status, 0); assert.equal(r.pushes, 1); assert.equal(r.output, 'done=1\n');
  });
  check('publication : deux collisions puis succès, sans réécriture forcée', () => {
    const r = runPublish({ failPushes: 2 }); assert.equal(r.status, 0); assert.equal(r.pushes, 3);
    assert.equal(r.calls.filter(a => a[0] === 'pull').length, 2); assert.equal(r.output, 'done=1\n');
    assert(r.calls.filter(a => a[0] === 'pull').every(a => a.includes('--rebase')));
    assert(!r.calls.some(a => a.includes('--force') || a.includes('-f') || a[0] === 'reset'));
  });
  check('publication : le cinquième push peut encore réussir', () => {
    const r = runPublish({ failPushes: 4 }); assert.equal(r.status, 0); assert.equal(r.pushes, 5); assert.equal(r.output, 'done=1\n');
  });
  check('publication : cinq pushes refusés bloquent tout faux succès', () => {
    const r = runPublish({ failPushes: 5 }); assert.notEqual(r.status, 0); assert.equal(r.pushes, 5);
    assert(!r.output.includes('done=1'));
  });
  check('publication : échec du rebase conservé comme erreur', () => {
    const r = runPublish({ failPushes: 1, rebaseFail: true }); assert.notEqual(r.status, 0);
    assert.equal(r.pushes, 1); assert(!r.output.includes('done=1'));
  });
  check('publication : commit refusé, aucune tentative de push', () => {
    const r = runPublish({ commitFail: true }); assert.notEqual(r.status, 0); assert.equal(r.pushes, 0); assert(!r.output.includes('done=1'));
  });
  check('publication : contenu identique, aucun commit ni push', () => {
    const r = runPublish({ noChanges: true }); assert.equal(r.status, 0); assert.equal(r.pushes, 0); assert.equal(r.output, 'done=0\n');
    assert(!r.calls.some(a => a[0] === 'commit'));
  });
} finally { fs.rmSync(deployTemp, { recursive: true, force: true }); }

console.log(`${n}/${n} scénarios OK`);

