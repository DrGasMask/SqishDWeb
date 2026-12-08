const { app, BrowserWindow, WebContentsView, Menu, ipcMain, clipboard, protocol, net, safeStorage, session } = require('electron');
const fs = require('fs');
const { randomUUID } = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');

// Hide the "Electron" token so more sites treat us like a normal browser
app.userAgentFallback = app.userAgentFallback.replace(/\sElectron\/\S+/, '').replace(/\s[\w-]+\/\d[\w.]*(?=\sChrome)/, '');

const HOME = pathToFileURL(path.join(__dirname, 'index.html')).href;
const RESULTS = pathToFileURL(path.join(__dirname, 'results.html')).href;
const SETTINGS = 'sqishdweb://settings/';

// internal sqishdweb:// scheme (only works inside this app)
protocol.registerSchemesAsPrivileged([{ scheme: 'sqishdweb', privileges: { standard: true, secure: true } }]);

// ---------- settings ----------
const ENGINES = {
  sqishdweb: { name: 'SqishDWeb', url: null },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' }
};
let settings = { tabPos: 'top', engine: 'sqishdweb', offerSave: true };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() { try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch {} }
function saveSettings() { try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch {} }
function searchURL(q) {
  const e = ENGINES[settings.engine] || ENGINES.sqishdweb;
  return e.url ? e.url + encodeURIComponent(q) : RESULTS + '?q=' + encodeURIComponent(q);
}

// ---------- password manager (local only, encrypted with the OS keychain) ----------
let vault = { never: [], items: [] };
let pending = null, offered = null;
const vaultFile = () => path.join(app.getPath('userData'), 'passwords.json');
function loadVault() { try { vault = { never: [], items: [], ...JSON.parse(fs.readFileSync(vaultFile(), 'utf8')) }; } catch {} }
function saveVault() { try { fs.writeFileSync(vaultFile(), JSON.stringify(vault), { mode: 0o600 }); } catch {} }
function canEncrypt() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    return !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
  } catch { return false; }
}
const enc = o => safeStorage.encryptString(JSON.stringify(o)).toString('base64');
function credsFor(origin) {
  if (!canEncrypt()) return [];
  const out = [];
  for (const i of vault.items) if (i.origin === origin) {
    try { out.push({ id: i.id, ...JSON.parse(safeStorage.decryptString(Buffer.from(i.data, 'base64'))) }); } catch {}
  }
  return out;
}
function originOf(frame) {
  try { const u = new URL(frame.url); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; }
}
function showPrompt() {
  if (!pending || !win || win.isDestroyed()) return;
  clearTimeout(pending.timer);
  offered = pending; pending = null;
  win.webContents.send('pw:offer', { origin: offered.origin, username: offered.username, update: !!offered.update });
}

// ---------- single instance (links opened when we're the default browser) ----------
let launchURL = process.argv.find(a => /^https?:\/\//i.test(a)) || null;
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (e, argv) => {
  const u = argv.find(a => /^https?:\/\//i.test(a));
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); if (u) createTab(u); }
});
app.on('open-url', (e, u) => { e.preventDefault(); if (win) createTab(u); else launchURL = u; });

let win;
let tabs = [];
let activeId = null;
let nextId = 1;
let closed = [];
let bounds = { x: 0, y: 0, width: 800, height: 600 };

const active = () => tabs.find(t => t.id === activeId);
const hist = wc => wc.navigationHistory || wc;

