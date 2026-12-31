//! In-app connect window (OAuth-style, not a stray browser), ported from
//! the Electron flow: a child window in the app's own design language —
//! branded header with sign-in -> verify -> connected steps and a cancel
//! button above the service's own sign-in page. The window closes itself
//! once the connection is verified against a real listing call; on
//! failure it stays open with the reason and a retry button in the header.
use crate::state::{AppState, ConnectSlot};
use muse_drive_core::muse::{endpoint_candidate, parse_usage};
use muse_drive_core::{i18n, Cookie};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewBuilder, WebviewUrl,
    WindowBuilder,
};
use tokio::sync::watch;

const HEADER_H: f64 = 196.0;

fn emit_status(app: &AppHandle, service: &str, state: &str, reason: &str, detail: &str) {
    let lang = app.state::<AppState>().lang();
    let payload = json!({"service": service, "state": state, "reason": reason, "detail": detail, "lang": lang});
    let _ = app.emit(&format!("{service}-connect-status"), payload.clone());
    let _ = app.emit_to(format!("connect-header-{service}"), "connect-header", payload);
}

/// Start (or join) a connect flow. Returns a receiver that resolves to
/// Some(true) once verified-connected, Some(false) on failure/cancel.
pub fn start_connect(app: &AppHandle, service: &str) -> watch::Receiver<Option<bool>> {
    let state = app.state::<AppState>();
    {
        let slots = state.connect.lock().unwrap();
        if let Some(slot) = slots.get(service) {
            if slot.result.borrow().is_none() {
                // Already connecting: focus the window and join.
                if let Some(w) = app.get_window(&format!("connect-{service}")) {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
                return slot.result.clone();
            }
        }
    }
    let generation = {
        let mut g = state.connect_gen.lock().unwrap();
        *g += 1;
        *g
    };
    let (tx, rx) = watch::channel(None);
    state.connect.lock().unwrap().insert(
        service.to_string(),
        ConnectSlot { generation, result: rx.clone() },
    );
    let app2 = app.clone();
    let service2 = service.to_string();
    tauri::async_runtime::spawn(async move {
        let ok = run_connect(&app2, &service2, generation).await;
        let _ = tx.send(Some(ok));
    });
    rx
}

pub async fn connect_and_wait(app: &AppHandle, service: &str) -> bool {
    let mut rx = start_connect(app, service);
    loop {
        if let Some(ok) = *rx.borrow() {
            return ok;
        }
        if rx.changed().await.is_err() {
            return false;
        }
    }
}

pub fn cancel_connect(app: &AppHandle, service: &str) {
    if let Some(w) = app.get_window(&format!("connect-{service}")) {
        let _ = w.close();
    }
}

pub fn retry_connect(app: &AppHandle, service: &str) {
    // Close the failed window (its task sees the generation move on and
    // exits quietly), then start fresh.
    let state = app.state::<AppState>();
    state.connect.lock().unwrap().remove(service);
    cancel_connect(app, service);
    let app2 = app.clone();
    let service2 = service.to_string();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        start_connect(&app2, &service2);
    });
}

fn is_current(app: &AppHandle, service: &str, generation: u64) -> bool {
    let state = app.state::<AppState>();
    let current = state
        .connect
        .lock()
        .unwrap()
        .get(service)
        .map(|s| s.generation == generation)
        .unwrap_or(false);
    current
}

struct ConnectWindow {
    page_label: String,
}

