//! Fonts that live in git repositories.
//!
//! A followed repo is fetched at one ref (the newest release tag, a branch
//! head, or a pinned tag/commit). The fonts worth installing are picked out of
//! it and copied into a folder of their own, Repos/<id>/, which is watched like
//! any other folder, so the fonts show up in the library switched off until
//! wanted. A linked local project works the same way from a working copy on
//! disk and is re-read whenever its font files change.

use crate::font_types::{FontFace, FontFormat, FontSource};
use crate::parser;
use crate::store::{self, AppState};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use walkdir::WalkDir;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Repo {
    pub id: String,
    /// Remote URL. Empty for a local project without a remote.
    pub url: String,
    /// Working copy on this computer, for a linked local project.
    pub local: Option<String>,
    pub pin: Option<String>,
    /// "releases" follows the newest version tag, "branch" the default branch.
    pub track: String,
    pub build: bool,
    /// What is on disk now.
    pub ref_name: Option<String>,
    pub rev: Option<String>,
    /// What the remote offered at the last check.
    pub latest: Option<String>,
    pub latest_rev: Option<String>,
    pub update_available: bool,
    pub checked_at: u64,
    pub fonts: usize,
    pub families: Vec<String>,
    pub fonts_dir: String,
    pub has_sources: bool,
    pub from_release_assets: bool,
    pub branch: Option<String>,
    pub dirty: usize,
    pub error: Option<String>,
    /// A line about the typeface, for repos Typical knows something about (`known_repo`).
    pub about: Option<String>,
}

/// What Typical knows about a few repos: which of their font files are the finished typeface,
/// and a line saying what it is.
pub struct KnownRepo {
    /// Only font files whose name contains this are taken.
    pub keep_name: &'static str,
    pub about: &'static str,
}

pub fn known_repo(url: &str) -> Option<KnownRepo> {
    let u = url.to_ascii_lowercase();
    if u.contains("github.com/xavierklein/versionfont") {
        return Some(KnownRepo {
            keep_name: "skeletor",
            about: "Version is a typeface about versioning: every letter is drawn in stages, and each build holds only the letters that existed at its stage, so most builds are missing letters on purpose. Typical keeps the complete \u{201c}skeletor\u{201d} builds, which differ in stroke weight.",
        });
    }
    None
}

/// True when a repo's fonts were picked before Typical knew the rule for it.
pub fn needs_known_rule(repo: &Repo) -> bool {
    known_repo(&repo.url).is_some_and(|k| repo.about.as_deref() != Some(k.about))
}

pub fn repos_root() -> PathBuf {
    store::app_data_dir().join("Repos")
}

fn data_dir(id: &str) -> PathBuf {
    store::app_data_dir().join("RepoData").join(id)
}

fn checkout_dir(id: &str) -> PathBuf {
    data_dir(id).join("checkout")
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

// ---------------------------------------------------------------- urls

#[derive(Debug, PartialEq)]
pub struct Parsed {
    pub url: String,
    pub id: String,
    pub github: Option<(String, String)>,
}

/// Accepts https URLs, scp-style ssh (git@host:owner/repo) and the GitHub
/// shorthand owner/repo. Anything else, local paths and option-like strings
/// included, is refused before it can reach the git command line.
pub fn parse_url(input: &str) -> Result<Parsed, String> {
    let raw = input.trim().trim_end_matches('/');
    if raw.is_empty() || raw.starts_with('-') || raw.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("that doesn't look like a repository address".into());
    }
    let (host, path, url) = if let Some(rest) = raw.strip_prefix("https://") {
        let (host, path) = rest.split_once('/').ok_or("the address has no repository path")?;
        (host.to_string(), path.to_string(), raw.to_string())
    } else if let Some(rest) = raw.strip_prefix("ssh://") {
        let after = rest.split_once('@').map_or(rest, |x| x.1);
        let (host, path) = after.split_once('/').ok_or("the address has no repository path")?;
        (host.split(':').next().unwrap_or(host).to_string(), path.to_string(), raw.to_string())
    } else if raw.contains('@') && raw.contains(':') && !raw.contains("://") {
        let after = raw.split_once('@').map(|x| x.1).unwrap_or(raw);
        let (host, path) = after.split_once(':').ok_or("the address has no repository path")?;
        (host.to_string(), path.to_string(), raw.to_string())
    } else if !raw.contains("://") && raw.split('/').count() == 2 && !raw.contains(':') {
        ("github.com".to_string(), raw.to_string(), format!("https://github.com/{raw}"))
    } else {
        return Err("use an https or ssh repository address, or owner/name for GitHub".into());
    };
    let host = host.to_ascii_lowercase();
    let host_ok = !host.is_empty()
        && !host.starts_with('-')
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '@');
    let path = path.trim_end_matches(".git").trim_matches('/').to_string();
    let path_ok = !path.is_empty()
        && path
            .split('/')
            .all(|seg| !seg.is_empty() && !seg.starts_with('-') && !seg.starts_with('.')
                && seg.chars().all(|c| c.is_ascii_alphanumeric() || "._-~".contains(c)));
    if !host_ok || !path_ok {
        return Err("that doesn't look like a repository address".into());
    }
    let segs: Vec<&str> = path.split('/').collect();
    let github = (host == "github.com" && segs.len() == 2)
        .then(|| (segs[0].to_string(), segs[1].to_string()));
    let url = if github.is_some() && url.starts_with("https://") {
        format!("https://github.com/{path}")
    } else {
        url
    };
    let id = slug(&segs[segs.len().saturating_sub(2)..].join("-"));
    Ok(Parsed { url, id, github })
}

fn slug(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let out = out.trim_matches('-').to_string();
    if out.is_empty() { "repo".into() } else { out.chars().take(60).collect() }
}

fn unique_id(base: &str, taken: &[Repo]) -> String {
    let used: HashSet<&str> = taken.iter().map(|r| r.id.as_str()).collect();
    if !used.contains(base) {
        return base.to_string();
    }
    (2..).map(|n| format!("{base}-{n}")).find(|c| !used.contains(c.as_str())).unwrap()
}

// ---------------------------------------------------------------- git

