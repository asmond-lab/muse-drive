// Muse Drive — native Windows file manager.
// Main screen is this app's own UI. Muse and Google Drive are connected
// accounts; only the sign-in steps open a web window.
const { app, BrowserWindow, BaseWindow, WebContentsView, ipcMain, shell, dialog, nativeTheme, session, safeStorage, clipboard } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const I18N = require('./i18n');
let lang = 'en';
const t = (k, v) => I18N.t(lang, k, v);

let win;
const boundsFile = () => path.join(app.getPath('userData'), 'window-bounds.json');
function loadBounds() { try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf8')); } catch { return {}; } }
function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    width: b.width || 1240, height: b.height || 800, x: b.x, y: b.y, minWidth: 820, minHeight: 520,
    title: 'Muse Drive',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  if (b.maximized) win.maximize();
  let saveTimer;
  const saveBounds = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {
    try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch {}
  }, 300); };
  win.on('resize', saveBounds); win.on('move', saveBounds); win.on('close', saveBounds);
  // No stray windows from the app screen: a link that wants a new window
  // goes to the system browser, and the app page itself never navigates
  // away (a file dropped just outside the drop zone must not replace
  // the file manager with that file).
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!/^file:\/\/.*\/index\.html($|\?)/.test(url)) e.preventDefault();
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}
if (process.platform === 'win32') app.setAppUserModelId('ai.muse.drive');
app.whenReady().then(() => { lang = I18N.normalize(app.getLocale()); createWindow(); setupAutoUpdate(); });
ipcMain.handle('set-lang', (_e, l) => { lang = I18N.normalize(l); });
app.on('window-all-closed', () => app.quit());
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---------- In-app connect window (OAuth-style, not a stray browser) ----------
// A child window in the app's own design language: a branded header with
// sign-in -> verify -> connected steps and a cancel button sits above the
// service's own sign-in page. The window closes itself once the connection
// is verified against a real listing call; on failure it stays open with
// the reason and a retry button in the header.
// Tall enough for a two-line subtitle plus a wrapped failure reason and
// its diagnostic detail; at 168 the failed state could clip.
const CONNECT_HEADER_H = 196;
// Sign-in pages love popups (Google especially). Left alone, Electron
// opens them as a separate window that does not share this view's
// session partition, so the user signs in there and the connect window
// still sees a signed-out session forever. Load popups in the same
// view instead: same partition, header steps stay visible, and the
// probe sees the login finish.
function keepPopupsInView(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) wc.loadURL(url);
    return { action: 'deny' };
  });
}
// Bring a connect window to the front, above the main window (whose
// settings modal otherwise covers it), and give it focus. The always-on-top
// flag is only held briefly so the window does not pin itself over other
// apps while the user signs in.
function raiseWindow(bw) {
  if (!bw || bw.isDestroyed()) return;
  try { if (bw.isMinimized && bw.isMinimized()) bw.restore(); } catch {}
  bw.show();
  try { bw.setAlwaysOnTop(true); } catch {}
  try { if (bw.moveTop) bw.moveTop(); } catch {}
  bw.focus();
  setTimeout(() => { try { if (!bw.isDestroyed()) bw.setAlwaysOnTop(false); } catch {} }, 1500);
}
function createConnectWindow(service, partition, title) {
  const bg = nativeTheme.shouldUseDarkColors ? '#2b2b2b' : '#ffffff';
  if (typeof BaseWindow === 'function' && typeof WebContentsView === 'function') {
    const bw = new BaseWindow({ width: 560, height: 780, minWidth: 440, minHeight: 560,
      title, parent: win, icon: path.join(__dirname, '..', 'build', 'icon.png'),
      backgroundColor: bg, autoHideMenuBar: true, show: false });
    const header = new WebContentsView({ webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
    const page = new WebContentsView({ webPreferences: {
      partition, contextIsolation: true, nodeIntegration: false } });
    bw.contentView.addChildView(header);
    bw.contentView.addChildView(page);
    keepPopupsInView(page.webContents);
    const layout = () => {
      const b = bw.getContentBounds();
      header.setBounds({ x: 0, y: 0, width: b.width, height: CONNECT_HEADER_H });
      page.setBounds({ x: 0, y: CONNECT_HEADER_H, width: b.width,
        height: Math.max(0, b.height - CONNECT_HEADER_H) });
    };
    layout(); bw.on('resize', layout);
    // The header page loads asynchronously, but connect state can change
    // before it is ready (already signed in -> opening/failed at once).
    // A state sent then is lost, and the callers' de-duplication means it
    // is never resent, leaving the header stuck on "waiting for login".
    // Keep the last state and replay it once the header has loaded.
    let lastHeader = null;
    header.webContents.on('did-finish-load', () => {
      if (lastHeader && !header.webContents.isDestroyed())
        header.webContents.send('connect-header', lastHeader);
    });
    header.webContents.loadFile(path.join(__dirname, 'connect.html'),
      { query: { service, lang } });
    // Show the window right away. This used to wait for 'ready-to-show',
    // but a BaseWindow (unlike BrowserWindow) may never emit it, leaving
    // the sign-in window hidden forever while Settings sat on "waiting
    // for sign-in" with no window to sign in to.
    raiseWindow(bw);
    bw.once('ready-to-show', () => raiseWindow(bw));
    const obj = {
      service, finished: false, suppressClosed: false,
      webContents: page.webContents,
      loadURL: u => page.webContents.loadURL(u),
      focus: () => raiseWindow(bw),
      isVisible: () => !bw.isDestroyed() && bw.isVisible(),
      close: () => { if (!bw.isDestroyed()) bw.close(); },
      isDestroyed: () => bw.isDestroyed(),
      on: (ev, cb) => bw.on(ev, cb),
      setHeader: (state, reason, detail) => {
        lastHeader = { service, state, reason: reason || '',
          detail: detail || '', lang };
        if (!header.webContents.isDestroyed())
          header.webContents.send('connect-header', lastHeader);
      }
    };
    return obj;
  }
  // Fallback for older Electron without BaseWindow/WebContentsView.
  const bw = new BrowserWindow({ width: 560, height: 780, title, parent: win,
    autoHideMenuBar: true, backgroundColor: bg,
    webPreferences: { partition, contextIsolation: true, nodeIntegration: false } });
  keepPopupsInView(bw.webContents);
  raiseWindow(bw);
  return { service, finished: false, suppressClosed: false, webContents: bw.webContents,
    loadURL: u => bw.loadURL(u), focus: () => raiseWindow(bw),
    isVisible: () => !bw.isDestroyed() && bw.isVisible(), close: () => bw.close(),
    isDestroyed: () => bw.isDestroyed(), on: (ev, cb) => bw.on(ev, cb), setHeader: () => {} };
}
ipcMain.handle('connect-cancel', (_e, service) => {
  const w = service === 'google' ? googleConnectWin : museConnectWin;
  if (w && !w.isDestroyed()) { w.close(); return true; }
  // No window to close (already gone): still settle and tell Settings, so
  // it cannot stay stuck on "waiting for sign-in" with only a Cancel button.
  if (service === 'google') {
    googleConnectWin = null;
    if (googleConnectSettle) { googleConnectSettle(false); googleConnectSettle = null; }
    send('google-connect-status', { state: 'cancelled', reason: '', detail: '' });
  } else {
    museConnectWin = null; museConnectPromise = null;
    if (museConnectSettle) { museConnectSettle(false); museConnectSettle = null; }
    send('muse-connect-status', { state: 'cancelled', reason: '', detail: '' });
  }
  return true;
});
// If the sign-in window is not actually visible a few seconds after
// connecting starts, raise it again; if it still is not visible, say so
// in Settings (with a reopen button) instead of waiting forever.
function watchConnectWindowVisible(myWin, isFinished, setState) {
  setTimeout(() => {
    if (isFinished() || myWin.isDestroyed() || myWin.isVisible()) return;
    myWin.focus();
    setTimeout(() => {
      if (isFinished() || myWin.isDestroyed() || myWin.isVisible()) return;
      setState('window-hidden');
    }, 1000);
  }, 3000);
}
ipcMain.handle('connect-retry', (_e, service) => {
  if (service === 'google') {
    if (googleConnectWin && !googleConnectWin.isDestroyed()) {
      googleConnectWin.suppressClosed = true; googleConnectWin.close(); googleConnectWin = null;
    }
    startGoogleConnect();
  } else {
    if (museConnectWin && !museConnectWin.isDestroyed()) {
      museConnectWin.suppressClosed = true; museConnectWin.close(); museConnectWin = null;
    }
    startMuseConnect();
  }
  return true;
});
// Explicit Cookie header for a URL from a session partition. A main-process
// session.fetch does not reliably attach the partition's cookies on its
// own, which made live sign-in sessions look expired ("missing required
// authentication credential"), so every authenticated call sends them.
// Abort signal that fires after ms (0 = no timeout). Session fetches had
// no timeout at all, so one hung request froze the connect probe (its
// busy flag never cleared), the startup session check, and every later
// call behind it. Small API calls time out; big uploads opt out.
function timedSignal(ms) {
  if (!ms) return undefined;
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), ms);
  if (timer.unref) timer.unref();
  return c.signal;
}
async function cookieHeader(sess, url) {
  try {
    const cookies = await sess.cookies.get({ url });
    return cookies.map(c => c.name + '=' + c.value).join('; ');
  } catch { return ''; }
}


