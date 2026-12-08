'use strict';
const { app, BrowserWindow, ipcMain, shell, safeStorage, Menu, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { WpClient, WpError, normalizeSiteUrl } = require('./wp-client');
const updater = require('./updater');

const DEFAULT_SITE = 'https://pikoupanez.info';
const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;

let win = null;
let client = null; // session WordPress en cours (en mémoire seulement)
let offlineCreds = null; // hors connexion au lancement : de quoi se reconnecter dès que le réseau revient

/* ---------- Réglages enregistrés (adresse, identifiant, mot de passe chiffré) ---------- */

function settingsPath() { return path.join(app.getPath('userData'), 'reglages.json'); }

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2), { mode: 0o600 });
}

function savedPassword(s) {
  if (!s.passwordEnc || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(s.passwordEnc, 'base64')); } catch { return ''; }
}

/* Connexion commune (formulaire ou reconnexion automatique). */
async function connect({ siteUrl, username, password }) {
  const c = new WpClient({ siteUrl: siteUrl || DEFAULT_SITE, username, appPassword: password });
  const info = await c.login();
  const categories = await c.getCategories(); // liste rechargée à chaque connexion
  client = c;
  offlineCreds = null;
  return { ...info, categories };
}

/* Dernière session connue (sans mot de passe) : permet d'écrire hors connexion. */
function cacheSession(result) {
  const s = readSettings();
  s.cache = { site: result.site, siteName: result.siteName, user: result.user, categories: result.categories };
  writeSettings(s);
}

function isNetworkError(e) { return e && e.code === 'network'; }

/* ---------- Fenêtre ---------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 760,
    minHeight: 560,
    title: 'Pikou Rédaction',
    backgroundColor: '#faf7f2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });
  win.webContents.session.setSpellCheckerLanguages?.(['fr']);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Les liens s'ouvrent dans le navigateur, jamais dans l'app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); }
  });

  // Menu contextuel : correcteur orthographique + copier/coller
  win.webContents.on('context-menu', (_e, params) => {
    const items = [];
    for (const s of params.dictionarySuggestions || []) {
      items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    }
    if (params.misspelledWord) {
      items.push({ label: 'Ajouter au dictionnaire', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) });
      items.push({ type: 'separator' });
    }
    if (params.isEditable) {
      items.push({ role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' });
    } else if (params.selectionText) {
      items.push({ role: 'copy', label: 'Copier' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
}

/* Fichiers livrés avec l'application (Resources/ une fois construite, racine du projet en développement). */
function bundledFile(name) {
  return app.isPackaged ? path.join(process.resourcesPath, name) : path.join(__dirname, '..', name);
}

/* Affiche un fichier texte dans une petite fenêtre (aucune app externe nécessaire, Mac comme Windows). */
function showTextFile(title, name) {
  let text;
  try { text = fs.readFileSync(bundledFile(name), 'utf8'); } catch { text = 'Fichier introuvable : ' + name; }
  const w = new BrowserWindow({
    width: 760, height: 680, title: title + ' – Pikou Rédaction', parent: win || undefined,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false }
  });
  w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.loadURL('data:text/plain;charset=utf-8,' + encodeURIComponent(text));
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const updateItem = { label: 'Rechercher les mises à jour…', click: () => checkUpdates({ interactive: true }) };
  const help = { label: 'Aide', role: 'help', submenu: [
    updateItem, { type: 'separator' },
    { label: 'Journal des modifications', click: () => showTextFile('Journal des modifications', 'CHANGELOG.md') },
    { label: 'Licence (GNU GPL v3)', click: () => showTextFile('Licence', 'LICENSE') },
    ...(isMac ? [] : [{ type: 'separator' }, { label: 'À propos de Pikou Rédaction', click: () => app.showAboutPanel() }])
  ] };
  const template = [
    ...(isMac ? [{ label: app.name, submenu: [
      { role: 'about', label: 'À propos de Pikou Rédaction' }, updateItem, { type: 'separator' },
      { role: 'hide', label: 'Masquer' }, { role: 'hideOthers', label: 'Masquer les autres' }, { type: 'separator' },
      { role: 'quit', label: 'Quitter' }] }] : []),
    { label: 'Édition', submenu: [
      { role: 'undo', label: 'Annuler' }, { role: 'redo', label: 'Rétablir' }, { type: 'separator' },
      { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' },
      { role: 'pasteAndMatchStyle', label: 'Coller sans mise en forme' }, { role: 'selectAll', label: 'Tout sélectionner' }] },
    { label: 'Affichage', submenu: [
      { role: 'zoomIn', label: 'Agrandir' }, { role: 'zoomOut', label: 'Réduire' }, { role: 'resetZoom', label: 'Taille normale' },
      ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }])] },
    { label: 'Fenêtre', submenu: [{ role: 'minimize', label: 'Réduire' }, ...(isMac ? [{ role: 'close', label: 'Fermer' }] : [{ role: 'quit', label: 'Quitter' }])] },
    help
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- Échanges avec l'interface ---------- */

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!win || event.sender !== win.webContents) throw new Error('refusé');
    try {
      return { ok: true, value: await fn(...args) };
    } catch (e) {
      const msg = e instanceof WpError ? e.message : 'Erreur inattendue : ' + (e && e.message ? e.message : String(e));
      if (!(e instanceof WpError)) console.error(e);
      return { ok: false, error: msg, code: e && e.code };
    }
  });
}

