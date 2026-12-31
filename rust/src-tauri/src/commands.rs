//! Tauri commands backing window.api (see ui/bridge.js). Each mirrors an
//! Electron ipcMain handler; logic lives in muse-drive-core.
use crate::connect;
use crate::state::AppState;
use muse_drive_core::{i18n, local, DriveError, Result};
use serde_json::{json, Value};
use std::future::Future;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

fn lang(state: &State<AppState>) -> String {
    state.lang()
}

// ---------- Local files ----------

#[tauri::command]
pub fn paths() -> Value {
    let p = |d: Option<PathBuf>| d.map(|d| d.to_string_lossy().into_owned()).unwrap_or_default();
    json!({
        "home": p(dirs::home_dir()),
        "desktop": p(dirs::desktop_dir()),
        "documents": p(dirs::document_dir()),
        "downloads": p(dirs::download_dir()),
        "pictures": p(dirs::picture_dir()),
        "music": p(dirs::audio_dir()),
        "videos": p(dirs::video_dir()),
    })
}

#[tauri::command]
pub fn drives(state: State<AppState>) -> Vec<Value> {
    let lang = lang(&state);
    let mut out = Vec::new();
    #[cfg(windows)]
    for c in b'A'..=b'Z' {
        let root = format!("{}:\\", c as char);
        if std::path::Path::new(&root).exists() {
            out.push(json!({"name": i18n::t_vars(&lang, "localDisk", &[("d", &(c as char).to_string())]), "path": root}));
        }
    }
    #[cfg(not(windows))]
    out.push(json!({"name": i18n::t(&lang, "root"), "path": "/"}));
    out
}

#[tauri::command]
pub async fn list(dir: String) -> Result<Vec<local::Entry>> {
    local::list(&dir).await
}

#[tauri::command]
pub async fn stat_path(path: String) -> Value {
    match tokio::fs::metadata(&path).await {
        Ok(st) => json!({"exists": true, "isDir": st.is_dir()}),
        Err(_) => json!({"exists": false, "isDir": false}),
    }
}

#[tauri::command]
pub fn open_path(app: AppHandle, path: String) -> Result<()> {
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| DriveError::msg(e.to_string()))
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<()> {
    if url.starts_with("https://") {
        app.opener()
            .open_url(url, None::<&str>)
            .map_err(|e| DriveError::msg(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn show_in_folder(app: AppHandle, path: String) -> Result<()> {
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| DriveError::msg(e.to_string()))
}

#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) {
    let _ = app.clipboard().write_text(text);
}

#[tauri::command]
pub async fn mkdir(state: State<'_, AppState>, dir: String) -> Result<String> {
    local::mkdir(&dir, &lang(&state)).await
}

#[tauri::command]
pub async fn new_text(state: State<'_, AppState>, dir: String) -> Result<String> {
    local::new_text(&dir, &lang(&state)).await
}

#[tauri::command]
pub async fn rename(state: State<'_, AppState>, path: String, new_name: String) -> Result<String> {
    local::rename(&path, &new_name, &lang(&state)).await
}

#[tauri::command]
pub async fn trash_paths(paths: Vec<String>) -> Result<()> {
    tokio::task::spawn_blocking(move || trash::delete_all(&paths))
        .await
        .map_err(|e| DriveError::msg(e.to_string()))?
        .map_err(|e| DriveError::msg(e.to_string()))
}

#[tauri::command]
pub async fn confirm(app: AppHandle, state: State<'_, AppState>, message: String, detail: String) -> Result<bool> {
    let lang = lang(&state);
    let (delete_label, cancel_label, title) = (
        i18n::t(&lang, "deleteBtn"),
        i18n::t(&lang, "cancel"),
        i18n::t(&lang, "deleteTitle"),
    );
    let ok = tokio::task::spawn_blocking(move || {
        app.dialog()
            .message(format!("{message}\n\n{detail}"))
            .title(title)
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(delete_label, cancel_label))
            .blocking_show()
    })
    .await
    .unwrap_or(false);
    Ok(ok)
}

#[tauri::command]
pub async fn delete_forever(paths: Vec<String>) -> Result<bool> {
    local::delete_forever(&paths).await?;
    Ok(true)
}

#[tauri::command]
pub async fn paste(paths: Vec<String>, dest_dir: String, mode: String) -> Result<Vec<String>> {
    local::paste(&paths, &dest_dir, &mode).await
}

#[tauri::command]
pub async fn move_to(paths: Vec<String>, dest_dir: String) -> Result<Vec<String>> {
    local::move_to(&paths, &dest_dir).await
}

#[tauri::command]
pub async fn preview_local(path: String) -> Result<local::Preview> {
    let buf = tokio::fs::read(&path).await?;
    Ok(local::preview_bytes(&buf, &path))
}

#[tauri::command]
pub async fn pick_files(app: AppHandle) -> Vec<String> {
    tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_files()
            .map(|files| {
                files
                    .iter()
                    .filter_map(|f| f.as_path().map(|p| p.to_string_lossy().into_owned()))
                    .collect()
            })
            .unwrap_or_default()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Vec<String> {
    tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folders()
            .map(|files| {
                files
                    .iter()
                    .filter_map(|f| f.as_path().map(|p| p.to_string_lossy().into_owned()))
                    .collect()
            })
            .unwrap_or_default()
    })
    .await
    .unwrap_or_default()
}

