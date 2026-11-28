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

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [path.join(__dirname, '..'), '--user-data-dir=' + userData, '--no-sandbox'],
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }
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

  // Le texte est retrouvé après redémarrage
  await app.close();
  const app2 = await electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--user-data-dir=' + userData, '--no-sandbox'] });
  const p2 = await app2.firstWindow();
  await p2.click('details.advanced summary');
  await p2.fill('#f-site', site);
  assert.strictEqual(await p2.inputValue('#f-user'), 'autrice');
  await p2.click('#login-btn'); // mot de passe enregistré (si le trousseau est disponible)
  try {
    await p2.waitForSelector('#editor-screen:not([hidden])', { timeout: 4000 });
  } catch {
    await p2.fill('#f-pass', 'abcd efgh ijkl mnop qrst uvwx');
    await p2.click('#login-btn');
    await p2.waitForSelector('#editor-screen:not([hidden])');
    console.log('(trousseau indisponible ici : mot de passe ressaisi)');
  }
  assert.strictEqual(await p2.inputValue('#title'), 'Le marché de Noël revient !');
  assert.match(await p2.textContent('#save-btn'), /Mettre à jour/);
  await app2.close();
  server.close();
  console.log('E2E OK');
})().catch((e) => { console.error(e); process.exit(1); });
