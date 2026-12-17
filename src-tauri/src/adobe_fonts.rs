//! Adobe Fonts, read where Creative Cloud keeps them.
//!
//! Creative Cloud stores the fonts a person has activated under
//! `<app data>/Adobe/CoreSync/plugins/livetype`. `c/entitlements.xml` lists them (name, family,
//! the family's page on fonts.adobe.com, whether every app or only Adobe's own can use the font)
//! and the files sit beside it under numeric names: `r` holds the ones installed for every app,
//! `w` the ones for Creative Cloud apps, `t` ones on their way to either; `e` holds encrypted
//! copies and is left alone. On macOS the folders are hidden (`.c`, `.r`, ...).
//!
//! Typical reads them in place, to list them and to draw previews, and does nothing else with
//! them: Adobe's licence doesn't allow taking the files out, so nothing here copies, moves,
//! exports or changes one, and `guard` lets the rest of the app refuse to.

use crate::font_types::{AdobeFace, FontFace, FontSource};
use crate::parser;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// Folders that hold usable font files, in the order they are tried.
const FONT_DIRS: &[&str] = &["r", ".r", "w", ".w", "t", ".t"];
const MANIFEST_DIRS: &[&str] = &["c", ".c"];
const MANIFEST: &str = "entitlements.xml";
/// How any path into Creative Cloud's font store reads, whatever the drive or user.
const MARKER: &str = "/adobe/coresync/plugins/livetype/";

/// One font in Creative Cloud's list.
#[derive(Debug, Clone, PartialEq)]
pub struct Entitlement {
    pub id: String,
    pub family: String,
    pub variation: String,
    pub family_url: String,
    pub all_apps: bool,
    /// Adobe has withdrawn it; the file may still be on disk but is no longer licensed.
    pub expired: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// Creative Cloud's font list was found on this computer.
    pub found: bool,
    pub fonts: usize,
    pub families: usize,
}

pub fn livetype_dir() -> Option<PathBuf> {
    let dir = dirs::config_dir()?.join("Adobe").join("CoreSync").join("plugins").join("livetype");
    dir.is_dir().then_some(dir)
}

fn manifest_path(dir: &Path) -> Option<PathBuf> {
    MANIFEST_DIRS.iter().map(|c| dir.join(c).join(MANIFEST)).find(|p| p.is_file())
}

/// True for any path inside Creative Cloud's font store.
pub fn is_adobe_path(path: &str) -> bool {
    let mut p = path.replace('\\', "/").to_lowercase();
    if !p.ends_with('/') {
        p.push('/');
    }
    p.contains(MARKER)
}

/// Refuses when any of `paths` is one of Creative Cloud's files. Called by everything that
/// copies, moves, exports, edits or switches font files.
pub fn guard<'a>(paths: impl IntoIterator<Item = &'a str>) -> Result<(), String> {
    if paths.into_iter().any(is_adobe_path) {
        return Err("Adobe Fonts stay where Creative Cloud keeps them; Typical only shows them".into());
    }
    Ok(())
}

/// True when a changed file means the Adobe list should be read again.
pub fn is_manifest(path: &Path) -> bool {
    path.file_name().is_some_and(|n| n == MANIFEST) && is_adobe_path(&path.to_string_lossy())
}

/// The folder to watch for changes to the list.
pub fn watch_dir() -> Option<PathBuf> {
    manifest_path(&livetype_dir()?)?.parent().map(Path::to_path_buf)
}

/// The folders previews are drawn from.
pub fn preview_dirs() -> Vec<PathBuf> {
    let Some(dir) = livetype_dir() else { return Vec::new() };
    FONT_DIRS.iter().map(|d| dir.join(d)).filter(|d| d.is_dir()).collect()
}

