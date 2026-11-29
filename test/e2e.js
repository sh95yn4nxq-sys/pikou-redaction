'use strict';
/*
 * Test de bout en bout : lance l'app Electron contre le faux WordPress,
 * écrit un article avec mise en forme, image et catégories, puis vérifie le brouillon reçu.
 *   node test/e2e.js chemin/vers/une-image.jpg [dossier-captures]
 * (Sous Linux sans écran : xvfb-run node test/e2e.js ...)
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert');
const { _electron: electron } = require('playwright');
const { createMockWp } = require('./mock-wp');

(async () => {
  const image = process.argv[2];
  const shots = process.argv[3];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const { server, store } = createMockWp();
  await new Promise(r => server.listen(0, r));
  const site = 'http://localhost:' + server.address().port;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pikou-e2e-'));

  // Sous Linux sans trousseau, « basic » permet quand même de tester l'enregistrement du mot de passe.
  const ARGS = [path.join(__dirname, '..'), '--user-data-dir=' + userData, '--no-sandbox', ...(process.platform === 'linux' ? ['--password-store=basic'] : [])];
  const app = await electron.launch({
    executablePath: require('electron'),
    args: ARGS,
    env: { ...process.env, PIKOU_E2E: '1', ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
  });
  const page = await app.firstWindow();
  page.on('console', m => { if (m.type() === 'error') console.log('console:', m.text()); });
  page.on('pageerror', e => console.log('pageerror:', e.message));
  await page.setViewportSize?.({ width: 1200, height: 820 });

  // Connexion
  await page.click('details.advanced summary');
  await page.fill('#f-site', site);
  await page.fill('#f-user', 'autrice');
  await page.fill('#f-pass', 'faux');
  await page.click('#login-btn');
  await page.waitForSelector('#login-error:not([hidden])');
  assert.match(await page.textContent('#login-error'), /incorrect/);
  await page.fill('#f-pass', 'abcd efgh ijkl mnop qrst uvwx');
  if (shots) await page.screenshot({ path: path.join(shots, '1-connexion.png') });
  await page.click('#login-btn');
  await page.waitForSelector('#editor-screen:not([hidden])');
  assert.strictEqual(await page.locator('#cat-list label').count(), store.categories.length);

  // Rédaction
  await page.fill('#title', 'Le marché de Noël revient place de la Mairie');
  await page.click('#content');
  await page.keyboard.type('Intertitre');
  await page.selectOption('#block-type', 'h2');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.selectOption('#block-type', 'p');
  await page.keyboard.type('Le marché aura lieu ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('samedi 13 décembre');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' avec des ');
  await page.keyboard.press('Control+i');
  await page.keyboard.type('artisans locaux');
  await page.keyboard.press('Control+i');
  await page.keyboard.type('. Programme sur le site de la mairie.');
  // Lien sur « site de la mairie »
  await page.evaluate(() => {
    const p = document.querySelector('#content p:last-of-type');
    const t = Array.from(p.childNodes).filter(n => n.nodeType === 3).pop();
    const i = t.nodeValue.indexOf('site de la mairie');
    const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 'site de la mairie'.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await page.keyboard.press('Control+k');
  await page.fill('#link-url', 'www.mairie-exemple.fr');
  await page.click('#link-ok');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.selectOption('#block-type', 'h3');
  await page.keyboard.type('Les horaires');

  // Image
  if (image) {
    await page.setInputFiles('#image-input', image);
    await page.waitForSelector('#content figure[data-wp-id]', { timeout: 8000 }).catch(async (e) => { console.log('TOAST:', await page.textContent('#toast'), await page.innerHTML('#content')); throw e; });
    await page.click('#content figcaption');
    await page.keyboard.type('Les chalets de l’an dernier');
    await page.click('#content figure .feature-img');
    await page.waitForSelector('#featured-img:not([hidden])');
  }

  // Catégories
  await page.fill('#cat-filter', 'vie');
  await page.check('#cat-list label:has-text("Vie locale") input');
  await page.fill('#cat-filter', 'assoc');
  await page.check('#cat-list label:has-text("Associations") input');
  await page.fill('#cat-filter', '');

  if (shots) await page.screenshot({ path: path.join(shots, '2-redaction.png') });

  await page.click('#save-btn');
  await page.waitForSelector('#draft-status.ok');
  if (shots) await page.screenshot({ path: path.join(shots, '3-envoye.png') });

  const posts = [...store.posts.values()];
  assert.strictEqual(posts.length, 1);
  const post = posts[0];
  console.log('--- Brouillon reçu par le faux WordPress ---');
  console.log(JSON.stringify({ title: post.title, status: post.status, categories: post.categories, featured_media: post.featured_media }, null, 2));
  console.log(post.content);
  assert.strictEqual(post.status, 'draft');
  assert.deepStrictEqual(post.categories.sort(), [2, 3]);
  assert.match(post.content, /<!-- wp:heading -->\n<h2 class="wp-block-heading">Intertitre<\/h2>/);
  assert.match(post.content, /<strong>samedi 13 décembre<\/strong>/);
  assert.match(post.content, /<em>artisans locaux<\/em>/);
  assert.match(post.content, /<a href="https:\/\/www\.mairie-exemple\.fr">site de la mairie<\/a>/);
  assert.match(post.content, /<!-- wp:heading \{"level":3\} -->/);
  if (image) {
    assert.match(post.content, /<!-- wp:image \{"id":\d+/);
    assert.match(post.content, /<figcaption class="wp-element-caption">Les chalets/);
    assert.strictEqual(store.media.length, 1);
    assert.strictEqual(post.featured_media, store.media[0].id);
    console.log('Image reçue :', store.media[0]);
  }

  // Mise à jour du même brouillon
  await page.fill('#title', 'Le marché de Noël revient !');
  await page.click('#save-btn');
  await page.waitForFunction(() => document.querySelector('#draft-status').textContent.includes('enregistré'));
  assert.strictEqual(store.posts.size, 1);
  assert.strictEqual([...store.posts.values()][0].title, 'Le marché de Noël revient !');

  // Redémarrage : reconnexion automatique (« Se souvenir de moi » coché) et texte retrouvé
  await app.close();
  const relaunch = () => electron.launch({ executablePath: require('electron'), args: [...ARGS], env: { ...process.env, PIKOU_E2E: '1' } });
  const app2 = await relaunch();
  const p2 = await app2.firstWindow();
  await p2.waitForSelector('#editor-screen:not([hidden])', { timeout: 15000 });
  assert.strictEqual(await p2.inputValue('#title'), 'Le marché de Noël revient !');
  assert.match(await p2.textContent('#save-btn'), /Mettre à jour/);
  console.log('Reconnexion automatique : OK');

  // Mac : une fenêtre fermée puis rouverte repart de zéro ; la session ouverte doit être reprise.
  // (Sous Linux/Windows, fermer la dernière fenêtre quitte l'app : on simule par un rechargement.)
  await p2.reload();
  const p2b = p2;
  await p2b.waitForSelector('#editor-screen:not([hidden])', { timeout: 15000 });
  console.log('Fenêtre rouverte : session gardée');

  // « Se déconnecter » : pas de reconnexion automatique, mais identifiant et mot de passe gardés
  await p2b.click('#logout-btn');
  await p2b.waitForSelector('#login-screen:not([hidden])');
  await app2.close();
  const app3 = await relaunch();
  const p3 = await app3.firstWindow();
  await p3.waitForSelector('#login-screen:not([hidden])');
  assert.strictEqual(await p3.inputValue('#f-user'), 'autrice');
  assert.match(await p3.getAttribute('#f-pass', 'placeholder'), /enregistré/);
  await p3.click('#login-btn');
  await p3.waitForSelector('#editor-screen:not([hidden])');
  console.log('Connexion en un clic avec le mot de passe enregistré : OK');

  // Décocher « Se souvenir de moi » efface le mot de passe
  await p3.click('#logout-btn');
  await p3.waitForSelector('#login-screen:not([hidden])');
  await p3.fill('#f-pass', 'abcd efgh ijkl mnop qrst uvwx');
  await p3.uncheck('#f-remember');
  await p3.click('#login-btn');
  await p3.waitForSelector('#editor-screen:not([hidden])');
  await app3.close();
  const saved = JSON.parse(fs.readFileSync(path.join(userData, 'reglages.json'), 'utf8'));
  assert.ok(!saved.passwordEnc && !saved.autoLogin && saved.username === 'autrice');
  const app4 = await relaunch();
  const p4 = await app4.firstWindow();
  await p4.waitForSelector('#login-screen:not([hidden])');
  assert.strictEqual(await p4.inputValue('#f-user'), 'autrice');
  await app4.close();
  console.log('Sans « Se souvenir de moi » : identifiant seul gardé : OK');
  server.close();
  console.log('E2E OK');
})().catch((e) => { console.error(e); process.exit(1); });
