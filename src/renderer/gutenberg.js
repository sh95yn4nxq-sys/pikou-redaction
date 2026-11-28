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
    const idAttr = (el.getAttribute && el.getAttribute('data-wp-id')) || img.getAttribute('data-wp-id');
    const id = idAttr ? parseInt(idAttr, 10) : null;
    const cap = el.querySelector ? el.querySelector('figcaption') : null;
    return {
      type: 'image',
      id: Number.isFinite(id) ? id : null,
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
          // ignoré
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

  function hasBlockChild(el) {
    for (const c of Array.from(el.children)) if (BLOCK_TAGS.has(c.tagName.toUpperCase())) return true;
    return false;
  }

  /* ---------- Écriture Gutenberg ---------- */

  function toGutenberg(blocks) {
    return blocks.map(blockToGutenberg).filter(Boolean).join('\n\n');
  }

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
      case 'image': {
        const ordered = b.id ? { id: b.id, sizeSlug: 'large', linkDestination: 'none' } : { sizeSlug: 'large', linkDestination: 'none' };
        const cls = b.id ? ' class="wp-image-' + b.id + '"' : '';
        const cap = b.caption ? '<figcaption class="wp-element-caption">' + b.caption + '</figcaption>' : '';
        return '<!-- wp:image ' + JSON.stringify(ordered) + ' -->\n<figure class="wp-block-image size-large"><img src="' + escapeAttr(b.url) + '" alt="' + escapeAttr(b.alt) + '"' + cls + '/>' + cap + '</figure>\n<!-- /wp:image -->';
      }
      default:
        return '';
    }
  }

  /* ---------- HTML propre pour l'éditeur (collage) ---------- */

  function toEditorHtml(blocks) {
    return blocks.map(b => {
      if (b.type === 'paragraph') return '<p>' + b.html + '</p>';
      if (b.type === 'heading') return '<h' + b.level + '>' + b.html + '</h' + b.level + '>';
      if (b.type === 'list') {
        const t = b.ordered ? 'ol' : 'ul';
        return '<' + t + '>' + b.items.map(i => '<li>' + i + '</li>').join('') + '</' + t + '>';
      }
      return '';
    }).join('');
  }

  return { parseBlocks, toGutenberg, toEditorHtml, safeHref, escapeText, escapeAttr };
});
