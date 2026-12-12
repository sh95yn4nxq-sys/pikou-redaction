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

/* Faux GitLab et faux GitHub : listes de releases + fichiers téléchargeables */
function ghRelease(tag, extra = {}) {
  const v = tag.slice(1);
  const a = (f) => ({ name: f, browser_download_url: base + '/gh-dl/' + tag + '/' + f });
  return { tag_name: tag, body: 'Notes **GitHub**', html_url: base + '/github/releases/tag/' + tag, draft: false, prerelease: false,
    assets: [a('Pikou-Redaction-' + v + '-mac-universel.zip'), a('Pikou-Redaction-' + v + '-Windows-x64-installation.exe'), a('SHA256SUMS.txt')], ...extra };
}
let gitlabList, githubList, githubDown = false, gitlabDown = false, githubUA = null;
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
    // Comme github.com/…/releases/latest : redirige vers la page de la dernière version
    if (u.pathname === '/github/releases/latest') {
      if (server.noPage) { res.writeHead(500); return res.end(); }
      res.writeHead(302, { Location: '/github/releases/tag/v9.9.9' }); return res.end();
    }
    if (u.pathname === '/github/releases/tag/v9.9.9') { res.writeHead(200); return res.end('page'); }
    if (u.pathname.startsWith('/github/releases/download/')) { res.writeHead(302, { Location: '/cdn/' + u.pathname.split('/').pop() }); return res.end(); }
    if (u.pathname === '/gitlab/releases' || u.pathname === '/github/releases') {
      const gh = u.pathname.startsWith('/github');
      if (gh) githubUA = req.headers['user-agent'];
      if (gh ? githubDown : gitlabDown) { res.writeHead(503); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(gh ? githubList : gitlabList));
    }
    // Comme GitHub : le lien de téléchargement redirige vers un autre serveur
    if (u.pathname.startsWith('/gh-dl/')) { res.writeHead(302, { Location: '/cdn/' + u.pathname.split('/').pop() }); return res.end(); }
    const name = decodeURIComponent(u.pathname.split('/').pop());
    if (name === 'SHA256SUMS.txt') { res.writeHead(200); return res.end(server.badSums ? sums.replace(/[a-f0-9]{64}/g, '0'.repeat(64)) : sums); }
    if (files[name]) { res.writeHead(200, { 'Content-Length': files[name].length }); return res.end(files[name]); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, r));
  base = 'http://localhost:' + server.address().port;
  gitlabList = [release('v0.2.3'), release('v9.9.9'), release('v1.0.0', false), { tag_name: 'v10.0.0', upcoming_release: true, assets: { links: [] } }];
  githubList = [];
  process.env.PIKOU_UPDATE_GITHUB_API = base + '/github';
  process.env.PIKOU_UPDATE_GITLAB_API = base + '/gitlab';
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

/* ---------- Deux dépôts : GitHub (préféré) et GitLab ---------- */

test('dépôts par défaut : GitHub d’abord, puis GitLab', () => {
  const { configuredSources, DEFAULT_SOURCES, TEST_MODE } = U();
  assert.deepStrictEqual(configuredSources({}).map((s) => s.kind), ['github', 'gitlab']);
  assert.strictEqual(configuredSources({}), DEFAULT_SOURCES);
  assert.match(DEFAULT_SOURCES[0].api, /api\.github\.com\/repos\/stephgauthier56\/pikou-redaction$/);
  assert.strictEqual(TEST_MODE, true);
});

test('GitHub plus récent que GitLab : version GitHub', async () => {
  const { checkForUpdate } = U();
  githubList = [ghRelease('v10.1.0'), ghRelease('v11.0.0', { draft: true }), ghRelease('v12.0.0', { prerelease: true })];
  const info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' });
  assert.strictEqual(info.version, '10.1.0'); // brouillon et pré-version ignorés
  assert.strictEqual(info.source, 'github');
  assert.strictEqual(info.asset.name, 'Pikou-Redaction-10.1.0-mac-universel.zip');
  assert.match(info.asset.url, /\/gh-dl\/v10\.1\.0\//);
  assert.strictEqual(info.canInstall, true);
  assert.strictEqual(info.notes, 'Notes GitHub');
  assert.strictEqual(info.pageUrl, base + '/github/releases/tag/v10.1.0');
  assert.ok(githubUA, 'GitHub exige un User-Agent');
});

test('GitLab plus récent que GitHub : version GitLab', async () => {
  const { checkForUpdate } = U();
  githubList = [ghRelease('v1.0.0')];
  const info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'win32' });
  assert.strictEqual(info.version, '9.9.9');
  assert.strictEqual(info.source, 'gitlab');
});

test('même version sur les deux : GitHub préféré, sauf s’il lui manque le fichier', async () => {
  const { checkForUpdate } = U();
  githubList = [ghRelease('v9.9.9')];
  let info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' });
  assert.strictEqual(info.source, 'github');
  githubList = [ghRelease('v9.9.9', { assets: [] })];
  info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' });
  assert.strictEqual(info.source, 'gitlab');
  assert.strictEqual(info.canInstall, true);
});

test('téléchargement vérifié depuis GitHub', async () => {
  const { checkForUpdate, downloadUpdate } = U();
  githubList = [ghRelease('v9.9.9')];
  const info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'win32' });
  assert.strictEqual(info.source, 'github');
  const file = await downloadUpdate(info);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'MZ faux installateur');
});

test('un dépôt en panne : l’autre suffit ; les deux en panne : erreur', async () => {
  const { checkForUpdate } = U();
  githubList = [ghRelease('v10.1.0')];
  githubDown = true; server.noPage = true;
  let info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' });
  assert.strictEqual(info.source, 'gitlab');
  githubDown = false; gitlabDown = true;
  info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' });
  assert.strictEqual(info.source, 'github');
  githubDown = true;
  await assert.rejects(checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' }), /répondu 503/);
  githubDown = false; gitlabDown = false; githubList = []; server.noPage = false;
});

test('API GitHub saturée (limite horaire) : secours par la page « latest »', async () => {
  const { checkForUpdate, downloadUpdate } = U();
  githubDown = true; gitlabDown = true;
  const info = await checkForUpdate({ currentVersion: '0.3.0', platform: 'darwin' });
  assert.strictEqual(info.version, '9.9.9');
  assert.strictEqual(info.source, 'github');
  assert.strictEqual(info.canInstall, true);
  assert.strictEqual(info.pageUrl, base + '/github/releases/tag/v9.9.9');
  const zip = await downloadUpdate(info);
  assert.ok(fs.statSync(zip).size > 0);
  githubDown = false; gitlabDown = false;
});

test('GitHub seul (versions 0.3.2 et suivantes)', async () => {
  const { checkForUpdate } = U();
  githubList = [ghRelease('v0.3.2')];
  const sources = [{ kind: 'github', api: base + '/github', page: base + '/github/releases' }];
  const info = await checkForUpdate({ currentVersion: '0.3.1', platform: 'darwin', sources });
  assert.strictEqual(info.version, '0.3.2');
  const none = await checkForUpdate({ currentVersion: '0.3.2', platform: 'darwin', sources });
  assert.strictEqual(none.available, false);
  githubList = [];
});
