'use strict';
/*
 * Fusionne les versions Mac Intel et Apple Silicon en une app « universelle ».
 * Prérequis : avoir lancé build:mac-x64 et build:mac-arm64.
 * Sur Mac, fonctionne tel quel. Sous Linux, il faut `lipo` dans le PATH (llvm-lipo convient).
 */
const path = require('node:path');
const fs = require('node:fs');
const { makeUniversalApp } = require('@electron/universal');

const dist = path.join(__dirname, '..', 'dist');
const find = (arch) => {
  const dir = fs.readdirSync(dist).find(d => d.endsWith('-darwin-' + arch));
  if (!dir) throw new Error('Version ' + arch + ' introuvable dans dist/');
  const app = fs.readdirSync(path.join(dist, dir)).find(f => f.endsWith('.app'));
  return path.join(dist, dir, app);
};

(async () => {
  const x64 = find('x64');
  const arm64 = find('arm64');
  const outDir = path.join(dist, path.basename(path.dirname(x64)).replace(/-x64$/, '-universal'));
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, path.basename(x64));
  if (process.platform !== 'darwin') Object.defineProperty(process, 'platform', { value: 'darwin' });
  await makeUniversalApp({ x64AppPath: x64, arm64AppPath: arm64, outAppPath: out, force: true });
  console.log('Construit :', out);
})().catch((e) => { console.error(e); process.exit(1); });