async fn save_download(app: &AppHandle, name: &str, buf: &[u8]) -> Result<String> {
    let downloads = dirs::download_dir().unwrap_or_else(|| PathBuf::from("."));
    let dest = local::save_download(&downloads, name, buf).await?;
    let _ = app.emit("download-done", dest.clone());
    Ok(dest)
}

// ---------- Reconnect-and-retry ----------

/// Run a cloud call; on an auth failure reopen the in-app sign-in, let
/// the user sign in again, then retry the original call once instead of
/// stranding them on a raw credential error.
async fn with_reconnect<T, F, Fut>(app: &AppHandle, service: &str, call: F) -> Result<T>
where
    F: Fn() -> Fut,
    Fut: Future<Output = Result<T>>,
{
    match call().await {
        Err(e) if e.auth => {
            if connect::connect_and_wait(app, service).await {
                call().await
            } else {
                Err(e)
            }
        }
        other => other,
    }
}

// ---------- Google Drive ----------

#[tauri::command]
pub fn google_status(state: State<AppState>) -> Value {
    let s = state.settings.lock().unwrap();
    json!({"connected": s.google_connected, "email": s.google_email})
}

#[tauri::command]
pub fn google_connect(app: AppHandle) -> Value {
    connect::start_connect(&app, "google");
    json!({"pending": true})
}

#[tauri::command]
pub fn google_disconnect(state: State<AppState>) -> bool {
    state.settings.lock().unwrap().clear_google();
    state.save_settings();
    state.clear_cookies("google");
    true
}

#[tauri::command]
pub async fn google_about(app: AppHandle) -> Result<Value> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        let about = state.google.about(&state.cookies_for("google")).await?;
        {
            let mut s = state.settings.lock().unwrap();
            if !about.root_id.is_empty() {
                s.google_root_id = about.root_id.clone();
            }
            if !about.email.is_empty() {
                s.google_email = about.email.clone();
            }
        }
        state.save_settings();
        Ok(json!({"email": about.email, "used": about.used, "total": about.total}))
    })
    .await
}

fn google_root(state: &AppState) -> String {
    state.settings.lock().unwrap().google_root_id.clone()
}

#[tauri::command]
pub async fn google_list(app: AppHandle, parent: String, trashed: bool) -> Result<Vec<muse_drive_core::google::GEntry>> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        let root = google_root(&state);
        state.google.list(&state.cookies_for("google"), &parent, trashed, &root).await
    })
    .await
}

#[tauri::command]
pub async fn google_mkdir(app: AppHandle, parent: String, name: String) -> Result<String> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        let root = google_root(&state);
        state.google.mkdir(&state.cookies_for("google"), &parent, &name, &root).await
    })
    .await
}

