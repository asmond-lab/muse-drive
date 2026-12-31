//! Google Drive via the sign-in session, ported from main.js.
//!
//! No OAuth client ID and no API key of our own. The user signs in to
//! Google in the app's connect window once; the shell keeps that session
//! in a dedicated webview data dir and hands its cookies to this client,
//! which talks to the same internal Drive endpoint the Drive web page
//! itself uses (clients6.google.com/drive/v2internal), authenticated with
//! the session cookies plus a SAPISIDHASH header derived from the SAPISID
//! cookie — the approach public tools such as yt-dlp use. The web page's
//! own client key is read from the page at runtime; nothing secret is
//! shipped in the code. If the session expires, the shell reopens the
//! in-app sign-in and retries the original call.
use crate::{cookie_header, i18n, local, Cookie, DriveError, Result};
use rand::Rng;
use serde::Serialize;
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const ORIGIN: &str = "https://drive.google.com";
const FIELDS: &str = "items(id,title,mimeType,fileSize,modifiedDate,parents(id),thumbnailLink,explicitlyTrashed),nextPageToken";

pub struct GoogleClient {
    http: reqwest::Client,
    key: Mutex<String>,
    version: Mutex<String>,
    pub lang: Mutex<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GEntry {
    pub id: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime: f64,
    pub mime: String,
    pub ext: String,
    pub thumb: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    pub email: String,
    pub used: u64,
    pub total: u64,
    pub root_id: String,
}

impl GoogleClient {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::builder()
                .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")
                .build()
                .expect("http client"),
            key: Mutex::new(String::new()),
            version: Mutex::new(String::new()),
            lang: Mutex::new("en".into()),
        }
    }

    fn lang(&self) -> String {
        self.lang.lock().unwrap().clone()
    }

    fn auth_error(&self, status: Option<u16>) -> DriveError {
        DriveError::auth(i18n::t(&self.lang(), "googleSessionExpired"), status)
    }

    /// Authorization + Cookie headers from the session cookies. Each
    /// SAPISID cookie variant has its own hash label; sending a
    /// __Secure-3PAPISID value under the plain SAPISIDHASH label is
    /// rejected as if no credential had been sent. The hash origin must
    /// match the Origin/x-origin headers exactly.
    fn auth_headers(&self, cookies: &[Cookie]) -> Result<Vec<(String, String)>> {
        let google: Vec<&Cookie> = cookies
            .iter()
            .filter(|c| {
                let d = c.domain.trim_start_matches('.');
                d == "google.com" || d.ends_with(".google.com")
            })
            .collect();
        let by_name = |n: &str| google.iter().find(|c| c.name == n).map(|c| c.value.as_str()).unwrap_or("");
        let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        let mut parts = Vec::new();
        for (cookie, label) in [
            ("SAPISID", "SAPISIDHASH"),
            ("__Secure-1PAPISID", "SAPISID1PHASH"),
            ("__Secure-3PAPISID", "SAPISID3PHASH"),
        ] {
            let v = by_name(cookie);
            if !v.is_empty() {
                let mut h = Sha1::new();
                h.update(format!("{ts} {v} {ORIGIN}").as_bytes());
                parts.push(format!("{label} {ts}_{:x}", h.finalize()));
            }
        }
        if parts.is_empty() {
            return Err(self.auth_error(None));
        }
        let mut headers = vec![
            ("Authorization".into(), parts.join(" ")),
            ("Origin".into(), ORIGIN.into()),
            ("x-origin".into(), ORIGIN.into()),
            ("Referer".into(), format!("{ORIGIN}/")),
            ("x-goog-authuser".into(), "0".into()),
            ("Cookie".into(), google.iter().map(|c| format!("{}={}", c.name, c.value)).collect::<Vec<_>>().join("; ")),
        ];
        let ver = self.version.lock().unwrap().clone();
        if !ver.is_empty() {
            headers.push(("X-Goog-Drive-Client-Version".into(), ver));
        }
        Ok(headers)
    }

    /// Read the Drive web page's own client key/version from the page.
    /// Returns false when the session lands on a sign-in page.
    pub async fn refresh_key(&self, cookies: &[Cookie]) -> bool {
        let resp = self
            .http
            .get("https://drive.google.com/drive/my-drive")
            .header("Cookie", cookie_header(cookies))
            .header("Referer", format!("{ORIGIN}/"))
            .send()
            .await;
        let Ok(resp) = resp else { return false };
        let final_url = resp.url().to_string();
        let Ok(html) = resp.text().await else { return false };
        if final_url.contains("accounts.google.com") || final_url.contains("ServiceLogin") {
            return false;
        }
        if let Some(k) = extract_api_key(&html) {
            *self.key.lock().unwrap() = k;
        }
        if let Some(v) = extract_drive_version(&html) {
            *self.version.lock().unwrap() = v;
        }
        !self.key.lock().unwrap().is_empty()
    }

    async fn api_raw(
        &self,
        cookies: &[Cookie],
        pathname: &str,
        method: reqwest::Method,
        body: Option<(String, Vec<u8>)>,
        retry: bool,
    ) -> Result<Value> {
        if self.key.lock().unwrap().is_empty() {
            self.refresh_key(cookies).await;
        }
        let key = self.key.lock().unwrap().clone();
        let sep = if pathname.contains('?') { '&' } else { '?' };
        let url = format!(
            "https://clients6.google.com{pathname}{}",
            if key.is_empty() { String::new() } else { format!("{sep}key={}", urlencoding::encode(&key)) }
        );
        let mut req = self.http.request(method.clone(), &url);
        for (k, v) in self.auth_headers(cookies)? {
            req = req.header(k, v);
        }
        if let Some((ct, bytes)) = &body {
            req = req.header("Content-Type", ct.clone()).body(bytes.clone());
        }
        let resp = req.send().await.map_err(|e| {
            let mut err = DriveError::msg(i18n::t_vars(&self.lang(), "googleRequestFailed", &[("detail", "network")]));
            err.detail = Some("network".into());
            let _ = e;
            err
        })?;
        let status = resp.status().as_u16();
        if (status == 401 || status == 403) && retry {
            *self.key.lock().unwrap() = String::new();
            if self.refresh_key(cookies).await {
                return Box::pin(self.api_raw(cookies, pathname, method, body, false)).await;
            }
        }
        let text = resp.text().await.unwrap_or_default();
        let j: Option<Value> = serde_json::from_str(&text).ok();
        if !(200..300).contains(&status) {
            let msg = j
                .as_ref()
                .and_then(|j| j.get("error"))
                .map(|e| e.get("message").and_then(|m| m.as_str()).unwrap_or("").to_string())
                .unwrap_or_default();
            // Never surface Google's raw credential error to the user.
            let lower = msg.to_lowercase();
            if status == 401
                || status == 403
                || lower.contains("authentication credential")
                || lower.contains("unauthenticated")
                || lower.contains("login required")
                || lower.contains("invalid credentials")
            {
                return Err(self.auth_error(Some(status)));
            }
            let detail = format!("HTTP {status}");
            let mut err = DriveError::msg(i18n::t_vars(&self.lang(), "googleRequestFailed", &[("detail", &detail)]));
            err.status = Some(status);
            err.detail = Some(detail);
            return Err(err);
        }
        // A 200 that is not JSON is a sign-in/app page, not Drive data:
        // treat it as an expired session so the caller reopens sign-in
        // and retries instead of showing an empty drive.
        match j {
            Some(v) if v.is_object() => Ok(v),
            _ => Err(self.auth_error(Some(status))),
        }
    }

    async fn api(&self, cookies: &[Cookie], pathname: &str, method: reqwest::Method, body: Option<(String, Vec<u8>)>) -> Result<Value> {
        self.api_raw(cookies, pathname, method, body, true).await
    }

    fn json_body(v: Value) -> Option<(String, Vec<u8>)> {
        Some(("application/json".into(), v.to_string().into_bytes()))
    }

    pub async fn about(&self, cookies: &[Cookie]) -> Result<About> {
        let a = self
            .api(cookies, "/drive/v2internal/about?fields=user,quotaBytesTotal,quotaBytesUsed,rootFolderId", reqwest::Method::GET, None)
            .await?;
        let num = |k: &str| a.get(k).and_then(|v| v.as_str()).and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        Ok(About {
            email: a.pointer("/user/emailAddress").and_then(|v| v.as_str()).unwrap_or("").into(),
            used: num("quotaBytesUsed"),
            total: num("quotaBytesTotal"),
            root_id: a.get("rootFolderId").and_then(|v| v.as_str()).unwrap_or("").into(),
        })
    }

    pub async fn list(&self, cookies: &[Cookie], parent: &str, trashed: bool, root_id: &str) -> Result<Vec<GEntry>> {
        let parent = if parent.is_empty() || parent == "root" {
            if root_id.is_empty() { "root" } else { root_id }
        } else {
            parent
        };
        let q = if trashed {
            "trashed = true".to_string()
        } else {
            format!("'{parent}' in parents and trashed = false")
        };
        let mut out = Vec::new();
        let mut page_token = String::new();
        loop {
            let mut u = format!(
                "/drive/v2internal/files?q={}&fields={}&maxResults=1000&supportsTeamDrives=true&includeItemsFromAllDrives=true",
                urlencoding::encode(&q),
                urlencoding::encode(FIELDS)
            );
            if !page_token.is_empty() {
                u.push_str(&format!("&pageToken={}", urlencoding::encode(&page_token)));
            }
            let j = self.api(cookies, &u, reqwest::Method::GET, None).await?;
            if let Some(items) = j.get("items").and_then(|v| v.as_array()) {
                out.extend(items.iter().map(g_entry));
            }
            page_token = j.get("nextPageToken").and_then(|v| v.as_str()).unwrap_or("").into();
            if page_token.is_empty() {
                break;
            }
        }
        Ok(out)
    }

    fn parent<'a>(&self, id: &'a str, root_id: &'a str) -> &'a str {
        if id.is_empty() || id == "root" {
            if root_id.is_empty() { "root" } else { root_id }
        } else {
            id
        }
    }

    pub async fn mkdir(&self, cookies: &[Cookie], parent: &str, name: &str, root_id: &str) -> Result<String> {
        let name = if name.is_empty() { i18n::t(&self.lang(), "newFolderName") } else { name.into() };
        let j = self
            .api(
                cookies,
                "/drive/v2internal/files",
                reqwest::Method::POST,
                Self::json_body(json!({"title": name, "mimeType": "application/vnd.google-apps.folder",
                    "parents": [{"id": self.parent(parent, root_id)}]})),
            )
            .await?;
        Ok(j.get("id").and_then(|v| v.as_str()).unwrap_or("").into())
    }

    pub async fn rename(&self, cookies: &[Cookie], id: &str, name: &str) -> Result<Value> {
        self.api(cookies, &format!("/drive/v2internal/files/{id}"), reqwest::Method::PATCH, Self::json_body(json!({"title": name}))).await
    }

    pub async fn trash(&self, cookies: &[Cookie], ids: &[String], trashed: bool) -> Result<()> {
        for id in ids {
            self.api(cookies, &format!("/drive/v2internal/files/{id}/{}", if trashed { "trash" } else { "untrash" }), reqwest::Method::POST, None).await?;
        }
        Ok(())
    }

    pub async fn delete(&self, cookies: &[Cookie], ids: &[String]) -> Result<()> {
        for id in ids {
            self.api(cookies, &format!("/drive/v2internal/files/{id}"), reqwest::Method::DELETE, None).await?;
        }
        Ok(())
    }

    pub async fn move_items(&self, cookies: &[Cookie], ids: &[String], dest: &str, root_id: &str) -> Result<()> {
        for id in ids {
            let meta = self.api(cookies, &format!("/drive/v2internal/files/{id}?fields=parents(id)"), reqwest::Method::GET, None).await?;
            let remove: Vec<String> = meta
                .get("parents")
                .and_then(|v| v.as_array())
                .map(|ps| ps.iter().filter_map(|p| p.get("id").and_then(|i| i.as_str()).map(String::from)).collect())
                .unwrap_or_default();
            let mut u = format!("/drive/v2internal/files/{id}?addParents={}", urlencoding::encode(self.parent(dest, root_id)));
            if !remove.is_empty() {
                u.push_str(&format!("&removeParents={}", urlencoding::encode(&remove.join(","))));
            }
            self.api(cookies, &u, reqwest::Method::PATCH, Self::json_body(json!({}))).await?;
        }
        Ok(())
    }

    /// Items may carry a name to keep the copy's title as-is instead of
    /// Drive's default "Copy of ..." (folder copies rely on it).
    pub async fn copy(&self, cookies: &[Cookie], items: &[(String, Option<String>)], dest: &str, root_id: &str) -> Result<()> {
        for (id, name) in items {
            let mut body = json!({"parents": [{"id": self.parent(dest, root_id)}]});
            if let Some(n) = name {
                body["title"] = json!(n);
            }
            self.api(cookies, &format!("/drive/v2internal/files/{id}/copy"), reqwest::Method::POST, Self::json_body(body)).await?;
        }
        Ok(())
    }

    pub async fn upload(&self, cookies: &[Cookie], paths: &[String], parent: &str, root_id: &str) -> Result<()> {
        let mut n = 0usize;
        for p in paths {
            self.upload_one(cookies, Path::new(p), self.parent(parent, root_id), &mut n).await?;
        }
        Ok(())
    }

    async fn upload_one(&self, cookies: &[Cookie], p: &Path, parent: &str, n: &mut usize) -> Result<()> {
        *n += 1;
        if *n > 2000 {
            return Err(DriveError::msg(i18n::t(&self.lang(), "uploadTooMany")));
        }
        let st = tokio::fs::metadata(p).await?;
        let name = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
        if st.is_dir() {
            let j = self
                .api(
                    cookies,
                    "/drive/v2internal/files",
                    reqwest::Method::POST,
                    Self::json_body(json!({"title": name, "mimeType": "application/vnd.google-apps.folder",
                        "parents": [{"id": parent}]})),
                )
                .await?;
            let id = j.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut rd = tokio::fs::read_dir(p).await?;
            while let Some(e) = rd.next_entry().await? {
                Box::pin(self.upload_one(cookies, &e.path(), &id, n)).await?;
            }
            return Ok(());
        }
        let data = tokio::fs::read(p).await?;
        let boundary: String = format!("md{:024x}", rand::thread_rng().gen::<u128>() & ((1u128 << 96) - 1));
        let meta = json!({"title": name, "parents": [{"id": parent}]}).to_string();
        let mut body = format!(
            "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: {}\r\n\r\n",
            local::mime_of(&name)
        )
        .into_bytes();
        body.extend_from_slice(&data);
        body.extend_from_slice(format!("\r\n--{boundary}--").as_bytes());
        self.api(
            cookies,
            "/upload/drive/v2internal/files?uploadType=multipart",
            reqwest::Method::POST,
            Some((format!("multipart/related; boundary={boundary}"), body)),
        )
        .await?;
        Ok(())
    }

    pub async fn download_bytes(&self, cookies: &[Cookie], id: &str, mime: &str) -> Result<Vec<u8>> {
        let export = match mime {
            "application/vnd.google-apps.document" => Some(("document", "pdf")),
            "application/vnd.google-apps.spreadsheet" => Some(("spreadsheets", "xlsx")),
            "application/vnd.google-apps.presentation" => Some(("presentation", "pdf")),
            "application/vnd.google-apps.drawing" => Some(("drawings", "png")),
            _ => None,
        };
        let url = match export {
            Some((kind, fmt)) => format!("https://docs.google.com/{kind}/d/{id}/export?format={fmt}"),
            None => format!("https://drive.google.com/uc?export=download&id={}", urlencoding::encode(id)),
        };
        let get = |u: String| {
            self.http
                .get(u)
                .header("Cookie", cookie_header(cookies))
                .header("Referer", format!("{ORIGIN}/"))
                .send()
        };
        let resp = get(url.clone()).await.map_err(|_| self.auth_error(None))?;
        let mut status = resp.status().as_u16();
        let mut ctype = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let mut buf = resp.bytes().await.map_err(|_| self.auth_error(None))?.to_vec();
        // Large files land on a virus-scan confirmation page first.
        if export.is_none() && ctype.contains("text/html") {
            if let Some(confirm) = extract_confirm(&String::from_utf8_lossy(&buf)) {
                let resp = get(format!("{url}&confirm={confirm}")).await.map_err(|_| self.auth_error(None))?;
                status = resp.status().as_u16();
                ctype = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
                buf = resp.bytes().await.map_err(|_| self.auth_error(None))?.to_vec();
            }
        }
        if !(200..300).contains(&status) || ctype.contains("text/html") {
            return Err(self.auth_error(Some(status)));
        }
        Ok(buf)
    }
}

