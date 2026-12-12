//! Cloud sync, desktop side. The merge itself lives in the frontend
//! (src/lib/sync/core.ts) so the web app runs the very same code; this module
//! only finds the shared folder and reads and writes files in it.
//!
//! Layout of the shared folder:
//!   fonts/                font files, watched like any other folder
//!   sync/<device>.json    one file per device, written only by that device
//!   catalog/<device>.json what is in fonts/, so the web app needn't parse it

use crate::font_types::FontSource;
use crate::parser;
use crate::store::{self, AppState};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const MAX_DOC: u64 = 32 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncInfo {
    pub device_id: String,
    pub device_name: String,
    pub dir: Option<String>,
    pub enabled: bool,
    pub dropbox_dir: Option<String>,
    pub suggested_dir: Option<String>,
}

pub const FOLDER_NAME: &str = "Typecase";

pub fn device_id(state: &mut AppState) -> String {
    if let Some(id) = state.device_id.as_ref().filter(|s| !s.is_empty()) {
        return id.clone();
    }
    let seed = format!(
        "{:?}-{}-{:?}",
        std::time::SystemTime::now(),
        std::process::id(),
        sysinfo::System::host_name()
    );
    let hash = Sha256::digest(seed.as_bytes());
    let id: String = hash.iter().take(6).map(|b| format!("{b:02x}")).collect();
    state.device_id = Some(id.clone());
    id
}

pub fn device_name() -> String {
    sysinfo::System::host_name()
        .map(|h| h.trim_end_matches(".local").to_string())
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| "This computer".to_string())
}

/// Dropbox records where its folder lives in info.json.
pub fn dropbox_from_info(json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    ["personal", "business"]
        .iter()
        .find_map(|k| v.get(k)?.get("path")?.as_str().map(str::to_owned))
}

pub fn dropbox_dir() -> Option<PathBuf> {
    let mut infos: Vec<PathBuf> = Vec::new();
    if let Some(home) = dirs::home_dir() {
        infos.push(home.join(".dropbox/info.json"));
    }
    if let Some(d) = dirs::data_local_dir() {
        infos.push(d.join("Dropbox/info.json"));
    }
    if let Some(d) = dirs::config_dir() {
        infos.push(d.join("Dropbox/info.json"));
    }
    for info in infos {
        if let Some(path) = fs::read_to_string(&info).ok().as_deref().and_then(dropbox_from_info) {
            let path = PathBuf::from(path);
            if path.is_dir() {
                return Some(path);
            }
        }
    }
    let home = dirs::home_dir()?;
    [home.join("Dropbox"), home.join("Library/CloudStorage/Dropbox")]
        .into_iter()
        .find(|p| p.is_dir())
}

pub fn info(state: &mut AppState) -> SyncInfo {
    let dropbox = dropbox_dir();
    SyncInfo {
        device_id: device_id(state),
        device_name: device_name(),
        dir: state.sync_dir.clone(),
        enabled: state.sync_enabled && state.sync_dir.is_some(),
        suggested_dir: dropbox
            .as_ref()
            .map(|d| d.join(FOLDER_NAME).to_string_lossy().into_owned()),
        dropbox_dir: dropbox.map(|d| d.to_string_lossy().into_owned()),
    }
}

pub fn fonts_dir(dir: &Path) -> PathBuf {
    dir.join("fonts")
}

