// Échéance du jeton GH_TOKEN (module pur, testé par tests/test_relay_clock.js). Appelé par worker.mjs à chaque minute.
// Un jeton GitHub « fine-grained » expire toujours. Expiré, il ne casse rien de visible tout de suite : l'horloge échoue en
// silence (dispatch refusé, journal Cloudflare) et le relais retombe sur le planificateur de GitHub, qui peut prendre des
// heures de retard aux heures chargées. Personne n'est prévenu avant le premier trou de données.
//
// Une fois par jour, à TOKEN_CHECK_AT (heure de Paris, défaut 18:00), le Worker fait UN appel GitHub léger avec GH_TOKEN et lit
// l'en-tête « GitHub-Authentication-Token-Expiration », que GitHub joint aux réponses authentifiées par un jeton personnel
// qui a une date d'expiration. Il prévient par ntfy :
//   · « bientôt » : échéance dans TOKEN_WARN_DAYS jours ou moins (défaut 7), un message par jour jusqu'au renouvellement ;
//   · « refusé »  : GitHub répond 401 (jeton expiré ou révoqué), un message par jour tant que ça dure.
// En-tête absent (jeton sans date d'expiration) ou échéance lointaine : rien. GitHub injoignable (réseau, 5xx, 403) : journal
// seulement ; le chien de garde (clock.mjs) rend déjà une panne de l'API GitHub visible.
//
// Sans stockage, comme le reste de l'horloge : l'unicité quotidienne vient de l'heure planifiée du tick (event.scheduledTime,
// alignée sur la minute) et du cron chaque minute. Aucun appel GitHub les 1 439 autres minutes.
//
// Confidentialité : ntfy.sh est un serveur public. Le message ne contient ni lieu, ni trajet, ni jeton : seulement la date
// d'échéance et la marche à suivre. Le sujet ntfy (NTFY_TOPIC) n'est jamais journalisé. Sans NTFY_TOPIC, rien n'est fait.
//
// Réglages facultatifs du Worker (variables, pas des secrets) :
//   TOKEN_CHECK_AT    « HH:MM », heure de Paris du contrôle quotidien (défaut 18:00)
//   TOKEN_WARN_DAYS   nombre de jours d'avance, de 1 à 30 (défaut 7)
import { REPO, WORKFLOW } from './clock.mjs';
import { NTFY_URL, parisClock } from './outage-alert.mjs';
export const CHECK_URL = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}`;   // lecture seule, permission Actions : Read
export const EXPIRY_HEADER = 'github-authentication-token-expiration';
export const DEFAULT_CHECK_AT = '18:00';
export const DEFAULT_WARN_DAYS = 7;
const DAY = 86400e3;
const PARIS_DATE = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

// Réglages lus dans env ; une valeur invalide retombe sur le défaut (jamais de contrôle désactivé par une faute de frappe). Pur.
export function tokenConfig(env = {}) {
  const hm = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(env.TOKEN_CHECK_AT || ''));
  const at = hm && +hm[1] < 24 && +hm[2] < 60 ? +hm[1] * 60 + +hm[2] : 18 * 60;
  const n = Number(String(env.TOKEN_WARN_DAYS ?? '').trim());
  return { checkAt: at, warnDays: Number.isInteger(n) && n >= 1 && n <= 30 ? n : DEFAULT_WARN_DAYS };
}

// Minute du contrôle quotidien ? now = heure planifiée du tick (début de minute). Pur.
export function isCheckMinute(now, cfg) {
  return parisClock(now).min === cfg.checkAt;
}

// Valeur de l'en-tête → millisecondes, ou null si absente ou illisible. Formats acceptés : « 2027-01-15 12:00:00 UTC »,
// « 2027-01-15 12:00:00 +0100 » (décalage sans deux-points) et ISO 8601 (fractions de seconde comprises). Pur.
export function parseExpiry(value) {
  const s = String(value ?? '').trim();
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)\s*(UTC|Z|[+-]\d{2}:?\d{2})$/i.exec(s);
  if (!m) return null;
  const zone = /^(UTC|Z)$/i.test(m[3]) ? 'Z' : m[3].replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2');
  const t = Date.parse(`${m[1]}T${m[2].length === 5 ? m[2] + ':00' : m[2]}${zone}`);
  return Number.isFinite(t) ? t : null;
}

// Décision pure. r = { status, expiresAt } (expiresAt en ms ou null). Retourne null (rien à envoyer) ou
// { kind: 'refusé' | 'expiré' | 'bientôt', daysLeft, priority }.
export function tokenDecision(r, now, cfg) {
  if (r.status === 401) return { kind: 'refusé', daysLeft: null, priority: 4 };
  if (r.status < 200 || r.status >= 300 || r.expiresAt == null) return null;
  const left = r.expiresAt - now;
  if (left <= 0) return { kind: 'expiré', daysLeft: 0, priority: 4 };
  if (left > cfg.warnDays * DAY) return null;
  const daysLeft = Math.ceil(left / DAY);
  return { kind: 'bientôt', daysLeft, priority: daysLeft <= 1 ? 4 : 3 };
}

// Message ntfy, sans aucune donnée personnelle ni jeton. Pur.
export function tokenMessage(a, expiresAt) {
  const when = expiresAt == null ? null : PARIS_DATE.format(new Date(expiresAt)).replace(' ', ' à ').replace(':', 'h');
  const title = a.kind === 'bientôt'
    ? `🔑 Race Control : jeton du relais à renouveler (${a.daysLeft === 1 ? 'demain' : 'dans ' + a.daysLeft + ' j'})`
    : '🔑 Race Control : jeton du relais refusé par GitHub';
  const lines = a.kind === 'bientôt'
    ? [`Le jeton GitHub de l'horloge du relais expire le ${when}.`]
    : ['GitHub refuse le jeton de l\'horloge du relais (expiré ou révoqué) : le relais ne tient plus que sur les crons GitHub, parfois en retard de plusieurs heures.'];
  lines.push('GitHub → Settings → Developer settings → Fine-grained tokens : régénère-le avec les mêmes droits (dépôt iPoower seul, Actions : Read and write).');
  lines.push('Puis Cloudflare → Worker race-control-relay-clock → Settings → Variables and Secrets → GH_TOKEN (type Secret).');
  return { topic: null, title, message: lines.join('\n'), priority: a.priority, tags: ['key'] };
}

