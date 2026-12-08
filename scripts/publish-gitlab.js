'use strict';
/*
 * Publie une version sur GitLab : envoie les fichiers dans le registre de paquets génériques,
 * ajoute SHA256SUMS.txt (indispensable aux mises à jour automatiques) et crée la Release
 * avec les notes tirées de CHANGELOG.md.
 *
 *   GITLAB_TOKEN=… node scripts/publish-gitlab.js 0.2.4 <dossier des fichiers>
 *
 * Le dossier doit contenir :
 *   Pikou-Redaction-<v>-mac.dmg            (facultatif : fabriqué sur un Mac avec scripts/make-dmg.sh)
 *   Pikou-Redaction-<v>-mac-universel.zip  (indispensable : utilisé par les mises à jour automatiques)
 *   Pikou-Redaction-<v>-Windows-x64-installation.exe
 *   Pikou-Redaction-<v>-Windows-x64-portable.zip
 *   Pikou-Redaction-notice.pdf
 * Le tag v<version> doit déjà être poussé.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const API = process.env.PIKOU_GITLAB_API || 'https://gitlab.com/api/v4/projects/89604167';
const [version, dir] = process.argv.slice(2);
const token = process.env.GITLAB_TOKEN;
if (!/^\d+\.\d+\.\d+$/.test(version || '') || !dir) { console.error('Usage : node scripts/publish-gitlab.js <version> <dossier>'); process.exit(1); }
if (!token) { console.error('Variable GITLAB_TOKEN absente.'); process.exit(1); }

const files = [
  ['Mac – image disque (.dmg)', `Pikou-Redaction-${version}-mac.dmg`, 'package', 'optionnel'],
  ['Mac (Apple Silicon et Intel)', `Pikou-Redaction-${version}-mac-universel.zip`, 'package'],
  ['Windows – installateur', `Pikou-Redaction-${version}-Windows-x64-installation.exe`, 'package'],
  ['Windows – version portable', `Pikou-Redaction-${version}-Windows-x64-portable.zip`, 'package'],
  ["Notice d'utilisation (PDF)", 'Pikou-Redaction-notice.pdf', 'other']
];

function notesFromChangelog() {
  const log = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const start = log.indexOf(`## [${version}]`);
  if (start < 0) throw new Error(`Section ${version} absente de CHANGELOG.md`);
  const rest = log.slice(start).split('\n').slice(1);
  const end = rest.findIndex((l) => /^## /.test(l) || /^\[[^\]]+\]: /.test(l));
  return rest.slice(0, end < 0 ? undefined : end).join('\n').trim();
}

const INSTALL = `
### Installation
- **Mac (Intel et Apple Silicon)** : ouvrir le .dmg et glisser l'app sur le raccourci Applications (ou décompresser le zip). Premier lancement : Réglages Système › Confidentialité et sécurité › Ouvrir quand même. Si le Mac demande l'accès au trousseau « Pikou Rédaction Safe Storage », taper le mot de passe du Mac puis « Toujours autoriser ».
- **Windows** : lancer l'installateur (si SmartScreen s'affiche : Informations complémentaires › Exécuter quand même), ou décompresser la version portable.
- Déjà installé en 0.2.4 ou plus récent : menu **Aide › Rechercher les mises à jour…**
- Voir la notice PDF pour la connexion avec un mot de passe d'application WordPress.`;

async function upload(name, body) {
  const url = `${API}/packages/generic/pikou-redaction/${version}/${encodeURIComponent(name)}`;
  const res = await fetch(url, { method: 'PUT', headers: { 'PRIVATE-TOKEN': token }, body, duplex: 'half' });
  if (!res.ok) throw new Error(`Envoi de ${name} : ${res.status} ${await res.text()}`);
  console.log('Envoyé :', name);
  return url;
}

(async () => {
  const sums = [];
  const links = [];
  for (const [label, name, type, optional] of files) {
    const p = path.join(dir, name);
    if (optional && !fs.existsSync(p)) { console.log('Absent (facultatif) :', name); continue; }
    const buf = fs.readFileSync(p);
    sums.push(crypto.createHash('sha256').update(buf).digest('hex') + '  ' + name);
    links.push({ name: label, url: await upload(name, buf), link_type: type });
  }
  const sumsText = sums.join('\n') + '\n';
  links.push({ name: 'Empreintes SHA-256', url: await upload('SHA256SUMS.txt', Buffer.from(sumsText)), link_type: 'other' });

  const res = await fetch(`${API}/releases`, {
    method: 'POST',
    headers: { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Pikou Rédaction ${version}`,
      tag_name: `v${version}`,
      description: notesFromChangelog() + '\n' + INSTALL,
      assets: { links }
    })
  });
  const out = await res.json();
  if (!res.ok) throw new Error('Création de la release : ' + JSON.stringify(out));
  console.log('Release publiée :', out._links && out._links.self);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