fn git_cmd(cwd: Option<&Path>) -> Command {
    let mut cmd = Command::new("git");
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_ASKPASS", "echo")
        .env("LC_ALL", "C")
        // core.longpaths: some font repos nest files deeper than Windows' 260-character limit.
        .args([
            "-c", "core.hooksPath=/dev/null",
            "-c", "protocol.file.allow=never",
            "-c", "advice.detachedHead=false",
            "-c", "core.longpaths=true",
        ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

fn git(cwd: Option<&Path>, args: &[&str]) -> Result<String, String> {
    let out = git_cmd(cwd).args(args).output().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "git isn't installed on this computer. Install git, then try again.".to_string()
        } else {
            e.to_string()
        }
    })?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim_end().to_string())
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("git failed");
        Err(line.trim().trim_start_matches("fatal: ").to_string())
    }
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteRefs {
    pub head_branch: Option<String>,
    pub head_sha: Option<String>,
    /// Newest first.
    pub tags: Vec<(String, String)>,
    pub branches: Vec<(String, String)>,
}

pub fn parse_ls_remote(text: &str) -> RemoteRefs {
    let mut refs = RemoteRefs::default();
    let mut tags: HashMap<String, String> = HashMap::new();
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("ref: ") {
            if let Some((target, name)) = rest.split_once('\t') {
                if name == "HEAD" {
                    refs.head_branch = target.strip_prefix("refs/heads/").map(str::to_owned);
                }
            }
            continue;
        }
        let Some((sha, name)) = line.split_once('\t') else { continue };
        if name == "HEAD" {
            refs.head_sha = Some(sha.to_string());
        } else if let Some(branch) = name.strip_prefix("refs/heads/") {
            refs.branches.push((branch.to_string(), sha.to_string()));
        } else if let Some(tag) = name.strip_prefix("refs/tags/") {
            // "tag^{}" is the commit an annotated tag points at; it wins.
            match tag.strip_suffix("^{}") {
                Some(peeled) => {
                    tags.insert(peeled.to_string(), sha.to_string());
                }
                None => {
                    tags.entry(tag.to_string()).or_insert_with(|| sha.to_string());
                }
            }
        }
    }
    refs.tags = tags.into_iter().collect();
    refs.tags.sort_by(|a, b| cmp_versions(&b.0, &a.0).then_with(|| b.0.cmp(&a.0)));
    if refs.head_branch.is_none() {
        refs.head_branch = ["main", "master"]
            .iter()
            .find(|b| refs.branches.iter().any(|(n, _)| n == *b))
            .map(|b| b.to_string());
    }
    refs
}

fn version_key(tag: &str) -> (Vec<u64>, bool) {
    let lower = tag.to_ascii_lowercase();
    let cut = ["alpha", "beta", "rc", "dev", "pre", "nightly", "snapshot", "test"]
        .iter()
        .filter_map(|w| lower.find(w))
        .min();
    let pre = cut.is_some();
    // numbers after the word ("beta2") rank the pre-release, not the version
    let tag = &tag[..cut.unwrap_or(tag.len())];
    let mut nums = Vec::new();
    let mut cur = String::new();
    for c in tag.chars() {
        if c.is_ascii_digit() {
            cur.push(c);
        } else if !cur.is_empty() {
            nums.push(cur.parse().unwrap_or(u64::MAX));
            cur.clear();
        }
    }
    if !cur.is_empty() {
        nums.push(cur.parse().unwrap_or(u64::MAX));
    }
    (nums, pre)
}

/// Orders tags the way people read versions: v4.10 is newer than v4.9, and a
/// beta is older than the release with the same number.
pub fn cmp_versions(a: &str, b: &str) -> Ordering {
    let (an, ap) = version_key(a);
    let (bn, bp) = version_key(b);
    let len = an.len().max(bn.len());
    for i in 0..len {
        let x = an.get(i).copied().unwrap_or(0);
        let y = bn.get(i).copied().unwrap_or(0);
        if x != y {
            return x.cmp(&y);
        }
    }
    bp.cmp(&ap)
}

pub fn latest_release(refs: &RemoteRefs) -> Option<&(String, String)> {
    refs.tags
        .iter()
        .find(|(name, _)| {
            let (nums, pre) = version_key(name);
            !nums.is_empty() && !pre
        })
}

fn ls_remote(url: &str) -> Result<RemoteRefs, String> {
    let text = git(None, &["ls-remote", "--symref", "--", url])?;
    Ok(parse_ls_remote(&text))
}

#[derive(Debug, Clone, PartialEq)]
pub struct Target {
    /// Tag, branch or commit as shown to the user.
    pub name: String,
    /// What to hand to `git fetch`.
    pub fetch: String,
    pub sha: Option<String>,
}

pub fn resolve_target(pin: Option<&str>, track: &str, refs: &RemoteRefs) -> Result<Target, String> {
    if let Some(pin) = pin.map(str::trim).filter(|p| !p.is_empty()) {
        if pin.starts_with('-') || pin.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err("that pin isn't a tag, branch or commit".into());
        }
        if let Some((name, sha)) = refs.tags.iter().find(|(n, _)| n == pin) {
            return Ok(Target { name: name.clone(), fetch: format!("refs/tags/{name}"), sha: Some(sha.clone()) });
        }
        if let Some((name, sha)) = refs.branches.iter().find(|(n, _)| n == pin) {
            return Ok(Target { name: name.clone(), fetch: format!("refs/heads/{name}"), sha: Some(sha.clone()) });
        }
        if pin.len() >= 7 && pin.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(Target { name: pin.to_string(), fetch: pin.to_string(), sha: Some(pin.to_string()) });
        }
        return Err(format!("the repository has no tag, branch or commit called {pin}"));
    }
    if track != "branch" {
        if let Some((name, sha)) = latest_release(refs) {
            return Ok(Target { name: name.clone(), fetch: format!("refs/tags/{name}"), sha: Some(sha.clone()) });
        }
    }
    let branch = refs.head_branch.clone().ok_or("the repository has no default branch")?;
    let sha = refs
        .branches
        .iter()
        .find(|(n, _)| *n == branch)
        .map(|(_, s)| s.clone())
        .or_else(|| refs.head_sha.clone());
    Ok(Target { fetch: format!("refs/heads/{branch}"), name: branch, sha })
}

fn fetch_checkout(id: &str, url: &str, target: &Target) -> Result<String, String> {
    let dir = checkout_dir(id);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !dir.join(".git").exists() {
        git(Some(&dir), &["init", "-q"])?;
        git(Some(&dir), &["remote", "add", "origin", "--", url])?;
    } else {
        git(Some(&dir), &["remote", "set-url", "origin", "--", url])?;
    }
    let full_sha = target.fetch.len() == 40 && target.fetch.chars().all(|c| c.is_ascii_hexdigit());
    let fetched = git(Some(&dir), &["fetch", "-q", "--depth", "1", "--no-tags", "origin", "--", &target.fetch]);
    if let Err(e) = fetched {
        if full_sha || !target.fetch.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(e);
        }
        // A short commit id can't be fetched on its own: get history and look it up.
        git(Some(&dir), &["fetch", "-q", "--no-tags", "origin"])?;
        checkout(&dir, &target.fetch, cfg!(windows))?;
    } else {
        checkout(&dir, "FETCH_HEAD", cfg!(windows))?;
    }
    git(Some(&dir), &["rev-parse", "--short=10", "HEAD"])
}

