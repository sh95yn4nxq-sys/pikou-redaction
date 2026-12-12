'use strict';
/*
 * Test de bout en bout des fonctions 0.3.2 contre le faux WordPress :
 * encadré coloré (bloc Bannière) et image à côté du texte (bloc Colonnes),
 * envoi, puis réouverture depuis « Mes brouillons » (les deux blocs restent modifiables).
 *   xvfb-run node test/e2e-blocs.js <image.jpg> [dossier-captures]
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert');
const { _electron: electron } = require('playwright');
const { createMockWp } = require('./mock-wp');

const wait = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const [jpg, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, name, el) => { if (shots) await (el ? page.locator(el) : page).screenshot({ path: path.join(shots, name + '.png') }); };
  const { server, store } = createMockWp();
  await new Promise(r => server.listen(0, r));
  const site = 'http://localhost:' + server.address().port;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pikou-e2e-'));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [path.join(__dirname, '..'), '--user-data-dir=' + userData, '--no-sandbox', '--password-store=basic'],
    env: { ...process.env, PIKOU_E2E: '1', ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }
  });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log('pageerror:', e.message); process.exitCode = 1; });
  page.on('console', m => { if (m.type() === 'error') console.log('console:', m.text()); });

  await page.waitForSelector('#login-screen:not([hidden])');
  await page.click('details.advanced summary');
  await page.fill('#f-site', site);
  await page.fill('#f-user', 'autrice');
  await page.fill('#f-pass', 'abcd efgh ijkl mnop qrst uvwx');
  await page.click('#login-btn');
  await page.waitForSelector('#editor-screen:not([hidden])');

  await page.fill('#title', 'Romain, charpentier happyculteur');
  await page.click('#content');
  await page.keyboard.type('Si vous fréquentez le marché du samedi matin, vous l’avez forcément croisé.');
  await page.keyboard.press('Enter');

  // Image à côté du texte
  await page.setInputFiles('#cols-input', jpg);
  await page.waitForSelector('#content .pk-cols .pk-col-image figure[data-wp-id]');
  await page.fill('#content .pk-cols .alt-input', 'Romain devant ses ruches');
  await page.click('#content .pk-cols .pk-col-text p');
  await page.keyboard.type('Charpentier de métier, Romain s’occupe aussi de ses abeilles.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Son miel se vend au marché.');
  assert.strictEqual(await page.locator('#content .pk-cols .pk-col-text p').count(), 2, 'deux paragraphes à côté de l’image');
  await page.click('#content .pk-cols .swap-cols');
  assert.ok(await page.locator('#content .pk-cols.pk-image-right').count(), 'image passée à droite');
  await page.click('#content .pk-cols .swap-cols');

  // Encadré : le paragraphe en cours devient un encadré
  await page.click('#content > p:last-of-type');
  await page.keyboard.type('Quel est ton côté Pikoù Panez ?');
  await page.click('#box-btn');
  assert.strictEqual(await page.locator('#content section.pk-box').count(), 1, 'encadré créé');
  await page.selectOption('#block-type', 'h3');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.selectOption('#block-type', 'p');
  await page.keyboard.type('L’émerveillement. Ça doit être mon côté enfant.');
  await page.keyboard.press('Enter');
  await page.click('[data-cmd="insertUnorderedList"]');
  await page.keyboard.type('Tél. 06 00 00 00 00');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // fin de la liste
  await page.keyboard.press('Enter'); // ligne vide : sortie de l'encadré
  await page.keyboard.type('Texte après l’encadré.');
  const box = await page.evaluate(() => document.querySelector('#content section.pk-box').innerHTML);
  assert.match(box, /^<h3>Quel est ton côté Pikoù Panez \?<\/h3><p>L’émerveillement/, box);
  assert.match(box, /<ul><li>Tél\. 06 00 00 00 00<\/li><\/ul>$/, box);
  assert.strictEqual(await page.evaluate(() => document.querySelector('#content section.pk-box').nextElementSibling.textContent), 'Texte après l’encadré.', await page.evaluate(() => document.querySelector('#content').innerHTML.replace(/<div class="pk-cols[\s\S]*?<\/section>/, '')));

  // Citation et séparateur refusés dans l'encadré
  await page.click('#content section.pk-box p');
  await page.click('#quote-btn');
  await page.click('#sep-btn');
  assert.strictEqual(await page.locator('#content section.pk-box blockquote, #content section.pk-box hr').count(), 0);
  assert.ok(await page.locator('#box-btn.active').count(), 'bouton Encadré actif dans l’encadré');

  await page.locator('#content .pk-cols').scrollIntoViewIfNeeded();
  await shot(page, 'blocs-editeur', '.writing');
  await page.click('#preview-btn');
  await page.waitForSelector('#preview-dialog[open]');
  assert.strictEqual(await page.locator('#preview-article section.pk-box').count(), 1);
  assert.strictEqual(await page.locator('#preview-article .pk-cols img').count(), 1);
  assert.strictEqual(await page.locator('#preview-article button, #preview-article input').count(), 0);
  await shot(page, 'blocs-apercu');
  await page.click('#preview-close');

  await page.check('#cat-list label:nth-child(2) input');
  await page.click('#save-btn');
  await page.waitForSelector('#draft-status.ok');
  const post = [...store.posts.values()].pop();
  for (const s of ['<!-- wp:cover {"overlayColor":"palette-color-1"', '<h3 class="wp-block-heading">Quel est ton côté Pikoù Panez ?</h3>',
    '<!-- wp:columns -->', 'alt="Romain devant ses ruches"', '<p>Son miel se vend au marché.</p>']) assert.ok(post.content.includes(s), 'contenu : ' + s + '\n' + post.content);
  assert.ok(!/<button|<input|pk-|blob:/.test(post.content), post.content);
  assert.ok(post.content.indexOf('wp:image') < post.content.indexOf('Charpentier de métier'), 'image à gauche');
  fs.writeFileSync(path.join(os.tmpdir(), 'pikou-e2e-blocs.html'), post.content);

  // Réouverture : encadré et colonnes modifiables (pas « gardés tels quels »)
  await page.click('#new-btn');
  await page.click('#drafts-btn');
  await page.waitForSelector('#drafts-list .draft-row');
  await page.click('#drafts-list .draft-row:has-text("happyculteur") button');
  await page.waitForSelector('#content section.pk-box');
  assert.strictEqual(await page.locator('#content .pk-raw').count(), 0, 'rien de gardé tel quel');
  assert.strictEqual(await page.locator('#content .pk-cols figure[data-wp-id]').count(), 1);
  await page.click('#content section.pk-box p');
  await page.keyboard.press('End');
  await page.keyboard.type(' Et la curiosité.');
  await page.click('#content .pk-cols .swap-cols');
  await page.click('#save-btn');
  await page.waitForSelector('#draft-status.ok');
  const again = store.posts.get(post.id).content;
  assert.ok(again.includes('mon côté enfant. Et la curiosité.</p>'), again);
  assert.ok(again.indexOf('wp:image') > again.indexOf('Charpentier de métier'), 'image passée à droite');

  // Retirer l'image : le texte reste
  await page.click('#content .pk-cols .remove-cols');
  assert.strictEqual(await page.locator('#content .pk-cols').count(), 0);
  assert.match(await page.textContent('#content'), /Son miel se vend au marché\./);

  await wait(200);
  await app.close();
  server.close();
  console.log('E2E 0.3.2 OK');
})().catch((e) => { console.error(e); process.exit(1); });
