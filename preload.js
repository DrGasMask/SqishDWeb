const { contextBridge, ipcRenderer } = require('electron');
const send = (c, ...a) => ipcRenderer.send(c, ...a);

contextBridge.exposeInMainWorld('shellApi', {
  ready: () => send('ready'),
  layout: r => send('layout', r),
  newTab: () => send('tab:new'),
  switchTab: id => send('tab:switch', id),
  closeTab: id => send('tab:close', id),
  reorder: (a, b) => send('tab:reorder', a, b),
  tabMenu: id => send('tab:menu', id),
  menu: (x, y) => send('menu', x, y),
  onPwOffer: cb => ipcRenderer.on('pw:offer', (e, o) => cb(o)),
  pwAnswer: a => send('pw:answer', a),
  nav: a => send('nav', a),
  go: t => send('go', t),
  onState: cb => ipcRenderer.on('state', (e, s) => cb(s)),
  onFocusUrl: cb => ipcRenderer.on('focus-url', () => cb())
});
