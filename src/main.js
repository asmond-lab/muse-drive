// Muse Drive — native Windows file manager.
// Main screen is this app's own UI. Muse and Google Drive are connected
// accounts; only the sign-in steps open a web window.
const { app, BrowserWindow, ipcMain, shell, dialog, nativeTheme, session, safeStorage, clipboard } = require('electron');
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
  win.loadFile(path.join(__dirname, 'index.html'));
}
if (process.platform === 'win32') app.setAppUserModelId('ai.muse.drive');
app.whenReady().then(() => { lang = I18N.normalize(app.getLocale()); createWindow(); setupAutoUpdate(); });
ipcMain.handle('set-lang', (_e, l) => { lang = I18N.normalize(l); });
app.on('window-all-closed', () => app.quit());
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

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
async function googleAuthHeaders() {
  const cookies = await googleSession().cookies.get({ url: 'https://drive.google.com' });
  const sapisid = (cookies.find(c => c.name === 'SAPISID') ||
    cookies.find(c => c.name === '__Secure-3PAPISID') || {}).value;
  if (!sapisid) throw new Error(t('googleNotConnected'));
  const ts = Math.floor(Date.now() / 1000);
  const hash = crypto.createHash('sha1')
    .update(`${ts} ${sapisid} https://drive.google.com`).digest('hex');
  const headers = { Authorization: `SAPISIDHASH ${ts}_${hash}`,
    Origin: 'https://drive.google.com', 'x-goog-authuser': '0' };
  if (googleVersion) headers['X-Goog-Drive-Client-Version'] = googleVersion;
  return headers;
}
async function googleRefreshKey() {
  const r = await googleSession().fetch('https://drive.google.com/drive/my-drive');
  const html = await r.text();
  const key = html.match(/AIza[0-9A-Za-z_-]{35}/);
  if (key) googleKey = key[0];
  const ver = html.match(/"driveVersion"\s*:\s*"([^"]+)"/) ||
    html.match(/drive[_-]?version["']?\s*[:=]\s*["']([^"']+)["']/i);
  if (ver) googleVersion = ver[1];
  return !!googleKey;
}
async function gApi(pathname, opts = {}, retry = true) {
  if (!googleKey) await googleRefreshKey();
  const sep = pathname.includes('?') ? '&' : '?';
  const url = 'https://clients6.google.com' + pathname +
    (googleKey ? sep + 'key=' + encodeURIComponent(googleKey) : '');
  const r = await googleSession().fetch(url, { ...opts,
    headers: { ...(await googleAuthHeaders()), ...(opts.headers || {}) } });
  if ((r.status === 401 || r.status === 403) && retry) {
    googleKey = '';
    if (await googleRefreshKey()) return gApi(pathname, opts, false);
  }
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error((j.error && (j.error.message || j.error)) ||
      (r.status === 401 || r.status === 403 ? t('googleSessionExpired')
        : 'Google Drive error ' + r.status));
  }
  return opts.raw ? r : r.json().catch(() => ({}));
}
const G_FIELDS = 'items(id,title,mimeType,fileSize,modifiedDate,parents(id),thumbnailLink,explicitlyTrashed),nextPageToken';
function gEntry(f) {
  return { id: f.id, name: f.title, isDir: f.mimeType === 'application/vnd.google-apps.folder',
    size: Number(f.fileSize || 0), mtime: f.modifiedDate ? Date.parse(f.modifiedDate) : 0,
    mime: f.mimeType, ext: path.extname(f.title || '').slice(1).toLowerCase(),
    thumb: f.thumbnailLink || '' };
}
async function googleAbout() {
  const a = await gApi('/drive/v2internal/about?fields=user,quotaBytesTotal,quotaBytesUsed,rootFolderId');
  if (a.rootFolderId) { S().googleRootId = a.rootFolderId; }
  const email = (a.user && a.user.emailAddress) || '';
  if (email) S().googleEmail = email;
  saveS();
  return { email, used: Number(a.quotaBytesUsed || 0), total: Number(a.quotaBytesTotal || 0) };
}
ipcMain.handle('google-about', () => googleAbout());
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
ipcMain.handle('google-upload', async (_e, localPaths, parentId) => {
  for (const p of localPaths) {
    const st = await fsp.stat(p);
    if (st.isDirectory()) throw new Error(t('folderUploadLater'));
    const data = await fsp.readFile(p);
    const boundary = 'md' + crypto.randomBytes(12).toString('hex');
    const meta = JSON.stringify({ title: path.basename(p), parents: [{ id: gParent(parentId) }] });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mimeOf(p)}\r\n\r\n`),
      data, Buffer.from(`\r\n--${boundary}--`)]);
    await gApi('/upload/drive/v2internal/files?uploadType=multipart', { method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  }
  return true;
});
async function gDownloadBytes(id, mime) {
  const exportMap = {
    'application/vnd.google-apps.document': ['document', 'pdf'],
    'application/vnd.google-apps.spreadsheet': ['spreadsheets', 'xlsx'],
    'application/vnd.google-apps.presentation': ['presentation', 'pdf'],
    'application/vnd.google-apps.drawing': ['drawings', 'png'] };
  const exp = exportMap[mime];
  let url = exp ? `https://docs.google.com/${exp[0]}/d/${id}/export?format=${exp[1]}`
    : `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  let r = await googleSession().fetch(url);
  let buf = Buffer.from(await r.arrayBuffer());
  // Large files land on a virus-scan confirmation page first.
  if (!exp && (r.headers.get('content-type') || '').includes('text/html')) {
    const confirm = buf.toString('utf8').match(/confirm=([0-9A-Za-z_-]+)/);
    if (confirm) {
      r = await googleSession().fetch(url + '&confirm=' + confirm[1]);
      buf = Buffer.from(await r.arrayBuffer());
    }
  }
  if (!r.ok || (r.headers.get('content-type') || '').includes('text/html'))
    throw new Error(t('googleSessionExpired'));
  return buf;
}
ipcMain.handle('google-download', async (_e, id, name, mime) =>
  saveDownload(name, await gDownloadBytes(id, mime)));
ipcMain.handle('google-preview', async (_e, id, name, mime) =>
  previewBytes(await gDownloadBytes(id, mime), name));
let googleConnectWin = null;
ipcMain.handle('google-connect', async () => {
  if (googleConnectWin && !googleConnectWin.isDestroyed()) { googleConnectWin.focus(); return { pending: true }; }
  googleConnectWin = new BrowserWindow({ width: 1100, height: 760, title: t('googleConnectTitle'),
    parent: win, autoHideMenuBar: true,
    webPreferences: { partition: 'persist:google', contextIsolation: true, nodeIntegration: false } });
  googleConnectWin.loadURL('https://drive.google.com/drive/my-drive');
  const deadline = Date.now() + 10 * 60 * 1000;
  const timer = setInterval(async () => {
    if (!googleConnectWin || googleConnectWin.isDestroyed() || Date.now() > deadline) { clearInterval(timer); return; }
    try {
      const about = await googleAbout();
      if (about && (about.email || about.total)) {
        S().googleConnected = true; saveS();
        clearInterval(timer);
        send('google-connected', { email: S().googleEmail || '' });
        if (googleConnectWin && !googleConnectWin.isDestroyed()) googleConnectWin.close();
      }
    } catch {}
  }, 3000);
  googleConnectWin.on('closed', () => { clearInterval(timer); googleConnectWin = null; });
  return { pending: true };
});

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
async function museCall(action, args) {
  const endpoint = S().museEndpoint;
  if (!endpoint) throw new Error(t('museNotConnected'));
  const url = endpoint + (S().museAssertion ? '?viewer_assertion=' + encodeURIComponent(S().museAssertion) : '');
  const r = await museSession().fetch(url, { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, args: args || {}, actionCallId: crypto.randomUUID() }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Error((j && (j.error.message || j.error)) || ('Muse error ' + r.status));
  return j.data;
}
ipcMain.handle('muse-action', (_e, action, args) => museCall(action, args));
ipcMain.handle('muse-upload', async (_e, localPaths, folderId) => {
  for (const p of localPaths) {
    const st = await fsp.stat(p);
    if (st.isDirectory()) throw new Error(t('folderUploadLater'));
    if (st.size > 100 * 1024 * 1024) throw new Error(t('museFileTooBig'));
    const data = await fsp.readFile(p);
    await museCall('uploadFile', { name: path.basename(p), mime: mimeOf(p),
      folderId: folderId ?? null, dataBase64: data.toString('base64') });
  }
  return true;
});
ipcMain.handle('muse-download', async (_e, name, url) => {
  if (!url) throw new Error(t('noDownloadUrl'));
  const r = await museSession().fetch(url);
  if (!r.ok) throw new Error('Muse error ' + r.status);
  return saveDownload(name, Buffer.from(await r.arrayBuffer()));
});
ipcMain.handle('muse-preview', async (_e, name, url) => {
  if (!url) return { kind: 'none' };
  const r = await museSession().fetch(url);
  if (!r.ok) return { kind: 'none' };
  return previewBytes(Buffer.from(await r.arrayBuffer()), name);
});
let museConnectWin = null;
ipcMain.handle('muse-connect', async () => {
  if (museConnectWin && !museConnectWin.isDestroyed()) { museConnectWin.focus(); return { pending: true }; }
  museConnectWin = new BrowserWindow({ width: 1100, height: 760, title: t('museConnectTitle'),
    parent: win, autoHideMenuBar: true,
    webPreferences: { partition: 'persist:muse', contextIsolation: true, nodeIntegration: false } });
  // Start on the Muse home screen, where the sidebar lists spaces. The
  // artifacts page only lists files and never shows Muse Drive.
  museConnectWin.loadURL('https://muse.ai/');
  const deadline = Date.now() + 10 * 60 * 1000;
  let signedInAt = 0, installSent = false, finished = false, lastState = '';
  const setState = (state, reason) => {
    if (state === lastState && !reason) return;
    lastState = state;
    send('muse-connect-status', { state, reason: reason || '' });
  };
  setState('waiting-login');
  const timer = setInterval(async () => {
    if (finished) return;
    if (!museConnectWin || museConnectWin.isDestroyed()) { clearInterval(timer); return; }
    if (Date.now() > deadline) {
      finished = true; clearInterval(timer);
      setState('failed', 'timeout');
      return;
    }
    try {
      // 1) Is the Drive space already open (URL or iframe)? Verify by calling
      //    its getDrive action; only then mark connected and close.
      const probe = await museConnectWin.webContents.executeJavaScript(`(() => {
        const urls = [location.href];
        document.querySelectorAll('iframe').forEach(f => { if (f.src) urls.push(f.src); });
        const signedIn = !/login|signin|sign-in|auth/i.test(location.pathname) &&
          !!document.querySelector('textarea, [contenteditable="true"], nav, aside');
        return { urls, signedIn, href: location.href };
      })()`);
      for (const cand of (probe && probe.urls) || []) {
        let u; try { u = new URL(cand); } catch { continue; }
        if (!/^https:$/.test(u.protocol)) continue;
        if (u.hostname === 'muse.ai' && !/muse-drive/.test(u.pathname)) continue;
        const assertion = u.searchParams.get('viewer_assertion') || '';
        u.search = ''; u.hash = '';
        if (!u.pathname.endsWith('/')) u.pathname = u.pathname.replace(/[^/]*$/, '');
        const endpoint = u.toString() + 'actions';
        const prev = { e: S().museEndpoint, a: S().museAssertion };
        S().museEndpoint = endpoint; S().museAssertion = assertion;
        try {
          const data = await museCall('getDrive', {});
          if (data && Array.isArray(data.files)) {
            S().museUsageBytes = data.usageBytes ?? null;
            S().museQuotaBytes = data.quotaBytes ?? null;
            saveS(); finished = true; clearInterval(timer);
            setState('connected');
            send('muse-connected', { usageBytes: S().museUsageBytes, quotaBytes: S().museQuotaBytes });
            if (museConnectWin && !museConnectWin.isDestroyed()) museConnectWin.close();
            return;
          }
          throw new Error('unexpected');
        } catch { S().museEndpoint = prev.e; S().museAssertion = prev.a; }
      }
      if (!probe || !probe.signedIn) { setState('waiting-login'); return; }
      if (!signedInAt) signedInAt = Date.now();
      setState(installSent ? 'installing' : 'searching');

      // 2) Signed in: find Muse Drive in the left sidebar and open it.
      const clicked = await museConnectWin.webContents.executeJavaScript(`(() => {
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
          else if (/^Muse Drive\b/.test(txt) && txt.length < 40) score = 70;
          if (score < 0) return null;
          return { el, score: score - Math.min(r.width * r.height / 100000, 20) };
        }).filter(Boolean).sort((a, b) => b.score - a.score);
        if (scored.length) { scored[0].el.click(); return 'drive'; }
        // Spaces section may be collapsed: open it via its grid/library button.
        const btns = [...document.querySelectorAll('button, a, [role="button"]')];
        const opener = btns.find(el => {
          const r = el.getBoundingClientRect();
          return r.left < 120 && /spaces|library|스페이스|라이브러리|スペース|ライブラリ|空间|库/i.test(label(el));
        });
        if (opener && !window.__museDriveOpenerClicked) {
          window.__museDriveOpenerClicked = true; opener.click(); return 'opener';
        }
        return '';
      })()`);
      if (clicked === 'drive') { setState('opening'); return; }

      // 3) Only after a thorough signed-in search (60s of looking, sidebar
      //    included) conclude the space is missing and install it. Never
      //    show "installing" for users who already have the space.
      if (!installSent && Date.now() - signedInAt > 60000) {
        installSent = true;
        setState('installing');
        send('muse-no-space', true);
        try {
          await museConnectWin.loadURL('https://muse.ai/');
          await new Promise(r => setTimeout(r, 4000));
          const sent = await museConnectWin.webContents.executeJavaScript(`(async () => {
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
          if (!sent) setState('failed', 'install-request');
        } catch { setState('failed', 'install-request'); }
      }
    } catch {}
  }, 2500);
  museConnectWin.on('closed', () => {
    clearInterval(timer); museConnectWin = null;
    if (!finished) setState('failed', 'window-closed');
  });
  return { pending: true };
});

// ---------- Auto update (GitHub Releases: asmond-lab/muse-drive) ----------
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  const notify = msg => send('update-status', msg);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', info => notify(t('updateDownloading', { v: info.version })));
  autoUpdater.on('update-not-available', () => notify(t('updateLatest')));
  autoUpdater.on('error', () => notify(t('updateFail')));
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
