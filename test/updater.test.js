'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

let server, base, files, sums;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pikou-upd-'));

/* Faux GitLab : liste de releases + fichiers téléchargeables */
function release(tag, withSums = true) {
  const v = tag.slice(1);
  const pkg = (f) => ({ name: f, url: base + '/packages/generic/pikou-redaction/' + v + '/' + f, link_type: 'package' });
  const links = [pkg('Pikou-Redaction-' + v + '-mac-universel.zip'), pkg('Pikou-Redaction-' + v + '-Windows-x64-installation.exe'), pkg('Pikou-Redaction-notice.pdf')];
  if (withSums) links.push(pkg('SHA256SUMS.txt'));
  return { tag_name: tag, description: '**Nouveau** : [lien](https://x) et `code`\n- point 1', assets: { links }, _links: { self: base + '/releases/' + tag } };
}

test.before(async () => {
  // Une fausse app Mac zippée (dossier .app minimal)
  const src = path.join(tmp, 'src');
  fs.mkdirSync(path.join(src, 'Pikou Rédaction.app', 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(src, 'Pikou Rédaction.app', 'Contents', 'MacOS', 'pikou-redaction'), 'NOUVELLE');
  spawnSync('zip', ['-qry', path.join(tmp, 'new.zip'), 'Pikou Rédaction.app'], { cwd: src });
  files = {
    'Pikou-Redaction-9.9.9-mac-universel.zip': fs.readFileSync(path.join(tmp, 'new.zip')),
    'Pikou-Redaction-9.9.9-Windows-x64-installation.exe': Buffer.from('MZ faux installateur')
  };
  sums = Object.entries(files).map(([n, b]) => crypto.createHash('sha256').update(b).digest('hex') + '  ' + n).join('\n') + '\n';
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/releases') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([release('v0.2.3'), release('v9.9.9'), release('v1.0.0', false), { tag_name: 'v10.0.0', upcoming_release: true, assets: { links: [] } }]));
    }
    const name = decodeURIComponent(u.pathname.split('/').pop());
    if (name === 'SHA256SUMS.txt') { res.writeHead(200); return res.end(server.badSums ? sums.replace(/[a-f0-9]{64}/g, '0'.repeat(64)) : sums); }
    if (files[name]) { res.writeHead(200, { 'Content-Length': files[name].length }); return res.end(files[name]); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, r));
  base = 'http://localhost:' + server.address().port;
  process.env.PIKOU_UPDATE_API = base;
});
test.after(() => server.close());

const U = () => require('../src/updater');

test('comparaison des versions', () => {
  const { compareVersions } = U();
  assert.ok(compareVersions('0.2.10', '0.2.9') > 0);
  assert.ok(compareVersions('v1.0.0', '0.9.9') > 0);
  assert.strictEqual(compareVersions('0.2.3', 'v0.2.3'), 0);
  assert.ok(compareVersions('0.2.3', '0.3.0') < 0);
});

test('empreintes et notes', () => {
  const { parseSums, plainNotes } = U();
  const h = 'a'.repeat(64);
  assert.deepStrictEqual(parseSums(h + '  fichier.zip\n' + h + ' *autre.exe'), { 'fichier.zip': h, 'autre.exe': h });
  assert.strictEqual(plainNotes('**Gras** [lien](https://a) `x`\n- a'), 'Gras lien x\n• a');
});

test('détecte la dernière version et le bon fichier pour Mac et Windows', async () => {
  const { checkForUpdate } = U();
  const mac = await checkForUpdate({ currentVersion: '0.2.3', platform: 'darwin' });
  assert.strictEqual(mac.available, true);
  assert.strictEqual(mac.version, '9.9.9'); // la version « à venir » 10.0.0 est ignorée
  assert.strictEqual(mac.asset.name, 'Pikou-Redaction-9.9.9-mac-universel.zip');
  assert.strictEqual(mac.canInstall, true);
  const win = await checkForUpdate({ currentVersion: '0.2.3', platform: 'win32' });
  assert.strictEqual(win.asset.name, 'Pikou-Redaction-9.9.9-Windows-x64-installation.exe');
  const linux = await checkForUpdate({ currentVersion: '0.2.3', platform: 'linux' });
  assert.strictEqual(linux.canInstall, false);
  const upToDate = await checkForUpdate({ currentVersion: '9.9.9', platform: 'darwin' });
  assert.strictEqual(upToDate.available, false);
});

test('téléchargement vérifié, fichier abîmé refusé', async () => {
  const { checkForUpdate, downloadUpdate } = U();
  const info = await checkForUpdate({ currentVersion: '0.2.3', platform: 'win32' });
  let last = 0;
  const file = await downloadUpdate(info, { onProgress: (got, total) => { last = got / total; } });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'MZ faux installateur');
  assert.strictEqual(last, 1);
  server.badSums = true;
  await assert.rejects(downloadUpdate(info), /abîmé/);
  server.badSums = false;
});

test('Mac : remplace l’application puis nettoie', async () => {
  const { checkForUpdate, downloadUpdate, prepareMacInstall } = U();
  const apps = path.join(tmp, 'Applications');
  const bundle = path.join(apps, 'Pikou Rédaction.app');
  fs.mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(bundle, 'Contents', 'MacOS', 'pikou-redaction'), 'ANCIENNE');
  const info = await checkForUpdate({ currentVersion: '0.2.3', platform: 'darwin' });
  const zip = await downloadUpdate(info);
  const plan = prepareMacInstall(zip, {
    execPath: path.join(bundle, 'Contents', 'MacOS', 'pikou-redaction'),
    pid: 999999, // processus déjà terminé
    unzip: (z, dest) => spawnSync('unzip', ['-q', z, '-d', dest])
  });
  assert.strictEqual(plan.ok, true);
  const r = spawnSync('/bin/sh', [plan.script], { env: { ...process.env, PIKOU_NO_RELAUNCH: '1' } });
  assert.strictEqual(r.status, 0, String(r.stderr));
  assert.strictEqual(fs.readFileSync(path.join(bundle, 'Contents', 'MacOS', 'pikou-redaction'), 'utf8'), 'NOUVELLE');
  assert.deepStrictEqual(fs.readdirSync(apps), ['Pikou Rédaction.app']); // ni sauvegarde ni dossier temporaire
});

test('Mac : app non déplacée dans Applications (translocation) refusée', () => {
  const { prepareMacInstall } = U();
  const plan = prepareMacInstall('/x.zip', { execPath: '/private/var/folders/x/AppTranslocation/ABC/d/Pikou Rédaction.app/Contents/MacOS/pikou-redaction' });
  assert.deepStrictEqual(plan, { ok: false, reason: 'translocated' });
});

test('Windows : installée oui, portable non', () => {
  const { prepareWindowsInstall } = U();
  const lad = path.join(tmp, 'AppData', 'Local');
  const installed = prepareWindowsInstall('/x.exe', { execPath: path.join(lad, 'Programs', 'Pikou Redaction', 'pikou-redaction.exe'), localAppData: lad });
  assert.strictEqual(installed.ok, true);
  const portable = prepareWindowsInstall('/x.exe', { execPath: path.join(tmp, 'Bureau', 'Pikou', 'pikou-redaction.exe'), localAppData: lad });
  assert.deepStrictEqual(portable, { ok: false, reason: 'portable' });
});
