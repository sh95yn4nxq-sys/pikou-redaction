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
    saveBtn: $('save-btn'), openWp: $('open-wp'), toast: $('toast')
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
    featured: null        // { id, url } image mise en avant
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
    state.dirty = false;
    renderCategories();
    updateStatus();
    saveLocalNow();
    els.title.focus();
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
  }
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
      return { bytes: await blob.arrayBuffer(), type: 'image/jpeg' };
    } catch {
      return { bytes: await file.arrayBuffer(), type: file.type };
    }
  }

  function buildFigure({ id, url, caption }) {
    const fig = document.createElement('figure');
    fig.contentEditable = 'false';
    fig.dataset.wpId = String(id);
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    const cap = document.createElement('figcaption');
    cap.contentEditable = 'true';
    if (caption) cap.innerHTML = caption;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'remove-img';
    rm.textContent = 'Retirer';
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'feature-img';
    star.textContent = '★ À la une';
    star.title = 'Utiliser comme image mise en avant';
    fig.append(img, cap, star, rm);
    return fig;
  }

  async function insertImageFile(file) {
    if (!state.session || !state.session.user.canUpload) return toast("Votre compte ne permet pas d'envoyer des images.");
    const after = insertionPoint();
    const ph = document.createElement('figure');
    ph.className = 'uploading';
    ph.contentEditable = 'false';
    const preview = document.createElement('img');
    const blobUrl = URL.createObjectURL(file);
    preview.src = blobUrl;
    preview.alt = '';
    const progress = document.createElement('div');
    progress.className = 'progress';
    progress.textContent = 'Envoi de l’image dans la médiathèque du site…';
    ph.append(preview, progress);
    if (after) after.after(ph); else els.content.append(ph);
    // un paragraphe après l'image pour pouvoir continuer à écrire
    if (!ph.nextSibling) { const p = document.createElement('p'); p.innerHTML = '<br>'; ph.after(p); }

    state.uploads++;
    updateStatus();
    try {
      const { bytes, type } = await downscaleIfNeeded(file);
      const r = await call(api.upload, { bytes, filename: file.name, mimeType: type || file.type });
      if (!r.ok) throw new Error(r.error);
      ph.replaceWith(buildFigure(r.value));
      toast('Image ajoutée à la médiathèque du site.');
      markChanged();
    } catch (err) {
      ph.remove();
      toast('Image non envoyée : ' + err.message, 6000);
    } finally {
      URL.revokeObjectURL(blobUrl);
      state.uploads--;
      updateStatus();
    }
  }

  els.content.addEventListener('click', (e) => {
    const star = e.target.closest('.feature-img');
    if (star) {
      e.preventDefault();
      const fig = star.closest('figure');
      setFeatured({ id: Number(fig.dataset.wpId), url: fig.querySelector('img').getAttribute('src') });
      toast('Image mise en avant choisie.');
      return;
    }
    const rm = e.target.closest('.remove-img');
    if (rm) {
      e.preventDefault();
      rm.closest('figure').remove();
      markChanged();
      toast("Image retirée de l'article (elle reste dans la médiathèque du site).");
    }
  });

  /* ---------- Image mise en avant ---------- */

  const featuredImg = $('featured-img');

  function renderFeatured() {
    const f = state.featured;
    featuredImg.hidden = !f;
    if (f) featuredImg.src = f.url; else featuredImg.removeAttribute('src');
    $('featured-empty').hidden = !!f;
    $('featured-remove').hidden = !f;
    $('featured-btn').textContent = f ? 'Changer' : 'Choisir une image';
    els.content.querySelectorAll('figure[data-wp-id]').forEach(fig => {
      fig.classList.toggle('is-featured', !!f && Number(fig.dataset.wpId) === f.id);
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
    const blobUrl = URL.createObjectURL(file);
    featuredImg.src = blobUrl;
    featuredImg.hidden = false;
    $('featured-empty').hidden = true;
    box.classList.add('uploading');
    state.uploads++;
    updateStatus();
    try {
      const { bytes, type } = await downscaleIfNeeded(file);
      const r = await call(api.upload, { bytes, filename: file.name, mimeType: type || file.type });
      if (!r.ok) throw new Error(r.error);
      setFeatured({ id: r.value.id, url: r.value.url });
      toast('Image mise en avant ajoutée à la médiathèque du site.');
    } catch (err) {
      renderFeatured();
      toast('Image non envoyée : ' + err.message, 6000);
    } finally {
      box.classList.remove('uploading');
      URL.revokeObjectURL(blobUrl);
      state.uploads--;
      updateStatus();
    }
  });

  /* ---------- Sauvegarde locale ---------- */

  let localTimer;
  function markChanged() {
    state.dirty = true;
    updateStatus();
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
    els.content.innerHTML = (d && d.html) || '';
    els.content.querySelectorAll('figure.uploading').forEach(f => f.remove());
    state.selectedCats = new Set((d && d.categories) || []);
    state.featured = (d && d.featured) || null;
    renderFeatured();
    state.postId = (d && d.postId) || null;
    state.editUrl = (d && d.editUrl) || null;
    state.dirty = !!(d && d.dirty);
    if (d && (d.title || d.html)) toast('Votre dernier article a été retrouvé.');
    updateStatus();
  }

  els.title.addEventListener('input', markChanged);
  els.content.addEventListener('input', markChanged);
  window.addEventListener('beforeunload', saveLocalNow);

  /* ---------- Envoi en brouillon ---------- */

  function updateStatus() {
    const s = els.draftStatus;
    s.classList.remove('ok');
    if (state.uploads > 0) s.textContent = 'Envoi d’image en cours…';
    else if (!state.postId) s.textContent = 'Pas encore envoyé sur le site.';
    else if (state.dirty) s.textContent = 'Modifications pas encore envoyées.';
    else { s.textContent = 'Brouillon à jour sur le site.'; s.classList.add('ok'); }
    els.saveBtn.disabled = state.uploads > 0;
    els.saveBtn.textContent = state.postId ? 'Mettre à jour le brouillon' : 'Envoyer en brouillon';
    els.openWp.hidden = !state.editUrl;
  }

  function buildGutenberg() {
    const clone = els.content.cloneNode(true);
    clone.querySelectorAll('.remove-img, figure.uploading').forEach(n => n.remove());
    return G.toGutenberg(G.parseBlocks(clone));
  }

  els.saveBtn.addEventListener('click', async () => {
    showError(els.saveError, '');
    if (!els.title.value.trim()) { els.title.focus(); return showError(els.saveError, "Donnez un titre à l'article."); }
    const content = buildGutenberg();
    if (!content) { els.content.focus(); return showError(els.saveError, "L'article est vide."); }
    if (state.selectedCats.size === 0) {
      const ok = await confirmBox("Vous n'avez choisi aucune catégorie. Envoyer quand même ?", 'Envoyer');
      if (!ok) return;
    }
    els.saveBtn.disabled = true;
    els.saveBtn.textContent = 'Envoi…';
    const r = await call(api.saveDraft, {
      id: state.postId,
      title: els.title.value.trim(),
      content,
      categories: Array.from(state.selectedCats),
      featuredMedia: state.featured ? state.featured.id : 0
    });
    if (!r.ok) {
      updateStatus();
      return showError(els.saveError, r.error);
    }
    state.postId = r.value.id;
    state.editUrl = r.value.editUrl;
    state.dirty = false;
    updateStatus();
    els.draftStatus.textContent = 'Brouillon enregistré sur le site à ' + timeNow() + '.';
    saveLocalNow();
    toast('C’est envoyé ! L’article attend en brouillon sur le site.');
  });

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
  window.__pikouTest = { buildGutenberg, state };
})();
