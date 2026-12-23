// Solidité du code de déverrouillage (23/12/2026). Les réglages et l'agenda sont publiés CHIFFRÉS avec ce code : n'importe qui peut
// les télécharger et essayer des codes sans limite. PBKDF2 ralentit chaque essai, seul un code long rend la recherche irréaliste.
// Calcul local, à l'affichage de Réglages : le code, sa longueur et le résultat ne sont ni enregistrés, ni envoyés, ni copiés dans
// le diagnostic. Estimation prudente du nombre d'essais (en bits), jamais une preuve : une phrase connue reste devinable.
const CodeStrength = (() => {
  const WORD = 12.9, LETTER = 4.7, DIGIT = 3.3, SIGN = 4, WEAK = 50, STRONG = 60;   // WORD : un mot tiré au hasard dans une liste de 7 776
  // Suite de lettres prononçable (assez de voyelles, pas de longue suite de consonnes) : comptée en mots de 6 lettres, pas en lettres.
  const wordy = t => t.length > 2 && (t.match(/[aeiouy]/g) || []).length >= t.length / 4 && !/[^aeiouy]{5}/.test(t);
  // Caractère répété ou voisin du précédent (aaaa, 1234, dcba) : n'ajoute rien.
  const useful = t => [...t].filter((c, i) => !i || Math.abs(c.charCodeAt(0) - t.charCodeAt(i - 1)) > 1).length;
  function bits(code) {
    const text = String(code == null ? '' : code).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    let sum = 0;
    for (const part of new Set(text.match(/[a-z]+|[0-9]+|[^a-z0-9\s_-]+/g) || [])) {   // un morceau répété ne compte qu'une fois
      if (/^[a-z]/.test(part)) sum += Math.min(useful(part) * LETTER, wordy(part) ? Math.ceil(part.length / 6) * WORD : Infinity);
      else if (/^[0-9]/.test(part)) sum += /^(19|20)\d\d$/.test(part) ? 6.6 : useful(part) * DIGIT;
      else sum += useful(part) * SIGN;
    }
    return sum;
  }
  const level = code => { const b = bits(code); return b < WEAK ? 'weak' : b < STRONG ? 'fair' : 'strong'; };
  return Object.freeze({ bits, level });
})();
const CODE_LEVEL = Object.freeze({
  weak: ['⚠️ À RENFORCER', 'Ce code pourrait être deviné par quelqu’un qui télécharge les fichiers chiffrés publiés. Ne le change pas seul : l’app, le relais du matin et la synchronisation Drive partagent ce code. Le changement se prépare avec une sauvegarde vérifiée.'],
  fair: ['CORRECT', 'Suffisant s’il a été tiré au hasard. Pour plus de marge : 16 caractères aléatoires, ou 5 à 6 mots tirés au hasard.'],
  strong: ['✅ SOLIDE', 'Assez long pour rendre une recherche automatique irréaliste, s’il a été tiré au hasard.']
});
function codeStrengthSettingsHtml(code = LOCKED() ? '' : lsGet('twrc.key')) {
  if (!window.TWRC_SEALED) return '';
  const k = code ? CodeStrength.level(code) : '', [title, text] = k ? CODE_LEVEL[k] : ['NON VÉRIFIÉ', 'Déverrouille l’app pour vérifier la solidité du code.'];
  return `<div class="set-sec" id="codeSec" data-level="${k || 'none'}"><h3>🔐 Code de déverrouillage</h3>
    <p class="sub" role="status"><b>${title}</b> · ${text}</p>
    <p class="disc">Estimation faite sur cet appareil : ni le code ni ce résultat ne sont enregistrés ou envoyés. Un nom, une date ou une phrase connue reste facile à deviner, même long.</p></div>`;
}