// ---------- Settings (encrypted at rest when the OS keychain is available) ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    if (raw.enc && safeStorage.isEncryptionAvailable())
      return JSON.parse(safeStorage.decryptString(Buffer.from(raw.enc, 'base64')));
    return raw.plain || {};
  } catch { return {}; }
}
function saveSettings(s) {
  try {
    const body = safeStorage.isEncryptionAvailable()
      ? { enc: safeStorage.encryptString(JSON.stringify(s)).toString('base64') }
      : { plain: s };
    fs.writeFileSync(settingsFile(), JSON.stringify(body));
  } catch {}
}
let settings = null;
const S = () => (settings ??= loadSettings());
const saveS = () => saveSettings(S());

// ---------- Local files ----------
async function entryOf(full) {
  const st = await fsp.stat(full).catch(() => null);
  if (!st) return null;
  return { name: path.basename(full), path: full, isDir: st.isDirectory(),
    size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs,
    ext: path.extname(full).slice(1).toLowerCase() };
}
async function uniqueDest(dir, name) {
  let dest = path.join(dir, name);
  if (!fs.existsSync(dest)) return dest;
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; ; i++) { dest = path.join(dir, `${base} (${i})${ext}`); if (!fs.existsSync(dest)) return dest; }
}
async function moveOne(src, destDir) {
  const dest = await uniqueDest(destDir, path.basename(src));
  try { await fsp.rename(src, dest); }
  catch { await fsp.cp(src, dest, { recursive: true }); await fsp.rm(src, { recursive: true, force: true }); }
  return dest;
}
ipcMain.handle('paths', () => ({
  home: os.homedir(), desktop: app.getPath('desktop'), documents: app.getPath('documents'),
  downloads: app.getPath('downloads'), pictures: app.getPath('pictures'),
  music: app.getPath('music'), videos: app.getPath('videos')
}));
ipcMain.handle('drives', async () => {
  const out = [];
  if (process.platform === 'win32') {
    for (let c = 65; c <= 90; c++) {
      const root = String.fromCharCode(c) + ':\\';
      if (fs.existsSync(root)) out.push({ name: t('localDisk', { d: String.fromCharCode(c) }), path: root });
    }
  } else out.push({ name: t('root'), path: '/' });
  return out;
});
ipcMain.handle('list', async (_e, dir) => {
  const names = await fsp.readdir(dir);
  const entries = [];
  for (const n of names) { const en = await entryOf(path.join(dir, n)); if (en) entries.push(en); }
  return entries;
});
ipcMain.handle('statPath', async (_e, p) => {
  try { const st = await fsp.stat(p); return { exists: true, isDir: st.isDirectory() }; }
  catch { return { exists: false, isDir: false }; }
});
ipcMain.handle('open', (_e, p) => shell.openPath(p));
ipcMain.handle('openExternal', (_e, url) => { if (/^https:\/\//.test(url)) return shell.openExternal(url); });
ipcMain.handle('showInFolder', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('copyText', (_e, text) => { clipboard.writeText(String(text || '')); });
ipcMain.handle('mkdir', async (_e, dir) => { const d = await uniqueDest(dir, t('newFolderName')); await fsp.mkdir(d); return d; });
ipcMain.handle('newText', async (_e, dir) => { const d = await uniqueDest(dir, t('newTextName')); await fsp.writeFile(d, ''); return d; });
ipcMain.handle('rename', async (_e, p, newName) => {
  const dest = path.join(path.dirname(p), newName);
  if (dest !== p && fs.existsSync(dest)) throw new Error(t('nameExists'));
  await fsp.rename(p, dest); return dest;
});
ipcMain.handle('trash', async (_e, paths) => { for (const p of paths) await shell.trashItem(p); });
ipcMain.handle('confirm', async (_e, message, detail) => {
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: [t('deleteBtn'), t('cancel')],
    defaultId: 1, cancelId: 1, title: t('deleteTitle'), message, detail });
  return r.response === 0;
});
ipcMain.handle('deleteForever', async (_e, paths) => {
  for (const p of paths) await fsp.rm(p, { recursive: true, force: true });
  return true;
});
ipcMain.handle('paste', async (_e, paths, destDir, mode) => {
  const done = [];
  for (const p of paths) {
    if (mode === 'cut') { if (path.dirname(p) !== destDir) done.push(await moveOne(p, destDir)); }
    else { const dest = await uniqueDest(destDir, path.basename(p)); await fsp.cp(p, dest, { recursive: true }); done.push(dest); }
  }
  return done;
});
ipcMain.handle('moveTo', async (_e, paths, destDir) => {
  const done = [];
  for (const p of paths) if (p !== destDir && path.dirname(p) !== destDir) done.push(await moveOne(p, destDir));
  return done;
});
const MIME = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp',
  bmp:'image/bmp', svg:'image/svg+xml', pdf:'application/pdf', mp3:'audio/mpeg', wav:'audio/wav',
  ogg:'audio/ogg', mp4:'video/mp4', webm:'video/webm', mov:'video/quicktime', txt:'text/plain',
  md:'text/markdown', json:'application/json', csv:'text/csv', log:'text/plain' };
const mimeOf = name => MIME[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';
async function previewBytes(buf, name) {
  const mime = mimeOf(name);
  if (mime.startsWith('text/') || mime === 'application/json')
    return { kind: 'text', text: buf.subarray(0, 512 * 1024).toString('utf8') };
  if (/^(image|audio|video)\//.test(mime) || mime === 'application/pdf') {
    if (buf.length > 40 * 1024 * 1024) return { kind: 'none' };
    return { kind: mime.split('/')[0] === 'application' ? 'pdf' : mime.split('/')[0],
      dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
  }
  return { kind: 'none' };
}
ipcMain.handle('previewLocal', async (_e, p) => previewBytes(await fsp.readFile(p), p));
ipcMain.handle('pickFiles', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
async function saveDownload(name, buf) {
  const dest = await uniqueDest(app.getPath('downloads'), name);
  await fsp.writeFile(dest, buf);
  send('download-done', dest);
  return dest;
}

// ---------- Google Drive (sign-in session, same approach as Muse) ----------
// No OAuth client ID and no API key of our own. The user signs in to Google
// in a web window once; the app keeps that session and talks to the same
// internal Drive endpoint the Drive web page itself uses
// (clients6.google.com/drive/v2internal), authenticated with the session
// cookies plus a SAPISIDHASH header derived from the SAPISID cookie — the
// approach public tools such as yt-dlp use to list Drive folders from a
// signed-in browser session. The web page's own client key is read from the
// page at runtime; nothing secret is shipped in the code. If the session
// expires, connecting again refreshes it.
const googleSession = () => session.fromPartition('persist:google');
let googleKey = '', googleVersion = '';
ipcMain.handle('google-status', () => ({
  connected: !!S().googleConnected, email: S().googleEmail || ''
}));
ipcMain.handle('google-disconnect', async () => {
  delete S().googleConnected; delete S().googleEmail; delete S().googleRootId;
  delete S().googleTokens; delete S().googleClientId; delete S().googleClientSecret;
  googleKey = ''; saveS();
  await googleSession().clearStorageData().catch(() => {});
  return true;
});
const GOOGLE_ORIGIN = 'https://drive.google.com';
function googleAuthError(status) {
  const e = new Error(t('googleSessionExpired')); e.auth = true;
  if (status) e.status = status;
  return e;
}
// Language-neutral diagnostic token for a failed verification call (HTTP
// status or a network error code, never a credential or URL query), shown
// next to the failure reason so a screenshot says why connecting failed.
function verifyToken(e) {
  if (e && e.detail) return e.detail;
  if (e && e.message === 'unexpected') return 'bad-response';
  if (e && e.status) return 'HTTP ' + e.status;
  const code = e && ((e.cause && e.cause.code) || e.code);
  if (code && /^[A-Z0-9_]+$/.test(code)) return code;
  return 'network';
}
async function googleAuthHeaders() {
  // All session cookies for Google domains, not just ones a drive.google.com
  // URL would carry: SAPISID lives on .google.com and the API host is
  // clients6.google.com, so both the hash cookies and the Cookie header
  // must be assembled explicitly.
  let cookies = [];
  try { cookies = await googleSession().cookies.get({}); } catch {}
  cookies = cookies.filter(c => /(^|\.)google\.com$/.test((c.domain || '').replace(/^\./, '')));
  const byName = n => (cookies.find(c => c.name === n) || {}).value || '';
  // Each cookie variant has its own hash label; sending a __Secure-3PAPISID
  // value under the plain SAPISIDHASH label is rejected as if no credential
  // had been sent at all. The hash input origin must match the x-origin /
  // Origin headers exactly, or the same rejection happens.
  const ts = Math.floor(Date.now() / 1000);
  const parts = [];
  for (const [cookie, label] of [['SAPISID', 'SAPISIDHASH'],
      ['__Secure-1PAPISID', 'SAPISID1PHASH'], ['__Secure-3PAPISID', 'SAPISID3PHASH']]) {
    const v = byName(cookie);
    if (v) parts.push(label + ' ' + ts + '_' +
      crypto.createHash('sha1').update(ts + ' ' + v + ' ' + GOOGLE_ORIGIN).digest('hex'));
  }
  if (!parts.length) throw googleAuthError();
  const headers = { Authorization: parts.join(' '),
    Origin: GOOGLE_ORIGIN, 'x-origin': GOOGLE_ORIGIN,
    Referer: GOOGLE_ORIGIN + '/', 'x-goog-authuser': '0',
    Cookie: cookies.map(c => c.name + '=' + c.value).join('; ') };
  if (googleVersion) headers['X-Goog-Drive-Client-Version'] = googleVersion;
  return headers;
}
async function googleRefreshKey() {
  try {
    const r = await googleSession().fetch('https://drive.google.com/drive/my-drive', {
      credentials: 'include', signal: timedSignal(15000),
      headers: { Cookie: await cookieHeader(googleSession(), 'https://drive.google.com/'),
        Referer: GOOGLE_ORIGIN + '/' } });
    const html = await r.text();
    if (/accounts\.google\.com|ServiceLogin/.test(r.url || '') ||
        /<title>[^<]*(Sign in|로그인|ログイン|登录)/i.test(html)) return false;
    const key = html.match(/"apiKey"\s*:\s*"(AIza[0-9A-Za-z_-]{35})"/) ||
      html.match(/api[_-]?key["']?\s*[:=]\s*["'](AIza[0-9A-Za-z_-]{35})["']/i) ||
      html.match(/(AIza[0-9A-Za-z_-]{35})/);
    if (key) googleKey = key[1];
    const ver = html.match(/"driveVersion"\s*:\s*"([^"]+)"/) ||
      html.match(/drive[_-]?version["']?\s*[:=]\s*["']([^"']+)["']/i);
    if (ver) googleVersion = ver[1];
    return !!googleKey;
  } catch { return false; }
}
async function gApiRaw(pathname, opts = {}, retry = true) {
  if (!googleKey) await googleRefreshKey();
  const sep = pathname.includes('?') ? '&' : '?';
  const url = 'https://clients6.google.com' + pathname +
    (googleKey ? sep + 'key=' + encodeURIComponent(googleKey) : '');
  const r = await googleSession().fetch(url, { credentials: 'include', ...opts,
    signal: timedSignal(opts.timeoutMs ?? 30000),
    headers: { ...(await googleAuthHeaders()), ...(opts.headers || {}) } });
  if ((r.status === 401 || r.status === 403) && retry) {
    googleKey = '';
    if (await googleRefreshKey()) return gApiRaw(pathname, opts, false);
  }
  const text = opts.raw ? '' : await r.text();
  let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) {
    const msg = (j && j.error && (j.error.message || j.error)) || '';
    // Never surface Google's raw credential error to the user.
    if (r.status === 401 || r.status === 403 ||
        /authentication credential|unauthenticated|login required|invalid credentials/i.test(String(msg)))
      throw googleAuthError(r.status);
    const err = new Error(t('googleRequestFailed', { detail: 'HTTP ' + r.status }));
    err.status = r.status; err.detail = 'HTTP ' + r.status; throw err;
  }
  if (opts.raw) return r;
  // A 200 that is not JSON is a sign-in/app page, not Drive data: treat it
  // as an expired session so the caller reopens sign-in and retries,
  // instead of silently returning {} and showing an empty drive.
  if (!j || typeof j !== 'object') throw googleAuthError(r.status);
  return j;
}
let googleRefreshPromise = null;
async function gApi(pathname, opts = {}) {
  try { return await gApiRaw(pathname, opts); }
  catch (e) {
    if (!e || !e.auth || opts.internal) throw e;
    // Session really is gone: reopen the in-app sign-in, let the user sign
    // in again, then retry the original call once instead of stranding
    // them on a raw credential error.
    googleRefreshPromise ??= startGoogleConnect().finally(() => { googleRefreshPromise = null; });
    const reconnected = await googleRefreshPromise.catch(() => false);
    if (reconnected) return gApiRaw(pathname, opts);
    throw googleAuthError();
  }
}
const G_FIELDS = 'items(id,title,mimeType,fileSize,modifiedDate,parents(id),thumbnailLink,explicitlyTrashed),nextPageToken';
function gEntry(f) {
  return { id: f.id, name: f.title, isDir: f.mimeType === 'application/vnd.google-apps.folder',
    size: Number(f.fileSize || 0), mtime: f.modifiedDate ? Date.parse(f.modifiedDate) : 0,
    mime: f.mimeType, ext: path.extname(f.title || '').slice(1).toLowerCase(),
    thumb: f.thumbnailLink || '' };
}
async function googleAbout(opts = {}) {
  const a = await gApi('/drive/v2internal/about?fields=user,quotaBytesTotal,quotaBytesUsed,rootFolderId', opts);
  if (a.rootFolderId) { S().googleRootId = a.rootFolderId; }
  const email = (a.user && a.user.emailAddress) || '';
  if (email) S().googleEmail = email;
  saveS();
  return { email, used: Number(a.quotaBytesUsed || 0), total: Number(a.quotaBytesTotal || 0) };
}
ipcMain.handle('google-about', (_e, quiet) => googleAbout({ internal: !!quiet }));
ipcMain.handle('google-list', async (_e, parentId, trashed) => {
  const parent = (!parentId || parentId === 'root') ? (S().googleRootId || 'root') : parentId;
  const q = trashed ? 'trashed = true' : `'${parent}' in parents and trashed = false`;
  const out = []; let pageToken = '';
  do {
    const u = '/drive/v2internal/files?' + new URLSearchParams({ q, fields: G_FIELDS,
      maxResults: '1000', supportsTeamDrives: 'true', includeItemsFromAllDrives: 'true',
      ...(pageToken ? { pageToken } : {}) });
    const j = await gApi(u);
    out.push(...(j.items || []).map(gEntry));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
});
const gParent = id => (!id || id === 'root') ? (S().googleRootId || 'root') : id;
ipcMain.handle('google-mkdir', async (_e, parentId, name) => {
  const j = await gApi('/drive/v2internal/files', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: name || t('newFolderName'),
      mimeType: 'application/vnd.google-apps.folder', parents: [{ id: gParent(parentId) }] }) });
  return j.id;
});
ipcMain.handle('google-rename', (_e, id, name) => gApi('/drive/v2internal/files/' + id,
  { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: name }) }));