async function requireClient() {
  if (client && client.user) return client;
  if (offlineCreds) { const r = await connect(offlineCreds); cacheSession(r); return client; } // réseau revenu
  throw new WpError('Vous n’êtes plus connectée. Reconnectez-vous.', { code: 'not_logged_in' });
}

handle('settings:get', async () => {
  const s = readSettings();
  return {
    siteUrl: s.siteUrl || DEFAULT_SITE,
    username: s.username || '',
    hasSavedPassword: !!(s.passwordEnc && savedPassword(s)),
    remember: s.remember !== false
  };
});

handle('wp:login', async ({ siteUrl, username, appPassword, remember, useSaved }) => {
  const s = readSettings();
  const password = useSaved ? savedPassword(s) : appPassword;
  if (useSaved && !password) {
    throw new WpError("Le mot de passe enregistré n'a pas pu être relu sur cet ordinateur. Saisissez-le à nouveau.", { code: 'saved_password_unreadable' });
  }
  const result = await connect({ siteUrl, username, password });

  // L'adresse et l'identifiant sont toujours gardés ; le mot de passe seulement si « Se souvenir de moi ».
  const next = {
    lastUpdateCheck: s.lastUpdateCheck, skippedVersion: s.skippedVersion, // réglages des mises à jour conservés
    siteUrl: client.site, username: client.username, remember: !!remember, autoLogin: !!remember
  };
  let passwordSaved = false;
  if (remember) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        next.passwordEnc = safeStorage.encryptString(password).toString('base64');
        passwordSaved = true;
      }
    } catch (e) {
      console.error('Chiffrement du mot de passe impossible', e);
    }
    if (!passwordSaved) next.autoLogin = false;
  }
  writeSettings(next);
  cacheSession(result);
  return { ...result, remember: !!remember, passwordSaved };
});

/*
 * Au démarrage (ou quand la fenêtre est rouverte sur Mac) :
 *  - si une session est déjà ouverte, on la reprend ;
 *  - sinon, si « Se souvenir de moi » était coché, on se reconnecte tout seul.
 */
handle('wp:restore', async () => {
  if (client && client.user) {
    const categories = await client.getCategories();
    return { site: client.site, siteName: client.siteName || '', user: client.user, categories, remember: true, passwordSaved: true };
  }
  const s = readSettings();
  if (!s.autoLogin || !s.username || !s.passwordEnc) return null;
  const password = savedPassword(s);
  if (!password) {
    throw new WpError("Le mot de passe enregistré n'a pas pu être relu sur cet ordinateur. Saisissez-le à nouveau.", { code: 'saved_password_unreadable' });
  }
  try {
    const result = await connect({ siteUrl: s.siteUrl, username: s.username, password });
    cacheSession(result);
    return { ...result, remember: true, passwordSaved: true };
  } catch (e) {
    // Pas de réseau : on ouvre quand même l'éditeur avec la dernière session connue.
    if (isNetworkError(e) && s.cache && s.cache.user && s.cache.site === normalizeSiteUrl(s.siteUrl || DEFAULT_SITE)) {
      offlineCreds = { siteUrl: s.siteUrl, username: s.username, password };
      return { ...s.cache, offline: true, remember: true, passwordSaved: true };
    }
    throw e;
  }
});