#[tauri::command]
pub async fn google_rename(app: AppHandle, id: String, name: String) -> Result<Value> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        state.google.rename(&state.cookies_for("google"), &id, &name).await
    })
    .await
}

#[tauri::command]
pub async fn google_trash(app: AppHandle, ids: Vec<String>, trashed: bool) -> Result<()> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        state.google.trash(&state.cookies_for("google"), &ids, trashed).await
    })
    .await
}

#[tauri::command]
pub async fn google_delete(app: AppHandle, ids: Vec<String>) -> Result<()> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        state.google.delete(&state.cookies_for("google"), &ids).await
    })
    .await
}

#[tauri::command]
pub async fn google_move(app: AppHandle, ids: Vec<String>, dest: String) -> Result<()> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        let root = google_root(&state);
        state.google.move_items(&state.cookies_for("google"), &ids, &dest, &root).await
    })
    .await
}

#[tauri::command]
pub async fn google_copy(app: AppHandle, ids: Vec<Value>, dest: String) -> Result<()> {
    // Items may be plain ids or {id, name}.
    let items: Vec<(String, Option<String>)> = ids
        .iter()
        .filter_map(|it| match it {
            Value::String(id) => Some((id.clone(), None)),
            Value::Object(o) => o
                .get("id")
                .and_then(|v| v.as_str())
                .map(|id| (id.to_string(), o.get("name").and_then(|v| v.as_str()).map(String::from))),
            _ => None,
        })
        .collect();
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        let root = google_root(&state);
        state.google.copy(&state.cookies_for("google"), &items, &dest, &root).await
    })
    .await
}

#[tauri::command]
pub async fn google_upload(app: AppHandle, paths: Vec<String>, parent: String) -> Result<bool> {
    with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        let root = google_root(&state);
        state.google.upload(&state.cookies_for("google"), &paths, &parent, &root).await?;
        Ok(true)
    })
    .await
}

#[tauri::command]
pub async fn google_download(app: AppHandle, id: String, name: String, mime: String) -> Result<String> {
    let buf = with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        state.google.download_bytes(&state.cookies_for("google"), &id, &mime).await
    })
    .await?;
    save_download(&app, &name, &buf).await
}

#[tauri::command]
pub async fn google_preview(app: AppHandle, id: String, name: String, mime: String) -> Result<local::Preview> {
    let buf = with_reconnect(&app, "google", || async {
        let state = app.state::<AppState>();
        state.google.download_bytes(&state.cookies_for("google"), &id, &mime).await
    })
    .await?;
    Ok(local::preview_bytes(&buf, &name))
}

// ---------- Muse account ----------

#[tauri::command]
pub fn muse_status(state: State<AppState>) -> Value {
    let s = state.settings.lock().unwrap();
    json!({
        "connected": !s.muse_endpoint.is_empty(),
        "usageBytes": s.muse_usage_bytes,
        "quotaBytes": s.muse_quota_bytes,
    })
}

#[tauri::command]
pub fn muse_connect(app: AppHandle) -> Value {
    connect::start_connect(&app, "muse");
    json!({"pending": true})
}

#[tauri::command]
pub fn muse_disconnect(state: State<AppState>) -> bool {
    state.settings.lock().unwrap().clear_muse();
    state.save_settings();
    state.clear_cookies("muse");
    true
}