fn unescape(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        rest = &rest[amp..];
        let Some(end) = rest.find(';').filter(|&e| e <= 10) else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let name = &rest[1..end];
        let ch = match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => name
                .strip_prefix("#x")
                .or_else(|| name.strip_prefix("#X"))
                .map(|hex| u32::from_str_radix(hex, 16))
                .or_else(|| name.strip_prefix('#').map(|dec| dec.parse::<u32>()))
                .and_then(|n| n.ok())
                .and_then(char::from_u32),
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// The text of the first `<name>` element in `block` (attributes allowed, no nesting).
fn tag(block: &str, name: &str) -> Option<String> {
    let open = format!("<{name}");
    let close = format!("</{name}>");
    let mut from = 0;
    while let Some(at) = block[from..].find(&open) {
        let start = from + at + open.len();
        let after = block[start..].chars().next()?;
        if after == '>' || after.is_whitespace() {
            let body = start + block[start..].find('>')? + 1;
            let end = body + block[body..].find(&close)?;
            return Some(unescape(block[body..end].trim()));
        }
        from = start;
    }
    None
}

/// Reads Creative Cloud's list. The file is plain, regular XML, so it is read as text rather
/// than through an XML library.
pub fn parse_manifest(xml: &str) -> Vec<Entitlement> {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(at) = rest.find("<font>") {
        let block_start = at + "<font>".len();
        let Some(len) = rest[block_start..].find("</font>") else { break };
        let block = &rest[block_start..block_start + len];
        rest = &rest[block_start + len..];

        let Some(id) = tag(block, "id").filter(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric())) else {
            continue;
        };
        let Some(family) = tag(block, "familyName").filter(|f| !f.is_empty()) else { continue };
        out.push(Entitlement {
            id,
            family,
            variation: tag(block, "variationName").unwrap_or_default(),
            family_url: tag(block, "familyURL").filter(|u| u.starts_with("https://")).unwrap_or_default(),
            all_apps: tag(block, "installState").is_some_and(|s| s.eq_ignore_ascii_case("OS")),
            expired: tag(block, "expiredAt").is_some_and(|s| !s.is_empty()),
        });
    }
    out
}

fn is_sfnt(path: &Path) -> bool {
    use std::io::Read;
    let mut head = [0u8; 4];
    std::fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).is_ok()
        && matches!(&head, b"OTTO" | [0x00, 0x01, 0x00, 0x00] | b"true" | b"ttcf")
}

fn font_file(dir: &Path, id: &str) -> Option<PathBuf> {
    FONT_DIRS.iter().map(|d| dir.join(d).join(id)).find(|p| is_sfnt(p))
}

fn entitlements(dir: &Path) -> Vec<Entitlement> {
    let Some(path) = manifest_path(dir) else { return Vec::new() };
    let Ok(xml) = std::fs::read_to_string(path) else { return Vec::new() };
    parse_manifest(&xml).into_iter().filter(|e| !e.expired).collect()
}

fn scan_dir(dir: &Path) -> Vec<FontFace> {
    let mut faces = Vec::new();
    for e in entitlements(dir) {
        let Some(path) = font_file(dir, &e.id) else { continue };
        for mut face in parser::parse_font_file(&path, FontSource::System) {
            // Adobe's own names, so a family reads as it does on fonts.adobe.com and in the
            // list other computers are sent.
            face.family = e.family.clone();
            if !e.variation.is_empty() {
                face.style = e.variation.clone();
            }
            face.installable = false;
            face.deactivatable = false;
            face.active = true;
            face.adobe = Some(AdobeFace { url: e.family_url.clone(), all_apps: e.all_apps });
            faces.push(face);
        }
    }
    faces
}

/// Every Adobe font that is active on this computer, read in place.
pub fn scan() -> Vec<FontFace> {
    livetype_dir().map(|dir| scan_dir(&dir)).unwrap_or_default()
}

