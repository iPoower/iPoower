// Drive simulé partagé par deux appareils (aucun appel Google). Chaque écriture est appliquée d'un bloc côté Node, comme un
// vrai dépôt de fichier : avant, chaque page relisait puis réécrivait TOUT le contenu, et deux appareils actifs ensemble (l'app
// vérifie seule 4 s après une saisie) pouvaient effacer la révision de l'autre, d'où un blocage « conflit » dû au seul banc.
'use strict';
function sharedDrive() {
  const DRIVE = { files: {}, profiles: {}, n: 0, revisions: [] };
  const exposeDrive = async p => {
    await p.exposeFunction('fxDriveGet', () => JSON.stringify(DRIVE));
    await p.exposeFunction('fxDriveReserve', () => 'file_' + (++DRIVE.n));
    await p.exposeFunction('fxDriveProfile', t => { const x = JSON.parse(t); DRIVE.profiles[x.fileId] = x; });
    // Fichier immuable : un second envoi du même identifiant ne remplace rien et n'est pas compté.
    await p.exposeFunction('fxDriveUpload', t => { const x = JSON.parse(t), id = x.ref.fileId; if (DRIVE.files[id]) return; DRIVE.files[id] = x; DRIVE.revisions.push({ id: x.ref.revision.id, device: x.by }); });
  };
  return { DRIVE, exposeDrive };
}
// Trois passages complets. Une vérification automatique déjà en cours ferait ignorer le passage demandé : attendre sa fin.
const idle = async p => { for (let i = 0; i < 400 && await p.evaluate(() => DRIVE_UI.sync.status.running); i++) await p.waitForTimeout(25); };
const stabilize = async (p, s) => {
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < 400; k++) {
      if (await p.evaluate(async () => { await TWRC_VAULT.flush(); if (DRIVE_UI.sync.status.running) return false; await DRIVE_UI.sync.run(true); await DRIVE_UI.sync.run(false, true); return true; })) break;
      await p.waitForTimeout(25);
    }
    await s.settle(2);
  }
  await idle(p);
};
module.exports = { sharedDrive, stabilize, idle };
