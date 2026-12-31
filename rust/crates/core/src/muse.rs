//! Muse account client, ported from main.js.
//!
//! The Muse Drive space exposes actions (getDrive, uploadFile, trashFile,
//! ...) at "<space>/actions" for the signed-in owner. There is no public
//! API key, so the app signs in once in the connect window, discovers the
//! opened Drive space there, and then calls those actions with the saved
//! session cookies. The main screen stays native. If the session expires,
//! the shell reopens the in-app sign-in, re-verifies, and retries.
use crate::{cookie_header, i18n, local, Cookie, DriveError, Result};
use base64::Engine;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Mutex;

pub struct MuseClient {
    http: reqwest::Client,
    pub lang: Mutex<String>,
}

/// Outcome of one raw action attempt. `reconnectable` marks failures where
/// reopening sign-in and rediscovering the space can help (auth status, or
/// a 200 HTML/non-JSON page instead of action JSON — the old dead-end
/// "Muse error 200").
#[derive(Debug)]
pub struct CallFailure {
    pub status: u16,
    pub shape: String,
    pub detail: String,
    pub message: String,
    pub reconnectable: bool,
}

impl MuseClient {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::builder()
                .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")
                .build()
                .expect("http client"),
            lang: Mutex::new("en".into()),
        }
    }

    fn lang(&self) -> String {
        self.lang.lock().unwrap().clone()
    }

    /// One action call against a candidate endpoint. The viewer_assertion
    /// captured when the space was opened is short-lived, so a stale one
    /// must not make a live session look expired: try with it, then
    /// without it, always sending the session cookies explicitly.
    /// On success returns (data, assertion_that_worked).
    pub async fn call_raw(
        &self,
        cookies: &[Cookie],
        action: &str,
        args: &Value,
        endpoint: &str,
        assertion: &str,
    ) -> std::result::Result<(Value, String), CallFailure> {
        let variants: Vec<&str> = if assertion.is_empty() { vec![""] } else { vec![assertion, ""] };
        let mut last: Option<CallFailure> = None;
        for a in variants {
            let url = if a.is_empty() {
                endpoint.to_string()
            } else {
                format!("{endpoint}?viewer_assertion={}", urlencoding::encode(a))
            };
            let resp = self
                .http
                .post(&url)
                .header("content-type", "application/json")
                .header("Cookie", cookie_header(cookies))
                .header("Origin", "https://muse.ai")
                .header("Referer", "https://muse.ai/")
                .body(json!({"action": action, "args": args}).to_string())
                .send()
                .await;
            let resp = match resp {
                Ok(r) => r,
                Err(_) => {
                    last = Some(CallFailure {
                        status: 0,
                        shape: "network".into(),
                        detail: "network".into(),
                        message: String::new(),
                        reconnectable: false,
                    });
                    break;
                }
            };
            let status = resp.status().as_u16();
            let ctype = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            let text = resp.text().await.unwrap_or_default();
            let j: Option<Value> = serde_json::from_str(&text).ok();
            let (ok, data, shape, message) = match &j {
                None => {
                    let shape = if ctype.contains("text/html") || text.trim_start().starts_with('<') {
                        "html"
                    } else {
                        "non-json"
                    };
                    (false, Value::Null, shape.to_string(), String::new())
                }
                Some(v) => match unwrap_muse(v) {
                    Ok(d) => (true, d, String::new(), String::new()),
                    Err((shape, msg)) => (false, Value::Null, shape, msg),
                },
            };
            if (200..300).contains(&status) && ok {
                return Ok((data, a.to_string()));
            }
            let shape = if shape.is_empty() { "http".to_string() } else { shape };
            last = Some(CallFailure {
                status,
                reconnectable: status == 401 || status == 403 || shape == "html" || shape == "non-json",
                detail: shape_token(status, &shape, j.as_ref()),
                shape,
                message,
            });
            if status != 401 && status != 403 {
                break;
            }
        }
        Err(last.unwrap())
    }

    pub fn failure_error(&self, f: &CallFailure) -> DriveError {
        let message = if !f.message.is_empty() {
            f.message.clone()
        } else {
            i18n::t_vars(&self.lang(), "museRequestFailed", &[("detail", &f.detail)])
        };
        let mut e = DriveError::msg(message);
        e.auth = f.reconnectable;
        e.status = Some(f.status);
        e.detail = Some(f.detail.clone());
        e
    }

    pub async fn upload(
        &self,
        cookies: &[Cookie],
        paths: &[String],
        folder_id: Option<Value>,
        endpoint: &str,
        assertion: &str,
    ) -> Result<String> {
        let mut n = 0usize;
        let mut assertion = assertion.to_string();
        for p in paths {
            assertion = self.upload_one(cookies, Path::new(p), folder_id.clone(), endpoint, &assertion, &mut n).await?;
        }
        Ok(assertion)
    }

    async fn upload_one(
        &self,
        cookies: &[Cookie],
        p: &Path,
        folder_id: Option<Value>,
        endpoint: &str,
        assertion: &str,
        n: &mut usize,
    ) -> Result<String> {
        *n += 1;
        if *n > 2000 {
            return Err(DriveError::msg(i18n::t(&self.lang(), "uploadTooMany")));
        }
        let st = tokio::fs::metadata(p).await?;
        let name = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
        if st.is_dir() {
            let (r, a) = self
                .call_raw(cookies, "createFolder", &json!({"name": name, "parentId": folder_id}), endpoint, assertion)
                .await
                .map_err(|f| self.failure_error(&f))?;
            let id = r.get("id").cloned();
            let mut assertion = a;
            let mut rd = tokio::fs::read_dir(p).await?;
            while let Some(e) = rd.next_entry().await? {
                assertion = Box::pin(self.upload_one(cookies, &e.path(), id.clone(), endpoint, &assertion, n)).await?;
            }
            return Ok(assertion);
        }
        if st.len() > 100 * 1024 * 1024 {
            return Err(DriveError::msg(i18n::t(&self.lang(), "museFileTooBig")));
        }
        let data = tokio::fs::read(p).await?;
        let (_, a) = self
            .call_raw(
                cookies,
                "uploadFile",
                &json!({"name": name, "mime": local::mime_of(&name), "folderId": folder_id,
                    "dataBase64": base64::engine::general_purpose::STANDARD.encode(&data)}),
                endpoint,
                assertion,
            )
            .await
            .map_err(|f| self.failure_error(&f))?;
        Ok(a)
    }

    pub async fn download_bytes(&self, cookies: &[Cookie], url: &str) -> Result<Vec<u8>> {
        let resp = self
            .http
            .get(url)
            .header("Cookie", cookie_header(cookies))
            .send()
            .await
            .map_err(|_| DriveError::msg(i18n::t_vars(&self.lang(), "museRequestFailed", &[("detail", "network")])))?;
        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            let detail = format!("HTTP {status}");
            let mut e = DriveError::msg(i18n::t_vars(&self.lang(), "museRequestFailed", &[("detail", &detail)]));
            e.status = Some(status);
            e.detail = Some(detail);
            return Err(e);
        }
        Ok(resp.bytes().await.map_err(|_| DriveError::msg("network"))?.to_vec())
    }
}

