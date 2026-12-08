'use strict';
/*
 * Test de bout en bout des fonctions 0.3.0 contre le faux WordPress :
 * citation, séparateur, vidéo, galerie, photo HEIC, texte alternatif, compteur, aperçu,
 * « prêt à être relu », Mes brouillons (avec un bloc ajouté dans WordPress), travail hors connexion.
 *   xvfb-run node test/e2e-redaction.js <image.jpg> <image.png> <photo.heic> [dossier-captures]
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert');
const { _electron: electron } = require('playwright');
const { createMockWp } = require('./mock-wp');

const wait = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const [jpg, png, heic, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
  const { server, store } = createMockWp();
  await new Promise(r => server.listen(0, r));
  const site = 'http://localhost:' + server.address().port;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pikou-e2e-'));
  const launch = () => electron.launch({
    executablePath: require('electron'),
    args: [path.join(__dirname, '..'), '--user-data-dir=' + userData, '--no-sandbox', '--password-store=basic'],
    env: { ...process.env, PIKOU_E2E: '1', ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }
  });
  let app = await launch();
  let page = await app.firstWindow();
  const watch = (p) => { p.on('requestfailed', r => { if (!/ytimg/.test(r.url())) console.log('requête échouée :', r.url().slice(0, 120)); }); p.on('pageerror', e => { console.log('pageerror:', e.message); process.exitCode = 1; }); p.on('console', m => { if (m.type() === 'error') console.log('console:', m.text()); }); };
  watch(page);
  await page.setViewportSize?.({ width: 1280, height: 860 });

  // Connexion avec « Se souvenir de moi »
  await page.waitForSelector('#login-screen:not([hidden])');
  await page.click('details.advanced summary');
  await page.fill('#f-site', site);
  await page.fill('#f-user', 'autrice');
  await page.fill('#f-pass', 'abcd efgh ijkl mnop qrst uvwx');
  await page.click('#login-btn');
  await page.waitForSelector('#editor-screen:not([hidden])');

  // Texte, citation, séparateur
  await page.fill('#title', 'Fête de la musique : le programme');
  await page.click('#content');
  await page.keyboard.type('Une belle soirée en perspective dans le bourg.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('La musique adoucit les mœurs.');
  await page.click('#quote-btn');
  assert.strictEqual(await page.locator('#content blockquote').count(), 1, 'citation créée');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Victor Hugo, peut-être');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Suite du texte après la citation.');
  assert.strictEqual(await page.locator('#content blockquote').count(), 1, 'une seule citation');
  assert.strictEqual(await page.locator('#content blockquote p').count(), 2, 'Entrée sur ligne vide : sortie de la citation');
  await page.click('#sep-btn');
  await page.keyboard.type('Après le séparateur.');

  // Image JPEG avec texte alternatif
  await page.setInputFiles('#image-input', jpg);
  await page.waitForSelector('#content > figure[data-wp-id]');
  await page.fill('#content > figure[data-wp-id] .alt-input', 'Une scène au crépuscule');
  // Photo HEIC (convertie en JPEG)
  await page.setInputFiles('#image-input', heic);
  await page.waitForFunction(() => document.querySelectorAll('#content > figure[data-wp-id]').length === 2, null, { timeout: 30000 });
  const heicMedia = store.media.find(m => /test\.jpg$/.test(m.filename));
  assert.ok(heicMedia, 'photo HEIC envoyée en .jpg : ' + store.media.map(m => m.filename));
  assert.strictEqual(heicMedia.type, 'image/jpeg');
  assert.ok(heicMedia.data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), 'contenu JPEG');

  // Galerie (2 photos), vidéo
  await page.setInputFiles('#gallery-input', [jpg, png]);
  await page.waitForFunction(() => document.querySelectorAll('.pk-gallery-grid figure[data-wp-id]').length === 2);
  await page.click('#video-btn');
  await page.fill('#video-url', 'https://youtu.be/dQw4w9WgXcQ?si=abc');
  await page.click('#video-form button.primary');
  await page.waitForSelector('#content figure.pk-embed');

  // Compteur et aperçu
  await wait(300);
  assert.match(await page.textContent('#counter'), /\d+ mots · \d+ caractères · environ 1 min de lecture/);
  await page.check('#cat-list label:nth-child(2) input');
  await page.click('#preview-btn');
  await page.waitForSelector('#preview-dialog[open]');
  assert.strictEqual(await page.textContent('#preview-article h1'), 'Fête de la musique : le programme');
  assert.strictEqual(await page.locator('#preview-article button, #preview-article input').count(), 0);
  await shot(page, 'apercu');
  await page.click('#preview-close');

  // Prêt à être relu → pending
  await page.check('#ready-check');
  assert.strictEqual(await page.textContent('#save-btn'), 'Envoyer pour relecture');
  await shot(page, 'redaction');
  await page.click('#save-btn');
  await page.waitForSelector('#draft-status.pending');
  const post = [...store.posts.values()].pop();
  assert.strictEqual(post.status, 'pending');
  for (const s of ['<!-- wp:quote -->', '<!-- wp:separator -->', '<!-- wp:gallery {"linkTo":"none"} -->', '"providerNameSlug":"youtube"',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'alt="Une scène au crépuscule"']) assert.ok(post.content.includes(s), 'contenu : ' + s + '\n' + post.content);
  assert.ok(!/<button|<input|pending-badge|blob:/.test(post.content));
  fs.writeFileSync(path.join(os.tmpdir(), 'pikou-e2e-article.html'), post.content);

  // Un article modifié dans WordPress, avec un bloc que l'app ne sait pas modifier
  const columns = '<!-- wp:columns -->\n<div class="wp-block-columns"><!-- wp:column -->\n<div class="wp-block-column"><!-- wp:paragraph -->\n<p>Colonne faite dans WordPress</p>\n<!-- /wp:paragraph --></div>\n<!-- /wp:column --></div>\n<!-- /wp:columns -->';
  store.posts.set(900, { id: 900, author: 7, status: 'draft', title: 'Article retouché dans WordPress', categories: [3], modified: '2026-12-01T10:00:00',
    content: '<!-- wp:paragraph -->\n<p>Premier paragraphe.</p>\n<!-- /wp:paragraph -->\n\n' + columns });
  await page.click('#drafts-btn');
  await page.waitForSelector('#drafts-list .draft-row');
  assert.strictEqual(await page.locator('#drafts-list .draft-row').count(), 2);
  assert.match(await page.textContent('#drafts-list'), /En attente de relecture/);
  await shot(page, 'mes-brouillons');
  await page.click('#drafts-list .draft-row:has-text("retouché") button');
  await page.waitForSelector('#content .pk-raw');
  assert.strictEqual(await page.inputValue('#title'), 'Article retouché dans WordPress');
  assert.match(await page.textContent('#content .pk-raw'), /colonnes/);
  assert.strictEqual(await page.isChecked('#ready-check'), false);
  await page.click('#content p');
  await page.keyboard.press('End');
  await page.keyboard.type(' Ajout depuis l’app.');
  await page.click('#save-btn');
  await page.waitForSelector('#draft-status.ok');
  const p900 = store.posts.get(900);
  assert.ok(p900.content.includes('<p>Premier paragraphe. Ajout depuis l’app.</p>'), p900.content);
  assert.ok(p900.content.includes(columns), 'bloc colonnes gardé tel quel');
  assert.deepStrictEqual(p900.categories, [3]);

  // Hors connexion : image gardée, envoi différé
  await page.click('#new-btn');
  await page.fill('#title', 'Écrit sans Internet');
  await page.click('#content');
  await page.keyboard.type('Texte écrit dans le train.');
  store.offline = true;
  await page.setInputFiles('#image-input', jpg);
  await page.waitForSelector('#content > figure[data-pending]');
  assert.strictEqual(await page.isVisible('#offline-badge'), true);
  await page.click('#content figure[data-pending] .feature-img');
  await page.click('#save-btn');
  await page.click('#confirm-ok'); // aucune catégorie
  await page.waitForFunction(() => /attente de connexion/.test(document.querySelector('#draft-status').textContent));
  await shot(page, 'hors-connexion');
  const before = store.posts.size;

  // L'app est fermée puis rouverte toujours sans réseau : l'éditeur s'ouvre quand même
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  watch(page);
  await page.waitForSelector('#editor-screen:not([hidden])');
  assert.strictEqual(await page.isVisible('#offline-badge'), true);
  assert.strictEqual(await page.inputValue('#title'), 'Écrit sans Internet');
  await page.waitForFunction(() => { const i = document.querySelector('#content figure[data-pending] img'); return i && i.src.startsWith('blob:') && i.naturalWidth > 0; });
  assert.strictEqual(store.posts.size, before);

  // Retour du réseau : tout part tout seul
  store.offline = false;
  await page.evaluate(() => window.__pikouReconnect());
  await page.waitForSelector('#draft-status.ok', { timeout: 15000 });
  const off = [...store.posts.values()].find(p => p.title === 'Écrit sans Internet');
  assert.ok(off, 'article envoyé au retour du réseau');
  assert.ok(off.featured_media > 0, 'image mise en avant envoyée');
  assert.ok(off.content.includes('wp-image-' + off.featured_media), off.content);
  assert.strictEqual(off.status, 'draft');
  assert.strictEqual(await page.isVisible('#offline-badge'), false);
  assert.deepStrictEqual(fs.readdirSync(path.join(userData, 'images-en-attente')), []);

  await app.close();
  server.close();
  console.log('E2E 0.3.0 OK');
})().catch((e) => { console.error(e); process.exit(1); });
