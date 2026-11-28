'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { JSDOM } = require('jsdom');
const G = require('../src/renderer/gutenberg');

function convert(html, opts) {
  const dom = new JSDOM('<div id="r">' + html + '</div>');
  return G.parseBlocks(dom.window.document.getElementById('r'), opts);
}
const gb = (html) => G.toGutenberg(convert(html));

test('paragraphe avec gras, italique et lien', () => {
  assert.strictEqual(
    gb('<p>Le <b>marché</b> de <i>Noël</i> : <a href="https://exemple.fr/?a=1&b=2">infos</a></p>'),
    '<!-- wp:paragraph -->\n<p>Le <strong>marché</strong> de <em>Noël</em> : <a href="https://exemple.fr/?a=1&amp;b=2">infos</a></p>\n<!-- /wp:paragraph -->'
  );
});

test('titres H2 à H6 (H1 devient H2)', () => {
  const out = gb('<h1>Un</h1><h2>Deux</h2><h3>Trois</h3><h6>Six</h6>');
  assert.ok(out.includes('<!-- wp:heading -->\n<h2 class="wp-block-heading">Un</h2>'));
  assert.ok(out.includes('<!-- wp:heading -->\n<h2 class="wp-block-heading">Deux</h2>'));
  assert.ok(out.includes('<!-- wp:heading {"level":3} -->\n<h3 class="wp-block-heading">Trois</h3>\n<!-- /wp:heading -->'));
  assert.ok(out.includes('<!-- wp:heading {"level":6} -->'));
});

test('image de la médiathèque avec légende', () => {
  const out = gb('<p>Avant</p><figure contenteditable="false" data-wp-id="42"><img src="https://pikoupanez.info/wp-content/uploads/a.jpg" alt=""><figcaption>La <b>fête</b></figcaption><button class="remove-img">Retirer</button></figure><p>Après</p>');
  assert.ok(out.includes('<!-- wp:image {"id":42,"sizeSlug":"large","linkDestination":"none"} -->\n<figure class="wp-block-image size-large"><img src="https://pikoupanez.info/wp-content/uploads/a.jpg" alt="" class="wp-image-42"/><figcaption class="wp-element-caption">La <strong>fête</strong></figcaption></figure>\n<!-- /wp:image -->'), out);
  assert.ok(!out.includes('Retirer'));
  assert.strictEqual(out.split('<!-- wp:paragraph -->').length - 1, 2);
});

test('listes à puces et numérotées', () => {
  const out = gb('<ul><li>Un</li><li><b>Deux</b></li></ul><ol><li>A</li></ol>');
  assert.ok(out.startsWith('<!-- wp:list -->\n<ul class="wp-block-list"><!-- wp:list-item -->\n<li>Un</li>\n<!-- /wp:list-item -->'));
  assert.ok(out.includes('<!-- wp:list {"ordered":true} -->\n<ol class="wp-block-list">'));
});

test('texte sans balise et divs de Chromium', () => {
  const out = gb('Bonjour<div>Ligne 2</div><div><br></div><div>Ligne 3</div>');
  assert.strictEqual(out.split('<!-- wp:paragraph -->').length - 1, 3);
});

test('paragraphes vides ignorés, <br> internes gardés', () => {
  assert.strictEqual(gb('<p><br></p><p>a<br>b</p><p>&nbsp;</p>'), '<!-- wp:paragraph -->\n<p>a<br>b</p>\n<!-- /wp:paragraph -->');
});

test('collage Google Docs : styles convertis, balises inutiles retirées', () => {
  const html = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-x"><p dir="ltr"><span style="font-weight:700;">Gras</span><span style="font-style:italic;"> italique</span><span> normal</span></p><h2><span>Titre</span></h2></b>';
  const blocks = convert(html, { allowImages: false });
  assert.deepStrictEqual(blocks, [
    { type: 'paragraph', html: '<strong>Gras</strong><em> italique</em> normal' },
    { type: 'heading', level: 2, html: 'Titre' }
  ]);
});

test('collage Word : styles et liens dangereux nettoyés', () => {
  const html = '<p class="MsoNormal"><span style="font-family:Calibri">Texte <a href="javascript:alert(1)">piège</a> <o:p></o:p></span></p><script>x()</script><style>p{}</style>';
  const blocks = convert(html, { allowImages: false });
  assert.deepStrictEqual(blocks, [{ type: 'paragraph', html: 'Texte piège' }]);
});

test('le texte est échappé', () => {
  assert.ok(gb('<p>1 &lt; 2 &amp; 3 &gt; 2</p>').includes('<p>1 &lt; 2 &amp; 3 &gt; 2</p>'));
});

test('image collée ignorée au collage', () => {
  assert.deepStrictEqual(convert('<p>a<img src="x.png">b</p>', { allowImages: false }), [{ type: 'paragraph', html: 'ab' }]);
});
