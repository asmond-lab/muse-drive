// window.api bridge: same surface the Electron preload exposed, backed by
// Rust commands (Tauri invoke) and Rust-emitted events. Display only — all
// logic lives in muse-drive-core / the Tauri shell.
(function () {
  // Rust commands reject with a DriveError {message, auth, status, detail};
  // rethrow as a plain Error(message) like Electron IPC did, keeping the
  // structured fields attached for callers that want them.
  const invoke = (cmd, args) =>
    window.__TAURI__.core.invoke(cmd, args || {}).catch(e => {
      if (e && typeof e === 'object' && e.message) {
        const err = new Error(e.message);
        err.auth = e.auth; err.status = e.status; err.detail = e.detail;
        throw err;
      }
      throw new Error(String(e));
    });
  const listen = (event, cb) =>
    window.__TAURI__.event.listen(event, e => cb(e.payload));

  // Explorer file drops: Tauri intercepts OS drags and reports real paths;
  // remember them by file name so api.filePath(file) can answer the same
  // way Electron's webUtils.getPathForFile did.
  const droppedPaths = new Map();
  if (window.__TAURI__.webviewWindow) {
    window.__TAURI__.webviewWindow
      .getCurrentWebviewWindow()
      .onDragDropEvent(e => {
        if (e.payload && e.payload.type === 'drop' && e.payload.paths) {
          for (const p of e.payload.paths) {
            const name = p.split(/[\\/]/).pop();
            droppedPaths.set(name, p);
          }
        }
      })
      .catch(() => {});
  }

  window.api = {
    paths: () => invoke('paths'),
    drives: () => invoke('drives'),
    list: d => invoke('list', { dir: d }),
    statPath: p => invoke('stat_path', { path: p }),
    open: p => invoke('open_path', { path: p }),
    showInFolder: p => invoke('show_in_folder', { path: p }),
    copyText: text => invoke('copy_text', { text }),
    mkdir: d => invoke('mkdir', { dir: d }),
    newText: d => invoke('new_text', { dir: d }),
    rename: (p, n) => invoke('rename', { path: p, newName: n }),
    trash: ps => invoke('trash_paths', { paths: ps }),
    confirm: (m, d) => invoke('confirm', { message: m, detail: d }),
    deleteForever: ps => invoke('delete_forever', { paths: ps }),
    paste: (ps, d, m) => invoke('paste', { paths: ps, destDir: d, mode: m }),
    moveTo: (ps, d) => invoke('move_to', { paths: ps, destDir: d }),
    previewLocal: p => invoke('preview_local', { path: p }),
    pickFiles: () => invoke('pick_files'),
    pickFolder: () => invoke('pick_folder'),
    filePath: f => droppedPaths.get(f && f.name) || '',
    openExternal: url => invoke('open_external', { url }),
    googleStatus: () => invoke('google_status'),
    googleConnect: () => invoke('google_connect'),
    googleDisconnect: () => invoke('google_disconnect'),
    googleAbout: () => invoke('google_about'),
    googleList: (parent, trashed) => invoke('google_list', { parent, trashed: !!trashed }),
    googleMkdir: (parent, name) => invoke('google_mkdir', { parent, name }),
    googleRename: (id, name) => invoke('google_rename', { id, name }),
    googleTrash: (ids, trashed) => invoke('google_trash', { ids, trashed: !!trashed }),
    googleDelete: ids => invoke('google_delete', { ids }),
    googleMove: (ids, dest) => invoke('google_move', { ids, dest }),
    googleCopy: (ids, dest) => invoke('google_copy', { ids, dest }),
    googleUpload: (paths, parent) => invoke('google_upload', { paths, parent }),
    googleDownload: (id, name, mime) => invoke('google_download', { id, name, mime }),
    googlePreview: (id, name, mime) => invoke('google_preview', { id, name, mime }),
    museStatus: () => invoke('muse_status'),
    museConnect: () => invoke('muse_connect'),
    museDisconnect: () => invoke('muse_disconnect'),
    museAction: (action, args) => invoke('muse_action', { action, args }),
    museUpload: (paths, folderId) => invoke('muse_upload', { paths, folderId: folderId ?? null }),
    museDownload: (name, url) => invoke('muse_download', { name, url }),
    musePreview: (name, url) => invoke('muse_preview', { name, url }),
    onGoogleConnected: cb => listen('google-connected', cb),
    onGoogleConnectStatus: cb => listen('google-connect-status', cb),
    onMuseNoSpace: cb => listen('muse-no-space', () => cb()),
    onMuseConnected: cb => listen('muse-connected', cb),
    onMuseConnectStatus: cb => listen('muse-connect-status', cb),
    onDownloadDone: cb => listen('download-done', cb),
    onUpdateStatus: cb => listen('update-status', cb),
    cancelConnect: svc => invoke('connect_cancel', { service: svc }),
    retryConnect: svc => invoke('connect_retry', { service: svc }),
    onConnectHeader: cb => listen('connect-header', cb),
    setLang: l => invoke('set_lang', { lang: l })
  };
})();