// ---------- address bar logic ----------
function toURL(text) {
  text = text.trim();
  if (/^(https?|sqishdweb):\/\//i.test(text)) return text;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/\S*)?$/i.test(text)) return 'http://' + text;
  if (/^([\w-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(text)) return 'https://' + text;
  return searchURL(text);
}
function shown(u) {
  try {
    const x = new URL(u);
    if (x.protocol === 'file:') return x.pathname.endsWith('/results.html') ? (x.searchParams.get('q') || '') : '';
    return u;
  } catch { return ''; }
}

// ---------- state -> shell ----------
function sendState() {
  if (!win || win.isDestroyed()) return;
  const a = active();
  const wc = a && a.view.webContents;
  win.webContents.send('state', {
    activeId,
    tabPos: settings.tabPos,
    url: wc ? shown(wc.getURL()) : '',
    canBack: wc ? hist(wc).canGoBack() : false,
    canForward: wc ? hist(wc).canGoForward() : false,
    loading: a ? a.loading : false,
    tabs: tabs.map(t => ({
      id: t.id, title: t.title, favicon: t.favicon, loading: t.loading,
      pinned: t.pinned, audible: t.audible, muted: t.view.webContents.isAudioMuted()
    }))
  });
}
function layout() {
  tabs.forEach(t => {
    t.view.setBounds(bounds);
    t.view.setVisible(t.id === activeId);
  });
}
function activate(id) {
  activeId = id;
  layout();
  const a = active();
  if (a) a.view.webContents.focus();
  sendState();
}

// ---------- tabs ----------
function createTab(url = HOME, { activate: act = true, after = null } = {}) {
  const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'settings-preload.js') } });
  const tab = { id: nextId++, view, title: 'New Tab', favicon: '', loading: false, pinned: false, audible: false };
  tabs.splice(after ? tabs.indexOf(after) + 1 : tabs.length, 0, tab);
  win.contentView.addChildView(view);

  const wc = view.webContents;
  wc.on('page-title-updated', (e, t) => { tab.title = t; sendState(); });
  wc.on('page-favicon-updated', (e, f) => { tab.favicon = f[0] || ''; sendState(); });
  wc.on('did-start-loading', () => { tab.loading = true; sendState(); });
  wc.on('did-stop-loading', () => { tab.loading = false; sendState(); });
  wc.on('did-navigate', () => { tab.favicon = ''; sendState(); });
  wc.on('did-navigate-in-page', sendState);
  wc.on('audio-state-changed', () => { tab.audible = wc.isCurrentlyAudible(); sendState(); });
  wc.setWindowOpenHandler(({ url }) => { createTab(url, { after: tab }); return { action: 'deny' }; });
  wc.on('context-menu', (e, p) => pageMenu(tab, p));

  // password prompt appears once the login has navigated somewhere
  const afterLogin = () => { if (pending && pending.tabId === tab.id) showPrompt(); };
  wc.on('did-navigate', afterLogin);
  wc.on('did-navigate-in-page', afterLogin);

  // home/results page searches follow the chosen search engine
  wc.on('will-navigate', (e, u) => {
    if (settings.engine !== 'sqishdweb' && u.startsWith(RESULTS + '?')) {
      const q = new URL(u).searchParams.get('q');
      if (q) { e.preventDefault(); wc.loadURL(searchURL(q)).catch(() => {}); }
    }
  });

  wc.loadURL(url).catch(() => {});
  if (act) activate(tab.id); else { layout(); sendState(); }
  return tab;
}

function closeTab(id) {
  const i = tabs.findIndex(t => t.id === id);
  if (i < 0) return;
  const tab = tabs[i];
  const url = tab.view.webContents.getURL();
  if (url) closed = [...closed, url].slice(-10);
  tabs.splice(i, 1);
  win.contentView.removeChildView(tab.view);
  tab.view.webContents.close();
  if (!tabs.length) createTab();
  else if (activeId === id) activate(tabs[Math.min(i, tabs.length - 1)].id);
  else sendState();
}

function cycle(d) {
  if (!tabs.length) return;
  const i = tabs.findIndex(t => t.id === activeId);
  activate(tabs[(i + d + tabs.length) % tabs.length].id);
}
function reopen() { const u = closed.pop(); if (u) createTab(u); }
function sortPinned() { tabs.sort((a, b) => b.pinned - a.pinned); }

function navAction(a) {
  const t = active(); if (!t) return;
  const wc = t.view.webContents;
  if (a === 'back' && hist(wc).canGoBack()) hist(wc).goBack();
  else if (a === 'forward' && hist(wc).canGoForward()) hist(wc).goForward();
  else if (a === 'reload') wc.reload();
  else if (a === 'stop') wc.stop();
  else if (a === 'home') wc.loadURL(HOME).catch(() => {});
}

// ---------- right-click menus ----------
function tabMenu(id) {
  const tab = tabs.find(t => t.id === id); if (!tab) return;
  const wc = tab.view.webContents;
  const i = tabs.indexOf(tab);
  Menu.buildFromTemplate([
    { label: 'New tab', click: () => createTab() },
    { label: 'New tab to the right', click: () => createTab(HOME, { after: tab }) },
    { type: 'separator' },
    { label: 'Reload', click: () => wc.reload() },
    { label: 'Duplicate', click: () => createTab(wc.getURL(), { after: tab }) },
    { label: tab.pinned ? 'Unpin' : 'Pin', click: () => { tab.pinned = !tab.pinned; sortPinned(); sendState(); } },
    { label: wc.isAudioMuted() ? 'Unmute site' : 'Mute site', click: () => { wc.setAudioMuted(!wc.isAudioMuted()); sendState(); } },
    { label: 'Copy page address', click: () => clipboard.writeText(wc.getURL()) },
    { type: 'separator' },
    { label: 'Close', click: () => closeTab(id) },
    { label: 'Close other tabs', enabled: tabs.length > 1, click: () => tabs.filter(t => t !== tab && !t.pinned).forEach(t => closeTab(t.id)) },
    { label: 'Close tabs to the right', enabled: i < tabs.length - 1, click: () => tabs.slice(i + 1).filter(t => !t.pinned).forEach(t => closeTab(t.id)) },
    { label: 'Reopen closed tab', enabled: closed.length > 0, click: reopen }
  ]).popup({ window: win });
}