async fn muse_call(app: &AppHandle, action: &str, args: &Value) -> Result<Value> {
    let state = app.state::<AppState>();
    let (endpoint, assertion) = {
        let s = state.settings.lock().unwrap();
        (s.muse_endpoint.clone(), s.muse_assertion.clone())
    };
    if endpoint.is_empty() {
        // Never connected: open sign-in first, then make the call.
        if connect::connect_and_wait(app, "muse").await {
            return Box::pin(muse_call(app, action, args)).await;
        }
        return Err(DriveError::msg(i18n::t(&state.lang(), "museNotConnected")));
    }
    match state.muse.call_raw(&state.cookies_for("muse"), action, args, &endpoint, &assertion).await {
        Ok((data, worked)) => {
            if worked != assertion {
                state.settings.lock().unwrap().muse_assertion = worked;
                state.save_settings();
            }
            Ok(data)
        }
        Err(f) => {
            let err = state.muse.failure_error(&f);
            if !f.reconnectable {
                // A real action-level error is the space answering;
                // reconnecting would not help.
                return Err(err);
            }
            // Auth failed or the saved endpoint answered with a page
            // instead of action JSON: reopen sign-in, rediscover and
            // re-verify the space, then retry the original call once.
            if connect::connect_and_wait(app, "muse").await {
                let (endpoint, assertion) = {
                    let s = state.settings.lock().unwrap();
                    (s.muse_endpoint.clone(), s.muse_assertion.clone())
                };
                return match state.muse.call_raw(&state.cookies_for("muse"), action, args, &endpoint, &assertion).await {
                    Ok((data, worked)) => {
                        if worked != assertion {
                            state.settings.lock().unwrap().muse_assertion = worked;
                            state.save_settings();
                        }
                        Ok(data)
                    }
                    Err(f2) => Err(state.muse.failure_error(&f2)),
                };
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn muse_action(app: AppHandle, action: String, args: Value) -> Result<Value> {
    muse_call(&app, &action, &args).await
}

#[tauri::command]
pub async fn muse_upload(app: AppHandle, paths: Vec<String>, folder_id: Option<Value>) -> Result<bool> {
    let state = app.state::<AppState>();
    let (endpoint, assertion) = {
        let s = state.settings.lock().unwrap();
        (s.muse_endpoint.clone(), s.muse_assertion.clone())
    };
    if endpoint.is_empty() {
        if connect::connect_and_wait(&app, "muse").await {
            return Box::pin(muse_upload(app, paths, folder_id)).await;
        }
        return Err(DriveError::msg(i18n::t(&state.lang(), "museNotConnected")));
    }
    match state
        .muse
        .upload(&state.cookies_for("muse"), &paths, folder_id.clone(), &endpoint, &assertion)
        .await
    {
        Ok(worked) => {
            if worked != assertion {
                state.settings.lock().unwrap().muse_assertion = worked;
                state.save_settings();
            }
            Ok(true)
        }
        Err(e) if e.auth => {
            if connect::connect_and_wait(&app, "muse").await {
                let (endpoint, assertion) = {
                    let s = state.settings.lock().unwrap();
                    (s.muse_endpoint.clone(), s.muse_assertion.clone())
                };
                let worked = state
                    .muse
                    .upload(&state.cookies_for("muse"), &paths, folder_id, &endpoint, &assertion)
                    .await?;
                if worked != assertion {
                    state.settings.lock().unwrap().muse_assertion = worked;
                    state.save_settings();
                }
                Ok(true)
            } else {
                Err(e)
            }
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub async fn muse_download(app: AppHandle, name: String, url: String) -> Result<String> {
    let state = app.state::<AppState>();
    if url.is_empty() {
        return Err(DriveError::msg(i18n::t(&state.lang(), "noDownloadUrl")));
    }
    let buf = state.muse.download_bytes(&state.cookies_for("muse"), &url).await?;
    save_download(&app, &name, &buf).await
}

#[tauri::command]
pub async fn muse_preview(app: AppHandle, name: String, url: String) -> Result<local::Preview> {
    let state = app.state::<AppState>();
    if url.is_empty() {
        return Ok(local::preview_bytes(&[], "none.bin"));
    }
    match state.muse.download_bytes(&state.cookies_for("muse"), &url).await {
        Ok(buf) => Ok(local::preview_bytes(&buf, &name)),
        Err(_) => Ok(local::preview_bytes(&[], "none.bin")),
    }
}

// ---------- Connect window / misc ----------

#[tauri::command]
pub fn connect_cancel(app: AppHandle, service: String) -> bool {
    connect::cancel_connect(&app, &service);
    true
}

#[tauri::command]
pub fn connect_retry(app: AppHandle, service: String) -> bool {
    connect::retry_connect(&app, &service);
    true
}

#[tauri::command]
pub fn set_lang(state: State<AppState>, lang: String) {
    state.set_lang(&lang);
}