fn g_entry(f: &Value) -> GEntry {
    let name = f.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let mime = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("").to_string();
    GEntry {
        id: f.get("id").and_then(|v| v.as_str()).unwrap_or("").into(),
        is_dir: mime == "application/vnd.google-apps.folder",
        size: f.get("fileSize").and_then(|v| v.as_str()).and_then(|s| s.parse().ok()).unwrap_or(0),
        mtime: f.get("modifiedDate").and_then(|v| v.as_str()).map(parse_rfc3339_ms).unwrap_or(0.0),
        ext: local::ext_of(&name),
        thumb: f.get("thumbnailLink").and_then(|v| v.as_str()).unwrap_or("").into(),
        name,
        mime,
    }
}

/// Minimal RFC3339 -> epoch-ms for Drive's modifiedDate (…Z or ±hh:mm).
pub fn parse_rfc3339_ms(s: &str) -> f64 {
    let b = s.as_bytes();
    if b.len() < 19 {
        return 0.0;
    }
    let num = |a: usize, z: usize| s.get(a..z).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let (y, mo, d) = (num(0, 4), num(5, 7), num(8, 10));
    let (h, mi, sec) = (num(11, 13), num(14, 16), num(17, 19));
    // Days since epoch (Howard Hinnant's civil algorithm).
    let yy = if mo <= 2 { y - 1 } else { y };
    let era = if yy >= 0 { yy } else { yy - 399 } / 400;
    let yoe = yy - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    let mut secs = days * 86400 + h * 3600 + mi * 60 + sec;
    if let Some(pos) = s.rfind(['+', '-']) {
        if pos >= 19 {
            let sign = if &s[pos..pos + 1] == "+" { 1 } else { -1 };
            let oh = num(pos + 1, pos + 3);
            let om = num(pos + 4, pos + 6);
            secs -= sign * (oh * 3600 + om * 60);
        }
    }
    secs as f64 * 1000.0
}