// Une exécution. now = heure planifiée du tick. Journalise une ligne JSON (clés fixes), sans jeton ni sujet ntfy.
// Lève seulement si ntfy refuse l'alerte (invocation en échec, visible dans Cloudflare).
export async function tokenExpiryCheck(env, { now, fetchImpl = fetch, log = console.log } = {}) {
  const out = { t: new Date(now).toISOString(), check: 'token', status: null, days_left: null, alert: null, reason: null };
  const emit = () => log(JSON.stringify(out));
  const cfg = tokenConfig(env);
  if (!isCheckMinute(now, cfg)) return null;   // 1 439 minutes sur 1 440 : aucun appel, aucun journal
  try {
    if (!env || !env.NTFY_TOPIC) { out.reason = 'contrôle désactivé (NTFY_TOPIC absent)'; return out; }
    if (!env.GH_TOKEN) { out.reason = 'GH_TOKEN absent (secret du Worker)'; return out; }
    let r;
    try {
      r = await fetchImpl(CHECK_URL, { headers: { authorization: 'Bearer ' + env.GH_TOKEN, accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28', 'user-agent': 'race-control-relay-clock' }, signal: AbortSignal.timeout(10000) });
    } catch (e) { out.reason = 'GitHub injoignable'; return out; }
    out.status = r.status;
    const raw = r.headers && typeof r.headers.get === 'function' ? r.headers.get(EXPIRY_HEADER) : null;
    const expiresAt = parseExpiry(raw);
    if (expiresAt != null) out.days_left = Math.round((expiresAt - now) / DAY * 10) / 10;
    const a = tokenDecision({ status: r.status, expiresAt }, now, cfg);
    if (!a) {
      out.reason = r.status === 401 ? 'jeton refusé' : r.status < 200 || r.status >= 300 ? 'réponse GitHub inattendue'
        : raw == null ? 'jeton sans date d\'expiration' : expiresAt == null ? 'date d\'expiration illisible' : 'échéance lointaine';
      return out;
    }
    out.alert = a.kind;
    const body = { ...tokenMessage(a, expiresAt), topic: String(env.NTFY_TOPIC).trim() };
    const n = await fetchImpl(NTFY_URL, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (n.status < 200 || n.status >= 300) { out.reason = 'envoi ntfy refusé'; throw new Error(`Alerte jeton refusée par ntfy : HTTP ${n.status}`); }
    out.reason = 'alerte envoyée';
    return out;
  } catch (e) {
    if (out.reason !== 'envoi ntfy refusé') {   // sujet masqué avant la coupe (jamais un sujet partiel)
      let msg = String(e.message || e);
      if (env && env.NTFY_TOPIC) msg = msg.split(String(env.NTFY_TOPIC).trim()).join('***');
      if (env && env.GH_TOKEN) msg = msg.split(String(env.GH_TOKEN)).join('***');
      out.reason = msg.replace(/https?:\S+/g, 'url').slice(0, 80);
    }
    throw e;
  } finally { if (out.reason) emit(); }
}
