'use strict';
// Origine dédiée : le build reçoit RC_DATA_BASE, l'annonce au SW et à la CSP, et ne change rien sans elle.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..'), WORK = '.ci-origin-build';
const build = (out, base, more = {}) => spawnSync(process.execPath, [path.join(ROOT, 'tools/build.js')], { cwd: ROOT, encoding: 'utf8',
  env: { PATH: process.env.PATH, RC_OUT: WORK + '/' + out, ...(base !== undefined ? { RC_DATA_BASE: base } : {}), ...more } });
const read = (out, f) => fs.readFileSync(path.join(ROOT, WORK, out, f), 'utf8');
let n = 0; const check = (name, fn) => { fn(); n++; console.log('✅ ' + name); };
const BASE = 'https://data.example.test/race-control/', SRC = fs.readFileSync(path.join(ROOT, 'src/sw.js'), 'utf8');
const vm = require('node:vm');
check('lifecycle : enregistrement du SW sur les origines HTTPS, Cloudflare inclus, jamais HTTP', () => {
  const lifecycle = fs.readFileSync(path.join(ROOT, 'src/app/lifecycle.js'), 'utf8');
  const body = lifecycle.match(/function registerSW\(\) \{[\s\S]*?\n\}/)[0];
  for (const [origin, supported, wanted] of [
    ['https://race-control-ipoower.pages.dev', true, 1],
    ['https://rc-drive-test-ipoower.pages.dev', true, 1],
    ['https://ipoower.github.io', true, 1],
    ['http://localhost:4173', true, 0],
    ['https://race-control-ipoower.pages.dev', false, 0]
  ]) {
    const calls = [], navigator = supported ? { serviceWorker: { register: (...args) => {
      calls.push(args); return Promise.resolve({ update() {} });
    } } } : {};
    const sandbox = vm.createContext({ navigator, location: new URL(origin), RUNTIME_RECORDER: null });
    vm.runInContext(body + ';registerSW();', sandbox);
    assert.equal(calls.length, wanted, origin + ' supported=' + supported);
    if (wanted) assert.equal(JSON.stringify(calls[0]), JSON.stringify(['sw.js', { updateViaCache: 'none' }]));
  }
});
try {
  fs.rmSync(path.join(ROOT, WORK), { recursive: true, force: true });
  assert.equal(build('legacy').status, 0); assert.equal(build('dedicated', BASE).status, 0);
  check('base HTTPS à la racine : origine TEST acceptée sans double barre ; URL enrichie refusée', () => {
    const root = 'https://rc-drive-test-ipoower.pages.dev/';
    assert.equal(build('root-test', root).status, 0);
    assert(read('root-test', 'sw.js').includes('const DATA_BASE = ' + JSON.stringify(root) + ';'));
    for (const bad of [root + '?token=invalid', root + '#fragment', 'https://user@rc-drive-test-ipoower.pages.dev/', root.slice(0, -1)])
      assert.notEqual(build('root-invalid', bad).status, 0);
  });
  check('hébergement historique : SW strictement identique à la source, aucune origine de données', () => {
    assert.equal(read('legacy', 'sw.js'), SRC);
    assert(read('legacy', 'index.html').includes('window.TWRC_DATA_BASE=""'));
  });
  check('origine dédiée : base injectée une seule fois dans le SW, sinon identique', () => {
    const sw = read('dedicated', 'sw.js');
    assert.equal(sw.split('const DATA_BASE = ' + JSON.stringify(BASE) + ';').length, 2);
    assert.equal(sw.replace('const DATA_BASE = ' + JSON.stringify(BASE) + ';', "const DATA_BASE = '';"), SRC);
  });
  check('adresse inconnue : page 404 autonome sur l’origine dédiée seulement, contrôlée après publication', () => {
    const page = read('dedicated', '404.html');
    assert(!fs.existsSync(path.join(ROOT, WORK, 'legacy/404.html')), 'gh-pages inchangé');
    assert(page.includes("default-src 'none'") && page.includes('noindex') && page.includes('<a href="/">') && page.length < 1500);
    assert(!/<script|\son[a-z]+=|https?:|TWRC_/i.test(page), 'aucun script, aucune ressource, rien de l’app');
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/cloudflare.yml'), 'utf8');
    assert(wf.includes('"$url/adresse-inconnue-$GITHUB_RUN_ID$i"') && wf.includes('[ "$miss" = 404 ] || { echo "::error::'), 'code 404 relu sur le site publié');
  });
  check('CSP : seule l’origine de données ajoutée à connect-src, ligne d’en-tête < 2000 caractères', () => {
    const headers = read('dedicated', '_headers'), csp = headers.split('\n').find(l => l.includes('Content-Security-Policy:'));
    assert(csp.length < 2000, 'longueur ' + csp.length);
    assert(/connect-src [^;]*https:\/\/data\.example\.test/.test(csp));
    assert(!/connect-src [^;]*https:\/\/data\.example\.test/.test(read('legacy', '_headers')));
    for (const h of ["frame-ancestors 'none'", 'X-Frame-Options: DENY', 'X-Content-Type-Options: nosniff', 'Cross-Origin-Opener-Policy: same-origin',
      'Cross-Origin-Resource-Policy: same-origin', 'Permissions-Policy: geolocation=(self)', 'Strict-Transport-Security:', 'Referrer-Policy: no-referrer'])
      assert(headers.includes(h), h);
  });
  check('relais du widget : absent par défaut ; configuré, sa seule origine rejoint connect-src, même identité de build, en-tête < 2000 caractères', () => {
    const R = 'https://race-control-widget-relay.compte-fictif.workers.dev/', csp = out => read(out, '_headers').split('\n').find(l => l.includes('Content-Security-Policy:')), id = out => /window\.TWRC_BUILD="([^"]+)"/.exec(read(out, 'index.html'))[1];
    const DRIVE = JSON.stringify({ approved: true, clientId: '123456789012-' + 'a'.repeat(32) + '.apps.googleusercontent.com', apiKey: 'AIza' + 'a'.repeat(35), appId: '123456789012', raceOrigin: 'https://race-control-ipoower.pages.dev', vaultOrigin: 'https://vault.example.com' });
    assert(read('dedicated', 'index.html').includes('window.TWRC_WIDGET_RELAY=""') && !/workers\.dev/.test(csp('dedicated')), 'sans configuration, rien ne change');
    assert.equal(build('drive', BASE, { GOOGLE_DRIVE_CONFIG: DRIVE }).status, 0); assert.equal(build('widget', BASE, { GOOGLE_DRIVE_CONFIG: DRIVE, RC_WIDGET_RELAY: R }).status, 0);
    assert(read('widget', 'index.html').includes('window.TWRC_WIDGET_RELAY=' + JSON.stringify(R))); assert.equal(id('widget'), id('drive'), 'cloudflare.yml compare cette identité à celle de gh-pages');
    const strip = t => t.replace(/'sha256-[^']+'/g, 'H'); assert.equal(strip(csp('widget')).replace(' ' + R.slice(0, -1), ''), strip(csp('drive'))); assert(/connect-src [^;]* https:\/\/race-control-widget-relay\.compte-fictif\.workers\.dev/.test(csp('widget'))); assert(csp('widget').length < 2000, 'longueur ' + csp('widget').length);
    for (const bad of ['http://relais.example/', 'https://relais.example', 'https://relais.example/x/', 'https://u@relais.example/', 'https://relais.example/?a=1', "https://relais.example/; script-src *"]) assert.notEqual(build('bad', BASE, { RC_WIDGET_RELAY: bad }).status, 0, bad);
    assert(fs.readFileSync(path.join(ROOT, '.github/workflows/cloudflare.yml'), 'utf8').includes('RC_WIDGET_RELAY: ${{ vars.RC_WIDGET_RELAY }}'), 'variable publique, jamais un secret');
  });
  check('base de données refusée si non HTTPS, sans « / » final ou avec requête', () => {
    for (const bad of ['http://data.example.test/rc/', 'https://data.example.test/rc', 'https://data.example.test/rc/?x=1'])
      assert.notEqual(build('bad', bad).status, 0, bad);
  });
  check('publication Cloudflare séparée de ci.yml : jamais de blocage du relais, application déjà servie par gh-pages', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/cloudflare.yml'), 'utf8');
    // Le relais n'accepte que ci.yml : aucune étape Cloudflare ne doit pouvoir y faire échouer une CI.
    assert(!/cloudflare|wrangler/i.test(ci), 'ci.yml sans publication Cloudflare');
    assert(fs.readFileSync(path.join(ROOT, 'tools/relay-trust.js'), 'utf8').includes("r.path === '.github/workflows/ci.yml'"));
    assert(wf.includes("workflows: ['Race Control · tests']") && /^name: Race Control · tests$/m.test(ci));
    for (const c of ["vars.CLOUDFLARE_RC_PROJECT != ''", "github.event.workflow_run.conclusion == 'success'", "github.event.workflow_run.event == 'push'",
      "github.event.workflow_run.head_branch == 'main'", 'github.event.workflow_run.head_repository.full_name == github.repository']) assert(wf.includes(c), c);
    assert(wf.includes('name: production') && /^permissions:\n  contents: read$/m.test(wf) && !/always\(\)|workflow_dispatch|pull_request/.test(wf));
    // gh-pages ne republie que si le build change : on compare l'identité de build, pas le commit (#218 jamais publié sinon).
    assert(!wf.includes('[ "$sha" != "$SRC_SHA" ]') && wf.includes('[ "$build" != "$LIVE_BUILD" ]'), 'seule l’application servie par gh-pages est republiée');
    assert(wf.includes('sha: process.env.LIVE_SHA') && wf.includes('[ "$served" = "$LIVE_SHA" ]'), 'même commit déclaré et relu que gh-pages');
    for (const step of ['Projet en envoi direct', 'Envoi direct vers Cloudflare Pages', 'Octets servis'])
      assert(new RegExp('- name: ' + step + '[^\\n]*\\n        if: steps\\.build\\.outputs\\.go == \'1\'').test(wf), step);
    assert(wf.includes('p="$f"; [ "$f" = index.html ] && p=""'), 'index.html relu à son adresse réelle');
    assert(wf.includes('RC_DATA_BASE: https://ipoower.github.io/iPoower/race-control/'));
    // Chaîne d'approvisionnement (audit du lot 1) : wrangler et ses dépendances viennent du lockfile, installés sans script ni jeton.
    assert(!/\bnpx\b/.test(wf), 'aucun npx (dépendances résolues à la volée)');
    const steps = wf.split(/\n(?=      - )/), install = steps.find(st => st.includes("- name: Outil d'envoi verrouillé"));
    assert(install && install.includes('npm ci --prefix tools/cloudflare --ignore-scripts') && !/secrets\.|CLOUDFLARE_API_TOKEN/.test(install), 'installation verrouillée, sans scripts ni jeton');
    assert(steps.filter(st => /CLOUDFLARE_API_TOKEN/.test(st)).every(st => /tools\/cloudflare\/node_modules\/\.bin\/wrangler/.test(st) && !/npm (ci|install)/.test(st)), 'le jeton ne va qu’au binaire local');
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../tools/cloudflare/package.json'), 'utf8')), lock = JSON.parse(fs.readFileSync(path.join(__dirname, '../tools/cloudflare/package-lock.json'), 'utf8'));
    assert(pkg.devDependencies.wrangler === '4.173.1' && lock.packages['node_modules/wrangler'].version === '4.173.1' &&
      Object.entries(lock.packages).filter(([k]) => k).every(([, v]) => /^sha512-/.test(v.integrity || '') && /^https:\/\/registry\.npmjs\.org\//.test(v.resolved || '')), 'lockfile : versions exactes, empreintes sha512, registre officiel');
    assert(wf.includes('grep -qwF -- "$PROJECT"') && !/2>\/dev\/null \| grep/.test(wf), 'projet cherché comme texte exact, erreurs de l’API jamais masquées');
    // En-têtes : chaque ligne du bloc « /* » de _headers du build reçue à l'identique (COOP exact : same-origin ou same-origin-allow-popups).
    assert(wf.includes("expected=$(awk") && wf.includes('dist-cloudflare/_headers') && wf.includes('grep -qixF -- "$h"') && wf.includes('set-cookie'), 'en-têtes comparés au build, ligne entière');
    assert(/for path in \/ \/sw\.js \/manifest\.webmanifest \/recovery; do/.test(wf) && /for f in index\.html recovery\.html sw\.js/.test(wf), 'recovery.html contrôlé (octets et en-têtes)');
    assert((wf.match(/curl /g) || []).length === 1 && wf.includes('c() { curl -fsS --connect-timeout 10 --max-time 30 "$@"; }'), 'toutes les requêtes ont un délai maximal');
  });
  check('lecture de version.json gh-pages : valide → numéro, commit, build ; illisible → rien à republier', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/cloudflare.yml'), 'utf8');
    const body = wf.split('        id: live\n        run: |\n')[1].split('\n      - ')[0].replace(/^ {10}/gm, '');
    const dir = path.join(ROOT, WORK, 'live'), run = json => {
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'pages/race-control'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'pages/race-control/version.json'), json); fs.writeFileSync(path.join(dir, 'out'), '');
      const r = spawnSync('bash', ['-e', '-c', body], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: path.join(dir, 'out') } });
      assert.equal(r.status, 0, r.stderr);
      return Object.fromEntries(fs.readFileSync(path.join(dir, 'out'), 'utf8').trim().split('\n').map(l => l.split('=')));
    };
    const sha = 'a'.repeat(40);
    assert.deepEqual(run(JSON.stringify({ run: 157, sha, at: '2026-10-22T03:51:51.867Z', build: '50988798eb7c' })), { run: '157', sha, build: '50988798eb7c', go: '1' });
    for (const bad of ['', '{', JSON.stringify({ run: 0, sha, build: '50988798eb7c' }), JSON.stringify({ run: 1, sha: 'abc', build: '50988798eb7c' }),
      JSON.stringify({ run: 1, sha, build: 'x' }), JSON.stringify({ run: 1, sha: sha + '\ngo=1', build: '50988798eb7c' })])
      assert.deepEqual(run(bad), { go: '0' }, bad);
  });
  check('contrôle de déploiement : TWRC_DATA_BASE non vide, flux routier en JSON, fraîcheur 30 min (lot 2)', () => {
    const { verify, STALE_MIN } = require(path.join(ROOT, 'tools/check-data-base.js')), now = Date.parse('2026-11-23T05:00:00Z');
    const page = b => '<script>window.TWRC_BUILD="x";window.TWRC_DATA_BASE=' + JSON.stringify(b) + ';</script>';
    const feed = min => JSON.stringify({ checkedAt: new Date(now - min * 60000).toISOString() });
    assert.equal(STALE_MIN, 30);
    const ok = verify({ html: page(BASE), roadStatus: 200, roadType: 'application/json', roadText: feed(8), now });
    assert(ok.ok && !ok.warnings.length && ok.ageMin === 8, JSON.stringify(ok));
    const stale = verify({ html: page(BASE), roadStatus: 200, roadType: 'application/json', roadText: feed(45), now });
    assert(stale.ok && stale.warnings.length === 1 && /45 min/.test(stale.warnings[0]), 'ancien : avertissement, pas de blocage');
    assert.equal(verify({ html: page(''), roadStatus: 200, roadType: 'application/json', roadText: feed(1), now }).ok, false, 'base vide');
    assert.equal(verify({ html: page(BASE), roadStatus: 200, roadType: 'text/html', roadText: '<!doctype html>', now }).ok, false, 'repli HTML');
    assert.equal(verify({ html: page(BASE), roadStatus: 404, roadType: '', roadText: '', now }).ok, false, 'flux absent');
    assert.equal(verify({ html: page('http://x.test/a/'), roadStatus: 200, roadType: 'application/json', roadText: feed(1), now }).ok, false, 'HTTP refusé');
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/cloudflare.yml'), 'utf8');
    assert.match(wf, /node tools\/check-data-base\.js "https:\/\/\$PROJECT\.pages\.dev"/, 'contrôle branché dans le déploiement Cloudflare');
  });
} finally { fs.rmSync(path.join(ROOT, WORK), { recursive: true, force: true }); }
console.log(n + '/' + n + ' scénarios OK · construction pour origine dédiée, aucune publication');
