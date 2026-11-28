'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { WpClient, normalizeSiteUrl, asciiFilename } = require('../src/wp-client');
const { createMockWp } = require('./mock-wp');

let server, store, site;
test.before(async () => {
  ({ server, store } = createMockWp());
  await new Promise(r => server.listen(0, r));
  site = 'http://localhost:' + server.address().port;
});
test.after(() => server.close());

const author = () => new WpClient({ siteUrl: site, username: 'autrice', appPassword: 'abcd efgh ijkl mnop qrst uvwx' });

test('adresse du site normalisée et https obligatoire', () => {
  assert.strictEqual(normalizeSiteUrl('pikoupanez.info'), 'https://pikoupanez.info');
  assert.strictEqual(normalizeSiteUrl('https://pikoupanez.info/wp-admin/'), 'https://pikoupanez.info');
  assert.throws(() => normalizeSiteUrl('http://pikoupanez.info'), /https/);
});

test('nom de fichier sans accents', () => {
  assert.strictEqual(asciiFilename('Fête du village été.JPG'), 'Fete-du-village-ete.jpg');
});

test('connexion réussie et droits lus', async () => {
  const c = author();
  const info = await c.login();
  assert.strictEqual(info.user.name, 'Marie Autrice');
  assert.strictEqual(info.user.canUpload, true);
});

test('mauvais mot de passe : message clair', async () => {
  const c = new WpClient({ siteUrl: site, username: 'autrice', appPassword: 'faux' });
  await assert.rejects(c.login(), /incorrect/);
});

test('toutes les catégories, sur plusieurs pages, entités décodées', async () => {
  const c = author();
  await c.login();
  const cats = await c.getCategories();
  assert.strictEqual(cats.length, store.categories.length);
  assert.ok(cats.find(x => x.name === 'Sport & loisirs'));
});

test('image envoyée à la médiathèque', async () => {
  const c = author();
  await c.login();
  const r = await c.uploadMedia({ bytes: new Uint8Array([1, 2, 3]), filename: 'photo marché.jpg', mimeType: 'image/jpeg' });
  assert.ok(r.id);
  assert.match(r.url, /large-photo-marche\.jpg$/);
});

test('contributrice sans droit image : message clair', async () => {
  const c = new WpClient({ siteUrl: site, username: 'contributrice', appPassword: 'zzzz zzzz zzzz zzzz zzzz zzzz' });
  await c.login();
  await assert.rejects(c.uploadMedia({ bytes: new Uint8Array([1]), filename: 'a.png' }), /droit d'envoyer des images/);
});

test('brouillon créé puis mis à jour, jamais publié', async () => {
  const c = author();
  await c.login();
  const r = await c.saveDraft({ title: 'Marché de Noël', content: '<!-- wp:paragraph -->\n<p>Bonjour</p>\n<!-- /wp:paragraph -->', categories: [2, 3] });
  assert.strictEqual(r.status, 'draft');
  assert.deepStrictEqual(store.posts.get(r.id).categories, [2, 3]);
  const r2 = await c.saveDraft({ id: r.id, title: 'Marché de Noël 2026', content: 'x', categories: [2] });
  assert.strictEqual(r2.id, r.id);
  assert.strictEqual(store.posts.get(r.id).title, 'Marché de Noël 2026');
  assert.strictEqual(store.posts.get(r.id).status, 'draft');
  assert.strictEqual(store.posts.get(r.id).featured_media, 0);
  await c.saveDraft({ id: r.id, title: 'Marché de Noël 2026', content: 'x', categories: [2], featuredMedia: 42 });
  assert.strictEqual(store.posts.get(r.id).featured_media, 42);
  assert.match(r2.editUrl, /wp-admin\/post\.php\?post=\d+&action=edit$/);
});

test("un article publié entre-temps n'est pas écrasé", async () => {
  const c = author();
  await c.login();
  const r = await c.saveDraft({ title: 'A', content: 'x', categories: [] });
  store.posts.get(r.id).status = 'publish';
  await assert.rejects(c.saveDraft({ id: r.id, title: 'B', content: 'y' }), /n'est plus un brouillon/);
  assert.strictEqual(store.posts.get(r.id).title, 'A');
});