/* Hors connexion : tente de se reconnecter (appelé quand le réseau semble revenu). */
handle('wp:reconnect', async () => {
  if (client && client.user) return { site: client.site, siteName: client.siteName || '', user: client.user, online: true };
  if (!offlineCreds) throw new WpError('Vous n’êtes plus connectée. Reconnectez-vous.', { code: 'not_logged_in' });
  const result = await connect(offlineCreds);
  cacheSession(result);
  return { ...result, online: true };
});

handle('wp:logout', async ({ forget } = {}) => {
  client = null;
  offlineCreds = null;
  const s = readSettings();
  s.autoLogin = false; // après « Se déconnecter », on ne se reconnecte pas tout seul au prochain lancement
  if (forget) delete s.passwordEnc;
  writeSettings(s);
  return true;
});

handle('wp:categories', async () => (await requireClient()).getCategories());

handle('wp:upload', async ({ bytes, filename, mimeType }) => {
  if (!bytes || bytes.byteLength > MAX_UPLOAD_BYTES) throw new WpError("L'image est trop lourde (40 Mo maximum).");
  return (await requireClient()).uploadMedia({ bytes, filename, mimeType });
});

handle('wp:saveDraft', async (post) => (await requireClient()).saveDraft(post));
handle('wp:drafts', async () => (await requireClient()).listMyDrafts());
handle('wp:getDraft', async (id) => (await requireClient()).getDraft(id));

/* ---------- Photos HEIC (iPhone) : décodées ici, l'interface les convertit en JPEG ---------- */

handle('image:decodeHeic', async (bytes) => {
  if (!bytes || bytes.byteLength > MAX_UPLOAD_BYTES) throw new WpError("L'image est trop lourde (40 Mo maximum).");
  let img;
  try {
    const decode = require('heic-decode');
    img = await decode({ buffer: Buffer.from(bytes) });
  } catch (e) {
    console.error('HEIC', e);
    throw new WpError("Cette photo HEIC n'a pas pu être lue. Sur l'iPhone, Réglages › Appareil photo › Formats › « Le plus compatible » enregistre les photos en JPEG.");
  }
  return { width: img.width, height: img.height, data: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength) };
});

/* ---------- Images en attente d'envoi (hors connexion) ---------- */

const pending = require('./pending-images');
const pendingDir = () => path.join(app.getPath('userData'), 'images-en-attente');

handle('pending:save', async ({ bytes, filename, mimeType }) => {
  if (!bytes || bytes.byteLength > MAX_UPLOAD_BYTES) throw new WpError("L'image est trop lourde (40 Mo maximum).");
  return pending.save(pendingDir(), { bytes, filename, mimeType });
});
handle('pending:read', async (key) => pending.read(pendingDir(), key));
handle('pending:upload', async (key) => {
  const c = await requireClient();
  const item = await pending.read(pendingDir(), key);
  const media = await c.uploadMedia(item);
  await pending.remove(pendingDir(), key);
  return media;
});
handle('pending:gc', async (keep) => pending.gc(pendingDir(), keep || []));

handle('open:external', async (url) => {
  // On n'ouvre que des pages du site WordPress connecté ou l'aide WordPress.
  const u = new URL(url);
  const site = client ? new URL(client.site) : new URL(normalizeSiteUrl(readSettings().siteUrl || DEFAULT_SITE));
  if (u.origin === site.origin || u.hostname === 'wordpress.org') await shell.openExternal(u.toString());
  return true;
});

/* ---------- Mises à jour ---------- */

let updateBusy = false;
const DAY = 24 * 60 * 60 * 1000;

function updateStatus(text, progress) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('update:status', { text, progress });
  win.setProgressBar(typeof progress === 'number' ? progress : -1);
}

async function messageBox(opts) {
  const o = { noLink: true, ...opts };
  return win && !win.isDestroyed() ? dialog.showMessageBox(win, o) : dialog.showMessageBox(o);
}

/**
 * interactive = true : lancé depuis le menu (on répond toujours, même « à jour » ou en cas d'erreur).
 * interactive = false : vérification discrète au démarrage (une fois par jour, silencieuse si rien de neuf).
 */
