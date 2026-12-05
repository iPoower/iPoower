'use strict';
// Leaflet 1.9.4 auto-hébergé : mêmes octets que la version déjà autorisée par SRI.
// MapLibre GL JS 4.7.1 (carte 3D du mode « EN DIRECT ») auto-hébergé, construction « CSP » (aucun worker blob:, aucun eval) :
// octets identiques au paquet npm maplibre-gl@4.7.1 (intégrité du registre sha512-lgL7XpIw…VrLuaA== vérifiée le 21/11/2026).
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const LEAFLET = {
  js: 'sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH',
  css: 'sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H'
};
const MAPLIBRE = {
  js: 'sha384-wkz3bHd2XHn0zfBLsJfGiElUhnowWv/hdfV/QfPpaQXPrS1euKdOIZFHNVrbocON',
  worker: 'sha384-nihfgYxLAwZc2OGkDb9/UgCi7mzsDxEbeUKuYBlMywKVRZPdD1dNli4fql0bu19P'
};
// three.js r159 (vues 3D Embarquée / Hélico / Ensemble de l'onglet Live) auto-hébergé : build/three.min.js, script classique
// (variable globale THREE), aucun eval ; octets identiques au paquet npm three@0.159.0
// (intégrité du registre sha512-eCmhlLGb…EvLInA== vérifiée le 04/12/2026). Chargé seulement à l'ouverture d'une vue 3D.
const THREE_JS = { js: 'sha384-Lwojr+0fOVR25P8bdL6E0T2dv0q0ZT4Yy2Ia1dGOz6b5jLSzWZkdqlw0cKTQYKzT' };
const THREE_ASSETS = ['three.min.js', 'LICENSE.txt'];
// Feuille de style de MapLibre NON embarquée (contrôle de confidentialité : motif numérique pris pour une coordonnée) :
// les 4 règles utiles sont dans src/style.css.
const MAPLIBRE_ASSETS = ['maplibre-gl-csp.js', 'maplibre-gl-csp-worker.js', 'LICENSE.txt'];
const ASSETS = ['leaflet.js', 'leaflet.css', 'images/layers.png', 'images/layers-2x.png', 'images/marker-icon.png', 'images/marker-icon-2x.png', 'images/marker-shadow.png'];
function readAsset(source) {
  let fd;
  try { fd = fs.openSync(source, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); }
  catch (e) { if (e.code === 'ELOOP') throw new Error('Intégrité Leaflet refusée : ressource non régulière'); throw e; }
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('Ressource Leaflet non régulière');
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}
function copy(root, out) {
  const bytes = new Map(ASSETS.map(file => [file, readAsset(path.join(root, 'src/vendor/leaflet', file))]));
  for (const [file, expected] of [['leaflet.js', LEAFLET.js], ['leaflet.css', LEAFLET.css]]) {
    if ('sha384-' + crypto.createHash('sha384').update(bytes.get(file)).digest('base64') !== expected) throw new Error('Intégrité Leaflet refusée : ' + file);
  }
  for (const file of ASSETS) {
    const target = path.join(root, out, 'vendor/leaflet', file);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes.get(file));
  }
  const ml = new Map(MAPLIBRE_ASSETS.map(file => [file, readAsset(path.join(root, 'src/vendor/maplibre', file))]));
  for (const [file, expected] of [['maplibre-gl-csp.js', MAPLIBRE.js], ['maplibre-gl-csp-worker.js', MAPLIBRE.worker]]) {
    if ('sha384-' + crypto.createHash('sha384').update(ml.get(file)).digest('base64') !== expected) throw new Error('Intégrité MapLibre refusée : ' + file);
  }
  for (const file of MAPLIBRE_ASSETS) {
    const target = path.join(root, out, 'vendor/maplibre', file);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, ml.get(file));
  }
  const th = new Map(THREE_ASSETS.map(file => [file, readAsset(path.join(root, 'src/vendor/three', file))]));
  if ('sha384-' + crypto.createHash('sha384').update(th.get('three.min.js')).digest('base64') !== THREE_JS.js) throw new Error('Intégrité three.js refusée : three.min.js');
  for (const file of THREE_ASSETS) {
    const target = path.join(root, out, 'vendor/three', file);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, th.get(file));
  }
}
module.exports = { LEAFLET, ASSETS, MAPLIBRE, MAPLIBRE_ASSETS, THREE_JS, THREE_ASSETS, copy };
