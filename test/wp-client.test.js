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

test('envoi « prêt à être relu » (pending) puis retour en brouillon', async () => {
  const c = author();
  await c.login();
  const r = await c.saveDraft({ title: 'Relecture', content: '<!-- wp:paragraph -->\n<p>x</p>\n<!-- /wp:paragraph -->', forReview: true });
  assert.strictEqual(r.status, 'pending');
  assert.ok(r.previewUrl.endsWith('/?p=' + r.id + '&preview=true'));
  const r2 = await c.saveDraft({ id: r.id, title: 'Relecture', content: 'y' });
  assert.strictEqual(r2.status, 'draft');
});

test('mes brouillons : liste et réouverture', async () => {
  const c = author();
  await c.login();
  const img = await c.uploadMedia({ bytes: Buffer.from('jpeg'), filename: 'une.jpg', mimeType: 'image/jpeg' });
  const a = await c.saveDraft({ title: 'Premier & co', content: 'A', categories: [2, 3], featuredMedia: img.id });
  const b = await c.saveDraft({ title: 'Second', content: 'B', forReview: true });
  const list = await c.listMyDrafts();
  const ids = list.map(d => d.id);
  assert.ok(ids.includes(a.id) && ids.includes(b.id));
  assert.strictEqual(list.find(d => d.id === b.id).status, 'pending');
  assert.strictEqual(list.find(d => d.id === a.id).title, 'Premier & co');
  const d = await c.getDraft(a.id);
  assert.strictEqual(d.content, 'A');
  assert.deepStrictEqual(d.categories, [2, 3]);
  assert.strictEqual(d.featured.id, img.id);
  assert.ok(d.featured.url.includes('large-une.jpg'));
  // un article publié entre-temps ne se rouvre pas
  store.posts.get(a.id).status = 'publish';
  await assert.rejects(() => c.getDraft(a.id), /n'est plus un brouillon/);
  assert.ok(!(await c.listMyDrafts()).some(x => x.id === a.id));
});

test('les articles d\'une autre autrice ne sont pas listés', async () => {
  const c = author();
  await c.login();
  store.posts.set(9999, { id: 9999, author: 1234, status: 'draft', title: 'Autre', content: '' });
  assert.ok(!(await c.listMyDrafts()).some(x => x.id === 9999));
});

test('coupure réseau signalée comme telle', async () => {
  const c = author();
  await c.login();
  store.offline = true;
  try {
    await assert.rejects(() => c.listMyDrafts(), (e) => e.code === 'network');
    await assert.rejects(() => author().login(), (e) => e.code === 'network');
  } finally { store.offline = false; }
});