/// True when Windows can't hold a file with this name, or when the name could be mistaken for
/// git's own folder there. Such files are left out of the checkout on Windows.
pub fn windows_cant_hold(path: &str) -> bool {
    const RESERVED: [&str; 22] = [
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
        "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    path.split('/').any(|part| {
        let lower = part.to_ascii_lowercase();
        let stem = lower.split('.').next().unwrap_or("");
        let bytes = lower.as_bytes();
        let short_name = bytes.windows(2).any(|w| w[0] == b'~' && w[1].is_ascii_digit());
        part.chars().any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\') || (c as u32) < 32)
            || part.ends_with('.')
            || part.ends_with(' ')
            || RESERVED.contains(&stem)
            || lower.trim_end_matches(['.', ' ']) == ".git"
            || short_name
    })
}

/// One line for git's sparse-checkout file that leaves out exactly this path.
pub fn sparse_exclude(path: &str) -> String {
    let mut line = String::from("!/");
    for c in path.chars() {
        // A control character (the carriage return in macOS's "Icon\r" files) can't be written
        // into the rules file: git drops a trailing \r from each line. A one-character wildcard
        // stands in for it.
        if c.is_control() {
            line.push('?');
            continue;
        }
        if c.is_ascii() && !(c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-')) {
            line.push('\\');
        }
        line.push(c);
    }
    line
}

/// Checks out `rev`. With `skip_unholdable`, files Windows can't hold are left out instead of
/// failing the whole checkout ("invalid path"), which is what git does by default there.
fn checkout(dir: &Path, rev: &str, skip_unholdable: bool) -> Result<(), String> {
    if !skip_unholdable {
        git(Some(dir), &["checkout", "-q", "--detach", "-f", rev])?;
        return Ok(());
    }
    let listing = git(Some(dir), &["ls-tree", "-r", "-z", "--name-only", rev])?;
    let skipped: Vec<&str> = listing.split('\0').filter(|p| !p.is_empty() && windows_cant_hold(p)).collect();
    let mut rules = String::from("/*\n");
    for path in &skipped {
        if !path.contains('\n') {
            rules.push_str(&sparse_exclude(path));
            rules.push('\n');
        }
    }
    let info = dir.join(".git").join("info");
    fs::create_dir_all(&info).map_err(|e| e.to_string())?;
    fs::write(info.join("sparse-checkout"), rules).map_err(|e| e.to_string())?;
    // git's NTFS guard refuses these names even when they are left out of the working folder,
    // so it is lifted for this one command, and only when something is being left out.
    let guard = if skipped.is_empty() { "core.protectNTFS=true" } else { "core.protectNTFS=false" };
    git(
        Some(dir),
        &["-c", "core.sparseCheckout=true", "-c", "core.sparseCheckoutCone=false", "-c", guard, "checkout", "-q", "--detach", "-f", rev],
    )?;
    Ok(())
}

// ---------------------------------------------------------------- picking fonts

const SKIP_DIRS: [&str; 14] = [
    ".git", "node_modules", "venv", ".venv", "env", "__pycache__", "test", "tests", "old", "archive",
    "deprecated", "docs", "documentation", "specimen",
];

fn walk_fonts(root: &Path) -> Vec<PathBuf> {
    WalkDir::new(root)
        .follow_links(false)
        .max_depth(8)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || !e.file_type().is_dir()
                || !SKIP_DIRS.contains(&e.file_name().to_string_lossy().to_ascii_lowercase().as_str())
        })
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .map(|e| e.into_path())
        .filter(|p| parser::is_font_file(p) && !parser::is_web_path(p))
        .collect()
}

fn format_rank(format: FontFormat, variable: bool) -> u8 {
    match (format, variable) {
        (FontFormat::Ttf, true) => 0,
        (FontFormat::Otf, true) => 1,
        (FontFormat::Otf, false) => 0,
        (FontFormat::Ttf, false) => 1,
        _ => 2,
    }
}

fn path_rank(path: &Path, root: &Path) -> (u8, usize) {
    let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy().to_ascii_lowercase();
    let penalty = ["unhinted", "hinted", "web", "static", "extra", "sample", "example", "proof"]
        .iter()
        .filter(|w| rel.contains(*w))
        .count() as u8;
    (penalty, rel.len())
}

/// A repo usually carries the same typeface several times over: TTF and OTF,
/// static and variable, web copies. This keeps one file per style, and only the
/// variable font where there is one unless static styles are wanted too.
pub fn pick_fonts(root: &Path, keep_static: bool) -> Vec<PathBuf> {
    let mut parsed: Vec<(PathBuf, Vec<FontFace>)> = walk_fonts(root)
        .into_iter()
        .map(|p| {
            let faces = parser::parse_font_file(&p, FontSource::User);
            (p, faces)
        })
        .filter(|(_, faces)| !faces.is_empty())
        .collect();
    parsed.sort_by(|a, b| a.0.cmp(&b.0));

    let variable_families: HashSet<String> = parsed
        .iter()
        .flat_map(|(_, faces)| faces.iter().filter(|f| f.is_variable).map(|f| f.family.clone()))
        .collect();

    let mut best: HashMap<(String, String, bool), (u8, (u8, usize), PathBuf)> = HashMap::new();
    for (path, faces) in &parsed {
        let Some(face) = faces.first() else { continue };
        if !keep_static && !face.is_variable && variable_families.contains(&face.family) {
            continue;
        }
        // A variable family ships one file per italic axis, so tell them apart by slant.
        let style = if face.is_variable {
            if face.italic { "italic".to_string() } else { "upright".to_string() }
        } else {
            face.style.to_ascii_lowercase()
        };
        let key = (face.family.clone(), style, face.is_variable);
        let rank = (format_rank(face.format, face.is_variable), path_rank(path, root), path.clone());
        match best.get(&key) {
            Some(cur) if (cur.0, cur.1) <= (rank.0, rank.1) => {}
            _ => {
                best.insert(key, rank);
            }
        }
    }
    let mut out: Vec<PathBuf> = best.into_values().map(|(_, _, p)| p).collect();
    out.sort();
    out.dedup();
    out
}

fn family_names(files: &[PathBuf]) -> Vec<String> {
    let mut names: Vec<String> = files
        .iter()
        .flat_map(|p| parser::parse_font_file(p, FontSource::User))
        .map(|f| f.family)
        .collect();
    names.sort();
    names.dedup();
    names
}

