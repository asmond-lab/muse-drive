use muse_drive_core::google::GoogleClient;
use muse_drive_core::muse::MuseClient;
use muse_drive_core::settings::Settings;
use muse_drive_core::Cookie;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tokio::sync::watch;

pub struct ConnectSlot {
    pub generation: u64,
    pub result: watch::Receiver<Option<bool>>,
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub settings: Mutex<Settings>,
    pub lang: Mutex<String>,
    pub google: GoogleClient,
    pub muse: MuseClient,
    /// Session cookies per service ("google" / "muse"), extracted from the
    /// connect webview after a verified sign-in and kept in the OS
    /// credential store. The webview data dirs keep the live sessions, so
    /// a stale jar is refreshed by reopening the connect window.
    pub cookies: Mutex<HashMap<String, Vec<Cookie>>>,
    pub connect: Mutex<HashMap<String, ConnectSlot>>,
    pub connect_gen: Mutex<u64>,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Self {
        let settings = Settings::load(&data_dir);
        let mut cookies = HashMap::new();
        for svc in ["google", "muse"] {
            if let Some(c) = load_cookies(&data_dir, svc) {
                cookies.insert(svc.to_string(), c);
            }
        }
        Self {
            data_dir,
            settings: Mutex::new(settings),
            lang: Mutex::new("en".into()),
            google: GoogleClient::new(),
            muse: MuseClient::new(),
            cookies: Mutex::new(cookies),
            connect: Mutex::new(HashMap::new()),
            connect_gen: Mutex::new(0),
        }
    }

    pub fn lang(&self) -> String {
        self.lang.lock().unwrap().clone()
    }

    pub fn set_lang(&self, lang: &str) {
        let lang = muse_drive_core::i18n::normalize(lang).to_string();
        *self.lang.lock().unwrap() = lang.clone();
        *self.google.lang.lock().unwrap() = lang.clone();
        *self.muse.lang.lock().unwrap() = lang;
    }

    pub fn save_settings(&self) {
        self.settings.lock().unwrap().save(&self.data_dir);
    }

    pub fn cookies_for(&self, svc: &str) -> Vec<Cookie> {
        self.cookies.lock().unwrap().get(svc).cloned().unwrap_or_default()
    }

    pub fn store_cookies(&self, svc: &str, cookies: Vec<Cookie>) {
        save_cookies(&self.data_dir, svc, &cookies);
        self.cookies.lock().unwrap().insert(svc.to_string(), cookies);
    }

    pub fn clear_cookies(&self, svc: &str) {
        delete_cookies(&self.data_dir, svc);
        self.cookies.lock().unwrap().remove(svc);
        // Drop the webview session too, so disconnect really signs out.
        let dir = self.data_dir.join(format!("webview-{svc}"));
        let _ = std::fs::remove_dir_all(dir);
    }
}

fn keyring_entry(svc: &str) -> Option<keyring::Entry> {
    keyring::Entry::new("ai.muse.drive", &format!("{svc}-session-cookies")).ok()
}

fn load_cookies(data_dir: &PathBuf, svc: &str) -> Option<Vec<Cookie>> {
    if let Some(entry) = keyring_entry(svc) {
        if let Ok(s) = entry.get_password() {
            if let Ok(c) = serde_json::from_str(&s) {
                return Some(c);
            }
        }
    }
    // Fallback where no credential store is available.
    let s = std::fs::read_to_string(data_dir.join(format!("{svc}-cookies.json"))).ok()?;
    serde_json::from_str(&s).ok()
}

fn save_cookies(data_dir: &PathBuf, svc: &str, cookies: &[Cookie]) {
    let Ok(body) = serde_json::to_string(cookies) else { return };
    if let Some(entry) = keyring_entry(svc) {
        if entry.set_password(&body).is_ok() {
            let _ = std::fs::remove_file(data_dir.join(format!("{svc}-cookies.json")));
            return;
        }
    }
    let _ = std::fs::create_dir_all(data_dir);
    let path = data_dir.join(format!("{svc}-cookies.json"));
    let _ = std::fs::write(&path, body);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
}

fn delete_cookies(data_dir: &PathBuf, svc: &str) {
    if let Some(entry) = keyring_entry(svc) {
        let _ = entry.delete_credential();
    }
    let _ = std::fs::remove_file(data_dir.join(format!("{svc}-cookies.json")));
}
