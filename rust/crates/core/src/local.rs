//! Local file management (the "This PC" source), ported from main.js.
use crate::{i18n, DriveError, Result};
use base64::Engine;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime: f64,
    pub ext: String,
}

pub fn ext_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

pub async fn entry_of(full: &Path) -> Option<Entry> {
    let st = tokio::fs::metadata(full).await.ok()?;
    let mtime = st
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0);
    Some(Entry {
        name: full.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        path: full.to_string_lossy().into_owned(),
        is_dir: st.is_dir(),
        size: if st.is_dir() { 0 } else { st.len() },
        mtime,
        ext: ext_of(&full.to_string_lossy()),
    })
}

pub async fn list(dir: &str) -> Result<Vec<Entry>> {
    let mut rd = tokio::fs::read_dir(dir).await?;
    let mut out = Vec::new();
    while let Some(e) = rd.next_entry().await? {
        if let Some(en) = entry_of(&e.path()).await {
            out.push(en);
        }
    }
    Ok(out)
}

pub fn unique_dest(dir: &Path, name: &str) -> PathBuf {
    let dest = dir.join(name);
    if !dest.exists() {
        return dest;
    }
    let ext = Path::new(name).extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let base = &name[..name.len() - ext.len()];
    for i in 2.. {
        let d = dir.join(format!("{base} ({i}){ext}"));
        if !d.exists() {
            return d;
        }
    }
    unreachable!()
}

async fn copy_recursive(src: &Path, dest: &Path) -> Result<()> {
    let st = tokio::fs::metadata(src).await?;
    if st.is_dir() {
        tokio::fs::create_dir_all(dest).await?;
        let mut rd = tokio::fs::read_dir(src).await?;
        while let Some(e) = rd.next_entry().await? {
            Box::pin(copy_recursive(&e.path(), &dest.join(e.file_name()))).await?;
        }
    } else {
        tokio::fs::copy(src, dest).await?;
    }
    Ok(())
}

async fn remove_recursive(p: &Path) -> Result<()> {
    let st = tokio::fs::metadata(p).await?;
    if st.is_dir() {
        tokio::fs::remove_dir_all(p).await?;
    } else {
        tokio::fs::remove_file(p).await?;
    }
    Ok(())
}

async fn move_one(src: &Path, dest_dir: &Path) -> Result<PathBuf> {
    let name = src.file_name().unwrap_or_default();
    let dest = unique_dest(dest_dir, &name.to_string_lossy());
    if tokio::fs::rename(src, &dest).await.is_err() {
        copy_recursive(src, &dest).await?;
        remove_recursive(src).await?;
    }
    Ok(dest)
}

pub async fn mkdir(dir: &str, lang: &str) -> Result<String> {
    let d = unique_dest(Path::new(dir), &i18n::t(lang, "newFolderName"));
    tokio::fs::create_dir(&d).await?;
    Ok(d.to_string_lossy().into_owned())
}

pub async fn new_text(dir: &str, lang: &str) -> Result<String> {
    let d = unique_dest(Path::new(dir), &i18n::t(lang, "newTextName"));
    tokio::fs::write(&d, b"").await?;
    Ok(d.to_string_lossy().into_owned())
}

pub async fn rename(p: &str, new_name: &str, lang: &str) -> Result<String> {
    let src = Path::new(p);
    let dest = src.parent().unwrap_or(Path::new("")).join(new_name);
    if dest != src && dest.exists() {
        return Err(DriveError::msg(i18n::t(lang, "nameExists")));
    }
    tokio::fs::rename(src, &dest).await?;
    Ok(dest.to_string_lossy().into_owned())
}

pub async fn delete_forever(paths: &[String]) -> Result<()> {
    for p in paths {
        remove_recursive(Path::new(p)).await?;
    }
    Ok(())
}

pub async fn paste(paths: &[String], dest_dir: &str, mode: &str) -> Result<Vec<String>> {
    let dest = Path::new(dest_dir);
    let mut done = Vec::new();
    for p in paths {
        let src = Path::new(p);
        if mode == "cut" {
            if src.parent() != Some(dest) {
                done.push(move_one(src, dest).await?.to_string_lossy().into_owned());
            }
        } else {
            let d = unique_dest(dest, &src.file_name().unwrap_or_default().to_string_lossy());
            copy_recursive(src, &d).await?;
            done.push(d.to_string_lossy().into_owned());
        }
    }
    Ok(done)
}

pub async fn move_to(paths: &[String], dest_dir: &str) -> Result<Vec<String>> {
    let dest = Path::new(dest_dir);
    let mut done = Vec::new();
    for p in paths {
        let src = Path::new(p);
        if src != dest && src.parent() != Some(dest) {
            done.push(move_one(src, dest).await?.to_string_lossy().into_owned());
        }
    }
    Ok(done)
}

pub fn mime_of(name: &str) -> &'static str {
    match ext_of(name).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "txt" | "log" => "text/plain",
        "md" => "text/markdown",
        "json" => "application/json",
        "csv" => "text/csv",
        _ => "application/octet-stream",
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
}

pub fn preview_bytes(buf: &[u8], name: &str) -> Preview {
    let mime = mime_of(name);
    if mime.starts_with("text/") || mime == "application/json" {
        let end = buf.len().min(512 * 1024);
        return Preview {
            kind: "text".into(),
            text: Some(String::from_utf8_lossy(&buf[..end]).into_owned()),
            data_url: None,
        };
    }
    let kind = if mime == "application/pdf" {
        Some("pdf")
    } else if mime.starts_with("image/") {
        Some("image")
    } else if mime.starts_with("audio/") {
        Some("audio")
    } else if mime.starts_with("video/") {
        Some("video")
    } else {
        None
    };
    match kind {
        Some(k) if buf.len() <= 40 * 1024 * 1024 => Preview {
            kind: k.into(),
            text: None,
            data_url: Some(format!(
                "data:{mime};base64,{}",
                base64::engine::general_purpose::STANDARD.encode(buf)
            )),
        },
        _ => Preview { kind: "none".into(), text: None, data_url: None },
    }
}

pub async fn save_download(downloads: &Path, name: &str, buf: &[u8]) -> Result<String> {
    let dest = unique_dest(downloads, name);
    tokio::fs::write(&dest, buf).await?;
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unique_dest_suffixes() {
        let dir = std::env::temp_dir().join(format!("md-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), b"x").unwrap();
        assert_eq!(unique_dest(&dir, "a.txt").file_name().unwrap(), "a (2).txt");
        assert_eq!(unique_dest(&dir, "b.txt").file_name().unwrap(), "b.txt");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn preview_kinds() {
        assert_eq!(preview_bytes(b"hello", "a.txt").kind, "text");
        assert_eq!(preview_bytes(b"\x89PNG", "a.png").kind, "image");
        assert_eq!(preview_bytes(b"zz", "a.bin").kind, "none");
    }
}
