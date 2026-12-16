//! The cloud library's inbox. A zip that lands anywhere in the shared folder's `fonts/` is
//! unpacked next to itself, into a folder named after it, and then put in the recycle bin.
//! That lets a font downloaded on any computer be filed by dropping the zip into the folder.
//!
//! Both computers see the same zip. Whichever gets to it first unpacks it; the other finds the
//! folder already there and leaves the zip alone (Dropbox then removes it on that side too).

use crate::parser;
use crate::store::Store;
use crate::variable_cover;
use crate::font_types::FontSource;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

static BUSY: Mutex<()> = Mutex::new(());

pub fn is_zip(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
}

/// The cloud library's `fonts/` folder, when sync is on.
pub fn fonts_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let store = app.try_state::<Store>()?;
    let state = store.0.lock().ok()?;
    let dir = state.sync_dir.as_deref().filter(|_| state.sync_enabled)?;
    Some(crate::sync::fonts_dir(Path::new(dir)))
}

fn keep_static(app: &tauri::AppHandle) -> bool {
    app.try_state::<Store>()
        .and_then(|s| s.0.lock().ok().map(|s| s.keep_static_styles))
        .unwrap_or(true)
}

/// Whether `path` is inside `dir`, ignoring letter case and which way the slashes lean.
pub fn inside(path: &Path, dir: &Path) -> bool {
    let norm = |p: &Path| p.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_lowercase();
    let (p, d) = (norm(path), norm(dir));
    p.len() > d.len() && p.starts_with(&d) && p.as_bytes()[d.len()] == b'/'
}

/// Unpacks waiting zips in the cloud library, away from the caller's thread.
pub fn kick(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        // Let a zip that is still being copied or downloaded finish first.
        std::thread::sleep(Duration::from_secs(2));
        if let Some(fonts) = fonts_dir(&app) {
            unpack_all(&fonts, keep_static(&app));
        }
    });
}

/// Unpacks every finished zip under `fonts`. Returns the folders written.
pub fn unpack_all(fonts: &Path, keep_static: bool) -> Vec<PathBuf> {
    let Ok(_guard) = BUSY.lock() else { return Vec::new() };
    let zips: Vec<PathBuf> = walkdir::WalkDir::new(fonts)
        .into_iter()
        .filter_entry(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file() && is_zip(e.path()))
        .map(|e| e.into_path())
        .collect();
    let mut written = Vec::new();
    for zip in zips {
        if !settled(&zip) {
            continue;
        }
        if let Ok(Some(dir)) = unpack(&zip, keep_static) {
            written.push(dir);
        }
    }
    written
}

/// True when the file has stopped growing and reads as a whole zip. A copy that is still under
/// way has no central directory yet, so it fails to open.
fn settled(zip: &Path) -> bool {
    let Ok(before) = fs::metadata(zip).map(|m| m.len()) else { return false };
    std::thread::sleep(Duration::from_millis(1200));
    let Ok(after) = fs::metadata(zip).map(|m| m.len()) else { return false };
    before == after
        && fs::File::open(zip).ok().and_then(|f| zip::ZipArchive::new(f).ok()).is_some()
}

fn is_licence(name: &Path) -> bool {
    let stem = name.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    let ext = name.extension().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    let texty = matches!(ext.as_str(), "" | "txt" | "md" | "html" | "pdf");
    texty && (stem.contains("licen") || stem.starts_with("ofl") || stem.starts_with("readme") || stem == "fontlog")
}

/// A folder name safe on every system, from a zip's or folder's name.
pub fn folder_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').trim().to_string();
    if cleaned.is_empty() { "fonts".into() } else { cleaned }
}

fn unique(dir: &Path, name: &std::ffi::OsStr) -> PathBuf {
    let mut dest = dir.join(name);
    let mut n = 1;
    while dest.exists() {
        dest = dir.join(format!("{n}-{}", name.to_string_lossy()));
        n += 1;
    }
    dest
}

/// Unpacks one zip into a folder beside it named after it, keeping font files and licences.
/// Ok(None) when there was nothing to do: the folder exists already, or the zip holds no fonts
/// (then the zip is left where it is).
pub fn unpack(zip: &Path, keep_static: bool) -> Result<Option<PathBuf>, String> {
    let parent = zip.parent().ok_or("zip has no folder")?;
    let stem = zip.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let target = parent.join(folder_name(&stem));
    if target.exists() {
        return Ok(None);
    }
    let file = fs::File::open(zip).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let wanted: Vec<(usize, PathBuf)> = (0..archive.len())
        .filter_map(|i| {
            let entry = archive.by_index(i).ok()?;
            if entry.is_dir() {
                return None;
            }
            let name = entry.enclosed_name()?;
            // macOS archives carry "._name" shadow files and a __MACOSX folder
            if name.components().any(|c| c.as_os_str() == "__MACOSX")
                || name.file_name()?.to_string_lossy().starts_with("._")
            {
                return None;
            }
            (parser::is_font_file(&name) || is_licence(&name)).then_some((i, name))
        })
        .collect();
    if !wanted.iter().any(|(_, n)| parser::is_font_file(n)) {
        return Ok(None);
    }
    // Write into a hidden folder first, so a half-unpacked zip never looks finished.
    let work = parent.join(format!(".unpacking-{}", folder_name(&stem)));
    let _ = fs::remove_dir_all(&work);
    fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        let mut fonts = Vec::new();
        for (i, name) in &wanted {
            let mut entry = archive.by_index(*i).map_err(|e| e.to_string())?;
            let file_name = name.file_name().ok_or("bad zip entry")?;
            let dest = unique(&work, file_name);
            let mut out = fs::File::create(&dest).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            if parser::is_font_file(&dest) {
                fonts.push(dest);
            }
        }
        // Same rule as dropping a zip on the window: a variable font replaces the statics it covers.
        let parsed = fonts
            .into_iter()
            .map(|p| {
                let faces = parser::parse_font_file(&p, FontSource::User);
                (p, faces)
            })
            .collect();
        let (kept, _) = variable_cover::leave_out_statics(parsed, keep_static);
        let kept: Vec<PathBuf> = kept.into_iter().map(|(p, _)| p).collect();
        for entry in fs::read_dir(&work).map_err(|e| e.to_string())?.flatten() {
            let p = entry.path();
            if parser::is_font_file(&p) && !kept.contains(&p) {
                let _ = fs::remove_file(&p);
            }
        }
        fs::rename(&work, &target).map_err(|e| e.to_string())
    })();
    if let Err(e) = result {
        let _ = fs::remove_dir_all(&work);
        return Err(e);
    }
    if trash::delete(zip).is_err() {
        let _ = fs::remove_file(zip);
    }
    Ok(Some(target))
}

