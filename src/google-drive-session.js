/* Google Identity Services + Picker, jeton exclusivement en mémoire.
 * Aucun accès au stockage. Même client Web et même projet pour les deux origines.
 * Les bibliothèques Google ne sont chargées qu'après un geste explicite.
 * Reconnexion (18/11/2026) : l'adresse du compte déjà vérifié reste en mémoire comme simple indice (login_hint), jamais
 * stockée ; renew() prolonge l'autorisation avant expiration, sans choix de compte, et n'adopte le nouveau jeton que si
 * Drive confirme le MÊME compte. Échec : l'autorisation en cours est conservée jusqu'à son expiration normale.
 */
const GoogleDriveSession = (() => {
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  function config(value, origin = globalThis.location && location.origin) {
    const fields = ['approved', 'clientId', 'apiKey', 'appId', 'raceOrigin', 'vaultOrigin'];
    if (!value || typeof value !== 'object' || Object.keys(value).length !== fields.length || fields.some(k => !Object.hasOwn(value, k)) ||
      value.approved !== true || typeof value.clientId !== 'string' || !/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value.clientId) ||
      typeof value.apiKey !== 'string' || !/^AIza[A-Za-z0-9_-]{35}$/.test(value.apiKey) || typeof value.appId !== 'string' || !/^[0-9]{6,30}$/.test(value.appId) || !value.clientId.startsWith(value.appId + '-')) return fail('configuration');
    for (const field of ['raceOrigin', 'vaultOrigin']) {
      let u; try { u = new URL(value[field]); } catch { return fail('origin'); }
      if (u.origin !== value[field] || u.protocol !== 'https:' || u.username || u.password || u.port ||
        !u.hostname.includes('.') || /(^|\.)(github\.io|localhost|local|test|invalid)$/.test(u.hostname) ||
        /^[\d.]+$/.test(u.hostname) || u.hostname.includes(':')) return fail('origin');
    }
    if (value.raceOrigin === value.vaultOrigin || ![value.raceOrigin, value.vaultOrigin].includes(origin)) return fail('origin');
    return Object.freeze({ ...value });
  }
  async function load(fetcher = fetch) {
    const r = await fetcher('./drive-config.json', { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
    if (!r.ok || Number(r.headers.get('Content-Length') || 0) > 2048) return fail('configuration');
    const reader = r.body && r.body.getReader(); if (!reader) return fail('configuration');
    let size = 0, text = ''; const decoder = new TextDecoder('utf-8', { fatal: true });
    try { for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 2048) return fail('configuration'); text += decoder.decode(value, { stream: true }); } text += decoder.decode(); }
    finally { await reader.cancel().catch(() => {}); }
    return config(JSON.parse(text));
  }
  function create(input, provider, host = globalThis) {
    const cfg = config(input, host.location.origin);
    let token = null, until = 0, epoch = 0, prepared = false, pending = null, picker = null, pickReject = null, pickerBusy = false, identity = null, approvedAccount = null, pendingFolder = null;
    let dedicated = new Set();
    // Indice de reconnexion : adresse du dernier compte vérifié par Drive, en mémoire seulement (perdue au rechargement).
    // Elle ne vaut jamais approbation : la liaison compte + dossier reste revérifiée par resume().
    let lastLabel = null, reuseFailed = false, renewing = null;
    const err = code => Object.assign(new Error(code), { code });
    const script = src => new Promise((resolve, reject) => {
      const el = host.document.createElement('script'); el.src = src; el.async = true; el.referrerPolicy = 'strict-origin-when-cross-origin';
      const timer = setTimeout(() => { el.remove(); reject(Object.assign(new Error('network'), { code: 'network' })); }, 20000);
      el.onload = () => { clearTimeout(timer); resolve(); }; el.onerror = () => { clearTimeout(timer); el.remove(); reject(Object.assign(new Error('network'), { code: 'network' })); };
      host.document.head.appendChild(el);
    });
    function disconnect() {
      token = null; until = 0; identity = approvedAccount = pendingFolder = null; dedicated = new Set(); pickerBusy = false; epoch++; provider.disconnect(); picker?.setVisible(false); picker = null;
      if (pickReject) { pickReject(Object.assign(new Error('cancelled'), { code: 'cancelled' })); pickReject = null; }
      if (pending) { pending.reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })); pending = null; }
    }
    // Picker is an optional UI, not a dependency of the drive.file API path.
    // Preserve the synchronous user gesture when opening an already loaded Picker.
    let pickerReady = false, pickerLoading = null;
    function preparePicker() {
      if (pickerReady) return Promise.resolve();
      if (!pickerLoading) {
        pickerLoading = (async () => {
          if (!host.gapi?.load) await script('https://apis.google.com/js/api.js');
          await new Promise((resolve, reject) => host.gapi.load('picker', { callback: resolve, onerror: () => reject(Object.assign(new Error('network'), { code: 'network' })), timeout: 20000, ontimeout: () => reject(Object.assign(new Error('network'), { code: 'network' })) }));
          if (!host.google?.picker?.PickerBuilder) return fail('network');
          pickerReady = true;
        })().finally(() => { pickerLoading = null; });
      }
      return pickerLoading;
    }
    async function prepare() {
      config(cfg, host.location.origin);
      if (!host.google?.accounts?.oauth2) await script('https://accounts.google.com/gsi/client');
      prepared = true;
      // Never make an optional Picker outage block OAuth or dedicated-folder API.
      void preparePicker().catch(() => {});
    }
    // Chaque demande a son propre callback/epoch : une réponse tardive de la
    // fenêtre de l'ancien compte ne peut pas authentifier la nouvelle demande.
    // options.reuse : reconnexion au compte déjà vérifié (pas d'écran de choix). Première connexion, changement de compte
    // ou échec de la reconnexion silencieuse précédente : choix du compte, comme avant.
    function connect(options) {
      if (!prepared || pending) return Promise.reject(Object.assign(new Error('configuration'), { code: 'configuration' }));
      const reuse = !!(options && options.reuse) && !!lastLabel && !reuseFailed;
      disconnect();
      return new Promise((resolve, reject) => {
        const request = { resolve, reject, epoch }; pending = request;
        const client = host.google.accounts.oauth2.initTokenClient({ client_id: cfg.clientId, scope: SCOPE, include_granted_scopes: false,
          callback: async response => {
            if (request !== pending || request.epoch !== epoch) return;
            try {
              if (response.error || typeof response.access_token !== 'string' ||
                !host.google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE) || response.scope?.split(/\s+/).filter(Boolean).join(' ') !== SCOPE) return fail('auth');
              const seconds = Number(response.expires_in);
              provider.connect(response.access_token, seconds, [SCOPE]);
              token = response.access_token; until = Date.now() + (seconds - 30) * 1000;
              const selected = await provider.identity();
              if (request !== pending || request.epoch !== epoch) return;
              identity = Object.freeze({ ...selected }); lastLabel = identity.label; reuseFailed = false; pending = null; request.resolve();
            } catch { if (request !== pending || request.epoch !== epoch) return; if (reuse) reuseFailed = true; pending = null; disconnect(); request.reject(Object.assign(new Error('auth'), { code: 'auth' })); }
          }, error_callback: () => { if (request !== pending || request.epoch !== epoch) return; if (reuse) reuseFailed = true; pending = null; disconnect(); request.reject(Object.assign(new Error('auth'), { code: 'auth' })); } });
        try { client.requestAccessToken(reuse ? { prompt: '', login_hint: lastLabel } : { prompt: 'select_account' }); }
        catch { if (reuse) reuseFailed = true; pending = null; disconnect(); reject(Object.assign(new Error('auth'), { code: 'auth' })); }
      });
    }
    // Prolongation avant expiration, appelée dans un geste de l'utilisateur. Rien n'est réinitialisé tant que le nouveau jeton
    // n'est pas validé : même portée, puis même compte relu par Drive. Autre compte : session coupée (jamais adoptée).
    // Refus, fenêtre fermée, réseau : l'autorisation en cours reste valable jusqu'à son expiration.
    function renew() {
      if (!prepared || pending || renewing) return Promise.reject(err('busy'));
      if (!token || Date.now() >= until || !identity || !approvedAccount || approvedAccount !== identity.id) return Promise.reject(err('auth'));
      const lease = epoch, account = identity.id, label = identity.label;
      let settled = false, current = null;
      current = new Promise((resolve, reject) => {
        let timer = null;
        // Une seule issue par demande ; l'état « en cours » est libéré même si Google répond de façon synchrone.
        const done = e => { if (settled) return; settled = true; clearTimeout(timer); if (renewing === current) renewing = null; e ? reject(e) : resolve(); };
        const restore = previous => { if (lease === epoch && Date.now() < previous.until) provider.connect(previous.token, Math.floor((previous.until - Date.now()) / 1000) + 30, [SCOPE]); };
        timer = setTimeout(() => done(err('auth')), 120000);
        const client = host.google.accounts.oauth2.initTokenClient({ client_id: cfg.clientId, scope: SCOPE, include_granted_scopes: false,
          callback: async response => {
            if (lease !== epoch) return done(err('auth'));
            if (response.error || typeof response.access_token !== 'string' ||
              !host.google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE) || response.scope?.split(/\s+/).filter(Boolean).join(' ') !== SCOPE) return done(err('auth'));
            const seconds = Number(response.expires_in), previous = { token, until };
            if (!Number.isFinite(seconds) || seconds <= 60) return done(err('auth'));
            try {
              provider.connect(response.access_token, seconds, [SCOPE]);
              const selected = await provider.identity();
              if (lease !== epoch) return done(err('auth'));
              if (!selected || selected.id !== account) { disconnect(); return done(err('confirmation')); }
              token = response.access_token; until = Date.now() + (seconds - 30) * 1000; lastLabel = label;
              done();
            } catch { restore(previous); done(err('auth')); }
          }, error_callback: () => done(err('auth')) });
        try { client.requestAccessToken({ prompt: '', login_hint: label }); } catch { done(err('auth')); }
      });
      if (!settled) renewing = current;
      return current;
    }
    function confirmAccount(accountId) {
      if (!token || Date.now() >= until || !identity || identity.id !== accountId) return fail('confirmation');
      approvedAccount = accountId;
    }
    function fileAccess() {
      if (!token || Date.now() >= until || provider.connected === false) { disconnect(); return fail('auth'); }
      if (!identity || approvedAccount !== identity.id) return fail('confirmation');
      // Invalider toutes les réponses de l'ancienne destination, sans partager le jeton.
      provider.connect(token, Math.floor((until - Date.now()) / 1000) + 30, [SCOPE]);
    }
    async function newFolder() {
      fileAccess(); const lease = epoch, account = await provider.account();
      if (lease !== epoch || account !== approvedAccount) return fail('auth');
      if (!pendingFolder) { const reserved = await provider.reserveId(); if (lease !== epoch) return fail('auth'); pendingFolder = reserved; }
      const folder = await provider.createFolder(pendingFolder);
      if (lease !== epoch || Date.now() >= until) return fail('auth');
      return folder;
    }
    async function listDedicatedFolders() {
      fileAccess(); dedicated = new Set(); const lease = epoch, account = await provider.account();
      if (lease !== epoch || account !== approvedAccount) return fail('auth');
      const folders = await provider.folders();
      if (lease !== epoch || Date.now() >= until) return fail('auth');
      dedicated = new Set(folders.map(f => f.id));
      return folders.map(f => Object.freeze({ ...f }));
    }
    async function chooseDedicatedFolder(folder) {
      fileAccess();
      if (!dedicated.has(folder)) return fail('confirmation');
      const lease = epoch, account = await provider.account();
      if (lease !== epoch || account !== approvedAccount) return fail('auth');
      await provider.folder(folder);
      if (lease !== epoch || Date.now() >= until) return fail('auth');
      const binding = [...new Uint8Array(await host.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([cfg.clientId, account, folder]))))].map(x => x.toString(16).padStart(2, '0')).join('');
      if (lease !== epoch || Date.now() >= until) return fail('auth');
      return { folder, binding, account: identity.label };
    }
    // Reprise après réouverture ou expiration du jeton : un seul geste (connect) suffit si, et seulement
    // si, le compte et le dossier reproduisent la liaison déjà confirmée explicitement auparavant.
    // `hint` vient de l'état local de synchronisation (identifiant de dossier + empreinte, aucun jeton).
    async function resume(hint) {
      if (!token || Date.now() >= until || !identity) { return fail('auth'); }
      if (!hint || typeof hint.folder !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(hint.folder) || typeof hint.binding !== 'string' || !/^[0-9a-f]{64}$/.test(hint.binding)) return fail('confirmation');
      const lease = epoch, account = await provider.account();
      if (lease !== epoch || account !== identity.id) return fail('auth');
      const binding = [...new Uint8Array(await host.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([cfg.clientId, account, hint.folder]))))].map(x => x.toString(16).padStart(2, '0')).join('');
      if (lease !== epoch) return fail('auth');
      if (binding !== hint.binding) return fail('confirmation');
      approvedAccount = account;
      try { fileAccess(); await provider.folder(hint.folder); }   // contrat du dossier dédié relu (propriétaire, étiquette)
      catch (e) { approvedAccount = null; throw e; }   // jamais d'approbation implicite après un échec (A8)
      if (lease !== epoch || Date.now() >= until) { approvedAccount = null; return fail('auth'); }
      dedicated.add(hint.folder);
      return { folder: hint.folder, binding, account: identity.label };
    }
    function chooseFolder() {
      if (pickReject) return Promise.reject(Object.assign(new Error('busy'), { code: 'busy' }));
      if (!token || Date.now() >= until) { disconnect(); return Promise.reject(Object.assign(new Error('auth'), { code: 'auth' })); }
      try { fileAccess(); } catch (e) { return Promise.reject(e); }
      if (!pickerReady) {
        // This button may be pressed before Picker is ready or after its load failed.
        // No popup is attempted outside the next explicit user gesture.
        void preparePicker().catch(() => {});
        return Promise.reject(Object.assign(new Error('network'), { code: 'network' }));
      }
      const lease = epoch;
      return new Promise((resolve, reject) => {
        pickReject = reject;
        const gp = host.google.picker;
        const view = new gp.DocsView(gp.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true);
        picker = new gp.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(cfg.apiKey).setAppId(cfg.appId)
          .setOrigin(host.location.origin).setCallback(async data => {
            if (lease !== epoch || pickReject !== reject || pickerBusy) return;
            if (data.action === gp.Action.CANCEL) { picker = null; pickReject = null; reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })); }
            if (data.action !== gp.Action.PICKED) return;
            picker = null; pickerBusy = true;
            try {
              if (lease !== epoch || Date.now() >= until || data.docs?.length !== 1) return fail('auth');
              const account = await provider.account();
              if (lease !== epoch || account !== approvedAccount) return fail('auth');
              const folder = data.docs[0].id; await provider.folder(folder);
              if (lease !== epoch || Date.now() >= until) return fail('auth');
              const binding = [...new Uint8Array(await host.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([cfg.clientId, account, folder]))))].map(x => x.toString(16).padStart(2, '0')).join('');
              if (lease !== epoch) return fail('auth');
              pickReject = null; pickerBusy = false; resolve({ folder, binding, account: identity.label }); // identifiants jamais consignés ni placés dans une URL de l'application
            } catch (e) { if (pickReject === reject) { pickReject = null; pickerBusy = false; } reject(e); }
          }).build();
        picker.setVisible(true);
      });
    }
    // Bulletin pour l'assistant (05/12/2026) : SEULE écriture hors du transport chiffré, et seulement ce texte court, converti en
    // UN Google Doc (étiquette rc_bulletin=doc-v1), dans le SEUL dossier étiqueté rc_bulletin=folder-v1 appartenant au compte
    // approuvé. Jamais le dossier de synchronisation (étiquette cv_contract, ni un dossier dédié connu), jamais un fichier ou un
    // dossier choisi par l'appelant. Jeton utilisé ici seulement, jamais renvoyé. Pas de fileAccess() : la synchronisation en
    // cours n'est pas interrompue. Une écriture à la fois, 15 s au plus ; toute déconnexion pendant l'écriture l'annule.
    let bulletinBusy = false;
    async function writeBulletin(text) {
      if (typeof text !== 'string' || !text || text.length > 4000) return fail('bulletin');
      if (bulletinBusy) return fail('busy');
      if (!token || Date.now() >= until) return fail('auth');
      if (!identity || approvedAccount !== identity.id) return fail('confirmation');
      if (typeof host.fetch !== 'function') return fail('network');
      bulletinBusy = true;
      const lease = epoch, bearer = token, ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
      const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
      const KEY = 'rc_bulletin', FOLDER = 'folder-v1', DOC = 'doc-v1', FIELDS = 'id,mimeType,trashed,ownedByMe,parents,appProperties';
      const call = async (url, init = {}) => {
        const r = await host.fetch(url, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + bearer }, signal: ctl.signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' });
        if (lease !== epoch || Date.now() >= until) return fail('auth');
        if (!r.ok) return fail(r.status === 401 || r.status === 403 ? 'auth' : 'network');
        return r.json();
      };
      const ours = (f, kind, mime) => !!f && typeof f.id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(f.id) && f.ownedByMe === true && f.trashed !== true &&
        f.mimeType === mime && !!f.appProperties && f.appProperties[KEY] === kind && !Object.hasOwn(f.appProperties, 'cv_contract') && !dedicated.has(f.id);
      const list = async q => { const v = await call(API + '?' + new URLSearchParams({ q, spaces: 'drive', orderBy: 'createdTime', pageSize: '10', fields: 'files(' + FIELDS + ')' })); return Array.isArray(v && v.files) ? v.files : []; };
      const FMIME = 'application/vnd.google-apps.folder', DMIME = 'application/vnd.google-apps.document';
      try {
        const folders = (await list(`mimeType = '${FMIME}' and trashed = false and 'me' in owners and appProperties has { key='${KEY}' and value='${FOLDER}' }`)).filter(f => ours(f, FOLDER, FMIME));
        let folder = folders.length ? folders[0].id : null;
        if (!folder) {
          const f = await call(API + '?fields=' + FIELDS, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ name: 'Race Control - Bulletin', mimeType: FMIME, appProperties: { [KEY]: FOLDER } }) });
          if (!ours(f, FOLDER, FMIME)) return fail('bulletin');
          folder = f.id;
        }
        const docs = (await list(`'${folder}' in parents and trashed = false and 'me' in owners and appProperties has { key='${KEY}' and value='${DOC}' }`)).filter(f => ours(f, DOC, DMIME) && Array.isArray(f.parents) && f.parents.includes(folder));
        let doc;
        if (docs.length) doc = await call(UP + '/' + docs[0].id + '?uploadType=media&fields=' + FIELDS, { method: 'PATCH', headers: { 'Content-Type': 'text/plain; charset=UTF-8' }, body: text });
        else {
          const b = 'rc-bulletin-' + [...host.crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
          const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: 'Bulletin Race Control', mimeType: DMIME, parents: [folder], appProperties: { [KEY]: DOC } })}\r\n--${b}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}\r\n--${b}--`;
          doc = await call(UP + '?uploadType=multipart&fields=' + FIELDS, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
        }
        if (!ours(doc, DOC, DMIME) || !Array.isArray(doc.parents) || !doc.parents.includes(folder)) return fail('bulletin');
        return Object.freeze({ written: true, duplicates: Math.max(0, folders.length - 1) + Math.max(0, docs.length - 1) });
      } catch (e) { throw err(e && ['auth', 'confirmation', 'bulletin', 'network'].includes(e.code) ? e.code : 'network'); }
      finally { clearTimeout(timer); bulletinBusy = false; }
    }
    return Object.freeze({ prepare, connect, renew, confirmAccount, newFolder, listDedicatedFolders, chooseDedicatedFolder, chooseFolder, resume, disconnect, writeBulletin,
      get remainingMs() { return token && Date.now() < until ? until - Date.now() : 0; }, get renewing() { return !!renewing; },
      get identity() { return identity && { ...identity }; }, get confirmed() { return !!approvedAccount; },
      get connected() { if (token && (Date.now() >= until || provider.connected === false)) disconnect(); return !!token; } });
  }
  return Object.freeze({ SCOPE, config, load, create });
})();
