'use strict';
/*
 * Test de bout en bout du menu « Rechercher les mises à jour… » contre un faux GitHub (format de l'API GitHub).
 * Les boîtes de dialogue sont simulées (impossible de cliquer sur une boîte native).
 *   xvfb-run node test/e2e-updates.js
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert');
const { _electron: electron } = require('playwright');

(async () => {
  let latest = 'v0.0.1';
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([{ tag_name: latest, body: '**Nouveau** : des choses', draft: false, prerelease: false, assets: [], html_url: 'https://example.invalid/releases/' + latest }]));
  });
  await new Promise((r) => server.listen(0, r));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pikou-upd-e2e-'));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [path.join(__dirname, '..'), '--user-data-dir=' + userData, '--no-sandbox'],
    env: { ...process.env, PIKOU_UPDATE_GITHUB_API: 'http://localhost:' + server.address().port }
  });
  await app.firstWindow();

  // Boîtes de dialogue et ouverture de liens simulées ; on note ce qui est affiché.
  await app.evaluate(({ dialog, shell }) => {
    global.__shown = [];
    global.__opened = [];
    dialog.showMessageBox = async (...args) => {
      const o = args.length > 1 ? args[1] : args[0];
      global.__shown.push({ message: o.message, buttons: o.buttons || [] });
      return { response: 0 };
    };
    shell.openExternal = async (u) => { global.__opened.push(u); };
  });
  const click = () => app.evaluate(({ Menu }) => {
    const aide = Menu.getApplicationMenu().items.find((i) => i.label === 'Aide');
    aide.submenu.items.find((i) => i.label.startsWith('Rechercher les mises à jour')).click();
  });
  const shown = async (n) => {
    for (let i = 0; i < 50; i++) {
      const s = await app.evaluate(() => global.__shown);
      if (s.length >= n) return s;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('Aucune boîte de dialogue');
  };

  await click();
  let s = await shown(1);
  assert.match(s[0].message, /est à jour/);
  console.log('À jour :', s[0].message);

  latest = 'v99.0.0';
  await click();
  s = await shown(2);
  assert.match(s[1].message, /La version 99\.0\.0/);
  console.log('Disponible :', s[1].message, s[1].buttons);
  // Sous Linux (ou sans empreintes), l'app propose d'ouvrir la page de téléchargement
  for (let i = 0; i < 20 && !(await app.evaluate(() => global.__opened.length)); i++) await new Promise((r) => setTimeout(r, 100));
  const opened = await app.evaluate(() => global.__opened);
  assert.deepStrictEqual(opened, ['https://example.invalid/releases/v99.0.0']);
  console.log('Page ouverte :', opened[0]);

  await app.close();
  server.close();
  console.log('E2E MISES À JOUR OK');
})().catch((e) => { console.error(e); process.exit(1); });