/// The space client POSTs {action, args} to ./actions. Accept every
/// plausible success envelope — {data}, {result}, {ok:true,data}, or the
/// payload itself — instead of assuming one shape.
pub fn unwrap_muse(j: &Value) -> std::result::Result<Value, (String, String)> {
    let Some(obj) = j.as_object() else {
        return Err(("non-json".into(), String::new()));
    };
    if let Some(err) = obj.get("error") {
        if !err.is_null() {
            let m = err
                .as_str()
                .map(String::from)
                .or_else(|| err.get("message").and_then(|v| v.as_str()).map(String::from))
                .or_else(|| err.get("code").and_then(|v| v.as_str()).map(String::from))
                .unwrap_or_default();
            return Err(("error-field".into(), m));
        }
    }
    if let Some(d) = obj.get("data") {
        return Ok(d.clone());
    }
    if let Some(d) = obj.get("result") {
        return Ok(d.clone());
    }
    Ok(j.clone())
}

/// Language-neutral diagnostic token: HTTP status + response shape + up to
/// six top-level keys. Never a credential or body content.
pub fn shape_token(status: u16, shape: &str, j: Option<&Value>) -> String {
    let mut tok = format!("HTTP {status} · {shape}");
    if let Some(obj) = j.and_then(|v| v.as_object()) {
        let keys: Vec<&str> = obj
            .keys()
            .map(|k| k.as_str())
            .filter(|k| k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
            .take(6)
            .collect();
        if !keys.is_empty() {
            tok.push_str(&format!(" · {}", keys.join(",")));
        }
    }
    tok
}

/// Parse "1.2 GB / 150 GB" usage text from the space screen.
pub fn parse_usage(text: &str) -> Option<(u64, u64)> {
    let re = regex_lite::Regex::new(r"([\d.]+)\s*([KMGT]?B)\s*/\s*150\s*GB").ok()?;
    let upper = text.to_uppercase();
    let caps = re.captures(&upper)?;
    let value: f64 = caps.get(1)?.as_str().parse().ok()?;
    let mult = match caps.get(2)?.as_str() {
        "B" => 1.0,
        "KB" => 1e3,
        "MB" => 1e6,
        "GB" => 1e9,
        "TB" => 1e12,
        _ => 1.0,
    };
    Some(((value * mult).round() as u64, 150_000_000_000))
}

/// Build an actions-endpoint candidate from a space frame/page URL:
/// strip query/hash, drop the last path segment, append "actions".
/// Returns (endpoint, viewer_assertion).
pub fn endpoint_candidate(url: &str) -> Option<(String, String)> {
    let (base, query) = match url.split_once('?') {
        Some((b, q)) => (b, q.split('#').next().unwrap_or("")),
        None => (url.split('#').next().unwrap_or(url), ""),
    };
    if !base.starts_with("https://") {
        return None;
    }
    let assertion = query
        .split('&')
        .find_map(|kv| kv.strip_prefix("viewer_assertion="))
        .map(|v| urlencoding::decode(v).map(|s| s.into_owned()).unwrap_or_else(|_| v.into()))
        .unwrap_or_default();
    let trimmed = if base.ends_with('/') {
        base.to_string()
    } else {
        match base.rfind('/') {
            Some(i) => base[..=i].to_string(),
            None => return None,
        }
    };
    Some((format!("{trimmed}actions"), assertion))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unwrap_shapes() {
        assert_eq!(unwrap_muse(&json!({"data": {"files": []}})).unwrap(), json!({"files": []}));
        assert_eq!(unwrap_muse(&json!({"result": 3})).unwrap(), json!(3));
        assert_eq!(unwrap_muse(&json!({"files": []})).unwrap(), json!({"files": []}));
        assert!(unwrap_muse(&json!({"error": {"message": "no"}})).is_err());
        assert!(unwrap_muse(&json!([1, 2])).is_err());
    }

    #[test]
    fn usage_and_endpoint() {
        assert_eq!(parse_usage("0 B / 150 GB"), Some((0, 150_000_000_000)));
        assert_eq!(parse_usage("1.5 GB / 150GB"), Some((1_500_000_000, 150_000_000_000)));
        let (e, a) = endpoint_candidate("https://x.example/spaces/muse-drive/index.html?viewer_assertion=abc%20d").unwrap();
        assert_eq!(e, "https://x.example/spaces/muse-drive/actions");
        assert_eq!(a, "abc d");
    }
}