fn create_window(app: &AppHandle, service: &str, url: &str) -> Option<ConnectWindow> {
    let state = app.state::<AppState>();
    let lang = state.lang();
    let title = i18n::t(
        &lang,
        if service == "google" { "connectTitleGoogle" } else { "connectTitleMuse" },
    );
    let data_dir = state.data_dir.join(format!("webview-{service}"));
    let _ = std::fs::create_dir_all(&data_dir);
    let main = app.get_window("main");
    let mut builder = WindowBuilder::new(app, format!("connect-{service}"))
        .title(title)
        .inner_size(560.0, 780.0)
        .min_inner_size(440.0, 560.0)
        .visible(false);
    if let Some(main) = &main {
        builder = builder.parent(main).ok()?;
    }
    let window = builder.build().ok()?;

    let header_label = format!("connect-header-{service}");
    let header_url = WebviewUrl::App(format!("connect.html?service={service}&lang={lang}").into());
    let header = window
        .add_child(
            WebviewBuilder::new(&header_label, header_url),
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new(560.0, HEADER_H),
        )
        .ok()?;
    let page_label = format!("connect-page-{service}");
    let page = window
        .add_child(
            WebviewBuilder::new(&page_label, WebviewUrl::External(url.parse::<Url>().ok()?))
                .data_directory(data_dir),
            LogicalPosition::new(0.0, HEADER_H),
            LogicalSize::new(560.0, 780.0 - HEADER_H),
        )
        .ok()?;

    // Keep header/page stacked on resize.
    let (h, p) = (header.clone(), page.clone());
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Resized(size) = event {
            let scale = h.window().scale_factor().unwrap_or(1.0);
            let w = size.width as f64 / scale;
            let ht = size.height as f64 / scale;
            let _ = h.set_position(LogicalPosition::new(0.0, 0.0));
            let _ = h.set_size(LogicalSize::new(w, HEADER_H));
            let _ = p.set_position(LogicalPosition::new(0.0, HEADER_H));
            let _ = p.set_size(LogicalSize::new(w, (ht - HEADER_H).max(0.0)));
        }
    });
    let _ = window.show();
    let _ = window.set_focus();
    Some(ConnectWindow { page_label })
}

async fn eval_json(app: &AppHandle, label: &str, script: String) -> Option<Value> {
    let webview = app.get_webview(label)?;
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = std::sync::Mutex::new(Some(tx));
    webview
        .eval_with_callback(script, move |result| {
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(result);
            }
        })
        .ok()?;
    let raw = tokio::time::timeout(Duration::from_secs(5), rx).await.ok()?.ok()?;
    // eval results come back JSON-serialized; our scripts return a JSON
    // string, so unwrap one layer when present.
    let v: Value = serde_json::from_str(&raw).ok()?;
    match v {
        Value::String(s) => serde_json::from_str(&s).ok().or(Some(Value::String(s))),
        other => Some(other),
    }
}

fn page_cookies(app: &AppHandle, label: &str) -> Vec<Cookie> {
    let Some(webview) = app.get_webview(label) else { return Vec::new() };
    // cookies() can deadlock in sync contexts on Windows; callers run in
    // async tasks, never in sync commands/event handlers.
    webview
        .cookies()
        .map(|cs| {
            cs.iter()
                .map(|c| Cookie {
                    name: c.name().to_string(),
                    value: c.value().to_string(),
                    domain: c.domain().unwrap_or("").to_string(),
                })
                .collect()
        })
        .unwrap_or_default()
}

const PROBE_JS: &str = r#"JSON.stringify((() => ({
  url: location.href,
  title: document.title || '',
  text: (document.body ? document.body.innerText : '').slice(0, 3000),
  hasPassword: !!document.querySelector('input[type="password"]'),
  hasAuthInput: !!document.querySelector('input[type="password"], input[type="email"], input[autocomplete="one-time-code"]'),
  iframes: [...document.querySelectorAll('iframe')].map(f => f.src || '').filter(Boolean).slice(0, 10),
  resources: performance.getEntriesByType('resource').map(e => e.name).filter(n => /\/actions(\?|$)/.test(n)).slice(-5)
}))())"#;

fn host_path(url: &str) -> String {
    // host + path only, never query (could carry an assertion).
    let no_query = url.split('?').next().unwrap_or(url);
    no_query
        .strip_prefix("https://")
        .or_else(|| no_query.strip_prefix("http://"))
        .unwrap_or(no_query)
        .to_string()
}

async fn run_connect(app: &AppHandle, service: &str, generation: u64) -> bool {
    let start_url = if service == "google" {
        "https://drive.google.com/drive/my-drive"
    } else {
        "https://muse.ai/"
    };
    // Window creation must happen on the main thread.
    let (tx, rx) = tokio::sync::oneshot::channel();
    let app_main = app.clone();
    let service_main = service.to_string();
    let url_main = start_url.to_string();
    let _ = app.run_on_main_thread(move || {
        let _ = tx.send(create_window(&app_main, &service_main, &url_main));
    });
    let Some(win) = rx.await.ok().flatten() else {
        emit_status(app, service, "failed", "window", "");
        return false;
    };
    emit_status(app, service, "waiting-login", "", "");
    let ok = if service == "google" {
        run_google(app, &win, generation).await
    } else {
        run_muse(app, &win, generation).await
    };
    if ok {
        emit_status(app, service, "connected", "", "");
        // Let the "connected" step show briefly, then close by itself.
        tokio::time::sleep(Duration::from_millis(900)).await;
        cancel_connect(app, service);
    }
    ok
}

