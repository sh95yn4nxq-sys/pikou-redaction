/*
 * Conversion du contenu de l'éditeur en blocs Gutenberg.
 *
 * Ce fichier fonctionne à la fois dans l'app (navigateur) et dans Node (tests).
 * Étapes :
 *   1. parseBlocks(noeud) lit le HTML (éditeur ou texte collé depuis Word / Google Docs)
 *      et produit une liste simple de blocs : paragraphe, titre, liste, image.
 *   2. toGutenberg(blocs) produit le balisage que WordPress attend
 *      (commentaires <!-- wp:... --> autour de chaque bloc).
 *   3. toEditorHtml(blocs) produit un HTML propre pour l'éditeur (utilisé au collage).
 *   4. fromGutenberg(balisage, parseHtml) relit un article enregistré sur le site pour le rouvrir.
 *      Un bloc que l'application ne sait pas reproduire à l'identique est gardé tel quel
 *      (type « raw ») : il n'est pas modifiable dans l'app mais n'est jamais perdu.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PikouGutenberg = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ELEMENT = 1;
  const TEXT = 3;
  const BLOCK_TAGS = new Set([
    'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'FIGURE',
    'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'TABLE', 'PRE', 'HR'
  ]);
  const BLOCK_SELECTOR = 'p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,figure,blockquote,section,article,header,footer,table,pre,hr';
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'SVG', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT']);

  function escapeText(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escapeAttr(s) {
    return escapeText(s).replace(/"/g, '&quot;');
  }

  function safeHref(href) {
    if (!href) return null;
    const h = String(href).trim();
    if (/^(https?:|mailto:|tel:)/i.test(h)) return h;
    if (/^www\./i.test(h)) return 'https://' + h;
    return null; // javascript:, ancres internes de Word, etc.
  }

  function styleOf(el) {
    return (el.getAttribute && el.getAttribute('style')) || '';
  }
  function isBoldStyle(style) {
    const m = /font-weight\s*:\s*([a-z0-9]+)/i.exec(style);
    if (!m) return null;
    const v = m[1].toLowerCase();
    if (v === 'bold' || v === 'bolder') return true;
    if (/^\d+$/.test(v)) return parseInt(v, 10) >= 600;
    return false;
  }
  function isItalicStyle(style) {
    const m = /font-style\s*:\s*([a-z]+)/i.exec(style);
    if (!m) return null;
    return m[1].toLowerCase() === 'italic' || m[1].toLowerCase() === 'oblique';
  }

  /* ---------- Texte enrichi (gras, italique, liens) ---------- */

  function inlineHtml(nodes) {
    let out = '';
    for (const n of nodes) out += inlineNode(n);
    return out;
  }

  function inlineNode(n) {
    if (n.nodeType === TEXT) return escapeText(n.nodeValue.replace(/ /g, ' ').replace(/[\r\n\t]+/g, ' '));
    if (n.nodeType !== ELEMENT) return '';
    const tag = n.tagName.toUpperCase();
    if (DROP_TAGS.has(tag) || tag === 'IMG' || tag === 'FIGURE') return '';
    if (tag === 'BR') return '<br>';
    const inner = inlineHtml(Array.from(n.childNodes));
    if (tag === 'A') {
      const href = safeHref(n.getAttribute('href'));
      return href && inner.trim() ? '<a href="' + escapeAttr(href) + '">' + inner + '</a>' : inner;
    }
    const style = styleOf(n);
    let bold = tag === 'STRONG' || (tag === 'B' && isBoldStyle(style) !== false);
    let italic = tag === 'EM' || tag === 'I';
    if (tag === 'SPAN' || tag === 'FONT' || tag === 'B') {
      if (isBoldStyle(style) === true) bold = true;
      if (isItalicStyle(style) === true) italic = true;
    }
    let html = inner;
    if (!html.replace(/<br>/g, '').trim()) return html; // pas de balise vide
    if (italic) html = '<em>' + html + '</em>';
    if (bold) html = '<strong>' + html + '</strong>';
    return html;
  }

  function tidy(html) {
    // Nettoie les <br> et espaces en début / fin de bloc et fusionne les balises adjacentes.
    let h = html;
    let prev;
    do {
      prev = h;
      h = h.replace(/<\/strong><strong>/g, '').replace(/<\/em><em>/g, '');
    } while (h !== prev);
    h = h.replace(/^(\s|<br>)+/, '').replace(/(\s|<br>)+$/, '');
    h = h.replace(/ {2,}/g, ' ');
    return h;
  }

  function isEmptyHtml(html) {
    return !html.replace(/<br>/g, '').replace(/<[^>]+>/g, '').replace(/\s|&nbsp;/g, '');
  }

  /* ---------- Lecture des blocs ---------- */

  function imageFrom(el) {
    const img = el.tagName.toUpperCase() === 'IMG' ? el : el.querySelector('img');
    if (!img) return null;
    let idAttr = (el.getAttribute && el.getAttribute('data-wp-id')) || img.getAttribute('data-wp-id');
    if (!idAttr) { const m = /(?:^|\s)wp-image-(\d+)(?:\s|$)/.exec(img.getAttribute('class') || ''); if (m) idAttr = m[1]; }
    const id = idAttr ? parseInt(idAttr, 10) : null;
    const cap = el.querySelector ? el.querySelector('figcaption') : null;
    const pending = (el.getAttribute && el.getAttribute('data-pending')) || null;
    return {
      type: 'image',
      id: Number.isFinite(id) ? id : null,
      ...(pending ? { pending } : {}),
      url: img.getAttribute('src') || '',
      alt: img.getAttribute('alt') || '',
      caption: cap ? tidy(inlineHtml(Array.from(cap.childNodes))) : ''
    };
  }

  /**
   * @param {Node} rootNode  élément conteneur (l'éditeur, ou un fragment collé)
   * @param {{allowImages?: boolean}} opts  allowImages=false ignore les images (collage)
   */
  function parseBlocks(rootNode, opts) {
    const allowImages = !opts || opts.allowImages !== false;
    const blocks = [];
    let pending = []; // noeuds en ligne qui attendent d'être regroupés en paragraphe

    function flushParagraph() {
      if (!pending.length) return;
      // Deux <br> à la suite = nouveau paragraphe
      const html = tidy(inlineHtml(pending));
      pending = [];
      for (const part of html.split(/(?:<br>\s*){2,}/)) {
        const p = tidy(part);
        if (!isEmptyHtml(p)) blocks.push({ type: 'paragraph', html: p });
      }
    }

    function walk(parent) {
      for (const n of Array.from(parent.childNodes)) {
        if (n.nodeType === TEXT) { pending.push(n); continue; }
        if (n.nodeType !== ELEMENT) continue;
        const tag = n.tagName.toUpperCase();
        if (DROP_TAGS.has(tag)) continue;
        const cls = (n.getAttribute && n.getAttribute('class')) || '';

        if (tag === 'SECTION' && /(?:^|\s)pk-box(?:\s|$)/.test(cls)) {
          flushParagraph();
          const inner = textBlocksFrom(n);
          if (inner.length) blocks.push({ type: 'cover', blocks: inner });
          continue;
        }
        if (/(?:^|\s)pk-cols(?:\s|$)/.test(cls)) {
          flushParagraph();
          const fig = n.querySelector('.pk-col-image figure:not(.uploading)');
          const im = fig ? imageFrom(fig) : null;
          const textEl = n.querySelector('.pk-col-text');
          const inner = textEl ? textBlocksFrom(textEl) : [];
          if (allowImages && im && im.url) {
            const image = { id: im.id, url: im.url, alt: im.alt, caption: im.caption, ...(im.pending ? { pending: im.pending } : {}) };
            blocks.push({ type: 'columns', image, imageRight: /(?:^|\s)pk-image-right(?:\s|$)/.test(cls), blocks: inner });
          } else {
            blocks.push(...inner); // sans image : il ne reste que le texte
          }
          continue;
        }
        if (/(?:^|\s)pk-raw(?:\s|$)/.test(cls)) {
          flushParagraph();
          const raw = n.getAttribute('data-raw');
          if (raw) blocks.push({ type: 'raw', raw });
          continue;
        }
        if (tag === 'FIGURE' && /(?:^|\s)pk-embed(?:\s|$)/.test(cls)) {
          flushParagraph();
          const cap = n.querySelector('figcaption');
          const url = n.getAttribute('data-url');
          if (url) blocks.push({ type: 'embed', url, caption: cap ? tidy(inlineHtml(Array.from(cap.childNodes))) : '' });
          continue;
        }
        if (tag === 'FIGURE' && /(?:^|\s)pk-gallery(?:\s|$)/.test(cls)) {
          flushParagraph();
          const images = Array.from(n.querySelectorAll('figure')).map(imageFrom).filter(im => im && im.url)
            .map(im => ({ id: im.id, url: im.url, alt: im.alt, ...(im.pending ? { pending: im.pending } : {}) }));
          if (allowImages && images.length) blocks.push({ type: 'gallery', images });
          continue;
        }

        if (tag === 'IMG' || (tag === 'FIGURE' && n.querySelector('img'))) {
          flushParagraph();
          if (allowImages) { const im = imageFrom(n); if (im && im.url) blocks.push(im); }
          continue;
        }
        if (!BLOCK_TAGS.has(tag)) {
          // élément en ligne : s'il contient une image, on la sort du paragraphe
          if ((allowImages && n.querySelector('img')) || n.querySelector(BLOCK_SELECTOR)) {
            walk(n);
          } else {
            pending.push(n);
          }
          continue;
        }

        flushParagraph();
        if (/^H[1-6]$/.test(tag)) {
          let level = parseInt(tag[1], 10);
          if (level === 1) level = 2; // le H1 est réservé au titre de l'article
          const html = tidy(inlineHtml(Array.from(n.childNodes)));
          if (!isEmptyHtml(html)) blocks.push({ type: 'heading', level, html });
          if (allowImages) for (const img of Array.from(n.querySelectorAll('img'))) { const im = imageFrom(img); if (im && im.url) blocks.push(im); }
        } else if (tag === 'UL' || tag === 'OL') {
          const items = [];
          collectItems(n, items);
          if (items.length) blocks.push({ type: 'list', ordered: tag === 'OL', items });
        } else if (tag === 'HR') {
          blocks.push({ type: 'separator' });
        } else if (tag === 'BLOCKQUOTE') {
          const q = quoteFrom(n, allowImages);
          if (q) blocks.push(q);
          if (allowImages) for (const img of Array.from(n.querySelectorAll('img'))) { const im = imageFrom(img); if (im && im.url) blocks.push(im); }
        } else if (tag === 'P' && !hasBlockChild(n)) {
          pending = Array.from(n.childNodes);
          if (allowImages && n.querySelector('img')) { pending = []; walk(n); }
          flushParagraph();
        } else {
          walk(n); // DIV, BLOCKQUOTE, TABLE... : on lit l'intérieur
          flushParagraph();
        }
      }
    }

    function collectItems(list, items) {
      for (const li of Array.from(list.children)) {
        const t = li.tagName.toUpperCase();
        if (t === 'LI') {
          const own = Array.from(li.childNodes).filter(c => !(c.nodeType === ELEMENT && /^(UL|OL)$/i.test(c.tagName)));
          const html = tidy(inlineHtml(own));
          if (!isEmptyHtml(html)) items.push(html);
          for (const sub of Array.from(li.children)) if (/^(UL|OL)$/i.test(sub.tagName)) collectItems(sub, items);
        } else if (t === 'UL' || t === 'OL') {
          collectItems(li, items);
        }
      }
    }

    walk(rootNode);
    flushParagraph();
    return blocks;
  }

  /* Citation : ses paragraphes (titres et listes deviennent des paragraphes) et sa source (<cite>). */
  function quoteFrom(el, allowImages) {
    const clone = el.cloneNode(true);
    let cite = '';
    for (const c of Array.from(clone.querySelectorAll('cite'))) {
      if (c.closest('p') && c.closest('p') !== clone) continue; // <cite> au milieu d'une phrase : on le laisse
      cite = cite || tidy(inlineHtml(Array.from(c.childNodes)));
      c.remove();
    }
    const paragraphs = [];
    for (const b of parseBlocks(clone, { allowImages: false })) {
      if (b.type === 'paragraph' || b.type === 'heading') paragraphs.push(b.html);
      else if (b.type === 'list') paragraphs.push(...b.items);
      else if (b.type === 'quote') paragraphs.push(...b.paragraphs);
    }
    void allowImages;
    if (!paragraphs.length) return null;
    return { type: 'quote', paragraphs, cite };
  }

  /* Texte d'un encadré ou d'une colonne : paragraphes, titres et listes seulement. */
  function textBlocksFrom(el) {
    const out = [];
    for (const b of parseBlocks(el, { allowImages: false })) {
      if (b.type === 'paragraph' || b.type === 'heading' || b.type === 'list') out.push(b);
      else if (b.type === 'quote') out.push(...b.paragraphs.map(html => ({ type: 'paragraph', html })));
      else if (b.type === 'cover') out.push(...b.blocks);
    }
    return out;
  }

  function hasBlockChild(el) {
    for (const c of Array.from(el.children)) if (BLOCK_TAGS.has(c.tagName.toUpperCase())) return true;
    return false;
  }

  /* ---------- Écriture Gutenberg ---------- */

  function toGutenberg(blocks) {
    return blocks.map(blockToGutenberg).filter(Boolean).join('\n\n');
  }

  function imageToGutenberg(b) {
    const ordered = b.id ? { id: b.id, sizeSlug: 'large', linkDestination: 'none' } : { sizeSlug: 'large', linkDestination: 'none' };
    const cls = b.id ? ' class="wp-image-' + b.id + '"' : '';
    const cap = b.caption ? '<figcaption class="wp-element-caption">' + b.caption + '</figcaption>' : '';
    return '<!-- wp:image ' + JSON.stringify(ordered) + ' -->\n<figure class="wp-block-image size-large"><img src="' + escapeAttr(b.url) + '" alt="' + escapeAttr(b.alt) + '"' + cls + '/>' + cap + '</figure>\n<!-- /wp:image -->';
  }

  /* Couleur des encadrés du site (palette du thème) : fond orange, liens en blanc. */
  const COVER_ATTRS = {
    overlayColor: 'palette-color-1',
    isUserOverlayColor: true,
    style: { elements: { link: { color: { text: 'var:preset|color|palette-color-8' } } } },
    layout: { type: 'constrained' }
  };

  function blockToGutenberg(b) {
    switch (b.type) {
      case 'paragraph':
        return '<!-- wp:paragraph -->\n<p>' + b.html + '</p>\n<!-- /wp:paragraph -->';
      case 'heading': {
        const attrs = b.level === 2 ? '' : ' ' + JSON.stringify({ level: b.level });
        return '<!-- wp:heading' + attrs + ' -->\n<h' + b.level + ' class="wp-block-heading">' + b.html + '</h' + b.level + '>\n<!-- /wp:heading -->';
      }
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        const attrs = b.ordered ? ' ' + JSON.stringify({ ordered: true }) : '';
        const items = b.items.map(i => '<!-- wp:list-item -->\n<li>' + i + '</li>\n<!-- /wp:list-item -->').join('\n\n');
        return '<!-- wp:list' + attrs + ' -->\n<' + tag + ' class="wp-block-list">' + items + '</' + tag + '>\n<!-- /wp:list -->';
      }
      case 'image':
        return imageToGutenberg(b);
      case 'quote': {
        const inner = b.paragraphs.map(p => '<!-- wp:paragraph -->\n<p>' + p + '</p>\n<!-- /wp:paragraph -->').join('\n\n');
        const cite = b.cite ? '<cite>' + b.cite + '</cite>' : '';
        return '<!-- wp:quote -->\n<blockquote class="wp-block-quote">' + inner + cite + '</blockquote>\n<!-- /wp:quote -->';
      }
      case 'separator':
        return '<!-- wp:separator -->\n<hr class="wp-block-separator has-alpha-channel-opacity"/>\n<!-- /wp:separator -->';
      case 'embed': {
        const attrs = { url: b.url, type: 'video', providerNameSlug: 'youtube', responsive: true, className: 'wp-embed-aspect-16-9 wp-has-aspect-ratio' };
        const cap = b.caption ? '<figcaption class="wp-element-caption">' + b.caption + '</figcaption>' : '';
        return '<!-- wp:embed ' + JSON.stringify(attrs) + ' -->\n<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio"><div class="wp-block-embed__wrapper">\n' + escapeText(b.url) + '\n</div>' + cap + '</figure>\n<!-- /wp:embed -->';
      }
      case 'gallery': {
        const inner = b.images.map(im => imageToGutenberg({ ...im, caption: '' })).join('\n\n');
        return '<!-- wp:gallery {"linkTo":"none"} -->\n<figure class="wp-block-gallery has-nested-images columns-default is-cropped">' + inner + '</figure>\n<!-- /wp:gallery -->';
      }
      case 'cover': {
        const inner = b.blocks.map(blockToGutenberg).filter(Boolean).join('\n\n');
        return '<!-- wp:cover ' + JSON.stringify(COVER_ATTRS) + ' -->\n<div class="wp-block-cover has-link-color"><span aria-hidden="true" class="wp-block-cover__background has-' + COVER_ATTRS.overlayColor + '-background-color has-background-dim-100 has-background-dim"></span><div class="wp-block-cover__inner-container">' + inner + '</div></div>\n<!-- /wp:cover -->';
      }
      case 'columns': {
        const col = (inner) => '<!-- wp:column -->\n<div class="wp-block-column">' + inner + '</div>\n<!-- /wp:column -->';
        const img = col(imageToGutenberg(b.image));
        const text = col(b.blocks.map(blockToGutenberg).filter(Boolean).join('\n\n'));
        return '<!-- wp:columns -->\n<div class="wp-block-columns">' + (b.imageRight ? text + '\n\n' + img : img + '\n\n' + text) + '</div>\n<!-- /wp:columns -->';
      }
      case 'raw':
        return b.raw;
      default:
        return '';
    }
  }

  /* ---------- HTML propre pour l'éditeur (collage, réouverture) ---------- */

  function toEditorHtml(blocks) {
    return blocks.map(b => {
      if (b.type === 'paragraph') return '<p>' + b.html + '</p>';
      if (b.type === 'heading') return '<h' + b.level + '>' + b.html + '</h' + b.level + '>';
      if (b.type === 'list') {
        const t = b.ordered ? 'ol' : 'ul';
        return '<' + t + '>' + b.items.map(i => '<li>' + i + '</li>').join('') + '</' + t + '>';
      }
      if (b.type === 'quote') return '<blockquote>' + b.paragraphs.map(p => '<p>' + p + '</p>').join('') + (b.cite ? '<cite>' + b.cite + '</cite>' : '') + '</blockquote>';
      if (b.type === 'separator') return '<hr>';
      if (b.type === 'cover') return '<section class="pk-box">' + toEditorHtml(b.blocks) + '</section>';
      if (b.type === 'columns') return toEditorHtml(b.blocks); // collage : le texte seulement
      return '';
    }).join('');
  }

  /* ---------- Vidéos YouTube ---------- */

  /** Identifiant d'une vidéo YouTube à partir de son adresse, ou null. */
  function youtubeId(url) {
    let u;
    try { u = new URL(String(url || '').trim()); } catch { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else { const m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname); if (m) id = m[1]; }
    }
    return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  }

  /* ---------- Relecture d'un article enregistré (blocs Gutenberg) ---------- */

  const BLOCK_RE = /<!--\s+(\/)?wp:([a-z][a-z0-9_-]*\/)?([a-z][a-z0-9_-]*)\s+(\{[\s\S]*?\}\s+)?(\/)?-->/g;

  /** Découpe le balisage en blocs de premier niveau (et morceaux de HTML libre entre eux). */
  function splitTopLevel(markup) {
    const out = [];
    const src = String(markup || '');
    let depth = 0, start = 0, open = null, last = 0, m;
    BLOCK_RE.lastIndex = 0;
    while ((m = BLOCK_RE.exec(src))) {
      const closing = !!m[1], selfClosing = !!m[5];
      const name = (m[2] || 'core/') + m[3];
      if (depth === 0) {
        if (closing) continue; // fermeture orpheline : ignorée
        if (m.index > last) out.push({ freeform: src.slice(last, m.index) });
        let attrs = {};
        if (m[4]) { try { attrs = JSON.parse(m[4]); } catch { attrs = null; } }
        if (selfClosing) { out.push({ name, attrs, inner: '', raw: m[0] }); last = BLOCK_RE.lastIndex; continue; }
        open = { name, attrs, innerStart: BLOCK_RE.lastIndex };
        start = m.index;
        depth = 1;
      } else if (selfClosing) {
        continue;
      } else if (closing) {
        depth--;
        if (depth === 0) {
          out.push({ name: open.name, attrs: open.attrs, inner: src.slice(open.innerStart, m.index), raw: src.slice(start, BLOCK_RE.lastIndex) });
          last = BLOCK_RE.lastIndex;
        }
      } else {
        depth++;
      }
    }
    if (depth > 0) out.push({ name: open.name, attrs: null, inner: '', raw: src.slice(start) }); // bloc non fermé : gardé tel quel
    else if (last < src.length) out.push({ freeform: src.slice(last) });
    return out;
  }

  function canonicalJson(v) {
    if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }

  /** Forme comparable d'un balisage : espaces, attributs JSON triés, entités et attributs sans effet. */
  function normalizeMarkup(s) {
    return String(s)
      .replace(BLOCK_RE, (all, c, ns, name, json, sc) => {
        let j = '';
        if (json) { try { j = canonicalJson(JSON.parse(json)); } catch { j = json.trim(); } }
        return '<!--' + (c ? '/' : '') + (ns || 'core/') + name + (j ? ' ' + j : '') + (sc ? '/' : '') + '-->';
      })
      .replace(/&nbsp;|\u00a0/g, ' ')
      .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
      .replace(/&quot;|&#0*34;/g, '"')
      .replace(/\s+(target|rel)="[^"]*"/g, '')
      .replace(/<br\s*\/?>/g, '<br>')
      .replace(/\s+\/>/g, '/>')
      .replace(/\s+/g, ' ')
      .replace(/>\s+</g, '><')
      .replace(/>\s+/g, '>').replace(/\s+</g, '<')
      .trim();
  }

  function blockFromParsed(name, attrs, inner, parseHtml) {
    const root = parseHtml(inner);
    const parsed = parseBlocks(root);
    switch (name) {
      case 'core/paragraph':
        if (!parsed.length) return { empty: true };
        return parsed.length === 1 && parsed[0].type === 'paragraph' ? parsed[0] : null;
      case 'core/heading': {
        const h = parsed.length === 1 && parsed[0].type === 'heading' ? parsed[0] : null;
        return h ? { ...h, level: Number(attrs.level) || 2 } : null;
      }
      case 'core/list':
        return parsed.length === 1 && parsed[0].type === 'list' ? parsed[0] : null;
      case 'core/image':
        return parsed.length === 1 && parsed[0].type === 'image' ? parsed[0] : null;
      case 'core/quote':
        return parsed.length === 1 && parsed[0].type === 'quote' ? parsed[0] : null;
      case 'core/separator':
        return { type: 'separator' };
      case 'core/embed': {
        if (attrs.providerNameSlug !== 'youtube' || !youtubeId(attrs.url)) return null;
        const cap = root.querySelector && root.querySelector('figcaption');
        return { type: 'embed', url: attrs.url, caption: cap ? tidy(inlineHtml(Array.from(cap.childNodes))) : '' };
      }
      case 'core/cover': {
        const blocks = innerBlocksFrom(inner, parseHtml);
        return blocks && blocks.length ? { type: 'cover', blocks } : null;
      }
      case 'core/columns': {
        const cols = splitTopLevel(inner).filter(p => p.freeform === undefined);
        if (cols.length !== 2 || cols.some(c => c.name !== 'core/column' || !c.attrs)) return null;
        const parts = cols.map(c => splitTopLevel(c.inner).filter(p => p.freeform === undefined));
        const imgIdx = parts.findIndex(p => p.length === 1 && p[0].name === 'core/image');
        if (imgIdx < 0) return null;
        const im = blockFromParsed('core/image', parts[imgIdx][0].attrs || {}, parts[imgIdx][0].inner, parseHtml);
        const text = innerBlocksFrom(cols[1 - imgIdx].inner, parseHtml);
        if (!im || im.type !== 'image' || !text) return null;
        return { type: 'columns', image: { id: im.id, url: im.url, alt: im.alt, caption: im.caption }, imageRight: imgIdx === 1, blocks: text };
      }
      case 'core/gallery': {
        const images = Array.from(root.querySelectorAll('figure.wp-block-image')).map(imageFrom).filter(Boolean)
          .map(im => ({ id: im.id, url: im.url, alt: im.alt }));
        return images.length ? { type: 'gallery', images } : null;
      }
      default:
        return null;
    }
  }

  /** Blocs de texte (paragraphe, titre, liste) contenus dans un encadré ou une colonne, ou null. */
  function innerBlocksFrom(inner, parseHtml) {
    const out = [];
    for (const part of splitTopLevel(inner)) {
      if (part.freeform !== undefined) continue; // balises de l'encadré / de la colonne
      if (!part.attrs || !['core/paragraph', 'core/heading', 'core/list'].includes(part.name)) return null;
      const b = blockFromParsed(part.name, part.attrs, part.inner, parseHtml);
      if (!b) return null;
      if (!b.empty) out.push(b);
    }
    return out;
  }

  /**
   * Relit un article enregistré pour l'éditeur.
   * parseHtml(html) doit renvoyer un élément conteneur (template, div…) avec ce HTML.
   * Chaque bloc relu est réécrit puis comparé à l'original : s'il diffère, il est gardé tel quel (type « raw »).
   */
  function fromGutenberg(markup, parseHtml) {
    const blocks = [];
    for (const part of splitTopLevel(markup)) {
      if (part.freeform !== undefined) {
        if (part.freeform.trim()) blocks.push(...parseBlocks(parseHtml(part.freeform))); // ancien article « classique »
        continue;
      }
      let b = null;
      if (part.attrs) {
        try { b = blockFromParsed(part.name, part.attrs, part.inner, parseHtml); } catch { b = null; }
      }
      if (b && b.empty) continue;
      if (b && normalizeMarkup(blockToGutenberg(b)) === normalizeMarkup(part.raw)) blocks.push(b);
      else blocks.push({ type: 'raw', raw: part.raw, name: part.name });
    }
    return blocks;
  }

  return { parseBlocks, toGutenberg, toEditorHtml, fromGutenberg, splitTopLevel, normalizeMarkup, youtubeId, safeHref, escapeText, escapeAttr };
});