function pageMenu(tab, p) {
  const wc = tab.view.webContents;
  const m = [];
  if (p.linkURL) m.push(
    { label: 'Open link in new tab', click: () => createTab(p.linkURL, { after: tab }) },
    { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
    { type: 'separator' });
  if (p.mediaType === 'image') m.push(
    { label: 'Open image in new tab', click: () => createTab(p.srcURL, { after: tab }) },
    { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) },
    { label: 'Copy image address', click: () => clipboard.writeText(p.srcURL) },
    { label: 'Save image as…', click: () => wc.downloadURL(p.srcURL) },
    { type: 'separator' });
  if (p.isEditable) m.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' });
  else if (p.selectionText) m.push({ role: 'copy' }, { type: 'separator' });
  m.push(
    { label: 'Back', enabled: hist(wc).canGoBack(), click: () => hist(wc).goBack() },
    { label: 'Forward', enabled: hist(wc).canGoForward(), click: () => hist(wc).goForward() },
    { label: 'Reload', click: () => wc.reload() },
    { type: 'separator' },
    { label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(m).popup({ window: win });
}

// ---------- three-dot menu ----------
function mainMenu(x, y) {
  Menu.buildFromTemplate([
    { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: () => createTab() },
    { label: 'Reopen closed tab', accelerator: 'CmdOrCtrl+Shift+T', enabled: closed.length > 0, click: reopen },
    { type: 'separator' },
    { label: 'Zoom in', click: () => zoom(0.5) },
    { label: 'Zoom out', click: () => zoom(-0.5) },
    { label: 'Reset zoom', click: () => zoom(null) },
    { type: 'separator' },
    { label: 'Developer tools', accelerator: 'F12', click: () => { const t = active(); if (t) t.view.webContents.openDevTools({ mode: 'detach' }); } },
    { label: 'Settings', click: () => createTab(SETTINGS) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]).popup({ window: win, x, y });
}

// ---------- window + shortcuts ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1200, height: 800,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile('shell.html');
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Browser', submenu: [
      { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => createTab() },
      { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => closeTab(activeId) },
      { label: 'Reopen Closed Tab', accelerator: 'CmdOrCtrl+Shift+T', click: reopen },
      { label: 'Next Tab', accelerator: 'Ctrl+Tab', click: () => cycle(1) },
      { label: 'Previous Tab', accelerator: 'Ctrl+Shift+Tab', click: () => cycle(-1) },
      { label: 'Address Bar', accelerator: 'CmdOrCtrl+L', click: () => { win.webContents.focus(); win.webContents.send('focus-url'); } },
      { label: 'Back', accelerator: 'Alt+Left', click: () => navAction('back') },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => navAction('forward') },
      { label: 'Home', accelerator: 'Alt+Home', click: () => navAction('home') },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => navAction('reload') },
      { label: 'Reload (F5)', accelerator: 'F5', click: () => navAction('reload') },
      { label: 'Developer Tools', accelerator: 'F12', click: () => { const t = active(); if (t) t.view.webContents.openDevTools({ mode: 'detach' }); } },
      { type: 'separator' },
      { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
    ] },
    { role: 'editMenu' },
    { label: 'Zoom', submenu: [
      { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => zoom(0.5) },
      { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.5) },
      { label: 'Reset Zoom', accelerator: 'CmdOrCtrl+0', click: () => zoom(null) }
    ] }
  ]));
}
function zoom(d) {
  const t = active(); if (!t) return;
  const wc = t.view.webContents;
  wc.setZoomLevel(d === null ? 0 : wc.getZoomLevel() + d);
}

// ---------- IPC (only from our shell page) ----------
const on = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (win && e.sender === win.webContents) fn(...a); });
on('ready', () => { if (!tabs.length) createTab(launchURL || HOME); sendState(); });
on('menu', (x, y) => mainMenu(x, y));
on('layout', r => { bounds = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; layout(); });
on('tab:new', () => createTab());
on('tab:switch', id => activate(id));
on('tab:close', id => closeTab(id));
on('tab:menu', id => tabMenu(id));
on('tab:reorder', (a, b) => {
  const from = tabs.findIndex(t => t.id === a), to = tabs.findIndex(t => t.id === b);
  if (from < 0 || to < 0 || from === to) return;
  tabs.splice(to, 0, tabs.splice(from, 1)[0]);
  sortPinned(); sendState();
});
on('nav', navAction);
on('go', text => { const t = active(); if (t && text.trim()) t.view.webContents.loadURL(toURL(text)).catch(() => {}); });

