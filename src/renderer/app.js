/* Interface de Pikou Rédaction */
(function () {
  'use strict';
  const api = window.pikou;
  const G = window.PikouGutenberg;
  const $ = (id) => document.getElementById(id);

  const els = {
    loginScreen: $('login-screen'), editorScreen: $('editor-screen'),
    loginForm: $('login-form'), user: $('f-user'), pass: $('f-pass'), site: $('f-site'), remember: $('f-remember'),
    savedNote: $('saved-pass-note'), loginError: $('login-error'), loginBtn: $('login-btn'),
    siteName: $('site-name'), userName: $('user-name'),
    title: $('title'), content: $('content'), blockType: $('block-type'),
    imageInput: $('image-input'), catList: $('cat-list'), catFilter: $('cat-filter'),
    draftStatus: $('draft-status'), localStatus: $('local-status'), saveError: $('save-error'),
    saveBtn: $('save-btn'), openWp: $('open-wp'), toast: $('toast'),
    ready: $('ready-check'), counter: $('counter'), offlineBadge: $('offline-badge')
  };

  const state = {
    settings: null,
    session: null,        // { user, site, siteName }
    categories: [],
    selectedCats: new Set(),
    postId: null,
    editUrl: null,
    dirty: false,         // modifications pas encore envoyées
    uploads: 0,
    featured: null,       // { id, url } ou { pending, url } image mise en avant
    siteStatus: null,     // 'draft' ou 'pending' : statut de l'article sur le site
    forReview: false,     // case « prêt à être relu »
    offline: false,       // pas de connexion au site
    sendQueued: false,    // envoi demandé hors connexion : fait dès le retour du réseau
    sending: false,
    sentAt: null          // heure du dernier envoi (cette session)
  };

  /* ================= Utilitaires ================= */

  let toastTimer;
  function toast(msg, ms = 3500) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
  }

  function showError(el, msg) { el.textContent = msg || ''; el.hidden = !msg; }

  function confirmBox(text, okLabel = 'Continuer') {
    const d = $('confirm-dialog');
    $('confirm-text').textContent = text;
    $('confirm-ok').textContent = okLabel;
    d.returnValue = '';
    d.showModal();
    return new Promise((resolve) => d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true }));
  }

  function timeNow() {
    return new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  async function call(fn, arg) {
    const r = await fn(arg);
    if (!r.ok && r.code === 'not_logged_in') { showLogin(r.error); }
    return r;
  }

  /* ================= Connexion ================= */

  async function initLogin() {
    const r = await api.getSettings();
    const s = r.ok ? r.value : { siteUrl: 'https://pikoupanez.info', username: '', hasSavedPassword: false, remember: true };
    state.settings = s;
    els.site.value = s.siteUrl;
    els.user.value = s.username;
    els.remember.checked = s.remember;
    els.savedNote.hidden = !s.hasSavedPassword;
    els.pass.placeholder = s.hasSavedPassword ? '•••••••• (mot de passe enregistré)' : 'xxxx xxxx xxxx xxxx xxxx xxxx';
    (s.username ? (s.hasSavedPassword ? els.loginBtn : els.pass) : els.user).focus();
  }

  function showLogin(message) {
    state.session = null;
    els.editorScreen.hidden = true;
    $('boot-screen').hidden = true;
    els.loginScreen.hidden = false;
    showError(els.loginError, message || '');
    initLogin();
  }

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError(els.loginError, '');
    const useSaved = !els.pass.value && state.settings && state.settings.hasSavedPassword && els.user.value.trim() === state.settings.username;
    if (!els.user.value.trim()) return showError(els.loginError, 'Indiquez votre identifiant.');
    if (!els.pass.value && !useSaved) return showError(els.loginError, "Indiquez votre mot de passe d'application.");
    els.loginBtn.disabled = true;
    els.loginBtn.textContent = 'Connexion…';
    const r = await api.login({
      siteUrl: els.site.value, username: els.user.value, appPassword: els.pass.value,
      remember: els.remember.checked, useSaved
    });
    els.loginBtn.disabled = false;
    els.loginBtn.textContent = 'Se connecter';
    if (!r.ok) return showError(els.loginError, r.error);
    els.pass.value = '';
    startEditor(r.value);
    if (r.value.remember && !r.value.passwordSaved) {
      toast("Attention : le mot de passe n'a pas pu être enregistré sur cet ordinateur. Il faudra le saisir à nouveau.", 7000);
    }
  });

  $('open-profile').addEventListener('click', () => {
    let site = els.site.value || 'https://pikoupanez.info';
    if (!/^https?:/.test(site)) site = 'https://' + site;
    api.openExternal(site.replace(/\/+$/, '') + '/wp-admin/profile.php#application-passwords-section');
  });

  /* ================= Écran de rédaction ================= */

  function draftKey() {
    return 'pikou:brouillon:' + state.session.site + ':' + state.session.user.id;
  }

  function startEditor(info) {
    state.session = info;
    state.categories = info.categories || [];
    els.siteName.textContent = info.siteName || new URL(info.site).hostname;
    els.userName.textContent = info.user.name;
    els.loginScreen.hidden = true;
    $('boot-screen').hidden = true;
    els.editorScreen.hidden = false;
    $('image-btn').disabled = !info.user.canUpload;
    $('image-btn').title = info.user.canUpload ? 'Ajouter une image' : "Votre compte ne permet pas d'envoyer des images";
    restoreLocal();
    renderCategories();
    setOffline(!!info.offline);
    if (info.offline) toast('Pas de connexion à Internet : vous pouvez écrire, l’article sera envoyé plus tard.', 6000);
    else if (state.sendQueued) send({ auto: true });
    if (!els.title.value) els.title.focus();
  }

  $('logout-btn').addEventListener('click', async () => {
    saveLocalNow();
    await api.logout({});
    showLogin('');
  });

  $('new-btn').addEventListener('click', async () => {
    if (hasContent() && state.dirty) {
      const ok = await confirmBox("L'article en cours n'a pas été envoyé sur le site depuis vos dernières modifications. Commencer un nouvel article quand même ? (Le texte actuel sera effacé de l'application.)", 'Nouvel article');
      if (!ok) return;
    }
    resetEditor();
  });

  function resetEditor() {
    els.title.value = '';
    els.content.innerHTML = '';
    state.selectedCats = new Set();
    state.featured = null;
    renderFeatured();
    state.postId = null;
    state.editUrl = null;
    state.siteStatus = null;
    state.forReview = false;
    state.sendQueued = false;
    state.sentAt = null;
    state.dirty = false;
    renderCategories();
    updateStatus();
    updateCounter();
    saveLocalNow();
    cleanupPending();
    els.title.focus();
  }

  /* ================= Mes brouillons ================= */

  const draftsDialog = $('drafts-dialog');

  function formatDate(s) {
    const d = new Date(s);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  $('drafts-btn').addEventListener('click', async () => {
    const list = $('drafts-list');
    list.textContent = 'Chargement…';
    draftsDialog.showModal();
    const r = await call(api.drafts);
    list.textContent = '';
    if (!r.ok) {
      list.textContent = r.code === 'network' ? 'Pas de connexion au site : la liste ne peut pas être chargée.' : r.error;
      return;
    }
    if (!r.value.length) { list.textContent = 'Aucun article non publié sur le site.'; return; }
    for (const d of r.value) {
      const row = document.createElement('div');
      row.className = 'draft-row' + (d.id === state.postId ? ' current' : '');
      const info = document.createElement('div');
      info.className = 'draft-info';
      const t = document.createElement('div');
      t.className = 'draft-title';
      t.textContent = d.title || '(sans titre)';
      const meta = document.createElement('div');
      meta.className = 'draft-meta';
      const tag = document.createElement('span');
      tag.className = 'tag' + (d.status === 'pending' ? ' pending' : '');
      tag.textContent = d.status === 'pending' ? 'En attente de relecture' : 'Brouillon';
      meta.append(tag, 'modifié le ' + formatDate(d.modified));
      info.append(t, meta);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = d.id === state.postId ? 'Recharger' : 'Ouvrir';
      btn.addEventListener('click', () => openDraft(d.id, btn));
      row.append(info, btn);
      list.append(row);
    }
  });
  $('drafts-close').addEventListener('click', () => draftsDialog.close());

  function parseHtml(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    return tpl.content;
  }

  /** Remplit l'éditeur à partir des blocs relus. */
  function renderBlocks(blocks) {
    els.content.textContent = '';
    let textHtml = '';
    const flush = () => { if (textHtml) { els.content.append(parseHtml(textHtml)); textHtml = ''; } };
    for (const b of blocks) {
      if (['paragraph', 'heading', 'list', 'quote', 'separator', 'cover'].includes(b.type)) { textHtml += G.toEditorHtml([b]); continue; }
      flush();
      if (b.type === 'image') els.content.append(buildFigure(b));
      else if (b.type === 'embed') els.content.append(buildEmbed(b.url, b.caption));
      else if (b.type === 'gallery') els.content.append(buildGallery(b.images));
      else if (b.type === 'columns') els.content.append(buildColumns(b));
      else if (b.type === 'raw') els.content.append(buildRaw(b.raw, b.name));
    }
    flush();
  }

  async function openDraft(id, btn) {
    if (state.postId !== id && hasContent() && (state.dirty || !state.postId)) {
      const ok = await confirmBox(state.postId
        ? "L'article en cours a des modifications pas encore envoyées sur le site. Ouvrir l'autre article quand même ? (Ces modifications seront perdues.)"
        : "L'article en cours n'a jamais été envoyé sur le site. L'ouvrir quand même ? (Le texte actuel sera effacé de l'application.)", 'Ouvrir');
      if (!ok) return;
    } else if (state.postId === id && state.dirty) {
      const ok = await confirmBox("Recharger la version du site ? Vos modifications pas encore envoyées seront perdues.", 'Recharger');
      if (!ok) return;
    }
    btn.disabled = true;
    btn.textContent = 'Ouverture…';
    const r = await call(api.getDraft, id);
    btn.disabled = false;
    btn.textContent = 'Ouvrir';
    if (!r.ok) return toast(r.error, 6000);
    const d = r.value;
    const blocks = G.fromGutenberg(d.content, parseHtml);
    els.title.value = d.title;
    renderBlocks(blocks);
    state.selectedCats = new Set(d.categories);
    state.featured = d.featured;
    state.postId = d.id;
    state.editUrl = d.editUrl;
    state.siteStatus = d.status;
    state.forReview = d.status === 'pending';
    state.sendQueued = false;
    state.sentAt = null;
    state.dirty = false;
    renderFeatured();
    renderCategories();
    updateStatus();
    updateCounter();
    saveLocalNow();
    cleanupPending();
    draftsDialog.close();
    const raw = blocks.filter(b => b.type === 'raw').length;
    toast(raw
      ? 'Article ouvert. ' + raw + (raw > 1 ? ' éléments ajoutés' : ' élément ajouté') + ' dans WordPress ne se modifie' + (raw > 1 ? 'nt' : '') + " que là-bas : ils sont gardés tels quels."
      : 'Article ouvert.', raw ? 8000 : 3500);
  }

  function hasContent() {
    return !!(els.title.value.trim() || els.content.textContent.trim() || els.content.querySelector('img'));
  }

  /* ---------- Catégories ---------- */

  function sortedTree(cats) {
    const byParent = new Map();
    for (const c of cats) {
      const p = cats.some(x => x.id === c.parent) ? c.parent : 0;
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(c);
    }
    const out = [];
    (function visit(parent, depth) {
      const list = (byParent.get(parent) || []).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      for (const c of list) { out.push({ ...c, depth }); if (depth < 10) visit(c.id, depth + 1); }
    })(0, 0);
    return out;
  }

  function renderCategories() {
    const filter = els.catFilter.value.trim().toLowerCase();
    // on retire les catégories cochées qui n'existent plus sur le site
    const ids = new Set(state.categories.map(c => c.id));
    for (const id of Array.from(state.selectedCats)) if (!ids.has(id)) state.selectedCats.delete(id);
    els.catList.textContent = '';
    const tree = sortedTree(state.categories);
    for (const c of tree) {
      if (filter && !c.name.toLowerCase().includes(filter)) continue;
      const label = document.createElement('label');
      label.style.paddingLeft = (6 + (filter ? 0 : c.depth * 16)) + 'px';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.selectedCats.has(c.id);
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedCats.add(c.id); else state.selectedCats.delete(c.id);
        renderChosen();
        markChanged();
      });
      const span = document.createElement('span');
      span.textContent = c.name;
      label.append(cb, span);
      els.catList.append(label);
    }
    if (!tree.length) els.catList.textContent = 'Aucune catégorie sur le site.';
    renderChosen();
    $('cat-hint').textContent = 'Liste mise à jour à la connexion (' + timeNow() + ').';
  }
  els.catFilter.addEventListener('input', renderCategories);

  function renderChosen() {
    const el = $('cat-chosen');
    const names = state.categories.filter(c => state.selectedCats.has(c.id)).map(c => c.name);
    el.textContent = '';
    if (!names.length) { el.textContent = 'Aucune catégorie choisie.'; return; }
    el.append('Choisies : ');
    const b = document.createElement('b');
    b.textContent = names.join(', ');
    el.append(b);
  }

  /* ---------- Mise en forme ---------- */

  document.execCommand('defaultParagraphSeparator', false, 'p');

  function selectionInContent() {
    const sel = window.getSelection();
    if (!sel.rangeCount) return null;
    const node = sel.getRangeAt(0).commonAncestorContainer;
    return els.content.contains(node) ? sel : null;
  }

  function currentBlock() {
    const sel = selectionInContent();
    if (!sel) return null;
    let n = sel.anchorNode;
    while (n && n !== els.content) {
      if (n.nodeType === 1 && /^(P|H[1-6]|LI|DIV|FIGCAPTION)$/.test(n.tagName)) return n;
      n = n.parentNode;
    }
    return null;
  }

  function inFigure() {
    const sel = selectionInContent();
    if (!sel) return false;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode);
    return !!(n && n.closest && n.closest('figure'));
  }

  function ensureParagraph() {
    if (!els.content.firstChild) {
      els.content.innerHTML = '<p><br></p>';
      const r = document.createRange();
      r.setStart(els.content.firstChild, 0);
      r.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    }
  }

  els.content.addEventListener('focus', ensureParagraph);
  els.content.addEventListener('blur', () => {
    if (els.content.innerHTML === '<p><br></p>') els.content.innerHTML = '';
  });

  function refreshToolbar() {
    const b = currentBlock();
    if (b) {
      const t = b.tagName.toLowerCase();
      els.blockType.value = /^h[2-6]$/.test(t) ? t : 'p';
    }
    document.querySelectorAll('.toolbar [data-cmd]').forEach(btn => {
      const cmd = btn.dataset.cmd;
      if (cmd === 'undo' || cmd === 'redo') return;
      let on = false;
      try { on = selectionInContent() ? document.queryCommandState(cmd) : false; } catch { on = false; }
      btn.classList.toggle('active', on);
    });
    $('quote-btn').classList.toggle('active', !!currentQuote());
    $('box-btn').classList.toggle('active', !!currentBox());
  }

  /** Élément le plus proche du curseur correspondant au sélecteur, dans l'article. */
  function closestAtCaret(selector) {
    const sel = selectionInContent();
    if (!sel) return null;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode);
    return n && n.closest ? n.closest(selector) : null;
  }
  function currentBox() { return closestAtCaret('section.pk-box'); }

  /**
   * Dans un encadré ou une colonne, Chromium place parfois une liste dans un paragraphe (<p><ul>…</ul></p>) :
   * on remet les éléments à plat, sans déplacer le curseur.
   */
  function fixNesting() {
    for (const p of Array.from(els.content.querySelectorAll('section.pk-box p, .pk-col-text p'))) {
      if (!Array.from(p.children).some(c => /^(P|UL|OL|H[1-6]|BLOCKQUOTE|DIV|SECTION)$/.test(c.tagName))) continue;
      const out = [];
      let run = null;
      for (const n of Array.from(p.childNodes)) {
        if (n.nodeType === 1 && /^(P|UL|OL|H[1-6]|BLOCKQUOTE|DIV|SECTION)$/.test(n.tagName)) { run = null; out.push(n); }
        else if (n.nodeType === 3 && !n.nodeValue.trim() && !run) continue;
        else { if (!run) { run = document.createElement('p'); out.push(run); } run.append(n); }
      }
      p.replaceWith(...out);
    }
  }
  function inColumns() { return !!closestAtCaret('.pk-cols'); }

  function currentQuote() {
    const sel = selectionInContent();
    if (!sel) return null;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode);
    return n && n.closest ? n.closest('blockquote') : null;
  }

  /* ---------- Citation et séparateur ---------- */

  function placeCaret(node, atEnd) {
    const r = document.createRange();
    r.selectNodeContents(node);
    r.collapse(!atEnd);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }

  /** Blocs de premier niveau touchés par la sélection. */
  function selectedTopBlocks() {
    const sel = selectionInContent();
    if (!sel) return [];
    const top = (n) => { while (n && n.parentNode !== els.content) n = n.parentNode; return n; };
    const r = sel.getRangeAt(0);
    const first = top(r.startContainer), last = top(r.endContainer);
    if (!first) return [];
    const out = [];
    for (let n = first; n; n = n.nextSibling) { out.push(n); if (n === last) break; }
    return out;
  }

  $('quote-btn').addEventListener('click', () => {
    els.content.focus();
    if (inFigure()) return;
    if (currentBox() || inColumns()) return toast('La citation n’est pas possible dans un encadré ni à côté d’une image.');
    const q = currentQuote();
    if (q) {
      // Sortir de la citation : ses paragraphes redeviennent du texte normal
      const frag = document.createDocumentFragment();
      for (const n of Array.from(q.childNodes)) {
        if (n.nodeType === 1 && /^(P|H[2-6]|UL|OL)$/.test(n.tagName)) frag.append(n);
        else if (n.nodeType === 1 && n.tagName === 'CITE') { const p = document.createElement('p'); p.append(...n.childNodes); frag.append(p); }
        else if (n.textContent.trim()) { const p = document.createElement('p'); p.append(n); frag.append(p); }
      }
      const firstP = frag.firstChild;
      q.replaceWith(frag);
      if (firstP) placeCaret(firstP, true);
    } else {
      let b = currentBlock();
      if (b && b.tagName === 'LI') document.execCommand(b.parentNode.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList', false, null);
      ensureParagraph();
      const blocks = selectedTopBlocks().filter(n => !(n.nodeType === 1 && /^(FIGURE|HR|BLOCKQUOTE|UL|OL|SECTION)$/.test(n.tagName)) && !(n.nodeType === 1 && n.isContentEditable === false));
      if (!blocks.length) return;
      const quote = document.createElement('blockquote');
      blocks[0].before(quote);
      let lastP = null;
      for (const n of blocks) {
        let p = n;
        if (n.nodeType !== 1 || n.tagName !== 'P') { p = document.createElement('p'); p.append(...(n.nodeType === 1 ? n.childNodes : [n.cloneNode()])); n.remove(); }
        quote.append(p);
        lastP = p;
      }
      if (!quote.nextSibling) quote.after(el('p', {}, el('br')));
      placeCaret(lastP, true);
    }
    refreshToolbar();
    markChanged();
  });

  // Entrée sur une ligne vide dans une citation : on en sort (comme dans WordPress)
  els.content.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const q = currentQuote();
    const b = currentBlock();
    if (!q || !b || b === q || !q.contains(b) || b.textContent.trim()) return;
    e.preventDefault();
    const p = el('p', {}, el('br'));
    // les lignes après la ligne vide sortent aussi de la citation
    const after = [];
    for (let n = b.nextSibling; n; n = n.nextSibling) after.push(n);
    b.remove();
    q.after(p);
    if (after.length) { const q2 = document.createElement('blockquote'); q2.append(...after); p.after(q2); }
    if (!q.textContent.trim()) q.remove();
    placeCaret(p, false);
    refreshToolbar();
    markChanged();
  });

  /* ---------- Encadré coloré (bloc « Bannière » de WordPress) ---------- */

  $('box-btn').addEventListener('click', () => {
    els.content.focus();
    if (inFigure()) return;
    if (inColumns()) return toast('L’encadré n’est pas possible à côté d’une image.');
    if (currentQuote()) return toast('L’encadré n’est pas possible dans une citation.');
    const box = currentBox();
    if (box) {
      // Sortir de l'encadré : son contenu redevient du texte normal
      const kids = Array.from(box.childNodes);
      box.replaceWith(...kids);
      const last = kids.filter(n => n.nodeType === 1).pop();
      if (last) placeCaret(last, true);
    } else {
      ensureParagraph();
      const blocks = selectedTopBlocks().filter(n => n.nodeType !== 1 || (/^(P|H[2-6]|UL|OL|DIV)$/.test(n.tagName) && n.isContentEditable !== false && !n.className));
      if (!blocks.length) {
        // curseur sur une image, une vidéo… : encadré vide juste après
        const p = el('p', {}, el('br'));
        insertBlock(el('section', { className: 'pk-box' }, p));
        placeCaret(p, false);
      } else {
        const sec = el('section', { className: 'pk-box' });
        blocks[0].before(sec);
        for (const n of blocks) {
          if (n.nodeType === 1 && n.tagName !== 'DIV') sec.append(n);
          else { const p = el('p'); p.append(...(n.nodeType === 1 ? n.childNodes : [n])); if (n.nodeType === 1) n.remove(); sec.append(p); }
        }
        if (!sec.nextSibling) sec.after(el('p', {}, el('br')));
        placeCaret(sec.lastElementChild || sec, true);
      }
    }
    refreshToolbar();
    markChanged();
  });

  // Entrée sur une ligne vide à la fin d'un encadré : on en sort
  els.content.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const box = currentBox();
    const b = currentBlock();
    if (!box || !b || b.parentNode !== box || b.textContent.trim() || b.querySelector('img')) return;
    e.preventDefault();
    const p = el('p', {}, el('br'));
    const after = [];
    for (let n = b.nextSibling; n; n = n.nextSibling) after.push(n);
    b.remove();
    box.after(p);
    if (after.length && after.some(n => n.textContent.trim())) { const b2 = el('section', { className: 'pk-box' }); b2.append(...after); p.after(b2); }
    if (!box.textContent.trim()) box.remove();
    placeCaret(p, false);
    refreshToolbar();
    markChanged();
  });

  $('sep-btn').addEventListener('click', () => {
    els.content.focus();
    if (inFigure()) return;
    if (currentBox() || inColumns()) return toast('Le séparateur n’est pas possible ici.');
    document.execCommand('insertHorizontalRule', false, null);
    markChanged();
  });
  document.addEventListener('selectionchange', refreshToolbar);

  // Empêche les boutons de voler la sélection
  document.querySelector('.toolbar').addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });

  document.querySelectorAll('.toolbar [data-cmd]').forEach(btn => {
    btn.addEventListener('click', () => {
      els.content.focus();
      if (inFigure() && btn.dataset.cmd.startsWith('insert')) return;
      document.execCommand(btn.dataset.cmd, false, null);
      fixNesting();
      refreshToolbar();
      markChanged();
    });
  });

  els.blockType.addEventListener('change', () => {
    els.content.focus();
    if (!inFigure()) {
      // Si on est dans une liste, on la défait d'abord pour faire un vrai titre
      const b = currentBlock();
      if (b && b.tagName === 'LI' && els.blockType.value !== 'p') {
        document.execCommand(b.parentNode.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList', false, null);
      }
      document.execCommand('formatBlock', false, '<' + els.blockType.value + '>');
      markChanged();
    }
    refreshToolbar();
  });

  /* ---------- Liens ---------- */

  let savedRange = null;
  const linkDialog = $('link-dialog');
  const linkUrl = $('link-url');

  function currentLink() {
    const sel = selectionInContent();
    if (!sel) return null;
    let n = sel.anchorNode;
    while (n && n !== els.content) { if (n.nodeType === 1 && n.tagName === 'A') return n; n = n.parentNode; }
    return null;
  }

  function openLinkDialog() {
    const sel = selectionInContent();
    if (!sel) { els.content.focus(); return toast('Placez d’abord le curseur dans le texte.'); }
    const a = currentLink();
    if (sel.isCollapsed && !a) return toast('Sélectionnez d’abord les mots qui deviendront un lien.');
    savedRange = sel.getRangeAt(0).cloneRange();
    linkUrl.value = a ? a.getAttribute('href') : '';
    $('link-remove').hidden = !a;
    showError($('link-error'), '');
    linkDialog.showModal();
    linkUrl.focus();
    linkUrl.select();
  }

  function restoreRange() {
    els.content.focus();
    if (!savedRange) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }

  $('link-btn').addEventListener('click', openLinkDialog);
  $('link-cancel').addEventListener('click', () => { linkDialog.close(); restoreRange(); });
  $('link-remove').addEventListener('click', () => {
    linkDialog.close();
    restoreRange();
    const a = currentLink();
    if (a) {
      const r = document.createRange(); r.selectNodeContents(a);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    document.execCommand('unlink', false, null);
    markChanged();
  });
  $('link-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const href = G.safeHref(linkUrl.value) || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(linkUrl.value.trim()) ? 'mailto:' + linkUrl.value.trim() : null)
      || (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(linkUrl.value.trim()) ? 'https://' + linkUrl.value.trim() : null);
    if (!href) return showError($('link-error'), "L'adresse doit commencer par https://, http:// ou mailto:");
    linkDialog.close();
    restoreRange();
    const a = currentLink();
    if (a && window.getSelection().isCollapsed) a.setAttribute('href', href);
    else document.execCommand('createLink', false, href);
    markChanged();
  });

  /* ---------- Raccourcis ---------- */

  els.content.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openLinkDialog(); }
    if (mod && e.key.toLowerCase() === 'u') { e.preventDefault(); } // pas de souligné : non pris en charge par le site
  });
  els.title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); els.content.focus(); }
  });

  /* ---------- Collage (Word, Google Docs, pages web) ---------- */

  els.content.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    if (!cd) return;
    const files = Array.from(cd.files || []).filter(f => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      files.forEach(insertImageFile);
      return;
    }
    e.preventDefault();
    const html = cd.getData('text/html');
    let clean;
    if (html) {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      clean = G.toEditorHtml(G.parseBlocks(tpl.content, { allowImages: false }));
    }
    if (!clean) {
      const text = cd.getData('text/plain');
      if (!text) return;
      clean = text.split(/\r?\n\s*\r?\n/).map(p => '<p>' + G.escapeText(p).replace(/\r?\n/g, '<br>') + '</p>').join('');
    }
    // Un seul paragraphe : on l'insère dans la ligne en cours, sans créer de bloc
    const single = /^<p>((?:(?!<\/?p>).)*)<\/p>$/s.exec(clean);
    document.execCommand('insertHTML', false, single ? single[1] : clean);
    markChanged();
  });

  /* ---------- Images ---------- */

  $('image-btn').addEventListener('click', () => { els.imageInput.value = ''; els.imageInput.click(); });
  els.imageInput.addEventListener('change', () => {
    Array.from(els.imageInput.files || []).forEach(insertImageFile);
  });

  els.content.addEventListener('dragover', (e) => {
    if (Array.from(e.dataTransfer.items || []).some(i => i.kind === 'file')) e.preventDefault();
  });
  els.content.addEventListener('drop', (e) => {
    const files = Array.from(e.dataTransfer.files || []).filter(f => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if (!files.length) return;
    e.preventDefault();
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (r && els.content.contains(r.startContainer)) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
    }
    files.forEach(insertImageFile);
  });

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault()); // évite d'ouvrir l'image dans la fenêtre

  function insertionPoint() {
    // Insère l'image après le bloc où se trouve le curseur (ou à la fin)
    const b = currentBlock();
    let block = b;
    while (block && block.parentNode !== els.content) block = block.parentNode;
    return block || null;
  }

  async function downscaleIfNeeded(file) {
    // Les photos de téléphone très grandes sont réduites à 2560 px (WordPress le ferait de toute façon).
    if (file.type !== 'image/jpeg') return { bytes: await file.arrayBuffer(), type: file.type };
    try {
      const bmp = await createImageBitmap(file);
      const max = 2560;
      if (Math.max(bmp.width, bmp.height) <= max) { bmp.close(); return { bytes: await file.arrayBuffer(), type: file.type }; }
      const k = max / Math.max(bmp.width, bmp.height);
      const canvas = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close();
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
      return { bytes: await blob.arrayBuffer(), type: 'image/jpeg', blob };
    } catch {
      return { bytes: await file.arrayBuffer(), type: file.type };
    }
  }

  const isHeic = (file) => /^image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name || '');

  /** Prépare une image pour l'envoi : photos HEIC (iPhone) converties en JPEG, très grandes photos réduites. */
  async function prepareImage(file) {
    if (isHeic(file)) {
      const r = await api.decodeHeic(await file.arrayBuffer());
      if (!r.ok) throw new Error(r.error);
      const { width, height, data } = r.value;
      const src = new OffscreenCanvas(width, height);
      src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height), 0, 0);
      const k = Math.min(1, 2560 / Math.max(width, height));
      let canvas = src;
      if (k < 1) {
        canvas = new OffscreenCanvas(Math.round(width * k), Math.round(height * k));
        canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
      }
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
      return { bytes: await blob.arrayBuffer(), type: 'image/jpeg', name: (file.name || 'photo').replace(/\.(heic|heif)$/i, '') + '.jpg', blob };
    }
    const d = await downscaleIfNeeded(file);
    return { bytes: d.bytes, type: d.type || file.type, name: file.name || 'image.jpg', blob: d.blob || file };
  }

  /**
   * Envoie l'image dans la médiathèque. Sans connexion, la garde sur l'ordinateur
   * (elle partira avec l'article) : renvoie alors { pending, url }.
   */
  async function uploadOrQueue(img) {
    const r = await call(api.upload, { bytes: img.bytes, filename: img.name, mimeType: img.type });
    if (r.ok) return { id: r.value.id, url: r.value.url };
    if (r.code !== 'network') throw new Error(r.error);
    const p = await api.pendingSave({ bytes: img.bytes, filename: img.name, mimeType: img.type });
    if (!p.ok) throw new Error(p.error);
    setOffline(true);
    return { pending: p.value, url: URL.createObjectURL(img.blob) };
  }

  function el(tag, props, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'dataset') Object.assign(e.dataset, v);
      else if (k === 'text') e.textContent = v;
      else e[k] = v;
    }
    e.append(...children);
    return e;
  }

  function pendingBadge() { return el('span', { className: 'pending-badge', text: 'En attente d’envoi' }); }

  function altInput(value) {
    return el('input', {
      type: 'text', className: 'alt-input', value: value || '', spellcheck: true,
      placeholder: 'Description de l’image pour les personnes malvoyantes (conseillé)',
      title: 'Texte alternatif : décrit l’image à ceux qui ne la voient pas (lecteurs d’écran, moteurs de recherche).'
    });
  }

  function buildFigure({ id, pending, url, caption, alt }) {
    const fig = el('figure', { contentEditable: 'false' });
    if (pending) fig.dataset.pending = pending; else fig.dataset.wpId = String(id);
    const img = el('img', { src: url, alt: alt || '' });
    const cap = el('figcaption', { contentEditable: 'true' });
    if (caption) cap.innerHTML = caption;
    const rm = el('button', { type: 'button', className: 'remove-img', text: 'Retirer' });
    const star = el('button', { type: 'button', className: 'feature-img', text: '★ À la une', title: 'Utiliser comme image mise en avant' });
    fig.append(img, cap, altInput(alt), star, rm);
    if (pending) fig.append(pendingBadge());
    return fig;
  }

  function uploadingFigure(text, previewUrl) {
    const ph = el('figure', { className: 'uploading', contentEditable: 'false' });
    if (previewUrl) ph.append(el('img', { src: previewUrl, alt: '' }));
    ph.append(el('div', { className: 'progress', text }));
    return ph;
  }

  function insertBlock(node) {
    const after = insertionPoint();
    if (after) after.after(node); else els.content.append(node);
    // un paragraphe après le bloc pour pouvoir continuer à écrire
    if (!node.nextSibling) node.after(el('p', {}, el('br')));
    return node;
  }

  async function insertImageFile(file) {
    if (!state.session || !state.session.user.canUpload) return toast("Votre compte ne permet pas d'envoyer des images.");
    const blobUrl = isHeic(file) ? null : URL.createObjectURL(file);
    const ph = insertBlock(uploadingFigure(isHeic(file) ? 'Conversion de la photo HEIC…' : 'Envoi de l’image dans la médiathèque du site…', blobUrl));
    state.uploads++;
    updateStatus();
    try {
      const img = await prepareImage(file);
      const progress = ph.querySelector('.progress');
      if (progress) progress.textContent = 'Envoi de l’image dans la médiathèque du site…';
      const media = await uploadOrQueue(img);
      ph.replaceWith(buildFigure(media));
      toast(media.pending ? "Pas de connexion : l'image est gardée sur l'ordinateur et partira avec l'article." : 'Image ajoutée à la médiathèque du site.');
      markChanged();
    } catch (err) {
      ph.remove();
      toast('Image non envoyée : ' + err.message, 7000);
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      state.uploads--;
      updateStatus();
    }
  }

  /* ---------- Galerie ---------- */

  function galleryItem({ id, pending, url, alt }) {
    const f = el('figure', {});
    if (pending) f.dataset.pending = pending; else f.dataset.wpId = String(id);
    f.append(el('img', { src: url, alt: alt || '' }), el('button', { type: 'button', className: 'remove-item', text: '✕', title: 'Retirer cette photo' }));
    if (pending) f.append(pendingBadge());
    return f;
  }

  function buildGallery(images) {
    const g = el('figure', { className: 'pk-gallery', contentEditable: 'false' });
    const grid = el('div', { className: 'pk-gallery-grid' });
    for (const im of images || []) grid.append(galleryItem(im));
    const actions = el('div', { className: 'gallery-actions' },
      el('button', { type: 'button', className: 'add-gallery', text: '+ Ajouter des photos' }),
      el('button', { type: 'button', className: 'remove-gallery ghost', text: 'Retirer la galerie' }));
    g.append(grid, actions);
    return g;
  }

  let galleryTarget = null;
  $('gallery-btn').addEventListener('click', () => {
    if (!state.session || !state.session.user.canUpload) return toast("Votre compte ne permet pas d'envoyer des images.");
    galleryTarget = null;
    $('gallery-input').value = '';
    $('gallery-input').click();
  });
  $('gallery-input').addEventListener('change', () => {
    const files = Array.from($('gallery-input').files || []);
    if (!files.length) return;
    let g = galleryTarget && els.content.contains(galleryTarget) ? galleryTarget : null;
    if (!g) g = insertBlock(buildGallery([]));
    files.forEach(f => addToGallery(g, f));
  });

  async function addToGallery(g, file) {
    const grid = g.querySelector('.pk-gallery-grid');
    const blobUrl = isHeic(file) ? null : URL.createObjectURL(file);
    const ph = uploadingFigure('…', blobUrl);
    grid.append(ph);
    state.uploads++;
    updateStatus();
    try {
      const media = await uploadOrQueue(await prepareImage(file));
      ph.replaceWith(galleryItem(media));
      markChanged();
    } catch (err) {
      ph.remove();
      toast('Photo non envoyée : ' + err.message, 7000);
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      state.uploads--;
      updateStatus();
      if (!grid.children.length && !state.uploads) { g.remove(); markChanged(); }
    }
  }

  /* ---------- Image à côté du texte (deux colonnes) ---------- */

  function columnsFigure(media) {
    const fig = buildFigure(media);
    fig.querySelectorAll('.remove-img').forEach(n => n.remove()); // on retire le bloc entier
    return fig;
  }

  function buildColumns({ image, imageRight, blocks }, placeholder) {
    const wrap = el('div', { className: 'pk-cols' + (imageRight ? ' pk-image-right' : ''), contentEditable: 'false' });
    const imgCol = el('div', { className: 'pk-col-image' }, placeholder || columnsFigure(image));
    const text = el('div', { className: 'pk-col-text', contentEditable: 'true' });
    text.innerHTML = G.toEditorHtml(blocks || []) || '<p><br></p>';
    const actions = el('div', { className: 'cols-actions' },
      el('button', { type: 'button', className: 'swap-cols', text: '⇆ Mettre l’image ' + (imageRight ? 'à gauche' : 'à droite') }),
      el('button', { type: 'button', className: 'remove-cols ghost', text: 'Retirer l’image (garder le texte)' }));
    wrap.append(imgCol, text, actions);
    return wrap;
  }

  $('cols-btn').addEventListener('click', () => {
    if (!state.session || !state.session.user.canUpload) return toast("Votre compte ne permet pas d'envoyer des images.");
    $('cols-input').value = '';
    $('cols-input').click();
  });
  $('cols-input').addEventListener('change', async () => {
    const file = ($('cols-input').files || [])[0];
    if (!file) return;
    const blobUrl = isHeic(file) ? null : URL.createObjectURL(file);
    const ph = uploadingFigure(isHeic(file) ? 'Conversion de la photo HEIC…' : 'Envoi de l’image dans la médiathèque du site…', blobUrl);
    const block = insertBlock(buildColumns({ blocks: [] }, ph));
    const textP = block.querySelector('.pk-col-text p');
    if (textP) { block.querySelector('.pk-col-text').focus(); placeCaret(textP, false); }
    state.uploads++;
    updateStatus();
    try {
      const img = await prepareImage(file);
      const progress = ph.querySelector('.progress');
      if (progress) progress.textContent = 'Envoi de l’image dans la médiathèque du site…';
      const media = await uploadOrQueue(img);
      ph.replaceWith(columnsFigure(media));
      toast(media.pending ? "Pas de connexion : l'image est gardée sur l'ordinateur et partira avec l'article." : 'Image ajoutée. Écrivez le texte à côté.');
      markChanged();
    } catch (err) {
      ph.replaceWith(el('p', { className: 'cols-missing', text: 'Image non envoyée' }));
      toast('Image non envoyée : ' + err.message, 7000);
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      state.uploads--;
      updateStatus();
    }
  });

  /* ---------- Vidéo YouTube ---------- */

  function buildEmbed(url, caption) {
    const id = G.youtubeId(url);
    const f = el('figure', { className: 'pk-embed', contentEditable: 'false' });
    f.dataset.url = url;
    const thumb = el('div', { className: 'thumb' },
      el('img', { src: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', alt: '' }),
      el('span', { className: 'play', text: '▶ Vidéo YouTube' }));
    const cap = el('figcaption', { contentEditable: 'true' });
    if (caption) cap.innerHTML = caption;
    f.append(thumb, cap, el('button', { type: 'button', className: 'block-btn remove-block', text: 'Retirer' }));
    return f;
  }

  let videoRange = null;
  const videoDialog = $('video-dialog');
  $('video-btn').addEventListener('click', () => {
    const sel = selectionInContent();
    videoRange = sel ? sel.getRangeAt(0).cloneRange() : null;
    $('video-url').value = '';
    showError($('video-error'), '');
    videoDialog.showModal();
    $('video-url').focus();
  });
  $('video-cancel').addEventListener('click', () => videoDialog.close());
  $('video-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = $('video-url').value.trim();
    const id = G.youtubeId(raw) || G.youtubeId('https://' + raw);
    if (!id) return showError($('video-error'), "Ce n'est pas une adresse de vidéo YouTube.");
    videoDialog.close();
    els.content.focus();
    if (videoRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(videoRange); }
    insertBlock(buildEmbed('https://www.youtube.com/watch?v=' + id, ''));
    markChanged();
  });

  /* ---------- Éléments ajoutés dans WordPress (gardés tels quels) ---------- */

  const BLOCK_NAMES = {
    'core/columns': 'colonnes', 'core/table': 'tableau', 'core/buttons': 'boutons', 'core/cover': 'bannière',
    'core/embed': 'contenu intégré', 'core/html': 'HTML personnalisé', 'core/shortcode': 'code court',
    'core/group': 'groupe', 'core/media-text': 'média et texte', 'core/file': 'fichier', 'core/audio': 'audio',
    'core/video': 'vidéo', 'core/pullquote': 'exergue', 'core/spacer': 'espacement', 'core/details': 'détails',
    'core/image': 'image', 'core/paragraph': 'paragraphe mis en forme', 'core/heading': 'titre mis en forme',
    'core/list': 'liste mise en forme', 'core/quote': 'citation', 'core/gallery': 'galerie'
  };

  function buildRaw(raw, name) {
    const d = el('div', { className: 'pk-raw', contentEditable: 'false' });
    d.dataset.raw = raw;
    const kind = BLOCK_NAMES[name] || (name ? name.replace(/^core\//, '') : 'élément');
    // aperçu en texte seulement (jamais interprété comme HTML)
    const text = parseHtml(raw.replace(/<!--[\s\S]*?-->/g, ' ')).textContent.replace(/\s+/g, ' ').trim();
    d.append(
      el('p', { className: 'raw-label', text: 'Élément « ' + kind + ' » ajouté dans WordPress : gardé tel quel, modifiable seulement dans WordPress.' }),
      el('div', { className: 'raw-preview', text: text.slice(0, 300) || '(sans texte)' }),
      el('button', { type: 'button', className: 'block-btn remove-block', text: 'Retirer' }));
    return d;
  }

  /* Après relecture de la sauvegarde locale : champs, badges et images en attente. */
  async function hydrateEditor() {
    els.content.querySelectorAll('figure[data-wp-id], figure[data-pending]').forEach(fig => {
      if (fig.closest('.pk-gallery')) return;
      const img = fig.querySelector('img');
      let input = fig.querySelector('.alt-input');
      if (!input) { input = altInput(''); fig.querySelector('.feature-img') ? fig.insertBefore(input, fig.querySelector('.feature-img')) : fig.append(input); }
      input.value = (img && img.getAttribute('alt')) || '';
    });
    for (const node of Array.from(els.content.querySelectorAll('[data-pending]'))) {
      const r = await api.pendingRead(node.dataset.pending);
      const img = node.querySelector('img');
      if (r.ok && img) img.src = URL.createObjectURL(new Blob([r.value.bytes], { type: r.value.mimeType || 'image/jpeg' }));
      else if (!r.ok) { node.remove(); toast("Une image en attente d'envoi a été perdue sur cet ordinateur : ajoutez-la à nouveau.", 7000); }
    }
    if (state.featured && state.featured.pending) {
      const r = await api.pendingRead(state.featured.pending);
      if (r.ok) { state.featured.url = URL.createObjectURL(new Blob([r.value.bytes], { type: r.value.mimeType || 'image/jpeg' })); renderFeatured(); }
      else { state.featured = null; renderFeatured(); }
    }
  }

  function pendingKeys() {
    const keys = Array.from(els.content.querySelectorAll('[data-pending]')).map(n => n.dataset.pending);
    if (state.featured && state.featured.pending) keys.push(state.featured.pending);
    return keys;
  }
  function cleanupPending() { api.pendingGc(pendingKeys()); }

  els.content.addEventListener('input', (e) => {
    // texte alternatif : recopié sur l'image
    if (e.target.classList && e.target.classList.contains('alt-input')) {
      const img = e.target.closest('figure').querySelector('img');
      if (img) img.setAttribute('alt', e.target.value);
    }
  });
  els.content.addEventListener('keydown', (e) => {
    if (e.target.classList && e.target.classList.contains('alt-input') && e.key === 'Enter') e.preventDefault();
  }, true);

  els.content.addEventListener('click', (e) => {
    const star = e.target.closest('.feature-img');
    if (star) {
      e.preventDefault();
      const fig = star.closest('figure');
      const url = fig.querySelector('img').getAttribute('src');
      setFeatured(fig.dataset.pending ? { pending: fig.dataset.pending, url } : { id: Number(fig.dataset.wpId), url });
      toast('Image mise en avant choisie.');
      return;
    }
    const rm = e.target.closest('.remove-img');
    if (rm) {
      e.preventDefault();
      rm.closest('figure').remove();
      markChanged();
      toast("Image retirée de l'article (elle reste dans la médiathèque du site).");
      return;
    }
    const rmItem = e.target.closest('.remove-item');
    if (rmItem) {
      e.preventDefault();
      const g = rmItem.closest('.pk-gallery');
      rmItem.closest('figure').remove();
      if (!g.querySelector('.pk-gallery-grid figure')) g.remove();
      markChanged();
      return;
    }
    const add = e.target.closest('.add-gallery');
    if (add) {
      e.preventDefault();
      galleryTarget = add.closest('.pk-gallery');
      $('gallery-input').value = '';
      $('gallery-input').click();
      return;
    }
    const swap = e.target.closest('.swap-cols');
    if (swap) {
      e.preventDefault();
      const c = swap.closest('.pk-cols');
      const right = c.classList.toggle('pk-image-right');
      swap.textContent = '⇆ Mettre l’image ' + (right ? 'à gauche' : 'à droite');
      markChanged();
      return;
    }
    const rmCols = e.target.closest('.remove-cols');
    if (rmCols) {
      e.preventDefault();
      const c = rmCols.closest('.pk-cols');
      const text = c.querySelector('.pk-col-text');
      // le texte est gardé dans l'article, seule l'image s'en va
      const kids = text ? Array.from(text.childNodes).filter(n => n.textContent.trim()) : [];
      c.replaceWith(...kids);
      markChanged();
      toast("Image retirée (elle reste dans la médiathèque du site) ; le texte est gardé.");
      return;
    }
    const rmBlock = e.target.closest('.remove-block, .remove-gallery');
    if (rmBlock) {
      e.preventDefault();
      rmBlock.closest('.pk-embed, .pk-gallery, .pk-raw').remove();
      markChanged();
    }
  });

  /* ---------- Image mise en avant ---------- */

  const featuredImg = $('featured-img');

  function renderFeatured() {
    const f = state.featured;
    featuredImg.hidden = !f;
    if (f && f.url) featuredImg.src = f.url; else featuredImg.removeAttribute('src');
    $('featured-empty').hidden = !!f;
    $('featured-remove').hidden = !f;
    $('featured-btn').textContent = f ? 'Changer' : 'Choisir une image';
    els.content.querySelectorAll('figure[data-wp-id]').forEach(fig => {
      fig.classList.toggle('is-featured', !!f && Number(fig.dataset.wpId) === f.id);
    });
    els.content.querySelectorAll('figure[data-pending]').forEach(fig => {
      fig.classList.toggle('is-featured', !!f && fig.dataset.pending === f.pending);
    });
  }

  function setFeatured(f) {
    state.featured = f;
    renderFeatured();
    markChanged();
  }

  $('featured-btn').addEventListener('click', () => {
    if (!state.session || !state.session.user.canUpload) return toast("Votre compte ne permet pas d'envoyer des images.");
    $('featured-input').value = '';
    $('featured-input').click();
  });
  $('featured-remove').addEventListener('click', () => { setFeatured(null); toast("L'article n'a plus d'image mise en avant."); });
  $('featured-input').addEventListener('change', async () => {
    const file = ($('featured-input').files || [])[0];
    if (!file) return;
    const box = $('featured-box');
    const blobUrl = isHeic(file) ? null : URL.createObjectURL(file);
    if (blobUrl) { featuredImg.src = blobUrl; featuredImg.hidden = false; $('featured-empty').hidden = true; }
    box.classList.add('uploading');
    state.uploads++;
    updateStatus();
    try {
      const media = await uploadOrQueue(await prepareImage(file));
      setFeatured(media);
      toast(media.pending ? "Pas de connexion : l'image est gardée sur l'ordinateur et partira avec l'article." : 'Image mise en avant ajoutée à la médiathèque du site.');
    } catch (err) {
      renderFeatured();
      toast('Image non envoyée : ' + err.message, 7000);
    } finally {
      box.classList.remove('uploading');
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      state.uploads--;
      updateStatus();
    }
  });

  /* ---------- Sauvegarde locale ---------- */

  let localTimer;
  function markChanged() {
    state.dirty = true;
    updateStatus();
    updateCounter();
    clearTimeout(localTimer);
    localTimer = setTimeout(saveLocalNow, 600);
  }

  function saveLocalNow() {
    if (!state.session) return;
    try {
      localStorage.setItem(draftKey(), JSON.stringify({
        title: els.title.value,
        html: els.content.innerHTML,
        categories: Array.from(state.selectedCats),
        featured: state.featured,
        postId: state.postId,
        editUrl: state.editUrl,
        siteStatus: state.siteStatus,
        forReview: state.forReview,
        sendQueued: state.sendQueued,
        dirty: state.dirty,
        at: Date.now()
      }));
      els.localStatus.textContent = 'Gardé sur cet ordinateur à ' + timeNow() + '.';
    } catch {
      els.localStatus.textContent = "Impossible de garder le texte sur cet ordinateur.";
    }
  }

  function restoreLocal() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch { d = null; }
    els.title.value = (d && d.title) || '';
    // les adresses blob: d'une session précédente ne sont plus valables (rechargées par hydrateEditor)
    els.content.innerHTML = ((d && d.html) || '').replace(/ src="blob:[^"]*"/g, '');
    els.content.querySelectorAll('figure.uploading').forEach(f => f.remove());
    state.selectedCats = new Set((d && d.categories) || []);
    state.featured = (d && d.featured) || null;
    if (state.featured && state.featured.pending) state.featured.url = '';
    renderFeatured();
    state.postId = (d && d.postId) || null;
    state.editUrl = (d && d.editUrl) || null;
    state.siteStatus = (d && d.siteStatus) || (state.postId ? 'draft' : null);
    state.forReview = !!(d && d.forReview);
    state.sendQueued = !!(d && d.sendQueued);
    state.dirty = !!(d && d.dirty);
    if (d && (d.title || d.html)) toast('Votre dernier article a été retrouvé.');
    updateStatus();
    updateCounter();
    hydrateEditor().then(cleanupPending);
  }

  els.title.addEventListener('input', markChanged);
  els.content.addEventListener('input', fixNesting);
  els.content.addEventListener('input', markChanged);
  els.ready.addEventListener('change', () => { state.forReview = els.ready.checked; markChanged(); });

  /* ---------- Compteur de mots ---------- */

  function articleText() {
    const clone = els.content.cloneNode(true);
    clone.querySelectorAll('button, input, .pk-raw, .progress, .pending-badge, .play').forEach(n => n.remove());
    clone.querySelectorAll('p, h2, h3, h4, h5, h6, li, figcaption, blockquote, div').forEach(n => n.append(' '));
    return clone.textContent;
  }
  let counterTimer;
  function updateCounter() {
    clearTimeout(counterTimer);
    counterTimer = setTimeout(() => {
      const text = articleText();
      const words = (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
      const chars = text.replace(/\s+/g, ' ').trim().length;
      const min = Math.max(1, Math.round(words / 230));
      els.counter.textContent = words
        ? words.toLocaleString('fr-FR') + ' mot' + (words > 1 ? 's' : '') + ' · ' + chars.toLocaleString('fr-FR') + ' caractères · environ ' + min + ' min de lecture'
        : '';
    }, 150);
  }
  els.content.addEventListener('input', updateCounter);

  /* ---------- Aperçu ---------- */

  const previewDialog = $('preview-dialog');
  $('preview-btn').addEventListener('click', () => {
    const art = $('preview-article');
    art.textContent = '';
    art.append(el('h1', { text: els.title.value.trim() || 'Titre de l’article' }));
    const cats = state.categories.filter(c => state.selectedCats.has(c.id)).map(c => c.name);
    art.append(el('div', { className: 'meta', text: [state.session && state.session.user.name, cats.join(', ')].filter(Boolean).join(' · ') }));
    if (state.featured && state.featured.url) art.append(el('img', { className: 'featured', src: state.featured.url, alt: '' }));
    const body = els.content.cloneNode(true);
    body.removeAttribute('id');
    body.querySelectorAll('button, input, .pending-badge, .progress, figure.uploading').forEach(n => n.remove());
    body.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    body.querySelectorAll('figcaption').forEach(n => { if (!n.textContent.trim()) n.remove(); });
    body.querySelectorAll('.pk-raw .raw-label').forEach(n => { n.textContent = 'Élément ajouté dans WordPress :'; });
    if (!body.textContent.trim() && !body.querySelector('img')) art.append(el('p', { className: 'empty', text: 'L’article est vide.' }));
    else art.append(...Array.from(body.childNodes));
    $('preview-site').hidden = !state.postId;
    previewDialog.showModal();
    art.scrollTop = 0;
  });
  $('preview-close').addEventListener('click', () => previewDialog.close());
  $('preview-site').addEventListener('click', () => {
    if (!state.postId || !state.session) return;
    api.openExternal(state.session.site + '/?p=' + state.postId + '&preview=true');
    toast('Aperçu ouvert dans le navigateur (il faut y être connectée au site).', 5000);
  });

  /* ---------- Hors connexion ---------- */

  let reconnectTimer = null;
  function setOffline(on) {
    state.offline = !!on;
    els.offlineBadge.hidden = !state.offline;
    clearInterval(reconnectTimer);
    reconnectTimer = state.offline ? setInterval(tryReconnect, 20000) : null;
    updateStatus();
  }
  let reconnecting = false;
  async function tryReconnect() {
    if (reconnecting || !state.session) return;
    reconnecting = true;
    try {
      const r = await api.reconnect();
      if (!r.ok) {
        if (r.code === 'not_logged_in') { setOffline(false); showLogin('Reconnectez-vous pour envoyer votre article.'); }
        return;
      }
      setOffline(false);
      if (r.value.categories) { state.categories = r.value.categories; renderCategories(); }
      toast('Connexion au site rétablie.');
      if (state.sendQueued) send({ auto: true });
    } finally {
      reconnecting = false;
    }
  }
  window.addEventListener('online', () => { if (state.offline) setTimeout(tryReconnect, 1500); });
  window.__pikouReconnect = tryReconnect; // tests
  window.addEventListener('beforeunload', saveLocalNow);

  /* ---------- Envoi en brouillon ---------- */

  function updateStatus() {
    const s = els.draftStatus;
    s.classList.remove('ok', 'pending');
    if (state.uploads > 0) s.textContent = 'Envoi d’image en cours…';
    else if (state.sending) s.textContent = 'Envoi en cours…';
    else if (state.sendQueued) s.textContent = 'En attente de connexion : l’article sera envoyé dès le retour d’Internet.';
    else if (!state.postId) s.textContent = 'Pas encore envoyé sur le site.';
    else if (state.dirty) s.textContent = 'Modifications pas encore envoyées.';
    else if (state.siteStatus === 'pending') {
      s.textContent = state.sentAt ? 'Envoyé pour relecture à ' + state.sentAt + '.' : 'En attente de relecture sur le site.';
      s.classList.add('pending');
    } else {
      s.textContent = state.sentAt ? 'Brouillon enregistré sur le site à ' + state.sentAt + '.' : 'Brouillon à jour sur le site.';
      s.classList.add('ok');
    }
    els.saveBtn.disabled = state.uploads > 0 || state.sending;
    els.ready.checked = state.forReview;
    els.saveBtn.textContent = state.forReview
      ? (state.siteStatus === 'pending' ? 'Mettre à jour' : 'Envoyer pour relecture')
      : (state.postId ? 'Mettre à jour le brouillon' : 'Envoyer en brouillon');
    els.openWp.hidden = !state.editUrl;
  }

  function buildGutenberg() {
    const clone = els.content.cloneNode(true);
    clone.querySelectorAll('.remove-img, .feature-img, .alt-input, .pending-badge, .block-btn, .gallery-actions, .cols-actions, .cols-missing, figure.uploading').forEach(n => n.remove());
    return G.toGutenberg(G.parseBlocks(clone));
  }

  class Offline extends Error {}

  /** Envoie les images gardées hors connexion avant l'article. */
  async function uploadPendingImages() {
    const done = new Map();
    const up = async (key) => {
      if (done.has(key)) return done.get(key);
      const r = await api.pendingUpload(key);
      if (!r.ok) {
        if (r.code === 'network') throw new Offline();
        if (r.code === 'pending_missing') return null;
        throw new Error(r.error);
      }
      done.set(key, r.value);
      return r.value;
    };
    for (const node of Array.from(els.content.querySelectorAll('[data-pending]'))) {
      const media = await up(node.dataset.pending);
      if (!media) { node.remove(); toast("Une image en attente d'envoi a été perdue : ajoutez-la à nouveau.", 7000); continue; }
      node.removeAttribute('data-pending');
      node.dataset.wpId = String(media.id);
      const img = node.querySelector('img');
      if (img) img.src = media.url;
      node.querySelectorAll('.pending-badge').forEach(b => b.remove());
      saveLocalNow();
    }
    if (state.featured && state.featured.pending) {
      const media = await up(state.featured.pending);
      state.featured = media ? { id: media.id, url: media.url } : null;
      renderFeatured();
      saveLocalNow();
    }
  }

  async function send({ auto } = {}) {
    if (state.sending || state.uploads > 0) return;
    showError(els.saveError, '');
    if (!els.title.value.trim()) { if (!auto) els.title.focus(); return showError(els.saveError, "Donnez un titre à l'article."); }
    if (!buildGutenberg()) { if (!auto) els.content.focus(); return showError(els.saveError, "L'article est vide."); }
    if (!auto && state.selectedCats.size === 0) {
      const ok = await confirmBox("Vous n'avez choisi aucune catégorie. Envoyer quand même ?", 'Envoyer');
      if (!ok) return;
    }
    state.sending = true;
    updateStatus();
    els.saveBtn.textContent = 'Envoi…';
    try {
      await uploadPendingImages();
      const r = await call(api.saveDraft, {
        id: state.postId,
        title: els.title.value.trim(),
        content: buildGutenberg(),
        categories: Array.from(state.selectedCats),
        featuredMedia: state.featured && state.featured.id ? state.featured.id : 0,
        forReview: state.forReview
      });
      if (!r.ok) {
        if (r.code === 'network') throw new Offline();
        state.sendQueued = false;
        return showError(els.saveError, r.error);
      }
      state.postId = r.value.id;
      state.editUrl = r.value.editUrl;
      state.siteStatus = r.value.status;
      state.sentAt = timeNow();
      state.dirty = false;
      state.sendQueued = false;
      setOffline(false);
      toast(r.value.status === 'pending'
        ? 'C’est envoyé ! L’article attend la relecture de l’équipe du site.'
        : 'C’est envoyé ! L’article attend en brouillon sur le site.');
    } catch (e) {
      if (e instanceof Offline) {
        state.sendQueued = true;
        setOffline(true);
        toast('Pas de connexion : l’article sera envoyé automatiquement dès le retour d’Internet. Vous pouvez fermer l’application, il partira à la prochaine ouverture.', 8000);
      } else {
        showError(els.saveError, e.message || String(e));
      }
    } finally {
      state.sending = false;
      updateStatus();
      saveLocalNow();
    }
  }

  els.saveBtn.addEventListener('click', () => send());

  els.openWp.addEventListener('click', () => { if (state.editUrl) api.openExternal(state.editUrl); });

  /* ---------- Mises à jour : état affiché en bas de la fenêtre ---------- */
  window.__pikouSaveNow = () => { try { saveLocalNow(); } catch { /* rien */ } };
  if (api.onUpdateStatus) {
    api.onUpdateStatus(({ text }) => {
      clearTimeout(toastTimer);
      els.toast.textContent = text || '';
      els.toast.hidden = !text;
    });
  }

  /* ---------- Démarrage ---------- */
  // Si « Se souvenir de moi » était coché, on se reconnecte tout seul.
  (async function boot() {
    let r;
    try { r = await api.restore(); } catch (e) { r = { ok: false, error: String(e) }; }
    if (r.ok && r.value) return startEditor(r.value);
    showLogin(r.ok ? '' : 'Connexion automatique impossible : ' + r.error);
  })();

  // Pour les tests automatiques
  window.__pikouTest = { buildGutenberg, state, send };
})();
