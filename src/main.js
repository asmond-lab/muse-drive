const { app, BrowserWindow, ipcMain, shell, dialog, nativeTheme, session } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const I18N = require('./i18n');
let lang = 'en';
const t = (k, v) => I18N.t(lang, k, v);

let win;
const boundsFile = () => path.join(app.getPath('userData'), 'window-bounds.json');
function loadBounds() { try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf8')); } catch { return {}; } }
function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    width: b.width || 1180, height: b.height || 760, x: b.x, y: b.y, minWidth: 760, minHeight: 480,
    title: 'Muse Drive',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, webviewTag: true
    }
  });
  if (b.maximized) win.maximize();
  let saveTimer;
  const saveBounds = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {
    try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch {}
  }, 300); };
  win.on('resize', saveBounds); win.on('move', saveBounds); win.on('close', saveBounds);
  // Downloads from the embedded Muse web view go to the Downloads folder.
  const ses = session.fromPartition('persist:muse');
  ses.on('will-download', (_e, item) => {
    const dir = app.getPath('downloads');
    let dest = path.join(dir, item.getFilename());
    const ext = path.extname(dest), base = dest.slice(0, dest.length - ext.length);
    for (let i = 2; fs.existsSync(dest); i++) dest = `${base} (${i})${ext}`;
    item.setSavePath(dest);
    item.once('done', (_ev, state) => {
      if (state === 'completed' && win && !win.isDestroyed())
        win.webContents.send('download-done', dest);
    });
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}
if (process.platform === 'win32') app.setAppUserModelId('ai.muse.drive');
app.whenReady().then(() => { lang = I18N.normalize(app.getLocale()); createWindow(); setupAutoUpdate(); });
ipcMain.handle('set-lang', (_e, l) => { lang = I18N.normalize(l); });
app.on('window-all-closed', () => app.quit());

async function entryOf(full) {
  const st = await fsp.stat(full).catch(() => null);
  if (!st) return null;
  return {
    name: path.basename(full), path: full,
    isDir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size,
    mtime: st.mtimeMs, ext: path.extname(full).slice(1).toLowerCase()
  };
}
async function uniqueDest(dir, name) {
  let dest = path.join(dir, name);
  if (!fs.existsSync(dest)) return dest;
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; ; i++) {
    dest = path.join(dir, `${base} (${i})${ext}`);
    if (!fs.existsSync(dest)) return dest;
  }
}
async function moveOne(src, destDir) {
  const dest = await uniqueDest(destDir, path.basename(src));
  try { await fsp.rename(src, dest); }
  catch { await fsp.cp(src, dest, { recursive: true }); await fsp.rm(src, { recursive: true, force: true }); }
  return dest;
}

ipcMain.handle('paths', () => ({
  home: os.homedir(),
  desktop: app.getPath('desktop'), documents: app.getPath('documents'),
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
  for (const n of names) {
    const en = await entryOf(path.join(dir, n));
    if (en) entries.push(en);
  }
  return entries;
});
ipcMain.handle('stat', (_e, p) => entryOf(p));
ipcMain.handle('open', (_e, p) => shell.openPath(p));
ipcMain.handle('openExternal', (_e, url) => { if (/^https?:\/\//.test(url)) return shell.openExternal(url); });
ipcMain.handle('showInFolder', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('mkdir', async (_e, dir) => {
  const dest = await uniqueDest(dir, t('newFolderName'));
  await fsp.mkdir(dest); return dest;
});
ipcMain.handle('newText', async (_e, dir) => {
  const dest = await uniqueDest(dir, t('newTextName'));
  await fsp.writeFile(dest, ''); return dest;
});
ipcMain.handle('rename', async (_e, p, newName) => {
  const dest = path.join(path.dirname(p), newName);
  if (dest !== p && fs.existsSync(dest)) throw new Error(t('nameExists'));
  await fsp.rename(p, dest); return dest;
});
ipcMain.handle('trash', async (_e, paths) => { for (const p of paths) await shell.trashItem(p); });
ipcMain.handle('deleteForever', async (_e, paths) => {
  const r = await dialog.showMessageBox(win, {
    type: 'warning', buttons: [t('deleteBtn'), t('cancel')], defaultId: 1, cancelId: 1,
    title: t('deleteTitle'), message: t('deleteMsg', { n: paths.length }),
    detail: t('deleteDetail')
  });
  if (r.response !== 0) return false;
  for (const p of paths) await fsp.rm(p, { recursive: true, force: true });
  return true;
});
ipcMain.handle('paste', async (_e, paths, destDir, mode) => {
  const done = [];
  for (const p of paths) {
    if (mode === 'cut') { if (path.dirname(p) !== destDir) done.push(await moveOne(p, destDir)); }
    else {
      const dest = await uniqueDest(destDir, path.basename(p));
      await fsp.cp(p, dest, { recursive: true }); done.push(dest);
    }
  }
  return done;
});
ipcMain.handle('moveTo', async (_e, paths, destDir) => {
  const done = [];
  for (const p of paths) if (p !== destDir && path.dirname(p) !== destDir) done.push(await moveOne(p, destDir));
  return done;
});

// --- Auto update (GitHub Releases: asmond-lab/muse-drive) ---
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  const notify = msg => { if (win && !win.isDestroyed()) win.webContents.send('update-status', msg); };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', info => notify(t('updateDownloading', { v: info.version })));
  autoUpdater.on('update-not-available', () => notify(t('updateLatest')));
  autoUpdater.on('error', () => notify(t('updateFail')));
  autoUpdater.on('update-downloaded', async info => {
    notify(t('updateReady', { v: info.version }));
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: [t('restartNow'), t('later')], defaultId: 0, cancelId: 1,
      title: t('updateReadyTitle'),
      message: t('updateReadyMsg', { v: info.version }),
      detail: t('updateReadyDetail')
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 5000);
  setInterval(check, 4 * 60 * 60 * 1000);
}