ipcMain.handle('google-trash', async (_e, ids, trashed) => {
  for (const id of ids)
    await gApi(`/drive/v2internal/files/${id}/${trashed ? 'trash' : 'untrash'}`, { method: 'POST' });
});
ipcMain.handle('google-delete', async (_e, ids) => {
  for (const id of ids) await gApi('/drive/v2internal/files/' + id, { method: 'DELETE' });
});
ipcMain.handle('google-move', async (_e, ids, destId) => {
  for (const id of ids) {
    const meta = await gApi(`/drive/v2internal/files/${id}?fields=parents(id)`);
    const remove = (meta.parents || []).map(p => p.id).join(',');
    await gApi(`/drive/v2internal/files/${id}?addParents=${encodeURIComponent(gParent(destId))}` +
      (remove ? '&removeParents=' + encodeURIComponent(remove) : ''),
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  }
});
ipcMain.handle('google-copy', async (_e, ids, destId) => {
  // Items may be plain ids or {id, name}; a name keeps the copy's title
  // as-is instead of Drive's default "Copy of ..." (folder copies rely on it).
  for (const it of ids) {
    const id = typeof it === 'string' ? it : it.id;
    await gApi(`/drive/v2internal/files/${id}/copy`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parents: [{ id: gParent(destId) }],
        ...(it && it.name ? { title: it.name } : {}) }) });
  }
});
async function googleUploadOne(p, parentId, state) {
  if (++state.n > 2000) throw new Error(t('uploadTooMany'));
  const st = await fsp.stat(p);
  if (st.isDirectory()) {
    const j = await gApi('/drive/v2internal/files', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: path.basename(p),
        mimeType: 'application/vnd.google-apps.folder', parents: [{ id: gParent(parentId) }] }) });
    for (const name of await fsp.readdir(p))
      await googleUploadOne(path.join(p, name), j.id, state);
    return;
  }
  {
    const data = await fsp.readFile(p);
    const boundary = 'md' + crypto.randomBytes(12).toString('hex');
    const meta = JSON.stringify({ title: path.basename(p), parents: [{ id: gParent(parentId) }] });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mimeOf(p)}\r\n\r\n`),
      data, Buffer.from(`\r\n--${boundary}--`)]);
    await gApi('/upload/drive/v2internal/files?uploadType=multipart', { method: 'POST',
      timeoutMs: 0,
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  }
}
ipcMain.handle('google-upload', async (_e, localPaths, parentId) => {
  const state = { n: 0 };
  for (const p of localPaths) await googleUploadOne(p, parentId, state);
  return true;
});
async function gDownloadBytesRaw(id, mime) {
  const exportMap = {
    'application/vnd.google-apps.document': ['document', 'pdf'],
    'application/vnd.google-apps.spreadsheet': ['spreadsheets', 'xlsx'],
    'application/vnd.google-apps.presentation': ['presentation', 'pdf'],
    'application/vnd.google-apps.drawing': ['drawings', 'png'] };
  const exp = exportMap[mime];
  let url = exp ? `https://docs.google.com/${exp[0]}/d/${id}/export?format=${exp[1]}`
    : `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  const get = async u => googleSession().fetch(u, { credentials: 'include',
    headers: { Cookie: await cookieHeader(googleSession(), u),
      Referer: GOOGLE_ORIGIN + '/' } });
  let r = await get(url);
  let buf = Buffer.from(await r.arrayBuffer());
  // Large files land on a virus-scan confirmation page first.
  if (!exp && (r.headers.get('content-type') || '').includes('text/html')) {
    const confirm = buf.toString('utf8').match(/confirm=([0-9A-Za-z_-]+)/);
    if (confirm) {
      r = await get(url + '&confirm=' + confirm[1]);
      buf = Buffer.from(await r.arrayBuffer());
    }
  }
  if (!r.ok || (r.headers.get('content-type') || '').includes('text/html'))
    throw googleAuthError();
  return buf;
}
async function gDownloadBytes(id, mime) {
  try { return await gDownloadBytesRaw(id, mime); }
  catch (e) {
    if (!e || !e.auth) throw e;
    googleRefreshPromise ??= startGoogleConnect().finally(() => { googleRefreshPromise = null; });
    if (await googleRefreshPromise.catch(() => false))
      return gDownloadBytesRaw(id, mime);
    throw googleAuthError();
  }
}
ipcMain.handle('google-download', async (_e, id, name, mime) =>
  saveDownload(name, await gDownloadBytes(id, mime)));
ipcMain.handle('google-preview', async (_e, id, name, mime) =>
  previewBytes(await gDownloadBytes(id, mime), name));
let googleConnectWin = null, googleConnectPromise = null, googleConnectSettle = null;
ipcMain.handle('google-connect', async () => { startGoogleConnect(); return { pending: true }; });
function startGoogleConnect() {
  if (googleConnectWin && !googleConnectWin.isDestroyed()) {
    if (!googleConnectWin.finished) { googleConnectWin.focus(); return googleConnectPromise || Promise.resolve(false); }
    googleConnectWin.suppressClosed = true; googleConnectWin.close(); googleConnectWin = null;
  }
  googleConnectPromise = new Promise(res => { googleConnectSettle = res; });
  try {
    googleConnectWin = createConnectWindow('google', 'persist:google', t('connectTitleGoogle'));
    googleConnectWin.loadURL('https://drive.google.com/drive/my-drive');
  } catch {
    googleConnectWin = null;
    if (googleConnectSettle) { googleConnectSettle(false); googleConnectSettle = null; }
    send('google-connect-status', { state: 'failed', reason: 'window', detail: '' });
    return googleConnectPromise;
  }
  const myWin = googleConnectWin;
  const deadline = Date.now() + 10 * 60 * 1000;
  let finished = false, busy = false, driveOpenSince = 0, lastState = '', lastDetail = '';
  let lastVerify = '';
  const setState = (state, reason, detail) => {
    detail = detail || '';
    if (state === lastState && detail === lastDetail && !reason) return;
    lastState = state; lastDetail = detail;
    send('google-connect-status', { state, reason: reason || '', detail });
    myWin.setHeader(state, reason, detail);
  };
  const settle = ok => { if (googleConnectSettle) { googleConnectSettle(ok); googleConnectSettle = null; } };
  const finish = () => {
    S().googleConnected = true; saveS(); finished = true; myWin.finished = true;
    clearInterval(timer); settle(true);
    setState('connected');
    send('google-connected', { email: S().googleEmail || '' });
    // Let the "connected" step show briefly, then close by itself.
    setTimeout(() => { if (!myWin.isDestroyed()) myWin.close(); }, 900);
  };
  const fail = reason => {
    finished = true; myWin.finished = true; clearInterval(timer); settle(false);
    setState('failed', reason, lastDetail);
    // Window stays open: header shows the reason and a retry button.
  };
  setState('waiting-login');
  watchConnectWindowVisible(myWin, () => finished, setState);
  const timer = setInterval(async () => {
    if (finished || busy) return;
    if (myWin.isDestroyed()) { clearInterval(timer); return; }
    if (Date.now() > deadline) { fail('timeout'); return; }
    busy = true;
    try {
      const probes = await probeFrames(myWin.webContents);
      const main = probes[0] || { url: '', text: '' };
      let u = null; try { u = new URL(main.url); } catch {}
      const baseDetail = u ? u.hostname + u.pathname : '';
      const detail = lastVerify ? baseDetail + ' · ' + lastVerify : baseDetail;
      const onLogin = !u || /accounts\.google|ServiceLogin|signin/i.test(main.url) || main.hasPassword;
      const driveOpen = !!u && u.hostname === 'drive.google.com' && !onLogin &&
        /My Drive|내 드라이브|マイドライブ|我的云端硬盘|Google Drive/.test(main.title + ' ' + main.text);
      if (onLogin && !driveOpen) { driveOpenSince = 0; lastVerify = ''; setState('waiting-login', '', baseDetail); return; }
      setState(driveOpen ? 'opening' : 'searching', '', detail);
      // Connected only when a real Drive call verifies the session. The
      // open Drive screen alone proved nothing: it marked accounts
      // connected whose API calls then all failed as credential errors.
      try {
        const about = await googleAbout({ internal: true });
        if (about && (about.email || about.total || S().googleRootId)) { finish(); return; }
        lastVerify = 'empty-response';
      } catch (e) { lastVerify = verifyToken(e); }
      if (driveOpen) {
        if (!driveOpenSince) driveOpenSince = Date.now();
        else if (Date.now() - driveOpenSince > 45000) {
          lastDetail = lastVerify ? baseDetail + ' · ' + lastVerify : baseDetail;
          fail('verify');
        }
      }
    } catch {} finally { busy = false; }
  }, 2000);
  myWin.on('closed', () => {
    clearInterval(timer);
    if (googleConnectWin === myWin) googleConnectWin = null;
    if (!finished && !myWin.suppressClosed) { settle(false); setState('cancelled', '', lastDetail); }
  });
  return googleConnectPromise;
}

// ---------- Muse account (sign-in window + Drive space actions) ----------
// The Muse Drive space exposes actions (getDrive, uploadFile, trashFile, ...)
// at "<space>/actions" for the signed-in owner. There is no public API key, so
// the app signs in once in a web window, finds the opened Drive space, and
// then calls those actions with the saved session. The main screen stays
// native. If the session expires, connecting again refreshes it.
const museSession = () => session.fromPartition('persist:muse');
ipcMain.handle('muse-status', () => ({ connected: !!S().museEndpoint, usageBytes: S().museUsageBytes || null, quotaBytes: S().museQuotaBytes || null }));
ipcMain.handle('muse-disconnect', async () => {
  delete S().museEndpoint; delete S().museAssertion; saveS();
  await museSession().clearStorageData().catch(() => {});
  return true;
});
// One action call against a candidate endpoint. The viewer_assertion
// captured when the space was opened is short-lived, so a stale one must
// not make a live sign-in session look expired: try with it, then without
// it, always sending the session cookies (credentials:'include' — without
// it, a main-process fetch sends no cookies at all and every call 401s).
// The space client (space/client/src/api.ts) POSTs {action, args} to
// ./actions. Accept every plausible success envelope — {data}, {result},
// {ok:true,data}, or the payload itself — instead of assuming one shape.
// A 200 whose body is HTML or not JSON means the saved endpoint/session
// no longer reaches the actions handler (sign-in page or stale endpoint);
// that must trigger reconnect-and-retry, not a dead-end "Muse error 200".
function unwrapMuse(j) {
  if (!j || typeof j !== 'object') return { ok: false, shape: 'non-json' };
  if (j.error) {
    const m = typeof j.error === 'string' ? j.error
      : (j.error.message || j.error.code || '');
    return { ok: false, shape: 'error-field', message: String(m || '') };
  }
  if ('data' in j) return { ok: true, data: j.data };
  if ('result' in j) return { ok: true, data: j.result };
  return { ok: true, data: j };
}
function museShapeToken(status, shape, j) {
  let tok = 'HTTP ' + status + ' · ' + shape;
  if (j && typeof j === 'object') {
    const keys = Object.keys(j).filter(k => /^[A-Za-z0-9_]+$/.test(k)).slice(0, 6);
    if (keys.length) tok += ' · ' + keys.join(',');
  }
  return tok;
}
async function museCallRaw(action, args, endpoint, assertion) {
  const variants = assertion ? [assertion, ''] : [''];
  let last = null;
  for (const a of variants) {
    const url = endpoint + (a ? '?viewer_assertion=' + encodeURIComponent(a) : '');
    const r = await museSession().fetch(url, { method: 'POST', credentials: 'include',
      signal: timedSignal(action === 'uploadFile' ? 0 : 20000),
      headers: { 'content-type': 'application/json',
        Cookie: await cookieHeader(museSession(), url),
        Origin: 'https://muse.ai', Referer: 'https://muse.ai/' },
      body: JSON.stringify({ action, args: args || {} }) });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch {}
    const shape = j ? null
      : ((r.headers.get('content-type') || '').includes('text/html') ||
         /^\s*</.test(text) ? 'html' : 'non-json');
    const un = shape ? { ok: false, shape } : unwrapMuse(j);
    if (r.ok && un.ok) {
      if (a !== (S().museAssertion || '')) { S().museAssertion = a; saveS(); }
      return { ok: true, data: un.data };
    }
    last = { ok: false, status: r.status, shape: un.shape || 'http',
      detail: museShapeToken(r.status, un.shape || 'http', j),
      message: un.message || '' };
    if (r.status !== 401 && r.status !== 403) break;
  }
  return last;
}
let museRefreshPromise = null;
async function museCall(action, args, opts = {}) {
  const endpoint = S().museEndpoint;
  let last = null;
  if (endpoint) {
    const r = await museCallRaw(action, args, endpoint, S().museAssertion || '');
    if (r.ok) return r.data;
    last = r;
    // A real action-level error (JSON error field on a non-auth status) is
    // the space answering: surface it, reconnecting would not help.
    const reconnectable = r.status === 401 || r.status === 403 ||
      r.shape === 'html' || r.shape === 'non-json';
    if (!reconnectable) {
      const err = new Error(r.message ||
        t('museRequestFailed', { detail: r.detail }));
      err.status = r.status; err.detail = r.detail; throw err;
    }
    if (opts.internal) {
      const err = new Error(t('museSessionExpired'));
      err.status = r.status; err.detail = r.detail; throw err;
    }
  } else if (opts.internal) throw new Error(t('museNotConnected'));
  // Auth failed, the saved endpoint answered with a page instead of action
  // JSON (the old "Muse error 200"), or never connected: reopen the in-app
  // sign-in, rediscover/re-verify the space there, then retry the original
  // call once. If that still fails, the connect window stays open with the
  // reason and a retry button, and this error names the response shape.
  museRefreshPromise ??= startMuseConnect().finally(() => { museRefreshPromise = null; });
  const reconnected = await museRefreshPromise.catch(() => false);
  if (reconnected && S().museEndpoint) {
    const r = await museCallRaw(action, args, S().museEndpoint, S().museAssertion || '');
    if (r.ok) return r.data;
    last = r;
  }
  const err = new Error(last
    ? t('museRequestFailed', { detail: last.detail })
    : t('museSessionExpired'));
  if (last) { err.status = last.status; err.detail = last.detail; }
  throw err;
}
ipcMain.handle('muse-action', (_e, action, args, quiet) =>
  museCall(action, args, { internal: !!quiet }));
async function museUploadOne(p, folderId, state) {
  if (++state.n > 2000) throw new Error(t('uploadTooMany'));
  const st = await fsp.stat(p);
  if (st.isDirectory()) {
    const r = await museCall('createFolder',
      { name: path.basename(p), parentId: folderId ?? null });
    for (const name of await fsp.readdir(p))
      await museUploadOne(path.join(p, name), r.id, state);
    return;
  }
  if (st.size > 100 * 1024 * 1024) throw new Error(t('museFileTooBig'));
  const data = await fsp.readFile(p);
  await museCall('uploadFile', { name: path.basename(p), mime: mimeOf(p),
    folderId: folderId ?? null, dataBase64: data.toString('base64') });
}
ipcMain.handle('muse-upload', async (_e, localPaths, folderId) => {
  const state = { n: 0 };
  for (const p of localPaths) await museUploadOne(p, folderId, state);
  return true;
});
ipcMain.handle('muse-download', async (_e, name, url) => {
  if (!url) throw new Error(t('noDownloadUrl'));
  const r = await museSession().fetch(url, { credentials: 'include',
    headers: { Cookie: await cookieHeader(museSession(), url) } });
  if (!r.ok) throw new Error(t('museRequestFailed', { detail: 'HTTP ' + r.status }));
  return saveDownload(name, Buffer.from(await r.arrayBuffer()));
});
ipcMain.handle('muse-preview', async (_e, name, url) => {
  if (!url) return { kind: 'none' };
  const r = await museSession().fetch(url, { credentials: 'include',
    headers: { Cookie: await cookieHeader(museSession(), url) } });
  if (!r.ok) return { kind: 'none' };
  return previewBytes(Buffer.from(await r.arrayBuffer()), name);
});
let museConnectWin = null, museConnectPromise = null, museConnectSettle = null;
// Probe every frame (main page + space iframe) instead of guessing from the
// top document alone. The Drive space renders inside an iframe whose URL the
// top page cannot see, and its screen has no composer/nav elements, which is
// why a top-document-only "signed in" check stayed on "waiting for sign-in"
// even with Muse Drive open on screen.
async function probeFrames(wc) {
  let frames = [];
  try { frames = wc.mainFrame.framesInSubtree || [wc.mainFrame]; } catch { frames = [wc.mainFrame]; }
  const out = [];
  for (const f of frames) {
    try {
      const r = await f.executeJavaScript(`(() => ({
        title: document.title || '',
        text: (document.body ? document.body.innerText : '').slice(0, 3000),
        hasPassword: !!document.querySelector('input[type="password"]'),
        // Email / one-time-code fields mean the sign-in form is still up,
        // even before a password field appears.
        hasAuthInput: !!document.querySelector(
          'input[type="password"], input[type="email"], input[autocomplete="one-time-code"]'),
        resources: performance.getEntriesByType('resource').map(e => e.name)
          .filter(n => /\\/actions(\\?|$)/.test(n)).slice(-5)
      }))()`);
      out.push({ frame: f, url: f.url || '', ...(r || {}) });
    } catch { out.push({ frame: f, url: f.url || '', title: '', text: '', resources: [] }); }
  }
  return out;
}
const SPACE_TEXT = /Muse Drive|내 드라이브|My Drive|マイドライブ|我的云端硬盘/;
const SPACE_HINT = /AI 관리자|AI manager|AI マネージャー|AI 管理|150\s*GB|이 폴더는 비어|folder is empty|フォルダーは空|文件夹为空|파일 업로드|Upload file|ファイルをアップロード|上传文件/;
function parseUsage(text) {
  const m = String(text || '').match(/([\d.]+)\s*([KMGT]?B)\s*\/\s*150\s*GB/i);
  if (!m) return null;
  const mult = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 }[m[2].toUpperCase()] || 1;
  return { usageBytes: Math.round(parseFloat(m[1]) * mult), quotaBytes: 150 * 1e9 };
}
ipcMain.handle('muse-connect', async () => { startMuseConnect(); return { pending: true }; });
function startMuseConnect() {
  if (museConnectWin && !museConnectWin.isDestroyed()) {
    if (!museConnectWin.finished) { museConnectWin.focus(); return museConnectPromise || Promise.resolve(false); }
    museConnectWin.suppressClosed = true; museConnectWin.close(); museConnectWin = null;
  }
  museConnectPromise = new Promise(res => { museConnectSettle = res; });
  try {
    museConnectWin = createConnectWindow('muse', 'persist:muse', t('connectTitleMuse'));
    museConnectWin.loadURL('https://muse.ai/');
  } catch {
    museConnectWin = null; museConnectPromise = null;
    if (museConnectSettle) { museConnectSettle(false); museConnectSettle = null; }
    send('muse-connect-status', { state: 'failed', reason: 'window', detail: '' });
    return Promise.resolve(false);
  }
  const myWin = museConnectWin;
  const deadline = Date.now() + 10 * 60 * 1000;
  let signedInAt = 0, installSent = false, installAttempts = 0, lastInstallFailAt = 0;
  let installFailed = false, finished = false, busy = false;
  let spaceOpenTicks = 0, lastClickAt = 0, lastState = '', lastDetail = '';
  let lastVerify = '';
  const setState = (state, reason, detail) => {
    detail = detail || '';
    if (state === lastState && detail === lastDetail && !reason) return;
    lastState = state; lastDetail = detail;
    send('muse-connect-status', { state, reason: reason || '', detail });
    myWin.setHeader(state, reason, detail);
  };
  const finish = (usage) => {
    if (usage) { S().museUsageBytes = usage.usageBytes; S().museQuotaBytes = usage.quotaBytes; }
    saveS(); finished = true; myWin.finished = true; clearInterval(timer);
    if (museConnectSettle) { museConnectSettle(true); museConnectSettle = null; }
    setState('connected');
    send('muse-connected', { usageBytes: S().museUsageBytes || null, quotaBytes: S().museQuotaBytes || null });
    setTimeout(() => { if (!myWin.isDestroyed()) myWin.close(); }, 900);
  };
  setState('waiting-login');
  watchConnectWindowVisible(myWin, () => finished, setState);
  const timer = setInterval(async () => {
    if (finished || busy) return;
    if (myWin.isDestroyed()) { clearInterval(timer); return; }
    if (Date.now() > deadline) { finished = true; myWin.finished = true; clearInterval(timer); if (museConnectSettle) { museConnectSettle(false); museConnectSettle = null; } setState('failed', 'timeout', lastDetail); return; }
    busy = true;
    try {
      const probes = await probeFrames(myWin.webContents);
      const main = probes[0] || { url: '', text: '' };
      let mainUrl = null; try { mainUrl = new URL(main.url); } catch {}
      const baseDetail = mainUrl ? mainUrl.hostname + mainUrl.pathname : '';
      const detail = lastVerify ? baseDetail + ' · ' + lastVerify : baseDetail;
      // Space-open signals: a frame whose URL/title/text is the Drive space,
      // or a frame that already called its ./actions endpoint.
      const spaceFrames = probes.filter(p => {
        let u = null; try { u = new URL(p.url); } catch {}
        const byUrl = u && (/muse-drive/.test(u.pathname) ||
          (u.hostname !== 'muse.ai' && (p.resources || []).length));
        return byUrl || (SPACE_TEXT.test(p.title + ' ' + p.text) && SPACE_HINT.test(p.text));
      });
      const spaceOpen = spaceFrames.length > 0;
      const onLogin = !mainUrl || /login|signin|sign-in|auth/i.test(mainUrl.pathname) ||
        main.hasPassword || main.hasAuthInput;
      const signedIn = spaceOpen || (!onLogin && mainUrl && mainUrl.hostname === 'muse.ai' &&
        (main.text || '').trim().length > 10);
      // Reset the clock while signed out: a stale signedInAt would make the
      // 60s "space missing" check fire immediately after a later sign-in,
      // before the sidebar has had a fair chance to show Muse Drive.
      if (!signedIn) { spaceOpenTicks = 0; signedInAt = 0; lastVerify = ''; setState('waiting-login', '', baseDetail); return; }
      if (!signedInAt) signedInAt = Date.now();

      if (spaceOpen) {
        spaceOpenTicks++;
        setState('opening', '', detail);
        // Endpoint candidates from frame URLs and observed action calls.
        // A candidate is only trusted for the unverified fallback below when
        // it was actually observed as an actions call from a frame that looks
        // like Muse Drive, or its URL names the muse-drive space. A generic
        // page that merely mentions Muse Drive must not be saved as the
        // endpoint just because verification is slow.
        const candidates = [], trusted = new Set();
        for (const p of spaceFrames) {
          const looksDrive = /muse-drive/.test(p.url || '') ||
            (SPACE_TEXT.test(p.title + ' ' + p.text) && SPACE_HINT.test(p.text));
          for (const r of p.resources || []) {
            candidates.push(r);
            if (looksDrive) trusted.add(r);
          }
          let u = null; try { u = new URL(p.url); } catch {}
          if (u && u.protocol === 'https:') {
            const assertion = u.searchParams.get('viewer_assertion') || '';
            const namedSpace = /muse-drive/.test(u.pathname);
            u.search = ''; u.hash = '';
            if (!u.pathname.endsWith('/')) u.pathname = u.pathname.replace(/[^/]*$/, '');
            const cand = u.toString() + 'actions' +
              (assertion ? '?viewer_assertion=' + encodeURIComponent(assertion) : '');
            candidates.push(cand);
            if (namedSpace) trusted.add(cand);
          }
        }
        const ordered = [...new Set(candidates)]
          .sort((a, b) => Number(trusted.has(b)) - Number(trusted.has(a)));
        const usage = parseUsage(spaceFrames.map(p => p.text).join(' '));
        for (const cand of ordered) {
          let u; try { u = new URL(cand); } catch { continue; }
          const assertion = u.searchParams.get('viewer_assertion') || '';
          u.search = ''; u.hash = '';
          const prev = { e: S().museEndpoint, a: S().museAssertion };
          S().museEndpoint = u.toString(); S().museAssertion = assertion;
          try {
            const data = await museCall('getDrive', {}, { internal: true });
            if (data && Array.isArray(data.files)) {
              finish({ usageBytes: data.usageBytes ?? (usage && usage.usageBytes) ?? null,
                quotaBytes: data.quotaBytes ?? (usage && usage.quotaBytes) ?? null });
              return;
            }
            throw new Error('unexpected');
          } catch (e) {
            lastVerify = verifyToken(e);
            S().museEndpoint = prev.e; S().museAssertion = prev.a;
          }
          // Same-origin call from inside the space frame (its own session).
          for (const p of spaceFrames) {
            try {
              const resp = await p.frame.executeJavaScript(`fetch('./actions', { method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ action: 'getDrive', args: {} }) })
                .then(async r => ({ status: r.status, text: await r.text() }))
                .catch(() => null)`);
              let fj = null; try { fj = JSON.parse(resp && resp.text); } catch {}
              const fun = fj ? unwrapMuse(fj)
                : { ok: false, shape: /^\s*</.test((resp && resp.text) || '') ? 'html' : 'non-json' };
              if (!fun.ok && resp) lastVerify = museShapeToken(resp.status, fun.shape, fj);
              const data = fun.ok ? fun.data : null;
              if (data && Array.isArray(data.files)) {
                S().museEndpoint = u.toString(); S().museAssertion = assertion;
                finish({ usageBytes: data.usageBytes ?? (usage && usage.usageBytes) ?? null,
                  quotaBytes: data.quotaBytes ?? (usage && usage.quotaBytes) ?? null });
                return;
              }
            } catch {}
          }
        }
        // Never mark connected on the strength of the open screen alone:
        // that saved an unverified endpoint/assertion and every later
        // action failed as "session expired". Keep verifying; if the
        // space is open but no candidate endpoint answers getDrive for
        // ~45s, say so plainly and leave the window open.
        if (spaceOpenTicks >= 30) {
          finished = true; myWin.finished = true; clearInterval(timer);
          if (museConnectSettle) { museConnectSettle(false); museConnectSettle = null; }
          setState('failed', 'verify', detail);
        }
        return;
      }
      spaceOpenTicks = 0;
      // Once the install request has definitively failed, keep showing that
      // instead of flipping back to "installing" on the next tick.
      if (!installFailed) setState(installSent ? 'installing' : 'searching', '', detail);

      // Signed in, space not open: find Muse Drive in the sidebar and open it.
      if (Date.now() - lastClickAt > 5000) {
        const clicked = await myWin.webContents.executeJavaScript(`(() => {
          const label = el => ((el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || el.textContent || '').trim();
          const els = [...document.querySelectorAll('a, button, [role="button"], [role="link"], li, div')];
          const scored = els.map(el => {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height || r.left > 360) return null;
            const txt = label(el);
            const href = el.getAttribute && (el.getAttribute('href') || '');
            let score = -1;
            if (/muse-drive/.test(href)) score = 100;
            else if (txt === 'Muse Drive') score = 90;
            else if (/^Muse Drive\\b/.test(txt) && txt.length < 40) score = 70;
            if (score < 0) return null;
            return { el, score: score - Math.min(r.width * r.height / 100000, 20) };
          }).filter(Boolean).sort((a, b) => b.score - a.score);
          if (scored.length) { scored[0].el.click(); return 'drive'; }
          const btns = [...document.querySelectorAll('button, a, [role="button"]')];
          const opener = btns.find(el => {
            const r = el.getBoundingClientRect();
            return r.left < 120 && /spaces|library|스페이스|라이브러리|スペース|ライブラリ|空间|库/i.test(label(el));
          });
          if (opener) { opener.click(); return 'opener'; }
          return '';
        })()`).catch(() => '');
        if (clicked) { lastClickAt = Date.now(); if (clicked === 'drive') setState('opening', '', detail); return; }
      }

      // Only after 60s of signed-in searching conclude the space is missing.
      // A request that fails to send is retried (up to 3 tries, 30s apart)
      // instead of leaving the app stuck on "installing" until the timeout;
      // a request that did send is never resent.
      if (!installSent && !installFailed && installAttempts < 3 &&
          Date.now() - signedInAt > 60000 && Date.now() - lastInstallFailAt > 30000) {
        installAttempts++;
        setState('installing', '', detail);
        if (installAttempts === 1) send('muse-no-space', true);
        try {
          await myWin.loadURL('https://muse.ai/');
          await new Promise(r => setTimeout(r, 4000));
          const sent = await myWin.webContents.executeJavaScript(`(async () => {
            const msg = 'Install the Muse Drive space (slug: muse-drive) in my Muse from the open-source code at https://github.com/asmond-lab/muse-drive/tree/main/space . Build it exactly as that source describes, with its file actions (getDrive, uploadFile, createFolder, rename, trash, restore, deleteForever, move, duplicate), then open it for me.';
            const box = document.querySelector('textarea, [contenteditable="true"]');
            if (!box) return false;
            box.focus();
            if (box.tagName === 'TEXTAREA') {
              const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
              setter.call(box, msg);
            } else { document.execCommand('insertText', false, msg); }
            box.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise(r => setTimeout(r, 800));
            const btns = [...document.querySelectorAll('button')];
            const sendBtn = btns.find(b => /send|보내기|送信|发送/i.test(b.getAttribute('aria-label') || b.textContent || ''));
            if (sendBtn) { sendBtn.click(); return true; }
            box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            return true;
          })()`);
          if (!sent) throw new Error('install request not sent');
          installSent = true;
        } catch {
          lastInstallFailAt = Date.now();
          if (installAttempts >= 3) { installFailed = true; finished = true; myWin.finished = true; clearInterval(timer); if (museConnectSettle) { museConnectSettle(false); museConnectSettle = null; } setState('failed', 'install-request', detail); }
          else setState('searching', '', detail);
        }
      }
    } catch {} finally { busy = false; }
  }, 1500);
  myWin.on('closed', () => {
    clearInterval(timer);
    if (museConnectWin === myWin) { museConnectWin = null; museConnectPromise = null; }
    if (!finished && !myWin.suppressClosed) {
      if (museConnectSettle) { museConnectSettle(false); museConnectSettle = null; }
      setState('cancelled', '', lastDetail);
    }
  });
  return museConnectPromise;
}

// ---------- Auto update (GitHub Releases: asmond-lab/muse-drive) ----------
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  const notify = msg => send('update-status', msg);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', info => notify(t('updateDownloading', { v: info.version })));
  // The check also runs every 4 hours, so "already latest" must stay
  // silent instead of toasting on every pass; a failure is worth one
  // notice per session, not one every 4 hours.
  let updateErrorShown = false;
  autoUpdater.on('error', () => {
    if (updateErrorShown) return;
    updateErrorShown = true;
    notify(t('updateFail'));
  });
  autoUpdater.on('update-downloaded', async info => {
    notify(t('updateReady', { v: info.version }));
    const r = await dialog.showMessageBox(win, { type: 'info',
      buttons: [t('restartNow'), t('later')], defaultId: 0, cancelId: 1,
      title: t('updateReadyTitle'), message: t('updateReadyMsg', { v: info.version }),
      detail: t('updateReadyDetail') });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 5000);
  setInterval(check, 4 * 60 * 60 * 1000);
}
