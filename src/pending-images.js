'use strict';
/*
 * Images ajoutées hors connexion : gardées dans le dossier de l'application
 * jusqu'à ce qu'elles puissent être envoyées dans la médiathèque du site.
 * Chaque image = <clé>.bin (contenu) + <clé>.json (nom et type).
 */
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const KEY_RE = /^[a-f0-9]{32}$/;

function checkKey(key) {
  if (!KEY_RE.test(String(key))) throw new Error('Clé d’image invalide.');
  return key;
}

async function save(dir, { bytes, filename, mimeType }) {
  await fsp.mkdir(dir, { recursive: true });
  const key = crypto.randomBytes(16).toString('hex');
  await fsp.writeFile(path.join(dir, key + '.bin'), Buffer.from(bytes));
  await fsp.writeFile(path.join(dir, key + '.json'), JSON.stringify({ filename: String(filename || 'image.jpg'), mimeType: String(mimeType || '') }));
  return key;
}

async function read(dir, key) {
  checkKey(key);
  let meta;
  try { meta = JSON.parse(await fsp.readFile(path.join(dir, key + '.json'), 'utf8')); } catch {
    const e = new Error("Une image en attente d'envoi est introuvable sur cet ordinateur.");
    e.code = 'pending_missing';
    throw e;
  }
  const buf = await fsp.readFile(path.join(dir, key + '.bin'));
  return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), filename: meta.filename, mimeType: meta.mimeType };
}

async function remove(dir, key) {
  checkKey(key);
  await fsp.rm(path.join(dir, key + '.bin'), { force: true });
  await fsp.rm(path.join(dir, key + '.json'), { force: true });
}

/** Supprime les images en attente qui ne sont plus utilisées. */
async function gc(dir, keep) {
  const keepSet = new Set((keep || []).filter((k) => KEY_RE.test(String(k))));
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return 0; }
  let n = 0;
  for (const name of names) {
    const key = name.replace(/\.(bin|json)$/, '');
    if (KEY_RE.test(key) && !keepSet.has(key)) { await fsp.rm(path.join(dir, name), { force: true }); n++; }
  }
  return n;
}

module.exports = { save, read, remove, gc };