#[derive(serde::Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CopyResult {
    pub copied: usize,
    /// Already there: a file of the same name and size in that family's folder.
    pub already: usize,
    pub errors: Vec<String>,
}

/// Copies font files into the cloud library, one folder per family, leaving the originals where
/// they are. Used for fonts the operating system looks after, which can't be moved.
pub fn copy_families(fonts: &Path, families: &[(String, Vec<String>)]) -> CopyResult {
    let mut result = CopyResult::default();
    for (family, paths) in families {
        let dir = fonts.join(folder_name(family));
        for path in paths {
            let src = Path::new(path);
            let (Some(name), Ok(meta)) = (src.file_name(), fs::metadata(src)) else {
                result.errors.push(format!("couldn't read {path}"));
                continue;
            };
            if inside(src, fonts) {
                result.already += 1;
                continue;
            }
            let dest = dir.join(name);
            if fs::metadata(&dest).is_ok_and(|m| m.len() == meta.len()) {
                result.already += 1;
                continue;
            }
            let dest = if dest.exists() { unique(&dir, name) } else { dest };
            match fs::create_dir_all(&dir).and_then(|()| fs::copy(src, &dest)) {
                Ok(_) => result.copied += 1,
                Err(e) => result.errors.push(format!("{path}: {e}")),
            }
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("typical-inbox-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_zip(path: &Path, files: &[(&str, &[u8])]) {
        let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for (name, data) in files {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn unpacks_fonts_and_licences_beside_the_zip() {
        let dir = scratch("unpack");
        let zip = dir.join("Some Font 1.2.zip");
        write_zip(&zip, &[
            ("Some Font/static/SomeFont-Bold.ttf", b"not really a font"),
            ("Some Font/OFL.txt", b"licence"),
            ("Some Font/specimen.png", b"png"),
            ("__MACOSX/Some Font/._SomeFont-Bold.ttf", b"junk"),
        ]);
        let out = unpack(&zip, true).unwrap().unwrap();
        assert_eq!(out, dir.join("Some Font 1.2"));
        let mut names: Vec<String> =
            fs::read_dir(&out).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["OFL.txt", "SomeFont-Bold.ttf"]);
        assert!(!zip.exists(), "the zip is cleared away once unpacked");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn leaves_alone_a_zip_another_computer_already_unpacked_or_with_no_fonts() {
        let dir = scratch("skip");
        let done = dir.join("Done.zip");
        write_zip(&done, &[("Done.otf", b"x")]);
        fs::create_dir_all(dir.join("Done")).unwrap();
        assert_eq!(unpack(&done, true).unwrap(), None);
        assert!(done.exists());

        let photos = dir.join("Photos.zip");
        write_zip(&photos, &[("a.jpg", b"x")]);
        assert_eq!(unpack(&photos, true).unwrap(), None);
        assert!(photos.exists() && !dir.join("Photos").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn copies_into_a_folder_per_family_and_only_once() {
        let dir = scratch("copy");
        let fonts = dir.join("fonts");
        let src = dir.join("windows");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("frutiger.ttf"), b"abc").unwrap();
        let families = vec![("12 Frutiger".to_string(), vec![src.join("frutiger.ttf").to_string_lossy().into_owned()])];
        let first = copy_families(&fonts, &families);
        assert_eq!((first.copied, first.already), (1, 0));
        assert!(fonts.join("12 Frutiger").join("frutiger.ttf").exists());
        assert!(src.join("frutiger.ttf").exists(), "the original stays");
        let again = copy_families(&fonts, &families);
        assert_eq!((again.copied, again.already), (0, 1));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn folder_names_are_safe_everywhere() {
        assert_eq!(folder_name("Font: Pro?"), "Font- Pro-");
        assert_eq!(folder_name(" . "), "fonts");
    }

    #[test]
    fn inside_ignores_case_and_slashes() {
        assert!(inside(Path::new(r"C:\Users\S\Dropbox\typical\fonts\a.zip"), Path::new("C:/Users/S/Dropbox/Typical/fonts")));
        assert!(!inside(Path::new("/x/fontsy/a.zip"), Path::new("/x/fonts")));
    }
}