fn status_of(dir: &Path) -> Status {
    let list: Vec<Entitlement> = entitlements(dir).into_iter().filter(|e| font_file(dir, &e.id).is_some()).collect();
    let families: HashSet<&str> = list.iter().map(|e| e.family.as_str()).collect();
    Status { found: manifest_path(dir).is_some(), fonts: list.len(), families: families.len() }
}

pub fn status() -> Status {
    livetype_dir().map(|dir| status_of(&dir)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<typekitSyncState>
  <state>abc</state>
  <fonts type="array">
    <font>
      <url>https://api.typekit.com/desktop_v2/sync/X%40AdobeID/TkD-28908-f6</url>
      <id>28908</id>
      <properties>
        <fullName>Roboto Slab Regular</fullName>
        <familyName>Roboto Slab</familyName>
        <variationName>Regular</variationName>
        <familyURL>https://fonts.adobe.com/fonts/roboto-slab</familyURL>
        <sortOrder>800</sortOrder>
        <owner>Adobe Fonts</owner>
        <installState>CC</installState>
        <installStateUpdatedAt type="dateTime">2021-10-25T03:10:17Z</installStateUpdatedAt>
        <syncFontId>TkD-28908-f6</syncFontId>
        <familyWebId>xnwr</familyWebId>
        <fvd>n4</fvd>
        <isVariable>false</isVariable>
        <expiredAt></expiredAt>
      </properties>
    </font>
    <font>
      <id>421</id>
      <properties>
        <fullName>Pirulen Regular</fullName>
        <familyName>Pirulen</familyName>
        <variationName>Regular</variationName>
        <familyURL>https://fonts.adobe.com/fonts/pirulen</familyURL>
        <installState>OS</installState>
        <expiredAt></expiredAt>
      </properties>
    </font>
    <font>
      <id>28873</id>
      <properties>
        <fullName>Bungee Regular</fullName>
        <familyName>Bungee</familyName>
        <variationName>Regular</variationName>
        <familyURL>https://fonts.adobe.com/fonts/bungee</familyURL>
        <installState>CC</installState>
        <expiredAt>2026-09-19T00:15:10Z</expiredAt>
      </properties>
    </font>
    <font>
      <id>77</id>
      <properties>
        <fullName>Fish &amp; Chips Bold</fullName>
        <familyName>Fish &amp; Chips</familyName>
        <variationName>Bold</variationName>
        <familyURL>http://example.com/not-adobe</familyURL>
        <installState>CC</installState>
        <expiredAt/>
      </properties>
    </font>
    <font>
      <id>../../evil</id>
      <properties><familyName>Nope</familyName></properties>
    </font>
  </fonts>
</typekitSyncState>"#;

    #[test]
    fn reads_the_list_creative_cloud_writes() {
        let list = parse_manifest(SAMPLE);
        assert_eq!(list.len(), 4, "the entry whose id isn't a plain name is left out");
        assert_eq!(list[0].id, "28908");
        assert_eq!(list[0].family, "Roboto Slab");
        assert_eq!(list[0].variation, "Regular");
        assert_eq!(list[0].family_url, "https://fonts.adobe.com/fonts/roboto-slab");
        assert!(!list[0].all_apps);
        assert!(!list[0].expired);
        assert!(list[1].all_apps, "installState OS means every app can use it");
        assert!(list[2].expired);
        assert_eq!(list[3].family, "Fish & Chips");
        assert_eq!(list[3].family_url, "", "only https links are kept");
        assert!(!list[3].expired, "an empty expiredAt element is not an expiry");
    }

    #[test]
    fn knows_its_own_folder() {
        assert!(is_adobe_path(r"C:\Users\Me\AppData\Roaming\Adobe\CoreSync\plugins\livetype\r\421"));
        assert!(is_adobe_path("/Users/me/Library/Application Support/Adobe/CoreSync/plugins/livetype/.w/28908"));
        assert!(is_adobe_path(r"C:\Users\Me\AppData\Roaming\Adobe\CoreSync\plugins\livetype"));
        assert!(!is_adobe_path(r"C:\Users\Me\Dropbox\typical\fonts\Roboto Slab\RobotoSlab-Regular.ttf"));
        assert!(!is_adobe_path("/Users/me/Library/Fonts/AdobeClean-Regular.otf"));
        assert!(guard(["/a/b.otf", "/x/Adobe/CoreSync/plugins/livetype/r/1"]).is_err());
        assert!(guard(["/a/b.otf"]).is_ok());
        assert!(is_manifest(Path::new("/x/Adobe/CoreSync/plugins/livetype/c/entitlements.xml")));
        assert!(!is_manifest(Path::new("/x/somewhere/entitlements.xml")));
    }

    /// Run by hand against a real list: `TYPICAL_ADOBE_MANIFEST=<file> cargo test --lib -- real_list --ignored --nocapture`.
    #[test]
    #[ignore]
    fn real_list() {
        let Ok(path) = std::env::var("TYPICAL_ADOBE_MANIFEST") else { return };
        let list = parse_manifest(&std::fs::read_to_string(path).unwrap());
        let live: Vec<&Entitlement> = list.iter().filter(|e| !e.expired).collect();
        let families: HashSet<&str> = live.iter().map(|e| e.family.as_str()).collect();
        println!(
            "{} fonts listed, {} expired, {} families, {} for every app, {} without a page",
            list.len(),
            list.len() - live.len(),
            families.len(),
            live.iter().filter(|e| e.all_apps).count(),
            live.iter().filter(|e| e.family_url.is_empty()).count(),
        );
        assert!(!list.is_empty());
    }

    fn system_font() -> Option<PathBuf> {
        walkdir::WalkDir::new("/usr/share/fonts")
            .into_iter()
            .filter_map(|e| e.ok())
            .map(|e| e.into_path())
            .find(|p| p.extension().is_some_and(|e| e == "ttf" || e == "otf"))
    }

    #[test]
    fn lists_active_fonts_with_adobes_names_and_skips_expired_and_encrypted() {
        let Some(font) = system_font() else { return };
        let tmp = std::env::temp_dir().join(format!("typical-adobe-{}", std::process::id()));
        let dir = tmp.join("Adobe").join("CoreSync").join("plugins").join("livetype");
        for d in ["c", "r", "w", "e"] {
            std::fs::create_dir_all(dir.join(d)).unwrap();
        }
        std::fs::write(dir.join("c").join(MANIFEST), SAMPLE).unwrap();
        std::fs::copy(&font, dir.join("w").join("28908")).unwrap();
        std::fs::copy(&font, dir.join("r").join("421")).unwrap();
        std::fs::copy(&font, dir.join("w").join("28873")).unwrap(); // expired
        std::fs::write(dir.join("e").join("77"), b"\x5f\x9a\xda\x7e encrypted").unwrap();
        std::fs::write(dir.join("w").join("77"), b"not a font").unwrap();

        let faces = scan_dir(&dir);
        let mut names: Vec<(&str, &str)> = faces.iter().map(|f| (f.family.as_str(), f.style.as_str())).collect();
        names.sort();
        assert_eq!(names, vec![("Pirulen", "Regular"), ("Roboto Slab", "Regular")]);
        for f in &faces {
            assert_eq!(f.source, FontSource::System);
            assert!(!f.installable && !f.deactivatable && f.active);
            assert!(is_adobe_path(&f.path));
        }
        let pirulen = faces.iter().find(|f| f.family == "Pirulen").unwrap();
        assert_eq!(pirulen.adobe.as_ref().unwrap().url, "https://fonts.adobe.com/fonts/pirulen");
        assert!(pirulen.adobe.as_ref().unwrap().all_apps);
        assert!(pirulen.path.replace('\\', "/").ends_with("/r/421"));

        let st = status_of(&dir);
        assert!(st.found);
        assert_eq!((st.fonts, st.families), (2, 2));
        assert!(!status_of(&tmp).found);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
