'use strict';
/*
 * Faux WordPress minimal pour tester l'app sans toucher au vrai site.
 *   npm run mock   puis, dans l'app : adresse http://localhost:8787, identifiant « autrice »,
 *                  mot de passe d'application « abcd efgh ijkl mnop qrst uvwx ».
 */
const http = require('node:http');

function createMockWp({ users, siteName } = {}) {
  const accounts = users || {
    autrice: { password: 'abcd efgh ijkl mnop qrst uvwx', id: 7, name: 'Marie Autrice', roles: ['author'], caps: { edit_posts: true, upload_files: true } },
    contributrice: { password: 'zzzz zzzz zzzz zzzz zzzz zzzz', id: 8, name: 'Julie Contributrice', roles: ['contributor'], caps: { edit_posts: true, upload_files: false } }
  };
  const store = {
    categories: [
      { id: 1, name: 'Non classé', parent: 0 },
      { id: 2, name: 'Vie locale', parent: 0 },
      { id: 3, name: 'Associations', parent: 2 },
      { id: 4, name: 'Sport &amp; loisirs', parent: 0 },
      ...Array.from({ length: 120 }, (_, i) => ({ id: 100 + i, name: 'Rubrique ' + (i + 1), parent: 0 }))
    ],
    posts: new Map(),
    media: [],
    nextId: 500
  };

  const server = http.createServer(async (req, res) => {
    const base = 'http://' + req.headers.host;
    const url = new URL(req.url, base);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const send = (status, data, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=UTF-8', ...headers });
      res.end(JSON.stringify(data));
    };
    let route = url.pathname.startsWith('/wp-json') ? url.pathname.slice('/wp-json'.length) : (url.searchParams.get('rest_route') || null);
    if (route === null) {
      const up = /^\/wp-content\/uploads\/(?:large-)?(.+)$/.exec(url.pathname);
      const m = up && store.media.find(x => x.filename === decodeURIComponent(up[1]));
      if (m) { res.writeHead(200, { 'Content-Type': m.type }); return res.end(m.data); }
      res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html>site</html>');
    }
    route = route.replace(/\/+$/, '') || '/';

    if (route === '/') {
      return send(200, { name: siteName || 'Pikou (test local)', namespaces: ['oembed/1.0', 'wp/v2'], authentication: { 'application-passwords': { endpoints: {} } } });
    }

    // Authentification Basic
    const auth = req.headers.authorization || '';
    let user = null;
    if (auth.startsWith('Basic ')) {
      const [u, ...p] = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':');
      const acc = accounts[u];
      const given = p.join(':').replace(/\s/g, '');
      if (acc && acc.password.replace(/\s/g, '') === given) user = { username: u, ...acc };
      else return send(401, { code: 'incorrect_password', message: 'Mot de passe incorrect', data: { status: 401 } });
    }
    if (!user) return send(401, { code: 'rest_not_logged_in', message: 'Non connecté', data: { status: 401 } });

    if (route === '/wp/v2/users/me') {
      return send(200, { id: user.id, name: user.name, username: user.username, roles: user.roles, capabilities: user.caps });
    }
    if (route === '/wp/v2/categories' && req.method === 'GET') {
      const per = Math.min(parseInt(url.searchParams.get('per_page') || '10', 10), 100);
      const page = parseInt(url.searchParams.get('page') || '1', 10);
      const total = store.categories.length;
      const pages = Math.ceil(total / per);
      return send(200, store.categories.slice((page - 1) * per, page * per), { 'X-WP-Total': String(total), 'X-WP-TotalPages': String(pages) });
    }
    if (route === '/wp/v2/media' && req.method === 'POST') {
      if (!user.caps.upload_files) return send(403, { code: 'rest_cannot_create', message: 'Pas le droit', data: { status: 403 } });
      const disp = req.headers['content-disposition'] || '';
      const m = /filename="([^"]+)"/.exec(disp);
      if (!m) return send(400, { code: 'rest_upload_no_content_disposition', message: 'Pas de nom' });
      const id = store.nextId++;
      const item = { id, filename: m[1], type: req.headers['content-type'], bytes: raw.length };
      Object.defineProperty(item, 'data', { value: raw, enumerable: false });
      store.media.push(item);
      return send(201, {
        id, source_url: base + '/wp-content/uploads/' + m[1],
        media_details: { sizes: { large: { source_url: base + '/wp-content/uploads/large-' + m[1] }, full: { source_url: base + '/wp-content/uploads/' + m[1] } } }
      });
    }
    const pm = /^\/wp\/v2\/posts(?:\/(\d+))?$/.exec(route);
    if (pm) {
      let body = {};
      if (raw.length) { try { body = JSON.parse(raw.toString('utf8')); } catch { return send(400, { code: 'rest_invalid_json' }); } }
      if (pm[1]) {
        const p = store.posts.get(Number(pm[1]));
        if (!p) return send(404, { code: 'rest_post_invalid_id', message: 'ID invalide' });
        if (req.method === 'GET') return send(200, { id: p.id, status: p.status });
        Object.assign(p, body);
        return send(200, { ...p, link: base + '/?p=' + p.id });
      }
      if (req.method === 'POST') {
        if (body.status === 'publish' && !user.caps.publish_posts) return send(403, { code: 'rest_cannot_publish' });
        const p = { id: store.nextId++, author: user.id, ...body };
        store.posts.set(p.id, p);
        return send(201, { ...p, link: base + '/?p=' + p.id });
      }
    }
    send(404, { code: 'rest_no_route', message: 'Route introuvable' });
  });
  return { server, store };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  const { server, store } = createMockWp();
  server.listen(port, () => console.log('Faux WordPress sur http://localhost:' + port));
  process.on('SIGINT', () => { console.log(JSON.stringify([...store.posts.values()], null, 2)); process.exit(0); });
}

module.exports = { createMockWp };
