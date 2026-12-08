const { contextBridge, ipcRenderer } = require('electron');

// ---------- internal settings page API (only sqishdweb://settings) ----------
if (location.protocol === 'sqishdweb:' && location.hostname === 'settings') {
  contextBridge.exposeInMainWorld('settingsApi', {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (k, v) => ipcRenderer.invoke('settings:set', k, v),
    makeDefault: () => ipcRenderer.invoke('settings:makeDefault'),
    list: () => ipcRenderer.invoke('pw:list'),
    reveal: id => ipcRenderer.invoke('pw:reveal', id),
    del: id => ipcRenderer.invoke('pw:delete', id),
    unnever: o => ipcRenderer.invoke('pw:unnever', o)
  });
}

// ---------- login detection + autofill on normal websites ----------
// (nothing is exposed to the page; the page can't talk to the password store)
if (/^https?:$/.test(location.protocol)) {
  const textTypes = ['text', 'email', 'tel'];

  function findUser(pw) {
    const root = pw.form || document;
    const c = [...root.querySelectorAll('input')].filter(i =>
      textTypes.includes(i.type) && (i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING));
    return c[c.length - 1] || null;
  }

  // detect a submitted login/signup form
  document.addEventListener('submit', e => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    const pws = [...form.querySelectorAll('input[type=password]')].filter(i => i.value);
    if (!pws.length) return;
    const pw = pws[pws.length - 1];          // last one = new password / confirm field
    const user = findUser(pw);
    ipcRenderer.send('pw:submit', { username: user ? user.value : '', password: pw.value });
  }, true);

  // autofill saved login
  const setVal = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  let credsP = null, done = false;
  async function autofill() {
    if (done) return;
    const pw = [...document.querySelectorAll('input[type=password]')].find(i => !i.value && i.offsetParent !== null);
    if (!pw) return;
    credsP = credsP || ipcRenderer.invoke('pw:get');
    const creds = await credsP;
    done = true;
    if (!creds || !creds.length) return;
    const user = findUser(pw);
    if (user && !user.value) setVal(user, creds[0].username);
    setVal(pw, creds[0].password);
  }
  addEventListener('DOMContentLoaded', () => {
    autofill();
    const mo = new MutationObserver(autofill);
    mo.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 10000);
  });
}