/// Makes `dest` hold exactly `files`. Files that are already there and
/// unchanged are left alone so fonts that are switched on stay valid.
pub fn materialize(dest: &Path, files: &[PathBuf]) -> Result<usize, String> {
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let mut wanted: HashMap<String, &PathBuf> = HashMap::new();
    for file in files {
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let mut candidate = name.clone();
        let mut n = 2;
        while wanted.contains_key(&candidate) {
            let p = Path::new(&name);
            candidate = format!(
                "{}-{n}.{}",
                p.file_stem().unwrap_or_default().to_string_lossy(),
                p.extension().unwrap_or_default().to_string_lossy()
            );
            n += 1;
        }
        wanted.insert(candidate, file);
    }
    for entry in fs::read_dir(dest).map_err(|e| e.to_string())?.filter_map(|e| e.ok()) {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !wanted.contains_key(&name) && entry.path().is_file() {
            let _ = fs::remove_file(entry.path());
        }
    }
    for (name, src) in &wanted {
        let target = dest.join(name);
        let same = match (fs::metadata(src), fs::metadata(&target)) {
            (Ok(a), Ok(b)) => a.len() == b.len() && file_hash(src) == file_hash(&target),
            _ => false,
        };
        if !same {
            fs::copy(src, &target).map_err(|e| format!("{}: {e}", src.display()))?;
        }
    }
    Ok(wanted.len())
}

fn file_hash(path: &Path) -> Option<Vec<u8>> {
    fs::read(path).ok().map(|b| Sha256::digest(&b).to_vec())
}

const SOURCE_EXTS: [&str; 4] = ["glyphs", "glyphspackage", "designspace", "ufo"];

pub fn find_sources(root: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = WalkDir::new(root)
        .follow_links(false)
        .max_depth(5)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy().to_ascii_lowercase();
            e.depth() == 0 || !(e.file_type().is_dir() && (name == ".git" || name == "node_modules" || name == "venv" || name == ".venv"))
        })
        .filter_map(|e| e.ok())
        .map(|e| e.into_path())
        .filter(|p| {
            p.extension()
                .map(|x| x.to_string_lossy().to_ascii_lowercase())
                .is_some_and(|x| SOURCE_EXTS.contains(&x.as_str()))
        })
        // a .ufo inside a .glyphspackage or another .ufo isn't a source of its own
        .filter(|p| {
            !p.ancestors().skip(1).any(|a| {
                a.extension().is_some_and(|x| x == "ufo" || x == "glyphspackage")
            })
        })
        .collect();
    out.sort();
    out
}

fn builder_config(root: &Path) -> Option<PathBuf> {
    ["sources/config.yaml", "sources/config.yml", "source/config.yaml", "config.yaml"]
        .iter()
        .map(|rel| root.join(rel))
        .find(|p| p.is_file() && fs::read_to_string(p).is_ok_and(|t| t.contains("sources:")))
}

// ---------------------------------------------------------------- release assets

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    size: u64,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct GhRelease {
    #[serde(default)]
    assets: Vec<GhAsset>,
}

/// One release download may be this big, and a whole release this big in
/// total. Projects that publish dozens of huge packages per release (Iosevka)
/// would otherwise pull gigabytes.
const MAX_ASSET: u64 = 150 * 1024 * 1024;
const MAX_RELEASE: u64 = 300 * 1024 * 1024;
const MAX_ASSETS: usize = 6;

/// Keeps assets in order until the count or size budget runs out.
pub fn within_budget(sizes: &[u64]) -> Vec<usize> {
    let mut total = 0u64;
    let mut keep = Vec::new();
    for (i, size) in sizes.iter().enumerate() {
        if keep.len() >= MAX_ASSETS {
            break;
        }
        if *size > MAX_ASSET || total + size > MAX_RELEASE {
            continue;
        }
        total += size;
        keep.push(i);
    }
    keep
}

fn wanted_asset(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let font = [".ttf", ".otf", ".ttc"].iter().any(|e| lower.ends_with(e));
    let zip = lower.ends_with(".zip")
        && !["source", "src", "web", "woff", "ufo", "glyphs", "docs"].iter().any(|w| lower.contains(w));
    font || zip
}

/// Many font projects keep only sources in git and attach the built fonts to
/// each GitHub release. Downloads those into `dest`; returns how many font
/// files arrived.
async fn fetch_release_assets(owner: &str, repo: &str, tag: &str, dest: &Path) -> Result<usize, String> {
    let client = reqwest::Client::builder()
        .user_agent(crate::net::USER_AGENT)
        .timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let api = format!("https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}");
    let res = client.get(&api).send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Ok(0);
    }
    let release: GhRelease = res.json().await.map_err(|e| e.to_string())?;
    let assets: Vec<&GhAsset> = release
        .assets
        .iter()
        .filter(|a| wanted_asset(&a.name))
        .collect();
    let sizes: Vec<u64> = assets.iter().map(|a| a.size).collect();
    let assets: Vec<&GhAsset> = within_budget(&sizes).into_iter().map(|i| assets[i]).collect();
    if assets.is_empty() {
        return Ok(0);
    }
    let _ = fs::remove_dir_all(dest);
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let mut count = 0;
    for asset in assets {
        let res = crate::net::get_following(
            &client,
            &asset.browser_download_url,
            Some(std::time::Duration::from_secs(600)),
        )
        .await?;
        let bytes = res.bytes().await.map_err(|e| e.to_string())?;
        if bytes.len() as u64 > MAX_ASSET {
            continue;
        }
        let safe = safe_name(&asset.name);
        if asset.name.to_ascii_lowercase().ends_with(".zip") {
            count += unzip_fonts(&bytes, &dest.join(safe.trim_end_matches(".zip")))?;
        } else {
            fs::write(dest.join(safe), &bytes).map_err(|e| e.to_string())?;
            count += 1;
        }
    }
    Ok(count)
}

fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || "._- ".contains(c) { c } else { '_' })
        .collect();
    let cleaned = cleaned.trim_start_matches('.').to_string();
    if cleaned.is_empty() { "file".into() } else { cleaned }
}

fn unzip_fonts(bytes: &[u8], dest: &Path) -> Result<usize, String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut count = 0;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
        // enclosed_name refuses entries that would escape the folder
        let Some(rel) = file.enclosed_name() else { continue };
        if !file.is_file() || !parser::is_font_file(&rel) || file.size() > MAX_ASSET {
            continue;
        }
        let out = dest.join(rel);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut target = fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut file, &mut target).map_err(|e| e.to_string())?;
        count += 1;
    }
    Ok(count)
}

