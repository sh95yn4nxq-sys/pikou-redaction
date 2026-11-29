'use strict';
/*
 * Mises à jour depuis les « Releases » du dépôt GitLab public.
 *
 * 1. Lit la dernière version publiée (API GitLab, sans jeton).
 * 2. Si elle est plus récente, propose de la télécharger.
 * 3. Télécharge le fichier de la plateforme et vérifie son empreinte SHA-256
 *    (fichier SHA256SUMS.txt publié avec chaque version). Sans empreinte : pas d'installation automatique.
 * 4. Installe :
 *    - Windows : lance l'installateur en mode silencieux ; il relance l'app à la fin.
 *    - Mac : remplace l'application par la nouvelle, puis la relance.
 *    Sinon (version portable, app lancée depuis un dossier protégé…) : ouvre le dossier du fichier téléchargé.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const PROJECT_API = process.env.PIKOU_UPDATE_API || 'https://gitlab.com/api/v4/projects/89604167';
const RELEASES_PAGE = process.env.PIKOU_UPDATE_PAGE || 'https://gitlab.com/stephgauthier56390/pikou-redaction/-/releases';
const SUMS_NAME = 'SHA256SUMS.txt';

/* ---------- Outils purs (testés) ---------- */

function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? m.slice(1, 4).map(Number) : null;
}

/** > 0 si a est plus récente que b. */
function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

function assetFileName(link) {
  const url = link.direct_asset_url || link.url || '';
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop()); } catch { return ''; }
}

/** Choisit le fichier à télécharger pour la plateforme. */
function pickAsset(release, platform) {
  const links = (release.assets && release.assets.links) || [];
  const patterns = {
    darwin: /-mac-universel\.zip$/i,
    win32: /-Windows-x64-installation\.exe$/i
  };
  const re = patterns[platform];
  const find = (r) => links.find((l) => r.test(assetFileName(l)));
  const asset = re ? find(re) : null;
  const sums = links.find((l) => assetFileName(l) === SUMS_NAME);
  return {
    asset: asset ? { name: assetFileName(asset), url: asset.direct_asset_url || asset.url } : null,
    sums: sums ? { url: sums.direct_asset_url || sums.url } : null
  };
}

/** Lit un fichier « empreinte  nom » (format sha256sum). */
function parseSums(text) {
  const map = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m) map[m[2].trim()] = m[1].toLowerCase();
  }
  return map;
}

/** Texte lisible des notes de version (Markdown simplifié). */
function plainNotes(md, max = 1200) {
  let t = String(md || '')
    .replace(/\r/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/^(\s*)- /gm, '$1• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return t;
}

/* ---------- Réseau ---------- */

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, redirect: 'follow' });
  if (!res.ok) throw new Error('Le serveur de mises à jour a répondu ' + res.status + '.');
  return res.json();
}

/** Dernière version publiée (la plus haute, hors versions à venir). */
async function fetchLatestRelease(fetchImpl = globalThis.fetch) {
  const list = await getJson(PROJECT_API + '/releases?per_page=20', fetchImpl);
  const releases = (Array.isArray(list) ? list : [])
    .filter((r) => parseVersion(r.tag_name) && !r.upcoming_release);
  releases.sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  return releases[0] || null;
}

async function checkForUpdate({ currentVersion, platform = process.platform, fetchImpl = globalThis.fetch }) {
  const release = await fetchLatestRelease(fetchImpl);
  if (!release) return { available: false, currentVersion };
  const version = release.tag_name.replace(/^v/, '');
  const available = compareVersions(version, currentVersion) > 0;
  const { asset, sums } = pickAsset(release, platform);
  return {
    available,
    currentVersion,
    version,
    notes: plainNotes(release.description),
    pageUrl: (release._links && release._links.self) || RELEASES_PAGE,
    asset,
    sums,
    canInstall: !!(asset && sums && (platform === 'darwin' || platform === 'win32'))
  };
}

/** Télécharge en calculant l'empreinte ; onProgress(reçu, total). */
async function download(url, dest, { onProgress, fetchImpl = globalThis.fetch, signal } = {}) {
  const res = await fetchImpl(url, { redirect: 'follow', signal });
  if (!res.ok || !res.body) throw new Error('Téléchargement impossible (' + res.status + ').');
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha256');
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  let received = 0;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      received += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (onProgress) onProgress(received, total);
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  return { sha256: hash.digest('hex'), bytes: received };
}