async function checkUpdates({ interactive }) {
  if (updateBusy) {
    if (interactive) messageBox({ type: 'info', message: 'Une mise à jour est déjà en cours.' });
    return;
  }
  const s = readSettings();
  if (!interactive && s.lastUpdateCheck && Date.now() - s.lastUpdateCheck < DAY) return;
  updateBusy = true;
  try {
    if (interactive) updateStatus('Recherche des mises à jour…');
    const info = await updater.checkForUpdate({ currentVersion: app.getVersion() });
    writeSettings({ ...readSettings(), lastUpdateCheck: Date.now() });
    updateStatus('');
    if (!info.available) {
      if (interactive) await messageBox({ type: 'info', message: 'Pikou Rédaction est à jour.', detail: 'Vous utilisez la dernière version (' + app.getVersion() + ').' });
      return;
    }
    if (!interactive && s.skippedVersion === info.version) return;

    const buttons = info.canInstall ? ['Télécharger et installer', 'Plus tard'] : ['Ouvrir la page de téléchargement', 'Plus tard'];
    if (!interactive) buttons.push('Ignorer cette version');
    const { response } = await messageBox({
      type: 'info',
      title: 'Mise à jour disponible',
      message: 'La version ' + info.version + ' de Pikou Rédaction est disponible.',
      detail: 'Vous avez la version ' + info.currentVersion + '.\n\n' + (info.notes || ''),
      buttons, defaultId: 0, cancelId: 1
    });
    if (response === 2) { writeSettings({ ...readSettings(), skippedVersion: info.version }); return; }
    if (response !== 0) return;
    if (!info.canInstall) { shell.openExternal(info.pageUrl); return; }

    updateStatus('Téléchargement de la mise à jour…', 0);
    const file = await updater.downloadUpdate(info, {
      onProgress: (got, total) => {
        if (!total) return;
        const p = got / total;
        updateStatus('Téléchargement de la mise à jour… ' + Math.round(p * 100) + ' %', p);
      }
    });
    updateStatus('Préparation de l’installation…');
    const plan = process.platform === 'darwin' ? updater.prepareMacInstall(file) : updater.prepareWindowsInstall(file);
    updateStatus('');

    if (!plan.ok) {
      const why = {
        translocated: "L'application n'a pas été déplacée dans le dossier Applications : macOS l'empêche de se mettre à jour elle-même.",
        read_only: "L'application se trouve dans un dossier où elle ne peut pas écrire.",
        portable: "Vous utilisez la version portable : elle ne peut pas se remplacer elle-même."
      }[plan.reason] || "L'installation automatique n'est pas possible ici.";
      const r = await messageBox({
        type: 'warning', message: 'La mise à jour ' + info.version + ' a été téléchargée.',
        detail: why + "\n\nLe fichier va s'afficher : installez-le comme la première fois.",
        buttons: ['Afficher le fichier', 'Fermer'], defaultId: 0, cancelId: 1
      });
      if (r.response === 0) shell.showItemInFolder(file);
      return;
    }

    const r = await messageBox({
      type: 'info', message: 'La mise à jour ' + info.version + ' est prête.',
      detail: "Pikou Rédaction va se fermer, s'installer puis se rouvrir. Votre texte en cours est gardé." +
        (process.platform === 'darwin' ? "\n\nAu redémarrage, le Mac peut demander l'accès au trousseau : tapez le mot de passe du Mac puis « Toujours autoriser »." : ''),
      buttons: ['Installer et redémarrer', 'Annuler'], defaultId: 0, cancelId: 1
    });
    if (r.response !== 0) return;
    if (win && !win.isDestroyed()) await win.webContents.executeJavaScript('window.__pikouSaveNow && window.__pikouSaveNow()', true).catch(() => {});
    plan.run();
    app.quit();
  } catch (e) {
    updateStatus('');
    if (interactive) {
      await messageBox({ type: 'warning', message: 'La recherche de mise à jour a échoué.', detail: (e && e.message) || String(e) });
    } else {
      console.error('Mise à jour :', e);
    }
  } finally {
    updateBusy = false;
  }
}

app.whenReady().then(() => {
  // Tests automatiques sous Linux sans trousseau uniquement (jamais sur Mac ni Windows).
  if (process.platform === 'linux' && process.env.PIKOU_E2E === '1') safeStorage.setUsePlainTextEncryption?.(true);
  app.setAboutPanelOptions({
    applicationName: 'Pikou Rédaction',
    applicationVersion: app.getVersion(),
    version: '',
    copyright: 'Copyright © 2026 pikoupanez.info\nLogiciel libre sous licence GNU GPL v3 ou ultérieure.'
  });
  buildMenu();
  createWindow();
  // Vérification discrète, une fois par jour, quelques secondes après le lancement
  if (app.isPackaged || process.env.PIKOU_UPDATE_API) setTimeout(() => checkUpdates({ interactive: false }), 8000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