// ---------------------------------------------------------------- operations

fn fonts_dir_for(id: &str) -> PathBuf {
    repos_root().join(id)
}

/// Re-reads what is on disk for a repo and refreshes its font folder.
fn refresh_fonts(repo: &mut Repo, keep_static: bool) -> Result<(), String> {
    let source_root = match &repo.local {
        Some(local) => PathBuf::from(local),
        None => checkout_dir(&repo.id),
    };
    let built = pick_fonts(&data_dir(&repo.id).join("build"), keep_static);
    let assets = pick_fonts(&data_dir(&repo.id).join("assets"), keep_static);
    let in_repo = pick_fonts(&source_root, keep_static);
    repo.from_release_assets = false;
    let picks = if repo.build && !built.is_empty() {
        built
    } else if !assets.is_empty() && repo.local.is_none() {
        repo.from_release_assets = true;
        assets
    } else if !in_repo.is_empty() {
        in_repo
    } else {
        built
    };
    let known = known_repo(&repo.url);
    let picks: Vec<PathBuf> = match &known {
        Some(k) => {
            let kept: Vec<PathBuf> = picks
                .iter()
                .filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().to_ascii_lowercase().contains(k.keep_name)))
                .cloned()
                .collect();
            // Should the repo stop using the name, keep everything rather than nothing.
            if kept.is_empty() { picks } else { kept }
        }
        None => picks,
    };
    repo.about = known.map(|k| k.about.to_string());
    repo.has_sources = builder_config(&source_root).is_some() || !find_sources(&source_root).is_empty();
    repo.families = family_names(&picks);
    repo.fonts = materialize(Path::new(&repo.fonts_dir), &picks)?;
    Ok(())
}

fn local_status(repo: &mut Repo) {
    let Some(local) = repo.local.clone() else { return };
    let dir = PathBuf::from(local);
    repo.branch = git(Some(&dir), &["rev-parse", "--abbrev-ref", "HEAD"]).ok();
    repo.rev = git(Some(&dir), &["rev-parse", "--short=10", "HEAD"]).ok();
    repo.ref_name = repo.branch.clone();
    repo.dirty = git(Some(&dir), &["status", "--porcelain"])
        .map(|s| s.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);
}

/// First half of adding a repo: decide its id and folder. No network.
pub fn plan_add(state: &AppState, url: &str, pin: Option<String>, track: &str, build: bool) -> Result<Repo, String> {
    let parsed = parse_url(url)?;
    if state.repos.iter().any(|r| r.url == parsed.url) {
        return Err("that repository is already followed".into());
    }
    let id = unique_id(&parsed.id, &state.repos);
    Ok(Repo {
        fonts_dir: fonts_dir_for(&id).to_string_lossy().into_owned(),
        id,
        url: parsed.url,
        pin: pin.filter(|p| !p.trim().is_empty()),
        track: if track == "branch" { "branch".into() } else { "releases".into() },
        build,
        ..Repo::default()
    })
}

/// Brings a followed repo to its target ref and refreshes its fonts. Network.
pub async fn sync_remote(mut repo: Repo, keep_static: bool) -> Repo {
    let outcome: Result<(), String> = async {
        let url = repo.url.clone();
        let refs = tauri::async_runtime::spawn_blocking(move || ls_remote(&url))
            .await
            .map_err(|e| e.to_string())??;
        let target = resolve_target(repo.pin.as_deref(), &repo.track, &refs)?;
        let newest = resolve_target(None, &repo.track, &refs)?;
        repo.latest = Some(newest.name.clone());
        repo.latest_rev = newest.sha.clone();
        let (id, url) = (repo.id.clone(), repo.url.clone());
        let t = target.clone();
        let rev = tauri::async_runtime::spawn_blocking(move || fetch_checkout(&id, &url, &t))
            .await
            .map_err(|e| e.to_string())??;
        let assets = data_dir(&repo.id).join("assets");
        let is_tag = target.fetch.starts_with("refs/tags/");
        let marker = assets.join(".tag");
        if is_tag {
            if fs::read_to_string(&marker).ok().as_deref() != Some(target.name.as_str()) {
                if let Some((owner, name)) = parse_url(&repo.url).ok().and_then(|p| p.github) {
                    let got = fetch_release_assets(&owner, &name, &target.name, &assets).await.unwrap_or(0);
                    if got > 0 {
                        let _ = fs::write(&marker, &target.name);
                    } else {
                        let _ = fs::remove_dir_all(&assets);
                    }
                }
            }
        } else {
            let _ = fs::remove_dir_all(&assets);
        }
        if repo.rev.as_deref() != Some(rev.as_str()) {
            // an old build belongs to the old revision
            let _ = fs::remove_dir_all(data_dir(&repo.id).join("build"));
        }
        repo.rev = Some(rev);
        repo.ref_name = Some(target.name);
        repo.update_available = false;
        let mut r = repo.clone();
        repo = tauri::async_runtime::spawn_blocking(move || refresh_fonts(&mut r, keep_static).map(|_| r))
            .await
            .map_err(|e| e.to_string())??;
        Ok(())
    }
    .await;
    repo.checked_at = now();
    repo.error = outcome.err();
    repo
}

/// Looks for something newer without changing anything on disk.
pub fn check(mut repo: Repo) -> Repo {
    if repo.local.is_some() {
        local_status(&mut repo);
        return repo;
    }
    match ls_remote(&repo.url).and_then(|refs| resolve_target(None, &repo.track, &refs)) {
        Ok(newest) => {
            let on_latest = if newest.fetch.starts_with("refs/tags/") {
                repo.ref_name.as_deref() == Some(newest.name.as_str())
            } else {
                match (&newest.sha, &repo.rev) {
                    (Some(sha), Some(rev)) => sha.starts_with(rev.as_str()),
                    _ => false,
                }
            };
            repo.latest = Some(newest.name);
            repo.latest_rev = newest.sha;
            repo.update_available = !on_latest;
            repo.error = None;
        }
        Err(e) => repo.error = Some(e),
    }
    repo.checked_at = now();
    repo
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefList {
    pub tags: Vec<String>,
    pub branches: Vec<String>,
    pub commits: Vec<(String, String)>,
}

pub fn list_refs(repo: &Repo) -> Result<RefList, String> {
    if let Some(local) = &repo.local {
        let dir = PathBuf::from(local);
        let mut tags: Vec<String> = git(Some(&dir), &["tag"])?.lines().map(str::to_owned).collect();
        tags.sort_by(|a, b| cmp_versions(b, a));
        return Ok(RefList {
            tags,
            branches: git(Some(&dir), &["branch", "--format=%(refname:short)"])?
                .lines()
                .map(str::to_owned)
                .collect(),
            commits: log(&dir, "HEAD"),
        });
    }
    let refs = ls_remote(&repo.url)?;
    let dir = checkout_dir(&repo.id);
    let commits = match &refs.head_branch {
        Some(branch) if dir.join(".git").exists() => {
            let spec = format!("refs/heads/{branch}");
            let _ = git(Some(&dir), &["fetch", "-q", "--depth", "30", "--no-tags", "origin", "--", &spec]);
            log(&dir, "FETCH_HEAD")
        }
        _ => Vec::new(),
    };
    Ok(RefList {
        tags: refs.tags.into_iter().map(|(n, _)| n).take(200).collect(),
        branches: refs.branches.into_iter().map(|(n, _)| n).take(100).collect(),
        commits,
    })
}

fn log(dir: &Path, from: &str) -> Vec<(String, String)> {
    git(Some(dir), &["log", "-n", "30", "--format=%h%x09%s", from])
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.split_once('\t').map(|(a, b)| (a.to_string(), b.chars().take(90).collect())))
        .collect()
}