pub fn prepare(dir: &Path) -> Result<(), String> {
    for sub in ["fonts", "sync", "catalog"] {
        fs::create_dir_all(dir.join(sub)).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    Ok(())
}

fn doc_files(dir: &Path) -> Vec<(PathBuf, fs::Metadata)> {
    let mut out: Vec<(PathBuf, fs::Metadata)> = fs::read_dir(dir.join("sync"))
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        // Dropbox names a clash "x (conflicted copy).json"; a device file never has spaces.
        .filter(|p| p.file_stem().is_some_and(|s| !s.to_string_lossy().contains(' ')))
        .filter_map(|p| fs::metadata(&p).ok().map(|m| (p, m)))
        .filter(|(_, m)| m.is_file() && m.len() <= MAX_DOC)
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// Cheap fingerprint of the sync folder, polled to notice other devices' writes.
pub fn stamp(dir: &Path) -> String {
    let mut hasher = Sha256::new();
    for (path, meta) in doc_files(dir) {
        hasher.update(path.file_name().unwrap_or_default().to_string_lossy().as_bytes());
        hasher.update(meta.len().to_le_bytes());
        if let Ok(modified) = meta.modified() {
            hasher.update(format!("{modified:?}").as_bytes());
        }
    }
    hasher.finalize().iter().take(8).map(|b| format!("{b:02x}")).collect()
}

pub fn read_docs(dir: &Path) -> Vec<String> {
    doc_files(dir)
        .into_iter()
        .filter_map(|(p, _)| fs::read_to_string(p).ok())
        .collect()
}

fn safe_device(device: &str) -> Result<&str, String> {
    if device.is_empty() || device.len() > 40 || !device.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("invalid device id".into());
    }
    Ok(device)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // The temp file lives outside the shared folder so a half-written file is never uploaded.
    let tmp = store::app_data_dir().join(format!(
        "sync-{}.tmp",
        path.file_name().unwrap_or_default().to_string_lossy()
    ));
    if let Some(parent) = tmp.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    if fs::rename(&tmp, path).is_err() {
        // different volume: fall back to a plain copy
        fs::copy(&tmp, path).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

pub fn write_doc(dir: &Path, device: &str, content: &str) -> Result<(), String> {
    let device = safe_device(device)?;
    write_atomic(&dir.join("sync").join(format!("{device}.json")), content.as_bytes())
}

fn base_path() -> PathBuf {
    store::app_data_dir().join("sync-base.json")
}

pub fn load_base() -> Option<String> {
    fs::read_to_string(base_path()).ok()
}

pub fn save_base(content: &str) -> Result<(), String> {
    let path = base_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, content).map_err(|e| e.to_string())
}

pub fn clear_base() {
    let _ = fs::remove_file(base_path());
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CatalogFace {
    family: String,
    style: String,
    weight: u16,
    italic: bool,
    variable: bool,
    monospaced: bool,
    classification: crate::font_types::Classification,
    face_index: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CatalogFile {
    path: String,
    size: u64,
    faces: Vec<CatalogFace>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Catalog<'a> {
    app: &'a str,
    version: u8,
    device: &'a str,
    files: Vec<CatalogFile>,
}

/// Describes fonts/ for the web app. Rewritten only when the listing changed.
pub fn write_catalog(dir: &Path, device: &str) -> Result<usize, String> {
    let device = safe_device(device)?;
    let root = fonts_dir(dir);
    let mut files: Vec<CatalogFile> = WalkDir::new(&root)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file() && parser::is_font_file(e.path()))
        .filter_map(|e| {
            let rel = e.path().strip_prefix(&root).ok()?;
            let rel: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
            let size = e.metadata().ok()?.len();
            let faces = parser::parse_font_file(e.path(), FontSource::User)
                .into_iter()
                .map(|f| CatalogFace {
                    family: f.family,
                    style: f.style,
                    weight: f.weight,
                    italic: f.italic,
                    variable: f.is_variable,
                    monospaced: f.monospaced,
                    classification: f.classification,
                    face_index: f.face_index,
                })
                .collect::<Vec<_>>();
            (!faces.is_empty()).then(|| CatalogFile { path: rel.join("/"), size, faces })
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    let count = files.len();
    let json = serde_json::to_vec(&Catalog { app: "typecase-catalog", version: 1, device, files })
        .map_err(|e| e.to_string())?;
    let path = dir.join("catalog").join(format!("{device}.json"));
    if fs::read(&path).is_ok_and(|old| old == json) {
        return Ok(count);
    }
    write_atomic(&path, &json)?;
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("typecase-sync-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn finds_the_dropbox_folder_in_info_json() {
        assert_eq!(
            dropbox_from_info(r#"{"personal":{"path":"/Users/me/Dropbox","host":1}}"#).as_deref(),
            Some("/Users/me/Dropbox")
        );
        assert_eq!(
            dropbox_from_info(r#"{"business":{"path":"D:\\Dropbox (Work)"}}"#).as_deref(),
            Some("D:\\Dropbox (Work)")
        );
        assert_eq!(dropbox_from_info("not json"), None);
    }

    #[test]
    fn each_device_writes_its_own_file_and_conflicted_copies_are_ignored() {
        let dir = temp("docs");
        prepare(&dir).unwrap();
        let before = stamp(&dir);
        write_doc(&dir, "aaa111", "{\"a\":1}").unwrap();
        write_doc(&dir, "bbb222", "{\"b\":2}").unwrap();
        fs::write(dir.join("sync/aaa111 (conflicted copy).json"), "{}").unwrap();
        fs::write(dir.join("sync/notes.txt"), "x").unwrap();
        assert_eq!(read_docs(&dir), vec!["{\"a\":1}".to_string(), "{\"b\":2}".to_string()]);
        assert_ne!(stamp(&dir), before);
        assert!(write_doc(&dir, "../evil", "{}").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn device_id_is_stable_once_made() {
        let mut state = AppState::default();
        let id = device_id(&mut state);
        assert_eq!(id.len(), 12);
        assert_eq!(device_id(&mut state), id);
        assert!(safe_device(&id).is_ok());
    }
}
