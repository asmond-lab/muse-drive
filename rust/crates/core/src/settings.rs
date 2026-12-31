use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Persisted connection state. No passwords or tokens of our own: only
/// which accounts verified as connected, the discovered Muse space
/// endpoint/assertion, and quota figures for display. The sign-in sessions
/// themselves live in the webview cookie stores (per-service data dirs).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub google_connected: bool,
    pub google_email: String,
    pub google_root_id: String,
    pub muse_endpoint: String,
    pub muse_assertion: String,
    pub muse_usage_bytes: Option<u64>,
    pub muse_quota_bytes: Option<u64>,
}

impl Settings {
    pub fn load(dir: &PathBuf) -> Self {
        std::fs::read_to_string(dir.join("settings.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &PathBuf) {
        let _ = std::fs::create_dir_all(dir);
        if let Ok(body) = serde_json::to_string(self) {
            let _ = std::fs::write(dir.join("settings.json"), body);
        }
    }

    pub fn clear_google(&mut self) {
        self.google_connected = false;
        self.google_email.clear();
        self.google_root_id.clear();
    }

    pub fn clear_muse(&mut self) {
        self.muse_endpoint.clear();
        self.muse_assertion.clear();
    }
}