pub fn plan_link(state: &AppState, path: &str) -> Result<Repo, String> {
    let dir = fs::canonicalize(path).map_err(|_| "that folder doesn't exist".to_string())?;
    if !dir.is_dir() {
        return Err("choose a folder".into());
    }
    let shown = dir.to_string_lossy().into_owned();
    if state.repos.iter().any(|r| r.local.as_deref() == Some(shown.as_str())) {
        return Err("that project is already linked".into());
    }
    let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let id = unique_id(&slug(&name), &state.repos);
    let url = git(Some(&dir), &["remote", "get-url", "origin"])
        .ok()
        .and_then(|u| parse_url(&u).ok())
        .map(|p| p.url)
        .unwrap_or_default();
    Ok(Repo {
        fonts_dir: fonts_dir_for(&id).to_string_lossy().into_owned(),
        id,
        url,
        local: Some(shown),
        track: "branch".into(),
        ..Repo::default()
    })
}

/// Applies `known_repo` rules to repos picked before the rule existed. Local files only.
pub fn apply_known_rules(repos: &mut [Repo], keep_static: bool) -> bool {
    let mut changed = false;
    for repo in repos.iter_mut().filter(|r| needs_known_rule(r)) {
        if refresh_fonts(repo, keep_static).is_ok() {
            changed = true;
        }
    }
    changed
}

pub fn refresh_local(mut repo: Repo, keep_static: bool) -> Repo {
    local_status(&mut repo);
    repo.error = refresh_fonts(&mut repo, keep_static).err();
    repo.checked_at = now();
    repo
}

/// Fingerprint of a local project's font files; a change means re-read it.
pub fn local_fingerprint(repo: &Repo) -> Option<String> {
    let root = PathBuf::from(repo.local.as_ref()?);
    let mut hasher = Sha256::new();
    let mut files = walk_fonts(&root);
    files.extend(walk_fonts(&data_dir(&repo.id).join("build")));
    files.sort();
    for file in files {
        let meta = fs::metadata(&file).ok()?;
        hasher.update(file.to_string_lossy().as_bytes());
        hasher.update(meta.len().to_le_bytes());
        hasher.update(format!("{:?}", meta.modified().ok()).as_bytes());
    }
    Some(hasher.finalize().iter().take(8).map(|b| format!("{b:02x}")).collect())
}

pub fn remove_files(repo: &Repo) {
    let fonts = PathBuf::from(&repo.fonts_dir);
    if fonts.starts_with(repos_root()) {
        let _ = fs::remove_dir_all(fonts);
    }
    let _ = fs::remove_dir_all(data_dir(&repo.id));
}

// ---------------------------------------------------------------- building from source

fn tools_dir() -> PathBuf {
    store::app_data_dir().join("BuildTools")
}

fn tool(name: &str) -> PathBuf {
    if cfg!(windows) {
        tools_dir().join("Scripts").join(format!("{name}.exe"))
    } else {
        tools_dir().join("bin").join(name)
    }
}

pub fn build_tools_ready() -> bool {
    tool("fontmake").is_file()
}

fn run_logged(mut cmd: Command, log: &mut String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    log.push_str(&String::from_utf8_lossy(&out.stdout));
    log.push_str(&String::from_utf8_lossy(&out.stderr));
    if out.status.success() {
        Ok(())
    } else {
        let tail: Vec<&str> = log.lines().rev().filter(|l| !l.trim().is_empty()).take(6).collect();
        Err(tail.into_iter().rev().collect::<Vec<_>>().join("\n"))
    }
}

/// Installs fontmake and gftools into a private Python environment.
pub fn build_tools_setup() -> Result<(), String> {
    let python = ["python3", "python"]
        .into_iter()
        .find(|p| Command::new(p).arg("--version").output().is_ok_and(|o| o.status.success()))
        .ok_or("Python 3 isn't installed on this computer. Install it from python.org, then try again.")?;
    let mut log = String::new();
    let dir = tools_dir();
    if !tool("pip").is_file() && !tool("pip3").is_file() {
        let mut venv = Command::new(python);
        venv.args(["-m", "venv"]).arg(&dir);
        run_logged(venv, &mut log)?;
    }
    let py = tool("python");
    let mut pip = Command::new(&py);
    pip.args(["-m", "pip", "install", "--upgrade", "--disable-pip-version-check", "fontmake", "gftools"]);
    run_logged(pip, &mut log)
}