fn window_gone(app: &AppHandle, service: &str, generation: u64) -> bool {
    !is_current(app, service, generation) || app.get_window(&format!("connect-{service}")).is_none()
}

async fn run_google(app: &AppHandle, win: &ConnectWindow, generation: u64) -> bool {
    let deadline = Instant::now() + Duration::from_secs(600);
    let mut drive_open_since: Option<Instant> = None;
    let mut last_verify = String::new();
    loop {
        if window_gone(app, "google", generation) {
            if is_current(app, "google", generation) {
                emit_status(app, "google", "cancelled", "", "");
            }
            return false;
        }
        if Instant::now() > deadline {
            emit_status(app, "google", "failed", "timeout", "");
            return false;
        }
        let probe = eval_json(app, &win.page_label, PROBE_JS.into()).await.unwrap_or(json!({}));
        let url = probe["url"].as_str().unwrap_or("");
        let text = format!("{} {}", probe["title"].as_str().unwrap_or(""), probe["text"].as_str().unwrap_or(""));
        let on_login = url.contains("accounts.google")
            || url.contains("ServiceLogin")
            || url.to_lowercase().contains("signin")
            || probe["hasPassword"].as_bool().unwrap_or(false);
        let drive_open = url.contains("drive.google.com")
            && !on_login
            && ["My Drive", "내 드라이브", "マイドライブ", "我的云端硬盘", "Google Drive"]
                .iter()
                .any(|s| text.contains(s));
        let base_detail = host_path(url);
        let detail = if last_verify.is_empty() {
            base_detail.clone()
        } else {
            format!("{base_detail} · {last_verify}")
        };
        if on_login && !drive_open {
            drive_open_since = None;
            last_verify.clear();
            // Re-emit every tick: a state sent before the header page
            // finished loading would otherwise be lost and the header
            // would stay stuck on its initial step.
            emit_status(app, "google", "waiting-login", "", &base_detail);
            tokio::time::sleep(Duration::from_secs(2)).await;
            continue;
        }
        let st = if drive_open { "opening" } else { "searching" };
        emit_status(app, "google", st, "", &detail);
        // Connected only when a real Drive call verifies the session.
        let cookies = page_cookies(app, &win.page_label);
        let state = app.state::<AppState>();
        match state.google.about(&cookies).await {
            Ok(about) if !about.email.is_empty() || about.total > 0 || !about.root_id.is_empty() => {
                {
                    let mut s = state.settings.lock().unwrap();
                    s.google_connected = true;
                    if !about.email.is_empty() {
                        s.google_email = about.email.clone();
                    }
                    if !about.root_id.is_empty() {
                        s.google_root_id = about.root_id.clone();
                    }
                }
                state.save_settings();
                state.store_cookies("google", cookies);
                let _ = app.emit("google-connected", json!({"email": about.email}));
                return true;
            }
            Ok(_) => last_verify = "empty-response".into(),
            Err(e) => {
                last_verify = e
                    .detail
                    .clone()
                    .unwrap_or_else(|| e.status.map(|s| format!("HTTP {s}")).unwrap_or_else(|| "network".into()));
            }
        }
        if drive_open {
            match drive_open_since {
                None => drive_open_since = Some(Instant::now()),
                Some(since) if since.elapsed() > Duration::from_secs(45) => {
                    emit_status(app, "google", "failed", "verify", &detail);
                    return false;
                }
                _ => {}
            }
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

const SIDEBAR_CLICK_JS: &str = r#"JSON.stringify((() => {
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
  const btns = [...document.querySelectorAll('button, a, [role="button"]')];
  const opener = btns.find(el => {
    const r = el.getBoundingClientRect();
    return r.left < 120 && /spaces|library|스페이스|라이브러리|スペース|ライブラリ|空间|库/i.test(label(el));
  });
  if (opener) { opener.click(); return 'opener'; }
  return '';
})())"#;

