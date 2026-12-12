const { app, BrowserWindow, Menu, clipboard, session } = require('electron');

// Hide the "Electron" token so more sites treat us like a normal browser
app.userAgentFallback = app.userAgentFallback.replace(/\sElectron\/\S+/, '').replace(/\s[\w-]+\/\d[\w.]*(?=\sChrome)/, '');

// false: a link to another site opens a new window, but clicking around inside the
//        same site stays in that window (so logins and forms keep working).
// true:  every link click on a website opens a new window.
const NEW_WINDOW_FOR_SAME_SITE = false;

// Only one copy of the app at a time; opening it again just focuses a window
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  const all = BrowserWindow.getAllWindows();
  const w = all[all.length - 1];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

const hist = wc => wc.navigationHistory || wc;
const target = w => w || BrowserWindow.getFocusedWindow();

function navAction(a, w) {
  w = target(w);
  if (!w) return;
  const wc = w.webContents;
  if (a === 'back' && hist(wc).canGoBack()) hist(wc).goBack();
  else if (a === 'forward' && hist(wc).canGoForward()) hist(wc).goForward();
  else if (a === 'reload') wc.reload();
  else if (a === 'home') w.loadFile('index.html');
}

function zoom(d, w) {
  w = target(w);
  if (!w) return;
  const wc = w.webContents;
  wc.setZoomLevel(d === null ? 0 : wc.getZoomLevel() + d);
}

// ---------- windows ----------
// url omitted = the SqishDWeb home page. `from` is the window that opened this one.
function createWindow(url, from) {
  const opts = { width: 1200, height: 800, webPreferences: { contextIsolation: true, sandbox: true } };
  if (from && !from.isDestroyed() && !from.isMaximized() && !from.isFullScreen()) {
    const b = from.getBounds();
    Object.assign(opts, { x: b.x + 30, y: b.y + 30, width: b.width, height: b.height });
  }
  const w = new BrowserWindow(opts);
  w.setMenuBarVisibility(false);
  if (url) w.loadURL(url).catch(() => {}); else w.loadFile('index.html');

  const wc = w.webContents;

  // target="_blank" links and window.open() -> new window
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) createWindow(url, w);
    return { action: 'deny' };
  });

  // Normal link clicks / address changes that leave the current page -> new window
  wc.on('will-navigate', (e, urlArg) => {
    const url = e.url || urlArg;
    if (e.isSameDocument || !/^https?:/i.test(url)) return;   // our own pages and #anchors stay put
    let sameSite = false;
    try { sameSite = new URL(wc.getURL()).origin === new URL(url).origin; } catch {}
    if (sameSite && !NEW_WINDOW_FOR_SAME_SITE) return;
    e.preventDefault();
    createWindow(url, w);
  });

  // Right-click menu
  wc.on('context-menu', (e, p) => {
    const m = [];
    if (p.linkURL) m.push(
      { label: 'Open link in new window', click: () => createWindow(p.linkURL, w) },
      { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
      { type: 'separator' });
    if (p.mediaType === 'image') m.push(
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
    Menu.buildFromTemplate(m).popup({ window: w });
  });

  return w;
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Browser', submenu: [
      { label: 'Back', accelerator: 'Alt+Left', click: (mi, w) => navAction('back', w) },
      { label: 'Forward', accelerator: 'Alt+Right', click: (mi, w) => navAction('forward', w) },
      { label: 'Home', accelerator: 'Alt+Home', click: (mi, w) => navAction('home', w) },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: (mi, w) => navAction('reload', w) },
      { label: 'Reload (F5)', accelerator: 'F5', click: (mi, w) => navAction('reload', w) },
      { label: 'Developer Tools', accelerator: 'F12', click: (mi, w) => { w = target(w); if (w) w.webContents.openDevTools({ mode: 'detach' }); } },
      { type: 'separator' },
      { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
    ] },
    { role: 'editMenu' },
    { label: 'Zoom', submenu: [
      { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: (mi, w) => zoom(0.5, w) },
      { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: (mi, w) => zoom(-0.5, w) },
      { label: 'Reset Zoom', accelerator: 'CmdOrCtrl+0', click: (mi, w) => zoom(null, w) }
    ] }
  ]));
}

app.whenReady().then(() => {
  // Google blocks embedded browsers: make requests to its sign-in page look like Firefox
  const FF_UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*'] }, (d, cb) => {
    const h = d.requestHeaders;
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    h['User-Agent'] = FF_UA;
    cb({ requestHeaders: h });
  });
  buildMenu(); createWindow();
});
app.on('window-all-closed', () => app.quit());