/// Compiles a repo's sources into fonts. Returns the build log's tail.
pub fn build(repo: &Repo) -> Result<String, String> {
    if !build_tools_ready() {
        return Err("the build tools aren't set up yet".into());
    }
    let root = match &repo.local {
        Some(local) => PathBuf::from(local),
        None => checkout_dir(&repo.id),
    };
    let out = data_dir(&repo.id).join("build");
    let _ = fs::remove_dir_all(&out);
    fs::create_dir_all(&out).map_err(|e| e.to_string())?;
    let mut log = String::new();
    let bin = tool("fontmake").parent().map(Path::to_path_buf).unwrap_or_default();
    let path_env = std::env::join_paths(
        std::iter::once(bin).chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())),
    )
    .map_err(|e| e.to_string())?;

    let sources = find_sources(&root);
    let Some(source) = sources
        .iter()
        .find(|p| p.extension().is_some_and(|x| x == "designspace"))
        .or_else(|| sources.iter().find(|p| p.extension().is_some_and(|x| x == "glyphs" || x == "glyphspackage")))
        .or_else(|| sources.first())
    else {
        return Err("no font sources (.glyphs, .designspace or .ufo) were found in this repository".into());
    };
    let flag = match source.extension().and_then(|x| x.to_str()) {
        Some("designspace") => "-m",
        Some("ufo") => "-u",
        _ => "-g",
    };
    let single_ufo = flag == "-u";
    let mut attempts: Vec<Vec<&str>> = Vec::new();
    if !single_ufo {
        attempts.push(vec!["-o", "variable"]);
    }
    attempts.push(vec!["-o", "otf"]);
    let mut last = String::new();
    for extra in attempts {
        let mut cmd = Command::new(tool("fontmake"));
        cmd.current_dir(&root)
            .env("PATH", &path_env)
            .arg(flag)
            .arg(source)
            .args(&extra)
            .arg("--output-dir")
            .arg(&out);
        match run_logged(cmd, &mut log) {
            Ok(()) if !walk_fonts(&out).is_empty() => {
                return Ok(tail(&log));
            }
            Ok(()) => last = "the build finished but produced no fonts".into(),
            Err(e) => last = e,
        }
    }
    Err(last)
}

fn tail(log: &str) -> String {
    let lines: Vec<&str> = log.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(12)..].join("\n")
}

#[cfg(test)]
mod tests {

    #[test]
    fn sparse_exclude_covers_mac_icon_files() {
        assert!(windows_cant_hold("sources/Icon\r"));
        assert_eq!(sparse_exclude("sources/Icon\r"), "!/sources/Icon?");
    }

    use super::*;

    #[test]
    fn accepts_the_usual_repo_addresses() {
        let p = parse_url("https://github.com/rsms/inter.git").unwrap();
        assert_eq!(p.url, "https://github.com/rsms/inter");
        assert_eq!(p.id, "rsms-inter");
        assert_eq!(p.github, Some(("rsms".into(), "inter".into())));
        assert_eq!(parse_url("rsms/inter").unwrap().url, "https://github.com/rsms/inter");
        let ssh = parse_url("git@github.com:me/My-Font.git").unwrap();
        assert_eq!(ssh.url, "git@github.com:me/My-Font.git");
        assert_eq!(ssh.id, "me-my-font");
        let gl = parse_url("https://gitlab.com/group/sub/font/").unwrap();
        assert_eq!(gl.id, "sub-font");
        assert_eq!(gl.github, None);
    }

    #[test]
    fn every_address_in_the_bundled_list_is_accepted() {
        let list = include_str!("../../lists/use-modify.txt");
        let urls: Vec<&str> = list
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .filter_map(|l| l.split_whitespace().next())
            .collect();
        assert!(urls.len() > 80);
        let mut ids = HashSet::new();
        for url in urls {
            let parsed = parse_url(url).unwrap_or_else(|e| panic!("{url}: {e}"));
            assert_eq!(parsed.url, url);
            ids.insert(parsed.url);
        }
    }

    #[test]
    fn refuses_addresses_that_could_be_options_or_local_paths() {
        for bad in [
            "",
            "--upload-pack=touch /tmp/x",
            "-oProxyCommand=x",
            "file:///etc/passwd",
            "/home/me/repo",
            "ext::sh -c id",
            "https://github.com/a/b c",
            "https://github.com/a/--x",
            "http://github.com/a/b",
            "https://-evil/a/b",
        ] {
            assert!(parse_url(bad).is_err(), "{bad} should be refused");
        }
    }

    #[test]
    fn versions_sort_like_versions() {
        assert_eq!(cmp_versions("v4.10", "v4.9"), Ordering::Greater);
        assert_eq!(cmp_versions("v4.0", "v4.0-beta2"), Ordering::Greater);
        assert_eq!(cmp_versions("3.19", "v4.0"), Ordering::Less);
        assert_eq!(cmp_versions("v1.2", "1.2.0"), Ordering::Equal);
    }

    const LS: &str = "ref: refs/heads/main\tHEAD\n\
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\tHEAD\n\
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/heads/main\n\
bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/heads/dev\n\
1111111111111111111111111111111111111111\trefs/tags/v3.19\n\
2222222222222222222222222222222222222222\trefs/tags/v4.0\n\
3333333333333333333333333333333333333333\trefs/tags/v4.0^{}\n\
4444444444444444444444444444444444444444\trefs/tags/v4.1-beta1\n\
5555555555555555555555555555555555555555\trefs/tags/nightly\n";

    #[test]
    fn reads_remote_refs_and_finds_the_newest_release() {
        let refs = parse_ls_remote(LS);
        assert_eq!(refs.head_branch.as_deref(), Some("main"));
        assert_eq!(refs.branches.len(), 2);
        let latest = latest_release(&refs).unwrap();
        assert_eq!(latest.0, "v4.0");
        assert_eq!(latest.1, "3333333333333333333333333333333333333333");
    }

    #[test]
    fn target_follows_pin_then_release_then_branch() {
        let refs = parse_ls_remote(LS);
        let t = resolve_target(None, "releases", &refs).unwrap();
        assert_eq!((t.name.as_str(), t.fetch.as_str()), ("v4.0", "refs/tags/v4.0"));
        let t = resolve_target(None, "branch", &refs).unwrap();
        assert_eq!((t.name.as_str(), t.fetch.as_str()), ("main", "refs/heads/main"));
        let t = resolve_target(Some("v3.19"), "releases", &refs).unwrap();
        assert_eq!(t.fetch, "refs/tags/v3.19");
        let t = resolve_target(Some("dev"), "releases", &refs).unwrap();
        assert_eq!(t.fetch, "refs/heads/dev");
        let t = resolve_target(Some("abc1234"), "releases", &refs).unwrap();
        assert_eq!(t.fetch, "abc1234");
        assert!(resolve_target(Some("nope"), "releases", &refs).is_err());
        assert!(resolve_target(Some("--force"), "releases", &refs).is_err());
        let bare = parse_ls_remote("aaaa\tHEAD\naaaa\trefs/heads/master\n");
        assert_eq!(resolve_target(None, "releases", &bare).unwrap().name, "master");
    }

    #[test]
    fn release_assets_skip_sources_and_web_bundles() {
        assert!(wanted_asset("Inter-4.1.zip"));
        assert!(wanted_asset("Font-Regular.otf"));
        assert!(!wanted_asset("Font-source.zip"));
        assert!(!wanted_asset("font-webfonts.zip"));
        assert!(!wanted_asset("notes.txt"));
        assert_eq!(safe_name("../..\\x.zip"), "_.._x.zip");
    }

