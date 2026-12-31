//! Muse Drive core logic, ported from the Electron main process.
//!
//! Everything that used to live in `src/main.js` — local file management,
//! the Google Drive login-session client, the Muse space action client,
//! settings and error strings — lives here in Rust. The Tauri shell only
//! owns windows/webviews and forwards commands into this crate; the JS
//! renderer only displays what these functions return.

pub mod google;
pub mod i18n;
pub mod local;
pub mod muse;
pub mod settings;

use serde::Serialize;

/// Error surfaced to the renderer. `message` is already localized and safe
/// to show (never a raw credential/HTTP body); `auth` marks a dead sign-in
/// session so the shell can reopen the in-app connect window and retry;
/// `detail` is a language-neutral diagnostic token (HTTP status / response
/// shape), never a secret.
#[derive(Debug, Clone, Serialize)]
pub struct DriveError {
    pub message: String,
    pub auth: bool,
    pub status: Option<u16>,
    pub detail: Option<String>,
}

impl DriveError {
    pub fn msg(message: impl Into<String>) -> Self {
        Self { message: message.into(), auth: false, status: None, detail: None }
    }
    pub fn auth(message: impl Into<String>, status: Option<u16>) -> Self {
        Self { message: message.into(), auth: true, status, detail: status.map(|s| format!("HTTP {s}")) }
    }
}

impl std::fmt::Display for DriveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}
impl std::error::Error for DriveError {}

impl From<std::io::Error> for DriveError {
    fn from(e: std::io::Error) -> Self {
        Self::msg(e.to_string())
    }
}

pub type Result<T> = std::result::Result<T, DriveError>;

/// One cookie as extracted from a login webview. The shell owns the
/// webviews; the core only consumes name/value/domain triples.
#[derive(Debug, Clone, serde::Deserialize, Serialize)]
pub struct Cookie {
    pub name: String,
    pub value: String,
    #[serde(default)]
    pub domain: String,
}

pub fn cookie_header(cookies: &[Cookie]) -> String {
    cookies.iter().map(|c| format!("{}={}", c.name, c.value)).collect::<Vec<_>>().join("; ")
}