// ---------- password IPC (from web pages) ----------
ipcMain.on('pw:submit', (e, c) => {
  const tab = tabs.find(t => t.view.webContents === e.sender);
  const origin = tab && originOf(e.senderFrame);
  if (!origin || !settings.offerSave || !canEncrypt() || vault.never.includes(origin)) return;
  if (!c || typeof c.password !== 'string' || !c.password || c.password.length > 1000) return;
  const username = String(c.username || '').slice(0, 300);
  const existing = credsFor(origin).find(x => x.username === username);
  if (existing && existing.password === c.password) return;
  if (pending) clearTimeout(pending.timer);
  pending = { tabId: tab.id, origin, username, password: c.password, update: existing ? existing.id : null };
  pending.timer = setTimeout(showPrompt, 2500);  // fallback for logins that don't navigate
});
ipcMain.handle('pw:get', e => {
  if (!tabs.some(t => t.view.webContents === e.sender)) return [];
  const origin = originOf(e.senderFrame);
  if (!origin || !(origin.startsWith('https://') || new URL(origin).hostname === 'localhost')) return [];
  return credsFor(origin).map(({ username, password }) => ({ username, password }));
});
on('pw:answer', action => {
  const p = offered; offered = null;
  if (!p) return;
  if (action === 'never') { if (!vault.never.includes(p.origin)) vault.never.push(p.origin); }
  else if (action === 'save' && canEncrypt()) {
    const data = enc({ username: p.username, password: p.password });
    const it = p.update && vault.items.find(i => i.id === p.update);
    if (it) it.data = data; else vault.items.push({ id: randomUUID(), origin: p.origin, data });
  } else return;
  saveVault();
});

// ---------- settings page IPC (only from sqishdweb://settings) ----------
const fromSettings = e => { const u = e.senderFrame && e.senderFrame.url; return !!u && u.startsWith('sqishdweb://settings'); };
ipcMain.handle('settings:get', e => !fromSettings(e) ? null : {
  ...settings,
  engines: Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v.name])),
  isDefault: app.isDefaultProtocolClient('https'),
  canEncrypt: canEncrypt()
});
ipcMain.handle('settings:set', (e, key, val) => {
  if (!fromSettings(e)) return;
  if (key === 'tabPos' && ['top', 'bottom', 'left', 'right'].includes(val)) settings.tabPos = val;
  else if (key === 'engine' && Object.hasOwn(ENGINES, val)) settings.engine = val;
  else if (key === 'offerSave' && typeof val === 'boolean') settings.offerSave = val;
  else return;
  saveSettings(); sendState();
});
ipcMain.handle('settings:makeDefault', e => {
  if (!fromSettings(e)) return false;
  app.setAsDefaultProtocolClient('http');
  app.setAsDefaultProtocolClient('https');
  return app.isDefaultProtocolClient('https');
});

ipcMain.handle('pw:list', e => !fromSettings(e) ? null : {
  items: vault.items.map(i => ({ id: i.id, origin: i.origin, username: (credsFor(i.origin).find(c => c.id === i.id) || {}).username || '' })),
  never: vault.never
});
ipcMain.handle('pw:reveal', (e, id) => {
  if (!fromSettings(e)) return null;
  const it = vault.items.find(i => i.id === id);
  const c = it && credsFor(it.origin).find(c => c.id === id);
  return c ? c.password : null;
});
ipcMain.handle('pw:delete', (e, id) => { if (fromSettings(e)) { vault.items = vault.items.filter(i => i.id !== id); saveVault(); } });
ipcMain.handle('pw:unnever', (e, origin) => { if (fromSettings(e)) { vault.never = vault.never.filter(o => o !== origin); saveVault(); } });

app.whenReady().then(() => {
  loadSettings(); loadVault();
  // Google blocks embedded browsers: make requests to its sign-in page look like Firefox
  const FF_UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*'] }, (d, cb) => {
    const h = d.requestHeaders;
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    h['User-Agent'] = FF_UA;
    cb({ requestHeaders: h });
  });
  // sqishdweb://settings/<anything> -> settings page (the page picks its section from the path)
  protocol.handle('sqishdweb', req => {
    if (new URL(req.url).hostname === 'settings') return net.fetch(pathToFileURL(path.join(__dirname, 'settings.html')).href);
    return new Response('<h2 style="font-family:sans-serif">Page not found</h2>', { status: 404, headers: { 'content-type': 'text/html' } });
  });
  buildMenu(); createWindow();
});
app.on('window-all-closed', () => app.quit());