/** Télécharge le fichier de mise à jour et vérifie son empreinte. */
async function downloadUpdate(info, { onProgress, fetchImpl = globalThis.fetch, dir } = {}) {
  if (!info.asset || !info.sums) throw new Error('Cette version ne peut pas être installée automatiquement.');
  const sumsRes = await fetchImpl(info.sums.url, { redirect: 'follow' });
  if (!sumsRes.ok) throw new Error("Impossible de lire les empreintes de la mise à jour.");
  const expected = parseSums(await sumsRes.text())[info.asset.name];
  if (!expected) throw new Error("L'empreinte du fichier de mise à jour est introuvable.");
  const folder = dir || await fsp.mkdtemp(path.join(os.tmpdir(), 'pikou-maj-'));
  const dest = path.join(folder, info.asset.name);
  const { sha256 } = await download(info.asset.url, dest, { onProgress, fetchImpl });
  if (sha256 !== expected) {
    await fsp.rm(dest, { force: true });
    throw new Error('Le fichier téléchargé est abîmé (empreinte différente). Réessayez plus tard.');
  }
  return dest;
}

/* ---------- Installation ---------- */

/** Dossier .app de l'application en cours (Mac). */
function currentMacBundle(execPath = process.execPath) {
  const i = execPath.indexOf('.app/Contents/MacOS/');
  return i > 0 ? execPath.slice(0, i + 4) : null;
}

/**
 * Prépare l'installation sur Mac : décompresse la nouvelle app à côté de l'ancienne
 * et écrit le script qui fera l'échange une fois l'app fermée.
 * Renvoie { ok, reason, run } ; run() lance le script (à appeler juste avant de quitter).
 */
function prepareMacInstall(zipPath, { execPath = process.execPath, pid = process.pid, unzip } = {}) {
  const bundle = currentMacBundle(execPath);
  if (!bundle) return { ok: false, reason: 'not_bundle' };
  if (bundle.includes('/AppTranslocation/')) return { ok: false, reason: 'translocated' };
  const parent = path.dirname(bundle);
  try { fs.accessSync(parent, fs.constants.W_OK); fs.accessSync(bundle, fs.constants.W_OK); } catch { return { ok: false, reason: 'read_only' }; }

  const staging = fs.mkdtempSync(path.join(parent, '.pikou-maj-'));
  const r = unzip ? unzip(zipPath, staging) : spawnSync('/usr/bin/ditto', ['-x', '-k', zipPath, staging]);
  if (r.status !== 0) { fs.rmSync(staging, { recursive: true, force: true }); return { ok: false, reason: 'unzip_failed' }; }
  const app = fs.readdirSync(staging).find((f) => f.endsWith('.app'));
  if (!app) { fs.rmSync(staging, { recursive: true, force: true }); return { ok: false, reason: 'no_app' }; }

  const newApp = path.join(staging, app);
  const script = path.join(staging, 'installer.sh');
  const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
  fs.writeFileSync(script, [
    '#!/bin/sh',
    '# Attend la fermeture de Pikou Rédaction, remplace l\'application puis la relance.',
    'i=0; while kill -0 ' + Number(pid) + ' 2>/dev/null && [ $i -lt 120 ]; do sleep 0.5; i=$((i+1)); done',
    'OLD=' + q(bundle),
    'NEW=' + q(newApp),
    'BACKUP="$OLD.ancienne"',
    'rm -rf "$BACKUP"',
    'if mv "$OLD" "$BACKUP" && mv "$NEW" "$OLD"; then',
    '  rm -rf "$BACKUP"',
    '  xattr -dr com.apple.quarantine "$OLD" 2>/dev/null',
    'else',
    '  [ -d "$BACKUP" ] && [ ! -d "$OLD" ] && mv "$BACKUP" "$OLD"',
    'fi',
    'rm -rf ' + q(staging),
    '[ -n "$PIKOU_NO_RELAUNCH" ] || open "$OLD"',
    ''
  ].join('\n'), { mode: 0o755 });

  return {
    ok: true,
    script,
    run: () => spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref()
  };
}

/** Installation Windows : seulement pour l'app installée (pas la version portable). */
function prepareWindowsInstall(installerPath, { execPath = process.execPath, localAppData = process.env.LOCALAPPDATA } = {}) {
  const installDir = localAppData ? path.join(localAppData, 'Programs', 'Pikou Redaction') : null;
  const installed = installDir && path.dirname(execPath).toLowerCase() === installDir.toLowerCase();
  if (!installed) return { ok: false, reason: 'portable' };
  return {
    ok: true,
    run: () => spawn(installerPath, ['/S'], { detached: true, stdio: 'ignore' }).unref()
  };
}

module.exports = {
  PROJECT_API, RELEASES_PAGE, SUMS_NAME,
  parseVersion, compareVersions, pickAsset, parseSums, plainNotes, assetFileName,
  fetchLatestRelease, checkForUpdate, download, downloadUpdate,
  currentMacBundle, prepareMacInstall, prepareWindowsInstall
};
