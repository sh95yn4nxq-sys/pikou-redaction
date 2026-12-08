'use strict';
/*
 * Petit client pour l'API REST de WordPress.
 * Authentification : identifiant + « mot de passe d'application » (Basic Auth sur HTTPS).
 * Ce module ne crée QUE des articles non publiés : statut « draft » (brouillon) ou
 * « pending » (en attente de relecture), imposé ici ; l'interface ne peut pas demander autre chose.
 */

const path = require('node:path');

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.heic': 'image/heic', '.heif': 'image/heif'
};

class WpError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function normalizeSiteUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw new WpError("Indiquez l'adresse du site.");
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new WpError("L'adresse du site n'est pas valide."); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) {
    throw new WpError('Le site doit être en https:// pour protéger le mot de passe.');
  }
  // On retire /wp-admin, /wp-login.php ou un chemin final éventuel
  let p = u.pathname.replace(/\/(wp-admin|wp-login\.php).*$/i, '').replace(/\/+$/, '');
  return u.origin + p;
}

function asciiFilename(name) {
  const ext = path.extname(name).toLowerCase();
  const base = path.basename(name, path.extname(name))
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 80) || 'image';
  return base + ext;
}

class WpClient {
  constructor({ siteUrl, username, appPassword, fetchImpl }) {
    this.site = normalizeSiteUrl(siteUrl);
    this.username = String(username || '').trim();
    // WordPress affiche le mot de passe d'application avec des espaces : ils sont acceptés tels quels.
    this.appPassword = String(appPassword || '').trim();
    this.fetch = fetchImpl || globalThis.fetch;
    this.apiRoot = null;
    this.user = null;
  }

  get authHeader() {
    return 'Basic ' + Buffer.from(this.username + ':' + this.appPassword, 'utf8').toString('base64');
  }