pub fn extract_api_key(html: &str) -> Option<String> {
    let re = regex_lite::Regex::new(r"AIza[0-9A-Za-z_-]{35}").ok()?;
    re.find(html).map(|m| m.as_str().to_string())
}

pub fn extract_drive_version(html: &str) -> Option<String> {
    let re = regex_lite::Regex::new(r#""driveVersion"\s*:\s*"([^"]+)""#).ok()?;
    re.captures(html).and_then(|c| c.get(1)).map(|m| m.as_str().to_string())
}

fn extract_confirm(html: &str) -> Option<String> {
    let re = regex_lite::Regex::new(r"confirm=([0-9A-Za-z_-]+)").ok()?;
    re.captures(html).and_then(|c| c.get(1)).map(|m| m.as_str().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc3339() {
        assert_eq!(parse_rfc3339_ms("1970-01-01T00:00:00.000Z"), 0.0);
        assert_eq!(parse_rfc3339_ms("2026-12-29T00:00:00Z"), 1798502400000.0);
        assert_eq!(parse_rfc3339_ms("2026-12-29T09:00:00+09:00"), 1798502400000.0);
    }

    #[test]
    fn sapisid_labels() {
        let c = GoogleClient::new();
        let cookies = vec![
            Cookie { name: "__Secure-3PAPISID".into(), value: "v3".into(), domain: ".google.com".into() },
            Cookie { name: "SAPISID".into(), value: "v1".into(), domain: ".google.com".into() },
            Cookie { name: "OTHER".into(), value: "x".into(), domain: ".example.com".into() },
        ];
        let h = c.auth_headers(&cookies).unwrap();
        let auth = &h.iter().find(|(k, _)| k == "Authorization").unwrap().1;
        assert!(auth.contains("SAPISIDHASH "));
        assert!(auth.contains("SAPISID3PHASH "));
        assert!(!auth.contains("SAPISID1PHASH"));
        let cookie = &h.iter().find(|(k, _)| k == "Cookie").unwrap().1;
        assert!(!cookie.contains("OTHER"));
    }

    #[test]
    fn no_sapisid_is_auth_error() {
        let c = GoogleClient::new();
        assert!(c.auth_headers(&[]).unwrap_err().auth);
    }
}