    #[test]
    fn release_downloads_stay_within_a_budget() {
        let mb = 1024 * 1024;
        assert_eq!(within_budget(&[10 * mb, 20 * mb]), vec![0, 1]);
        // an oversized package is skipped, later small ones still fit
        assert_eq!(within_budget(&[200 * mb, 5 * mb]), vec![1]);
        // the total is capped
        assert_eq!(within_budget(&[140 * mb, 140 * mb, 140 * mb, mb]), vec![0, 1, 3]);
        // and so is the count
        assert_eq!(within_budget(&[mb; 20]).len(), 6);
    }

    #[test]
    fn unzip_keeps_only_fonts_and_stays_inside_the_folder() {
        use std::io::Write;
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            zip.start_file("Font/static/A-Regular.otf", opts).unwrap();
            zip.write_all(b"otf").unwrap();
            zip.start_file("Font/README.txt", opts).unwrap();
            zip.write_all(b"hi").unwrap();
            zip.start_file("../../escape.ttf", opts).unwrap();
            zip.write_all(b"bad").unwrap();
            zip.finish().unwrap();
        }
        let dest = std::env::temp_dir().join(format!("typical-zip-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dest);
        let n = unzip_fonts(buf.get_ref(), &dest).unwrap();
        assert_eq!(n, 1);
        assert!(dest.join("Font/static/A-Regular.otf").is_file());
        assert!(!dest.join("Font/README.txt").exists());
        assert!(!dest.parent().unwrap().parent().unwrap().join("escape.ttf").exists());
        let _ = fs::remove_dir_all(&dest);
    }

    #[test]
    fn materialize_mirrors_the_picked_files() {
        let base = std::env::temp_dir().join(format!("typical-mat-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (src, dest) = (base.join("src"), base.join("dest"));
        fs::create_dir_all(src.join("a")).unwrap();
        fs::create_dir_all(src.join("b")).unwrap();
        fs::write(src.join("a/Font.ttf"), b"one").unwrap();
        fs::write(src.join("b/Font.ttf"), b"two").unwrap();
        fs::create_dir_all(&dest).unwrap();
        fs::write(dest.join("Stale.ttf"), b"old").unwrap();
        let n = materialize(&dest, &[src.join("a/Font.ttf"), src.join("b/Font.ttf")]).unwrap();
        assert_eq!(n, 2);
        assert!(!dest.join("Stale.ttf").exists());
        assert_eq!(fs::read(dest.join("Font.ttf")).unwrap(), b"one");
        assert_eq!(fs::read(dest.join("Font-2.ttf")).unwrap(), b"two");
        fs::write(src.join("a/Font.ttf"), b"new").unwrap();
        materialize(&dest, &[src.join("a/Font.ttf")]).unwrap();
        assert_eq!(fs::read(dest.join("Font.ttf")).unwrap(), b"new");
        assert!(!dest.join("Font-2.ttf").exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn spots_names_windows_cant_hold() {
        for bad in [
            "Utilities/Monoid-*.fea",
            "docs/partial-fonts/wght-300-800/Rec--MONO=1_wght=300:800.woff2",
            "a/con.txt", "aux", "dir./x.ttf", "x.ttf ", "a/.git/config", "A/.GIT./hooks/x", "git~1/config", "a/gitmod~1",
            "what?.otf", "a|b.ttf", "back\\slash.ttf",
        ] {
            assert!(windows_cant_hold(bad), "{bad}");
        }
        for fine in ["fonts/ttf/Monoid-Regular.ttf", ".gitignore", ".github/workflows/x.yml", "Console/a.otf", "sources/My Font.glyphs", "a~b.ttf"] {
            assert!(!windows_cant_hold(fine), "{fine}");
        }
    }

    #[test]
    fn sparse_rules_name_one_path_literally() {
        assert_eq!(sparse_exclude("Utilities/Monoid-*.fea"), "!/Utilities/Monoid-\\*.fea");
        assert_eq!(sparse_exclude("a b/[x]#!.ttf "), "!/a\\ b/\\[x\\]\\#\\!.ttf\\ ");
    }

    /// Talks to GitHub. Checks out a repo that has names Windows can't hold, the way Windows does.
    #[test]
    #[ignore]
    fn live_checkout_leaves_out_unholdable_names() {
        let dir = std::env::temp_dir().join(format!("typical-unholdable-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        git(Some(&dir), &["init", "-q"]).unwrap();
        git(Some(&dir), &["remote", "add", "origin", "--", "https://github.com/larsenwork/monoid"]).unwrap();
        git(Some(&dir), &["fetch", "-q", "--depth", "1", "--no-tags", "origin", "--", "refs/tags/0.61"]).unwrap();
        checkout(&dir, "FETCH_HEAD", true).unwrap();
        let mut left_out = 0;
        for path in git(Some(&dir), &["ls-tree", "-r", "-z", "--name-only", "HEAD"]).unwrap().split('\0') {
            if path.is_empty() {
                continue;
            }
            if windows_cant_hold(path) {
                left_out += 1;
                assert!(!dir.join(path).exists(), "{path} should be left out");
            } else {
                assert!(dir.join(path).exists(), "{path} should be there");
            }
        }
        println!("left out {left_out}; fonts found {}", walk_fonts(&dir).len());
        assert!(left_out > 0);
        // A second checkout over the same folder must still work.
        checkout(&dir, "FETCH_HEAD", true).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    /// Talks to GitHub; run with `cargo test live_ -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_follow_real_repos() {
        for (url, pin) in [
            ("googlefonts/RobotoMono", None),
            ("https://github.com/JetBrains/JetBrainsMono", Some("v2.242".to_string())),
        ] {
            let state = AppState::default();
            let mut planned = plan_add(&state, url, pin, "releases", false).unwrap();
            planned.id = format!("livetest-{}", planned.id);
            planned.fonts_dir = fonts_dir_for(&planned.id).to_string_lossy().into_owned();
            let repo = tauri::async_runtime::block_on(sync_remote(planned, false));
            println!(
                "{url}: ref={:?} rev={:?} latest={:?} fonts={} assets={} sources={} families={:?} err={:?}",
                repo.ref_name, repo.rev, repo.latest, repo.fonts, repo.from_release_assets, repo.has_sources, repo.families, repo.error
            );
            assert!(repo.error.is_none(), "{:?}", repo.error);
            assert!(repo.fonts > 0);
            let checked = check(repo.clone());
            println!("  update_available={} latest={:?}", checked.update_available, checked.latest);
            let refs = list_refs(&repo).unwrap();
            println!("  tags={:?} commits={}", &refs.tags[..refs.tags.len().min(4)], refs.commits.len());
            remove_files(&repo);
        }
    }
}