  url(route, query) {
    // route ex. "wp/v2/posts"
    let u;
    if (this.apiRoot && this.apiRoot.includes('rest_route=')) {
      u = new URL(this.apiRoot + '/' + route);
    } else {
      u = new URL((this.apiRoot || this.site + '/wp-json') + '/' + route);
    }
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  async request(method, route, { query, json, body, headers } = {}) {
    const h = { Authorization: this.authHeader, Accept: 'application/json', ...(headers || {}) };
    let payload = body;
    if (json !== undefined) { h['Content-Type'] = 'application/json; charset=utf-8'; payload = JSON.stringify(json); }
    let res;
    try {
      res = await this.fetch(this.url(route, query), { method, headers: h, body: payload, redirect: 'follow' });
    } catch (e) {
      throw new WpError("Impossible de joindre le site. Vérifiez la connexion Internet et l'adresse du site.", { code: 'network' });
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* page HTML : sécurité, maintenance... */ }
    if (!res.ok) throw this.toError(res.status, data);
    if (data === null && text) {
      throw new WpError("Le site a répondu d'une manière inattendue (l'API REST est peut-être bloquée par une extension de sécurité).", { status: res.status, code: 'not_json' });
    }
    return { data, headers: res.headers };
  }

  toError(status, data) {
    const code = data && data.code;
    const wpMsg = data && data.message ? ' (' + String(data.message).replace(/<[^>]+>/g, '') + ')' : '';
    if (status === 401 || code === 'incorrect_password' || code === 'invalid_username' || code === 'invalid_email') {
      return new WpError("Identifiant ou mot de passe d'application incorrect.", { status, code });
    }
    if (code === 'rest_cannot_create' || code === 'rest_cannot_edit') {
      return new WpError("Votre compte n'a pas le droit de créer ou modifier cet article.", { status, code });
    }
    if (status === 413) return new WpError("L'image est trop lourde pour le site.", { status, code });
    if (status === 404 && code === 'rest_no_route') return new WpError("L'API REST de WordPress est introuvable sur ce site.", { status, code });
    if (status === 404 && code === 'rest_post_invalid_id') return new WpError("Ce brouillon n'existe plus sur le site.", { status, code });
    return new WpError('Le site a refusé la demande' + wpMsg + '.', { status, code });
  }

  /** Trouve la racine de l'API (jolis permaliens ou non). */
  async discover() {
    const candidates = [this.site + '/wp-json', this.site + '/?rest_route='];
    let networkFailures = 0;
    for (const root of candidates) {
      try {
        const res = await this.fetch(root + '/', { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const d = await res.json().catch(() => null);
          if (d && d.namespaces && d.namespaces.includes('wp/v2')) {
            this.apiRoot = root;
            this.siteName = d.name || '';
            this.appPasswordsAvailable = !!(d.authentication && d.authentication['application-passwords']);
            return;
          }
        }
      } catch (e) {
        // Échec de connexion (pas de réseau) : on essaie la suivante, puis on le signale comme tel
        if (e && (e.name === 'TypeError' || e.cause)) networkFailures++;
      }
    }
    if (networkFailures === candidates.length) {
      throw new WpError("Impossible de joindre le site. Vérifiez la connexion Internet et l'adresse du site.", { code: 'network' });
    }
    throw new WpError("Impossible de trouver l'API REST de WordPress sur ce site.", { code: 'no_api' });
  }

  /** Connexion : vérifie l'identité et les droits. */
  async login() {
    if (!this.username || !this.appPassword) throw new WpError("Indiquez votre identifiant et votre mot de passe d'application.");
    await this.discover();
    const { data } = await this.request('GET', 'wp/v2/users/me', { query: { context: 'edit' } });
    const caps = data.capabilities || {};
    this.user = {
      id: data.id,
      name: data.name || data.username || this.username,
      roles: data.roles || [],
      canUpload: !!caps.upload_files,
      canEditPosts: caps.edit_posts !== false
    };
    if (data.capabilities && !caps.edit_posts) {
      throw new WpError("Votre compte WordPress ne permet pas d'écrire des articles. Demandez à l'administrateur le rôle « Auteur ».");
    }
    return { user: this.user, siteName: this.siteName || '', site: this.site };
  }

  /** Toutes les catégories (pagination comprise). */
  async getCategories() {
    const all = [];
    for (let page = 1; page <= 50; page++) {
      const { data, headers } = await this.request('GET', 'wp/v2/categories', {
        query: { per_page: 100, page, orderby: 'name', order: 'asc', hide_empty: false, _fields: 'id,name,parent' }
      });
      for (const c of data) all.push({ id: c.id, name: decodeEntities(c.name), parent: c.parent || 0 });
      const totalPages = parseInt(headers.get('x-wp-totalpages') || '1', 10);
      if (page >= totalPages || data.length === 0) break;
    }
    return all;
  }

  /** Envoie une image dans la médiathèque. */
  async uploadMedia({ bytes, filename, mimeType }) {
    if (this.user && !this.user.canUpload) {
      throw new WpError("Votre compte n'a pas le droit d'envoyer des images. Demandez le rôle « Auteur » à l'administrateur.");
    }
    const name = asciiFilename(filename || 'image.jpg');
    const type = mimeType || MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
    if (!type.startsWith('image/')) throw new WpError('Seules les images peuvent être ajoutées.');
    let data;
    try {
      ({ data } = await this.request('POST', 'wp/v2/media', {
        body: Buffer.from(bytes),
        headers: { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="' + name + '"' }
      }));
    } catch (e) {
      if (e.code === 'rest_cannot_create') {
        throw new WpError("Votre compte n'a pas le droit d'envoyer des images. Demandez le rôle « Auteur » à l'administrateur.", { status: e.status, code: e.code });
      }
      throw e;
    }
    const sizes = (data.media_details && data.media_details.sizes) || {};
    const large = sizes.large || sizes.full;
    return { id: data.id, url: (large && large.source_url) || data.source_url, fullUrl: data.source_url };
  }

  /** Mes articles pas encore publiés (brouillons et articles en attente de relecture). */
  async listMyDrafts() {
    if (!this.user) throw new WpError('Vous n’êtes plus connectée. Reconnectez-vous.', { code: 'not_logged_in' });
    const { data } = await this.request('GET', 'wp/v2/posts', {
      query: {
        author: this.user.id, status: 'draft,pending', context: 'edit', per_page: 50,
        orderby: 'modified', order: 'desc', _fields: 'id,title,status,modified,link'
      }
    });
    return (data || []).map((p) => ({
      id: p.id,
      title: decodeEntities((p.title && (p.title.raw ?? p.title.rendered)) || ''),
      status: p.status,
      modified: p.modified
    }));
  }

  /** Un de mes brouillons, avec son contenu brut (blocs Gutenberg) pour le rouvrir dans l'éditeur. */
  async getDraft(id) {
    const { data: p } = await this.request('GET', 'wp/v2/posts/' + Number(id), {
      query: { context: 'edit', _fields: 'id,title,content,status,categories,featured_media,link' }
    });
    if (!EDITABLE.includes(p.status)) {
      throw new WpError("Cet article n'est plus un brouillon sur le site (il a été publié ou programmé). Modifiez-le dans WordPress.", { code: 'not_draft' });
    }
    let featured = null;
    if (Number(p.featured_media) > 0) {
      try {
        const { data: m } = await this.request('GET', 'wp/v2/media/' + Number(p.featured_media), { query: { context: 'view', _fields: 'id,source_url,media_details' } });
        const sizes = (m.media_details && m.media_details.sizes) || {};
        const large = sizes.large || sizes.medium_large || sizes.full;
        featured = { id: m.id, url: (large && large.source_url) || m.source_url };
      } catch { featured = { id: Number(p.featured_media), url: '' }; }
    }
    return {
      id: p.id,
      title: (p.title && (p.title.raw ?? decodeEntities(p.title.rendered || ''))) || '',
      content: (p.content && (p.content.raw ?? p.content.rendered)) || '',
      status: p.status,
      categories: p.categories || [],
      featured,
      editUrl: this.site + '/wp-admin/post.php?post=' + p.id + '&action=edit'
    };
  }

  /**
   * Crée ou met à jour un article NON PUBLIÉ. Ne publie jamais.
   * forReview = true : statut « En attente de relecture » (pending), sinon « Brouillon » (draft).
   */
  async saveDraft({ id, title, content, categories, featuredMedia, forReview }) {
    const body = {
      title: String(title || ''),
      content: String(content || ''),
      status: forReview ? 'pending' : 'draft',
      categories: (categories || []).map(Number).filter(Number.isFinite),
      featured_media: Number(featuredMedia) > 0 ? Number(featuredMedia) : 0
    };
    if (id) {
      // On ne touche pas à un article qui a été publié ou programmé entre-temps.
      const { data: current } = await this.request('GET', 'wp/v2/posts/' + Number(id), { query: { context: 'edit', _fields: 'id,status' } });
      if (!EDITABLE.includes(current.status)) {
        throw new WpError("Cet article n'est plus un brouillon sur le site (il a été publié ou programmé). Créez un nouvel article ou modifiez-le dans WordPress.", { code: 'not_draft' });
      }
    }
    const route = id ? 'wp/v2/posts/' + Number(id) : 'wp/v2/posts';
    const { data } = await this.request('POST', route, { json: body });
    return {
      id: data.id,
      status: data.status,
      link: data.link,
      editUrl: this.site + '/wp-admin/post.php?post=' + data.id + '&action=edit',
      previewUrl: this.site + '/?p=' + data.id + '&preview=true'
    };
  }
}

// Seuls statuts que l'application lit ou écrit : jamais « publish » ni « future ».
const EDITABLE = ['draft', 'pending', 'auto-draft'];

function decodeEntities(s) {
  return String(s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

module.exports = { WpClient, WpError, normalizeSiteUrl, asciiFilename };
