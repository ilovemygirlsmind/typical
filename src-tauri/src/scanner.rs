use crate::font_types::{FontFace, FontSource};
use crate::parser;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use tauri::Emitter;
use walkdir::WalkDir;
use crate::store::APP_DIR;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub done: usize,
    pub total: usize,
}

pub fn managed_font_dir() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("fonts")
            .join(APP_DIR)
    }
    #[cfg(target_os = "macos")]
    {
        dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Library/Fonts")
    }
    #[cfg(target_os = "windows")]
    {
        dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Microsoft\\Windows\\Fonts")
    }
}

pub fn effective_managed_dir(library_dir: Option<&str>) -> PathBuf {
    match library_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(dir) => PathBuf::from(dir),
        None => managed_font_dir(),
    }
}

fn font_dirs() -> Vec<(PathBuf, FontSource)> {
    let mut dirs_list: Vec<(PathBuf, FontSource)> = Vec::new();
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));

    #[cfg(target_os = "linux")]
    {
        dirs_list.push((PathBuf::from("/usr/share/fonts"), FontSource::System));
        dirs_list.push((PathBuf::from("/usr/local/share/fonts"), FontSource::System));
        dirs_list.push((home.join(".local/share/fonts"), FontSource::User));
        dirs_list.push((home.join(".fonts"), FontSource::User));
    }
    #[cfg(target_os = "macos")]
    {
        dirs_list.push((PathBuf::from("/System/Library/Fonts"), FontSource::System));
        dirs_list.push((PathBuf::from("/Library/Fonts"), FontSource::System));
        dirs_list.push((home.join("Library/Fonts"), FontSource::User));
    }
    #[cfg(target_os = "windows")]
    {
        dirs_list.push((PathBuf::from("C:\\Windows\\Fonts"), FontSource::System));
        if let Some(local) = dirs::data_local_dir() {
            dirs_list.push((local.join("Microsoft\\Windows\\Fonts"), FontSource::User));
        }
        let _ = home;
    }

    dirs_list
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
pub fn seen_by_system(path: &Path) -> bool {
    font_dirs().iter().any(|(dir, _)| path.starts_with(dir))
}

fn classify(path: &std::path::Path, base_source: FontSource, managed: &Path) -> FontSource {
    if base_source == FontSource::User && path.starts_with(managed) {
        FontSource::Managed
    } else {
        base_source
    }
}

pub fn all_dirs(extra: &[String]) -> Vec<(PathBuf, FontSource)> {
    let mut dirs_list = font_dirs();
    for d in extra {
        dirs_list.push((PathBuf::from(d), FontSource::User));
    }
    dirs_list
}

pub fn scan_all(app: &tauri::AppHandle, extra: &[String], managed: &Path) -> Vec<FontFace> {
    let alias_dir = managed_font_dir();
    let watched: Vec<PathBuf> = extra.iter().filter_map(|d| std::fs::canonicalize(d).ok()).collect();
    let files: Vec<(PathBuf, FontSource)> = all_dirs(extra)
        .into_iter()
        .flat_map(|(dir, source)| {
            let alias_dir = &alias_dir;
            let watched = &watched;
            WalkDir::new(dir)
                .follow_links(true)
                .into_iter()
                .filter_map(|e| e.ok())
                .filter(|e| e.file_type().is_file())
                .filter(move |e| !(e.path_is_symlink() && is_watched_alias(e.path(), alias_dir, watched)))
                .map(move |e| (e.into_path(), source))
                .filter(|(p, _)| parser::is_font_file(p))
                .collect::<Vec<_>>()
        })
        .collect();

    let total = files.len();
    let mut cache = ScanCache::load();
    let mut next = ScanCache::default();
    let mut waiting: Vec<PathBuf> = Vec::new();
    let mut faces = Vec::with_capacity(total);
    for (done, (path, base_source)) in files.into_iter().enumerate() {
        let source = classify(&path, base_source, managed);
        let stamp = FileStamp::of(&path);
        let key = path.to_string_lossy().into_owned();
        match stamp {
            // Online-only (Dropbox, iCloud): opening it would wait for a download.
            // Fetch those in the background and add them once they're here.
            Some(st) if st.online_only => waiting.push(path),
            Some(st) => {
                let parsed = match cache.files.remove(&key) {
                    Some(hit) if hit.size == st.size && hit.mtime == st.mtime && hit.source == source => hit.faces,
                    _ => parser::parse_font_file(&path, source),
                };
                faces.extend(parsed.iter().cloned());
                next.files.insert(key, CachedFile { size: st.size, mtime: st.mtime, source, faces: parsed });
            }
            None => {}
        }
        if done % 25 == 0 || done + 1 == total {
            let _ = app.emit("scan:progress", ScanProgress { done: done + 1, total });
        }
    }
    next.save();
    if !waiting.is_empty() {
        fetch_in_background(app.clone(), waiting);
    }

    faces.sort_by(|a, b| a.id.cmp(&b.id));
    faces.dedup_by(|a, b| a.id == b.id);
    faces
}

