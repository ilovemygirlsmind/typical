//! Tauri commands for cloud sync and git-repo fonts.

use crate::gitfonts::{self, Repo};
use crate::store::{self, Store};
use crate::sync;
use std::path::PathBuf;
use tauri::{Emitter, Manager, State};

fn lock<'a>(store: &'a State<Store>) -> Result<std::sync::MutexGuard<'a, store::AppState>, String> {
    store.0.lock().map_err(|e| e.to_string())
}

fn sync_dir(store: &State<Store>) -> Result<PathBuf, String> {
    let state = lock(store)?;
    match (&state.sync_dir, state.sync_enabled) {
        (Some(dir), true) => Ok(PathBuf::from(dir)),
        _ => Err("sync is switched off".into()),
    }
}

fn watch_dir(state: &mut store::AppState, dir: &str) {
    if !state.extra_dirs.iter().any(|d| d == dir) {
        state.extra_dirs.push(dir.to_string());
    }
}

#[tauri::command]
pub fn sync_info(store: State<Store>) -> Result<sync::SyncInfo, String> {
    let mut state = lock(&store)?;
    let had = state.device_id.is_some();
    let info = sync::info(&mut state);
    if !had {
        store::save(&state)?;
    }
    Ok(info)
}

#[tauri::command]
pub fn sync_configure(
    app: tauri::AppHandle,
    store: State<Store>,
    dir: Option<String>,
    enabled: bool,
) -> Result<sync::SyncInfo, String> {
    let info = {
        let mut state = lock(&store)?;
        let dir = dir.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
        if enabled {
            let dir = dir.clone().ok_or("choose a folder to sync through")?;
            let path = PathBuf::from(&dir);
            sync::prepare(&path)?;
            watch_dir(&mut state, &sync::fonts_dir(&path).to_string_lossy());
            // fonts another computer drops into the folder should show up by themselves
            state.watch_enabled = true;
        }
        if state.sync_dir != dir {
            // a different shared folder is a different library: join it afresh
            sync::clear_base();
        }
        state.sync_dir = dir;
        state.sync_enabled = enabled;
        store::save(&state)?;
        sync::info(&mut state)
    };
    crate::dirs_changed(&app);
    Ok(info)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRead {
    docs: Vec<String>,
    base: Option<String>,
    stamp: String,
}

#[tauri::command]
pub fn sync_read(store: State<Store>) -> Result<SyncRead, String> {
    let dir = sync_dir(&store)?;
    if !dir.is_dir() {
        return Err(format!("the sync folder is missing: {}", dir.display()));
    }
    Ok(SyncRead { docs: sync::read_docs(&dir), base: sync::load_base(), stamp: sync::stamp(&dir) })
}

#[tauri::command]
pub fn sync_stamp(store: State<Store>) -> Result<String, String> {
    Ok(sync::stamp(&sync_dir(&store)?))
}

#[tauri::command]
pub fn sync_commit(store: State<Store>, doc: Option<String>, base: String) -> Result<String, String> {
    let dir = sync_dir(&store)?;
    if let Some(doc) = doc {
        let device = {
            let mut state = lock(&store)?;
            sync::device_id(&mut state)
        };
        sync::write_doc(&dir, &device, &doc)?;
    }
    sync::save_base(&base)?;
    Ok(sync::stamp(&dir))
}

#[tauri::command]
pub async fn sync_catalog(app: tauri::AppHandle) -> Result<usize, String> {
    let store: State<Store> = app.state();
    let dir = sync_dir(&store)?;
    let device = {
        let mut state = lock(&store)?;
        sync::device_id(&mut state)
    };
    tauri::async_runtime::spawn_blocking(move || sync::write_catalog(&dir, &device))
        .await
        .map_err(|e| e.to_string())?
}

// ------------------------------------------------------------ repos

fn keep_static(store: &State<Store>) -> bool {
    store.0.lock().map(|s| s.keep_static_styles).unwrap_or(false)
}

fn put_repo(app: &tauri::AppHandle, repo: Repo) -> Result<Repo, String> {
    let store: State<Store> = app.state();
    {
        let mut state = lock(&store)?;
        watch_dir(&mut state, &repo.fonts_dir);
        match state.repos.iter_mut().find(|r| r.id == repo.id) {
            Some(slot) => *slot = repo.clone(),
            None => state.repos.push(repo.clone()),
        }
        store::save(&state)?;
    }
    crate::dirs_changed(app);
    let _ = app.emit("repos:changed", ());
    Ok(repo)
}

fn get_repo(app: &tauri::AppHandle, id: &str) -> Result<Repo, String> {
    let store: State<Store> = app.state();
    let state = lock(&store)?;
    state.repos.iter().find(|r| r.id == id).cloned().ok_or_else(|| "repository not found".to_string())
}

#[tauri::command]
pub fn repo_list(app: tauri::AppHandle, store: State<Store>) -> Result<Vec<Repo>, String> {
    let mut state = lock(&store)?;
    let keep = state.keep_static_styles;
    if gitfonts::apply_known_rules(&mut state.repos, keep) {
        let _ = crate::store::save(&state);
        let _ = tauri::Emitter::emit(&app, "fonts:changed", ());
    }
    Ok(state.repos.clone())
}

#[tauri::command]
pub async fn repo_add(
    app: tauri::AppHandle,
    url: String,
    pin: Option<String>,
    track: String,
    build: bool,
) -> Result<Repo, String> {
    let (planned, keep) = {
        let store: State<Store> = app.state();
        let state = lock(&store)?;
        (gitfonts::plan_add(&state, &url, pin, &track, build)?, state.keep_static_styles)
    };
    let repo = gitfonts::sync_remote(planned, keep).await;
    if repo.rev.is_none() {
        // never reached the repository: don't keep a dead entry
        gitfonts::remove_files(&repo);
        return Err(repo.error.unwrap_or_else(|| "couldn't reach the repository".into()));
    }
    put_repo(&app, repo)
}

#[tauri::command]
pub async fn repo_update(app: tauri::AppHandle, id: String) -> Result<Repo, String> {
    let repo = get_repo(&app, &id)?;
    let store: State<Store> = app.state();
    let keep = keep_static(&store);
    let repo = if repo.local.is_some() {
        tauri::async_runtime::spawn_blocking(move || gitfonts::refresh_local(repo, keep))
            .await
            .map_err(|e| e.to_string())?
    } else {
        gitfonts::sync_remote(repo, keep).await
    };
    put_repo(&app, repo)
}

#[tauri::command]
pub async fn repo_set(
    app: tauri::AppHandle,
    id: String,
    pin: Option<String>,
    track: String,
    build: bool,
) -> Result<Repo, String> {
    let mut repo = get_repo(&app, &id)?;
    repo.pin = pin.map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
    repo.track = if track == "branch" { "branch".into() } else { "releases".into() };
    repo.build = build;
    let store: State<Store> = app.state();
    let keep = keep_static(&store);
    let repo = if repo.local.is_some() {
        tauri::async_runtime::spawn_blocking(move || gitfonts::refresh_local(repo, keep))
            .await
            .map_err(|e| e.to_string())?
    } else {
        gitfonts::sync_remote(repo, keep).await
    };
    put_repo(&app, repo)
}

#[tauri::command]
pub async fn repo_check_all(app: tauri::AppHandle) -> Result<Vec<Repo>, String> {
    let repos = {
        let store: State<Store> = app.state();
        let state = lock(&store)?;
        state.repos.clone()
    };
    for repo in repos {
        let checked = tauri::async_runtime::spawn_blocking(move || gitfonts::check(repo))
            .await
            .map_err(|e| e.to_string())?;
        put_repo(&app, checked)?;
    }
    let store: State<Store> = app.state();
    let state = lock(&store)?;
    Ok(state.repos.clone())
}

#[tauri::command]
pub async fn repo_refs(app: tauri::AppHandle, id: String) -> Result<gitfonts::RefList, String> {
    let repo = get_repo(&app, &id)?;
    tauri::async_runtime::spawn_blocking(move || gitfonts::list_refs(&repo))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn repo_remove(app: tauri::AppHandle, store: State<Store>, id: String) -> Result<(), String> {
    let repo = {
        let mut state = lock(&store)?;
        let at = state.repos.iter().position(|r| r.id == id).ok_or("repository not found")?;
        let repo = state.repos.remove(at);
        state.extra_dirs.retain(|d| d != &repo.fonts_dir);
        // fonts from this folder that were switched on are switched off first
        let paths: Vec<String> = walkdir::WalkDir::new(&repo.fonts_dir)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file())
            .map(|e| e.path().to_string_lossy().into_owned())
            .collect();
        let _ = crate::activation::sync_many(&mut state, &paths, false);
        store::save(&state)?;
        repo
    };
    gitfonts::remove_files(&repo);
    crate::dirs_changed(&app);
    let _ = app.emit("repos:changed", ());
    let _ = app.emit("fonts:changed", ());
    Ok(())
}

#[tauri::command]
pub async fn repo_link_local(app: tauri::AppHandle, path: String) -> Result<Repo, String> {
    let (planned, keep) = {
        let store: State<Store> = app.state();
        let state = lock(&store)?;
        (gitfonts::plan_link(&state, &path)?, state.keep_static_styles)
    };
    let repo = tauri::async_runtime::spawn_blocking(move || gitfonts::refresh_local(planned, keep))
        .await
        .map_err(|e| e.to_string())?;
    put_repo(&app, repo)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildOutcome {
    repo: Repo,
    log: String,
}

#[tauri::command]
pub async fn repo_build(app: tauri::AppHandle, id: String) -> Result<BuildOutcome, String> {
    let mut repo = get_repo(&app, &id)?;
    let for_build = repo.clone();
    let log = tauri::async_runtime::spawn_blocking(move || gitfonts::build(&for_build))
        .await
        .map_err(|e| e.to_string())??;
    repo.build = true;
    let store: State<Store> = app.state();
    let keep = keep_static(&store);
    let repo = tauri::async_runtime::spawn_blocking(move || gitfonts::refresh_local(repo, keep))
        .await
        .map_err(|e| e.to_string())?;
    let repo = put_repo(&app, repo)?;
    let _ = app.emit("fonts:changed", ());
    Ok(BuildOutcome { repo, log })
}

#[tauri::command]
pub fn build_tools_ready() -> bool {
    gitfonts::build_tools_ready()
}

#[tauri::command]
pub async fn build_tools_setup() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(gitfonts::build_tools_setup)
        .await
        .map_err(|e| e.to_string())?
}

/// Keeps linked local projects live: when a project's font files change on
/// disk, its folder in the library is refreshed.
pub fn watch_local_projects(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut seen: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(3));
            let (locals, keep) = {
                let store: State<Store> = app.state();
                let Ok(state) = store.0.lock() else { continue };
                (
                    state.repos.iter().filter(|r| r.local.is_some()).cloned().collect::<Vec<_>>(),
                    state.keep_static_styles,
                )
            };
            for repo in locals {
                let Some(print) = gitfonts::local_fingerprint(&repo) else { continue };
                match seen.insert(repo.id.clone(), print.clone()) {
                    Some(old) if old != print => {
                        let fresh = gitfonts::refresh_local(repo, keep);
                        if put_repo(&app, fresh).is_ok() {
                            let _ = app.emit("fonts:changed", ());
                        }
                    }
                    _ => {}
                }
            }
        }
    });
}