const INSTALL_JS: &str = r#"JSON.stringify((() => {
  const msg = 'Install the Muse Drive space (slug: muse-drive) in my Muse from the open-source code at https://github.com/asmond-lab/muse-drive/tree/main/space . Build it exactly as that source describes, with its file actions (getDrive, uploadFile, createFolder, rename, trash, restore, deleteForever, move, duplicate), then open it for me.';
  const box = document.querySelector('textarea, [contenteditable="true"]');
  if (!box) return false;
  box.focus();
  if (box.tagName === 'TEXTAREA') {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(box, msg);
  } else { document.execCommand('insertText', false, msg); }
  box.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})())"#;

const INSTALL_SEND_JS: &str = r#"JSON.stringify((() => {
  const btns = [...document.querySelectorAll('button')];
  const sendBtn = btns.find(b => /send|보내기|送信|发送/i.test(b.getAttribute('aria-label') || b.textContent || ''));
  if (sendBtn) { sendBtn.click(); return true; }
  const box = document.querySelector('textarea, [contenteditable="true"]');
  if (box) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return !!box;
})())"#;

async fn run_muse(app: &AppHandle, win: &ConnectWindow, generation: u64) -> bool {
    let deadline = Instant::now() + Duration::from_secs(600);
    let mut signed_in_at: Option<Instant> = None;
    let mut install_sent = false;
    let mut install_attempts = 0;
    let mut last_install_fail: Option<Instant> = None;
    let mut space_open_ticks = 0u32;
    let mut last_click: Option<Instant> = None;
    let mut last_verify = String::new();

    loop {
        if window_gone(app, "muse", generation) {
            if is_current(app, "muse", generation) {
                emit_status(app, "muse", "cancelled", "", "");
            }
            return false;
        }
        if Instant::now() > deadline {
            emit_status(app, "muse", "failed", "timeout", "");
            return false;
        }
        let probe = eval_json(app, &win.page_label, PROBE_JS.into()).await.unwrap_or(json!({}));
        let url = probe["url"].as_str().unwrap_or("").to_string();
        let title_text = format!("{} {}", probe["title"].as_str().unwrap_or(""), probe["text"].as_str().unwrap_or(""));
        let iframes: Vec<String> = probe["iframes"]
            .as_array()
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let resources: Vec<String> = probe["resources"]
            .as_array()
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let base_detail = host_path(&url);
        let detail = if last_verify.is_empty() {
            base_detail.clone()
        } else {
            format!("{base_detail} · {last_verify}")
        };
        // Space-open signals. Tauri eval runs in the main frame only (the
        // space renders in a cross-origin iframe), so candidates come
        // from iframe src attributes and observed ./actions resources —
        // and, as before, a candidate is only trusted once getDrive
        // actually answers. The open screen alone never marks connected.
        let space_iframes: Vec<&String> = iframes.iter().filter(|u| u.contains("muse-drive")).collect();
        let space_text = ["Muse Drive", "내 드라이브", "My Drive", "マイドライブ", "我的云端硬盘"]
            .iter()
            .any(|s| title_text.contains(s));
        let space_hint = ["AI 관리자", "AI manager", "150 GB", "150GB", "이 폴더는 비어", "folder is empty", "파일 업로드", "Upload file"]
            .iter()
            .any(|s| title_text.contains(s));
        let space_open = !space_iframes.is_empty() || !resources.is_empty() || (space_text && space_hint);
        let on_login = url.is_empty()
            || ["login", "signin", "sign-in", "auth"].iter().any(|s| url.to_lowercase().contains(s))
            || probe["hasPassword"].as_bool().unwrap_or(false)
            || probe["hasAuthInput"].as_bool().unwrap_or(false);
        let signed_in = space_open
            || (!on_login && url.contains("muse.ai") && probe["text"].as_str().unwrap_or("").trim().len() > 10);
        if !signed_in {
            space_open_ticks = 0;
            signed_in_at = None;
            last_verify.clear();
            emit_status(app, "muse", "waiting-login", "", &base_detail);
            tokio::time::sleep(Duration::from_millis(1500)).await;
            continue;
        }
        if signed_in_at.is_none() {
            signed_in_at = Some(Instant::now());
        }

        if space_open {
            space_open_ticks += 1;
            emit_status(app, "muse", "opening", "", &detail);
            let mut candidates: Vec<(String, String)> = Vec::new();
            for r in &resources {
                if let Some(c) = endpoint_candidate(r) {
                    candidates.push(c);
                }
            }
            for f in &space_iframes {
                if let Some(c) = endpoint_candidate(f) {
                    candidates.push(c);
                }
            }
            candidates.sort();
            candidates.dedup();
            let usage = parse_usage(&title_text);
            let cookies = page_cookies(app, &win.page_label);
            let state = app.state::<AppState>();
            for (endpoint, assertion) in candidates {
                match state.muse.call_raw(&cookies, "getDrive", &json!({}), &endpoint, &assertion).await {
                    Ok((data, worked_assertion)) if data.get("files").map(|f| f.is_array()).unwrap_or(false) => {
                        let usage_bytes = data.get("usageBytes").and_then(|v| v.as_u64()).or(usage.map(|u| u.0));
                        let quota_bytes = data.get("quotaBytes").and_then(|v| v.as_u64()).or(usage.map(|u| u.1));
                        {
                            let mut s = state.settings.lock().unwrap();
                            s.muse_endpoint = endpoint;
                            s.muse_assertion = worked_assertion;
                            s.muse_usage_bytes = usage_bytes;
                            s.muse_quota_bytes = quota_bytes;
                        }
                        state.save_settings();
                        state.store_cookies("muse", cookies);
                        let _ = app.emit(
                            "muse-connected",
                            json!({"usageBytes": usage_bytes, "quotaBytes": quota_bytes}),
                        );
                        return true;
                    }
                    Ok(_) => last_verify = "unexpected".into(),
                    Err(f) => last_verify = f.detail,
                }
            }
            if space_open_ticks >= 30 {
                emit_status(app, "muse", "failed", "verify", &detail);
                return false;
            }
            tokio::time::sleep(Duration::from_millis(1500)).await;
            continue;
        }
        space_open_ticks = 0;
        emit_status(app, "muse", if install_sent { "installing" } else { "searching" }, "", &detail);

        // Signed in, space not open: find Muse Drive in the sidebar.
        if last_click.map(|t| t.elapsed() > Duration::from_secs(5)).unwrap_or(true) {
            let clicked = eval_json(app, &win.page_label, SIDEBAR_CLICK_JS.into())
                .await
                .and_then(|v| v.as_str().map(String::from))
                .unwrap_or_default();
            if !clicked.is_empty() {
                last_click = Some(Instant::now());
                if clicked == "drive" {
                    emit_status(app, "muse", "opening", "", &detail);
                }
                tokio::time::sleep(Duration::from_millis(1500)).await;
                continue;
            }
        }

        // Only after 60s of signed-in searching conclude the space is
        // missing; then ask the user's Muse to install the bundled
        // open-source space (retried up to 3 times, never resent once
        // the request actually went out).
        let since_signin = signed_in_at.map(|t| t.elapsed()).unwrap_or_default();
        let since_fail = last_install_fail.map(|t| t.elapsed()).unwrap_or(Duration::from_secs(999));
        if !install_sent
            && install_attempts < 3
            && since_signin > Duration::from_secs(60)
            && since_fail > Duration::from_secs(30)
        {
            install_attempts += 1;
            emit_status(app, "muse", "installing", "", &detail);
            if install_attempts == 1 {
                let _ = app.emit("muse-no-space", json!(true));
            }
            let typed = eval_json(app, &win.page_label, INSTALL_JS.into())
                .await
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let sent = if typed {
                tokio::time::sleep(Duration::from_millis(800)).await;
                eval_json(app, &win.page_label, INSTALL_SEND_JS.into())
                    .await
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
            } else {
                false
            };
            if sent {
                install_sent = true;
            } else {
                last_install_fail = Some(Instant::now());
                if install_attempts >= 3 {
                    emit_status(app, "muse", "failed", "install-request", &detail);
                    return false;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(1500)).await;
    }
}