pub fn merge_linked(mut faces: Vec<FontFace>, linked: &HashSet<String>) -> Vec<FontFace> {
    let mut linked_faces = Vec::new();
    let mut targets = HashSet::new();
    for path in linked {
        let p = Path::new(path);
        if !p.is_file() {
            continue;
        }
        if let Ok(real) = std::fs::canonicalize(p) {
            targets.insert(real);
        }
        linked_faces.extend(parser::parse_font_file(p, FontSource::Managed));
    }
    if linked_faces.is_empty() {
        return faces;
    }
    let ids: HashSet<&str> = linked_faces.iter().map(|f| f.id.as_str()).collect();
    faces.retain(|f| !ids.contains(f.id.as_str()) && !is_alias_of(Path::new(&f.path), &targets));
    faces.extend(linked_faces);
    faces
}

fn is_watched_alias(path: &Path, alias_dir: &Path, watched: &[PathBuf]) -> bool {
    cfg!(unix)
        && path.parent() == Some(alias_dir)
        && std::fs::canonicalize(path).is_ok_and(|real| watched.iter().any(|w| real.starts_with(w)))
}

fn is_alias_of(path: &Path, targets: &HashSet<PathBuf>) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
        && std::fs::canonicalize(path).is_ok_and(|real| targets.contains(&real))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn managed_symlink_is_alias_of_linked_original() {
        let tmp = std::env::temp_dir().join(format!("zfm-alias-{}", std::process::id()));
        let library = tmp.join("library");
        std::fs::create_dir_all(&library).unwrap();
        let original = tmp.join("Original.otf");
        let other = tmp.join("Other.otf");
        std::fs::write(&original, b"font").unwrap();
        std::fs::write(&other, b"font").unwrap();
        let alias = library.join("Original.otf");
        let copy = library.join("Copy.otf");
        std::os::unix::fs::symlink(&original, &alias).unwrap();
        std::fs::write(&copy, b"font").unwrap();
        let unrelated = library.join("Other.otf");
        std::os::unix::fs::symlink(&other, &unrelated).unwrap();

        let targets: HashSet<PathBuf> = [std::fs::canonicalize(&original).unwrap()].into();
        assert!(is_alias_of(&alias, &targets));
        assert!(!is_alias_of(&original, &targets));
        assert!(!is_alias_of(&copy, &targets));
        assert!(!is_alias_of(&unrelated, &targets));

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn links_to_watched_fonts_are_not_listed_twice() {
        let tmp = std::env::temp_dir().join(format!("zfm-watched-alias-{}", std::process::id()));
        let fonts = tmp.join("fonts");
        let watched = tmp.join("watched");
        std::fs::create_dir_all(&fonts).unwrap();
        std::fs::create_dir_all(&watched).unwrap();
        let font = watched.join("A.ttf");
        let other = tmp.join("B.ttf");
        std::fs::write(&font, b"font").unwrap();
        std::fs::write(&other, b"font").unwrap();
        std::os::unix::fs::symlink(&font, fonts.join("A.ttf")).unwrap();
        std::os::unix::fs::symlink(&other, fonts.join("B.ttf")).unwrap();
        std::fs::create_dir_all(fonts.join("sub")).unwrap();
        std::os::unix::fs::symlink(&font, fonts.join("sub/A.ttf")).unwrap();
        let roots = [std::fs::canonicalize(&watched).unwrap()];

        assert!(is_watched_alias(&fonts.join("A.ttf"), &fonts, &roots));
        assert!(!is_watched_alias(&fonts.join("B.ttf"), &fonts, &roots));
        assert!(!is_watched_alias(&fonts.join("sub/A.ttf"), &fonts, &roots));
        assert!(!is_watched_alias(&font, &fonts, &roots));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}

// ---- Scan cache -----------------------------------------------------------------------------
// Reading every font file on every launch is quick on a local disk but slow where files live in
// Dropbox or on a slow drive. What a file holds is remembered by path, size and modified time, so
// a launch re-reads only the files that changed.

#[derive(Serialize, serde::Deserialize, Default)]
struct ScanCache {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    files: HashMap<String, CachedFile>,
}

#[derive(Serialize, serde::Deserialize)]
struct CachedFile {
    size: u64,
    mtime: u128,
    source: FontSource,
    faces: Vec<FontFace>,
}

/// Bump when what the parser records changes, so old entries are read again.
const CACHE_VERSION: u32 = 1;

impl ScanCache {
    fn path() -> PathBuf {
        crate::store::app_data_dir().join("scan-cache.json")
    }
    fn load() -> Self {
        std::fs::read(Self::path())
            .ok()
            .and_then(|raw| serde_json::from_slice::<ScanCache>(&raw).ok())
            .filter(|c| c.version == CACHE_VERSION)
            .unwrap_or_default()
    }
    fn save(mut self) {
        self.version = CACHE_VERSION;
        if let Ok(raw) = serde_json::to_vec(&self) {
            let path = Self::path();
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, raw).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }
}

struct FileStamp {
    size: u64,
    mtime: u128,
    online_only: bool,
}

impl FileStamp {
    fn of(path: &Path) -> Option<FileStamp> {
        let meta = std::fs::metadata(path).ok()?;
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        Some(FileStamp { size: meta.len(), mtime, online_only: online_only(&meta) })
    }
}

/// macOS marks a file whose contents are still in the cloud (Dropbox, iCloud) as dataless.
#[cfg(target_os = "macos")]
fn online_only(meta: &std::fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    const SF_DATALESS: u32 = 0x4000_0000;
    meta.st_flags() & SF_DATALESS != 0
}

/// Windows: Dropbox and OneDrive placeholders carry the recall-on-data-access attribute.
#[cfg(target_os = "windows")]
fn online_only(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    const OFFLINE: u32 = 0x0000_1000;
    meta.file_attributes() & (RECALL_ON_DATA_ACCESS | OFFLINE) != 0
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn online_only(_meta: &std::fs::Metadata) -> bool {
    false
}

/// Asks for online-only font files to be downloaded (reading one is the request), a few at a
/// time, and has the library read again as they land. Runs once at a time.
fn fetch_in_background(app: tauri::AppHandle, paths: Vec<PathBuf>) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static RUNNING: AtomicBool = AtomicBool::new(false);
    // Each file is asked for once a session, so one that can't download doesn't loop.
    static TRIED: std::sync::Mutex<Option<HashSet<PathBuf>>> = std::sync::Mutex::new(None);
    let paths: Vec<PathBuf> = {
        let mut tried = TRIED.lock().unwrap_or_else(|e| e.into_inner());
        let tried = tried.get_or_insert_with(HashSet::new);
        paths.into_iter().filter(|p| tried.insert(p.clone())).collect()
    };
    if paths.is_empty() || RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = app.emit("scan:fetching", paths.len());
    std::thread::spawn(move || {
        let mut since = 0usize;
        let mut last = std::time::Instant::now();
        let total = paths.len();
        for (i, path) in paths.into_iter().enumerate() {
            let _ = std::fs::read(&path);
            since += 1;
            if since >= 50 || last.elapsed().as_secs() >= 20 || i + 1 == total {
                let _ = app.emit("scan:fetching", total - i - 1);
                let _ = app.emit("fonts:changed", ());
                since = 0;
                last = std::time::Instant::now();
            }
        }
        RUNNING.store(false, Ordering::SeqCst);
    });
}
