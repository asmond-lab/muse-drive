//! Muse Drive — native file manager (Rust/Tauri port of the Electron app).
//! Main screen is this app's own UI. Muse and Google Drive are connected
//! accounts; only the sign-in steps open a web window. All logic lives in
//! muse-drive-core; this shell owns windows/webviews and forwards commands.
mod commands;
mod connect;
mod state;

use muse_drive_core::i18n;
use state::AppState;
use std::time::Duration;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct Bounds {
    width: f64,
    height: f64,
    x: Option<f64>,
    y: Option<f64>,
    maximized: bool,
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("muse-drive"));
            let _ = std::fs::create_dir_all(&data_dir);
            let state = AppState::new(data_dir.clone());
            if let Some(locale) = sys_locale() {
                state.set_lang(&locale);
            }
            app.manage(state);

            let bounds: Bounds = std::fs::read_to_string(data_dir.join("window-bounds.json"))
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();
            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Muse Drive")
                .inner_size(
                    if bounds.width > 0.0 { bounds.width } else { 1240.0 },
                    if bounds.height > 0.0 { bounds.height } else { 800.0 },
                )
                .min_inner_size(820.0, 520.0);
            if let (Some(x), Some(y)) = (bounds.x, bounds.y) {
                builder = builder.position(x, y);
            }
            if bounds.maximized {
                builder = builder.maximized(true);
            }
            let window = builder.build()?;

            let bounds_file = data_dir.join("window-bounds.json");
            let win = window.clone();
            window.on_window_event(move |event| {
                use tauri::WindowEvent::*;
                if matches!(event, Resized(_) | Moved(_) | CloseRequested { .. }) {
                    if let (Ok(size), Ok(pos)) = (win.inner_size(), win.outer_position()) {
                        let scale = win.scale_factor().unwrap_or(1.0);
                        let b = Bounds {
                            width: size.width as f64 / scale,
                            height: size.height as f64 / scale,
                            x: Some(pos.x as f64 / scale),
                            y: Some(pos.y as f64 / scale),
                            maximized: win.is_maximized().unwrap_or(false),
                        };
                        if let Ok(body) = serde_json::to_string(&b) {
                            let _ = std::fs::write(&bounds_file, body);
                        }
                    }
                }
            });

            setup_auto_update(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::paths,
            commands::drives,
            commands::list,
            commands::stat_path,
            commands::open_path,
            commands::open_external,
            commands::show_in_folder,
            commands::copy_text,
            commands::mkdir,
            commands::new_text,
            commands::rename,
            commands::trash_paths,
            commands::confirm,
            commands::delete_forever,
            commands::paste,
            commands::move_to,
            commands::preview_local,
            commands::pick_files,
            commands::pick_folder,
            commands::google_status,
            commands::google_connect,
            commands::google_disconnect,
            commands::google_about,
            commands::google_list,
            commands::google_mkdir,
            commands::google_rename,
            commands::google_trash,
            commands::google_delete,
            commands::google_move,
            commands::google_copy,
            commands::google_upload,
            commands::google_download,
            commands::google_preview,
            commands::muse_status,
            commands::muse_connect,
            commands::muse_disconnect,
            commands::muse_action,
            commands::muse_upload,
            commands::muse_download,
            commands::muse_preview,
            commands::connect_cancel,
            commands::connect_retry,
            commands::set_lang,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Muse Drive");
}

fn sys_locale() -> Option<String> {
    std::env::var("LANG").ok().filter(|s| !s.is_empty())
}

/// Auto update from GitHub Releases (asmond-lab/muse-drive), same cadence
/// as the Electron build: check shortly after launch, then every 4 hours.
fn setup_auto_update(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        // Only the first check toasts "latest"/failure; the 4-hourly
        // rechecks stay quiet unless an update actually appears.
        let mut first = true;
        loop {
            check_update(&app, first).await;
            first = false;
            tokio::time::sleep(Duration::from_secs(4 * 60 * 60)).await;
        }
    });
}

async fn check_update(app: &tauri::AppHandle, announce: bool) {
    let lang = app.state::<AppState>().lang();
    let notify = |msg: String| {
        let _ = app.emit("update-status", msg);
    };
    let updater = match app.updater() {
        Ok(u) => u,
        Err(_) => {
            notify(i18n::t(&lang, "updateFail"));
            return;
        }
    };
    match updater.check().await {
        Ok(Some(update)) => {
            notify(i18n::t_vars(&lang, "updateDownloading", &[("v", &update.version)]));
            match update.download_and_install(|_, _| {}, || {}).await {
                Ok(()) => {
                    notify(i18n::t_vars(&lang, "updateReady", &[("v", &update.version)]));
                    let app2 = app.clone();
                    let (title, msg, detail, restart, later) = (
                        i18n::t(&lang, "updateReadyTitle"),
                        i18n::t_vars(&lang, "updateReadyMsg", &[("v", &update.version)]),
                        i18n::t(&lang, "updateReadyDetail"),
                        i18n::t(&lang, "restartNow"),
                        i18n::t(&lang, "later"),
                    );
                    let restart_now = tokio::task::spawn_blocking(move || {
                        app2.dialog()
                            .message(format!("{msg}\n\n{detail}"))
                            .title(title)
                            .kind(MessageDialogKind::Info)
                            .buttons(MessageDialogButtons::OkCancelCustom(restart, later))
                            .blocking_show()
                    })
                    .await
                    .unwrap_or(false);
                    if restart_now {
                        app.restart();
                    }
                }
                Err(_) => notify(i18n::t(&lang, "updateFail")),
            }
        }
        Ok(None) => {
            if announce {
                notify(i18n::t(&lang, "updateLatest"));
            }
        }
        Err(_) => {
            if announce {
                notify(i18n::t(&lang, "updateFail"));
            }
        }
    }
}
