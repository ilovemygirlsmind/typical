use crate::parser;
use notify::{Event, RecursiveMode, Watcher};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Emitter;

pub struct WatchHandle(pub Mutex<Option<notify::RecommendedWatcher>>);

pub fn start(app: tauri::AppHandle, dirs: Vec<PathBuf>) -> Result<notify::RecommendedWatcher, String> {
    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let Ok(event) = res else { return };

        let mutating = event.kind.is_create() || event.kind.is_modify() || event.kind.is_remove();
        if mutating && event.paths.iter().any(|p| parser::is_font_file(p) || crate::adobe_fonts::is_manifest(p)) {
            let _ = app.emit("fonts:changed", ());
        }
        // A zip arriving in the cloud library gets unpacked (see cloud_inbox).
        let arriving = event.kind.is_create() || event.kind.is_modify();
        if arriving && event.paths.iter().any(|p| crate::cloud_inbox::is_zip(p)) {
            if let Some(fonts) = crate::cloud_inbox::fonts_dir(&app) {
                if event.paths.iter().any(|p| crate::cloud_inbox::is_zip(p) && crate::cloud_inbox::inside(p, &fonts)) {
                    crate::cloud_inbox::kick(&app);
                }
            }
        }
    })
    .map_err(|e| e.to_string())?;

    for dir in dirs {
        if dir.is_dir() {
            let _ = watcher.watch(&dir, RecursiveMode::Recursive);
        }
    }
    Ok(watcher)
}
