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

/* ---------- 0.3.0 : nouveaux blocs et réouverture d'un article ---------- */

const parseHtml = (html) => { const d = new JSDOM('').window.document; const t = d.createElement('template'); t.innerHTML = html; return t.content; };

test('citation, séparateur, vidéo YouTube et galerie', () => {
  const out = gb('<blockquote><p>Vive <i>Pikou</i></p><cite>Un lecteur</cite></blockquote><hr>' +
    '<figure class="pk-embed" data-url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><div class="thumb"><img src="t.jpg"></div><figcaption>Le clip</figcaption></figure>' +
    '<figure class="pk-gallery"><div class="pk-gallery-grid"><figure data-wp-id="5"><img src="https://s/5.jpg" alt=""><button>✕</button></figure><figure data-wp-id="6"><img src="https://s/6.jpg" alt="Six"></figure></div></figure>');
  assert.ok(out.includes('<!-- wp:quote -->\n<blockquote class="wp-block-quote"><!-- wp:paragraph -->\n<p>Vive <em>Pikou</em></p>\n<!-- /wp:paragraph --><cite>Un lecteur</cite></blockquote>\n<!-- /wp:quote -->'), out);
  assert.ok(out.includes('<!-- wp:separator -->\n<hr class="wp-block-separator has-alpha-channel-opacity"/>\n<!-- /wp:separator -->'));
  assert.ok(out.includes('<!-- wp:embed {"url":"https://www.youtube.com/watch?v=dQw4w9WgXcQ","type":"video","providerNameSlug":"youtube","responsive":true,"className":"wp-embed-aspect-16-9 wp-has-aspect-ratio"} -->'));
  assert.ok(out.includes('<div class="wp-block-embed__wrapper">\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n</div><figcaption class="wp-element-caption">Le clip</figcaption></figure>'));
  assert.ok(out.includes('<!-- wp:gallery {"linkTo":"none"} -->\n<figure class="wp-block-gallery has-nested-images columns-default is-cropped"><!-- wp:image {"id":5,'));
  assert.ok(out.includes('alt="Six" class="wp-image-6"/></figure>\n<!-- /wp:image --></figure>\n<!-- /wp:gallery -->'));
  assert.ok(!out.includes('✕') && !out.includes('t.jpg'));
});

test('texte alternatif de l\'image', () => {
  assert.ok(gb('<figure data-wp-id="9"><img src="https://s/a.jpg" alt="Le &quot;marché&quot; de Noël"></figure>').includes('alt="Le &quot;marché&quot; de Noël" class="wp-image-9"'));
});

test('adresses YouTube reconnues', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ']) {
    assert.strictEqual(G.youtubeId(u), 'dQw4w9WgXcQ', u);
  }
  assert.strictEqual(G.youtubeId('https://vimeo.com/123'), null);
  assert.strictEqual(G.youtubeId('javascript:alert(1)'), null);
});

test('un article écrit par l\'app se rouvre à l\'identique', () => {
  const html = '<p>Le <b>marché</b> <a href="https://a.fr/?x=1&y=2">ici</a></p><h3>Sous-titre</h3><ul><li>a</li><li>b</li></ul>' +
    '<figure data-wp-id="42"><img src="https://s/a.jpg" alt="Un chat"><figcaption>Lég</figcaption></figure>' +
    '<blockquote><p>Citation</p></blockquote><hr><figure class="pk-embed" data-url="https://youtu.be/dQw4w9WgXcQ"><figcaption></figcaption></figure>' +
    '<figure class="pk-gallery"><figure data-wp-id="5"><img src="https://s/5.jpg" alt=""></figure></figure>';
  const markup = gb(html);
  const back = G.fromGutenberg(markup, parseHtml);
  assert.deepStrictEqual(back.map(b => b.type), ['paragraph', 'heading', 'list', 'image', 'quote', 'separator', 'embed', 'gallery']);
  assert.strictEqual(G.toGutenberg(back), markup);
});

test('les blocs inconnus ou mis en forme dans WordPress sont gardés tels quels', () => {
  const columns = '<!-- wp:columns -->\n<div class="wp-block-columns"><!-- wp:column -->\n<div class="wp-block-column"><!-- wp:paragraph -->\n<p>Col</p>\n<!-- /wp:paragraph --></div>\n<!-- /wp:column --></div>\n<!-- /wp:columns -->';
  const centered = '<!-- wp:paragraph {"align":"center"} -->\n<p class="has-text-align-center">Centré</p>\n<!-- /wp:paragraph -->';
  const nested = '<!-- wp:list -->\n<ul class="wp-block-list"><!-- wp:list-item -->\n<li>Un<!-- wp:list -->\n<ul class="wp-block-list"><!-- wp:list-item -->\n<li>Sous</li>\n<!-- /wp:list-item --></ul>\n<!-- /wp:list --></li>\n<!-- /wp:list-item --></ul>\n<!-- /wp:list -->';
  const simple = '<!-- wp:paragraph -->\n<p>Simple <a href="https://x.fr" target="_blank" rel="noreferrer noopener">lien</a></p>\n<!-- /wp:paragraph -->';
  const markup = [columns, centered, nested, simple, '<!-- wp:spacer {"height":"40px"} /-->'].join('\n\n');
  const back = G.fromGutenberg(markup, parseHtml);
  assert.deepStrictEqual(back.map(b => b.type), ['raw', 'raw', 'raw', 'paragraph', 'raw']);
  assert.strictEqual(back[0].raw, columns);
  assert.strictEqual(back[0].name, 'core/columns');
  const again = G.toGutenberg(back);
  for (const part of [columns, centered, nested, '<!-- wp:spacer {"height":"40px"} /-->']) assert.ok(again.includes(part));
});

test('bloc gardé tel quel : repassé par l\'éditeur sans changement', () => {
  const raw = '<!-- wp:table -->\n<figure class="wp-block-table"><table><tbody><tr><td>1 &amp; 2 "x"</td></tr></tbody></table></figure>\n<!-- /wp:table -->';
  const d = new JSDOM('').window.document;
  const div = d.createElement('div');
  const box = d.createElement('div');
  box.className = 'pk-raw';
  box.setAttribute('data-raw', raw);
  box.textContent = 'aperçu';
  div.append(box);
  assert.strictEqual(G.toGutenberg(G.parseBlocks(div)), raw);
});

test('ancien article « classique » sans blocs', () => {
  const back = G.fromGutenberg('<p>Un <strong>vieux</strong> texte</p>\n<h2>Titre</h2>', parseHtml);
  assert.deepStrictEqual(back.map(b => b.type), ['paragraph', 'heading']);
});

test('image envoyée dans WordPress : identifiant lu dans la classe wp-image-N', () => {
  const markup = '<!-- wp:image {"id":77,"sizeSlug":"large","linkDestination":"none"} -->\n<figure class="wp-block-image size-large"><img src="https://s/x.jpg" alt="" class="wp-image-77"/></figure>\n<!-- /wp:image -->';
  const [b] = G.fromGutenberg(markup, parseHtml);
  assert.strictEqual(b.type, 'image');
  assert.strictEqual(b.id, 77);
});
