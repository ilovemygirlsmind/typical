//! How far a line of text really reaches when set in a font at chosen variable-axis values.
//! A browser measures text at the font's default values only, so a card previewing a variable
//! font at other values (Fungal fully grown) asks here instead, from the font file itself.

use serde::Serialize;
use ttf_parser::{Face, OutlineBuilder, Tag};

/// Ink extent of a line, in ems from the baseline and from the pen's start.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extent {
    /// Highest ink above the baseline (positive up).
    pub top: f32,
    /// Lowest ink below the baseline (positive down).
    pub bottom: f32,
    /// Ink before the start of the line (positive left).
    pub left: f32,
    /// Ink past the end of the line, beyond its advance (positive right).
    pub right: f32,
    /// The line's advance width.
    pub width: f32,
    pub ascent: f32,
    pub descent: f32,
}

struct Bounds {
    min_x: f32,
    min_y: f32,
    max_x: f32,
    max_y: f32,
}

impl Bounds {
    fn add(&mut self, x: f32, y: f32) {
        self.min_x = self.min_x.min(x);
        self.min_y = self.min_y.min(y);
        self.max_x = self.max_x.max(x);
        self.max_y = self.max_y.max(y);
    }
}

/// Collects every point of an outline (control points included, which only errs a little wide).
impl OutlineBuilder for Bounds {
    fn move_to(&mut self, x: f32, y: f32) {
        self.add(x, y);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.add(x, y);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.add(x1, y1);
        self.add(x, y);
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.add(x1, y1);
        self.add(x2, y2);
        self.add(x, y);
    }
    fn close(&mut self) {}
}

pub fn measure(data: &[u8], face_index: u32, text: &str, axes: &[(String, f32)]) -> Result<Extent, String> {
    let mut face = Face::parse(data, face_index).map_err(|e| e.to_string())?;
    for (tag, value) in axes {
        let bytes = tag.as_bytes();
        if bytes.len() == 4 {
            let _ = face.set_variation(Tag::from_bytes(&[bytes[0], bytes[1], bytes[2], bytes[3]]), *value);
        }
    }
    let upm = face.units_per_em() as f32;
    let mut pen = 0.0f32;
    let mut ink = Bounds { min_x: f32::MAX, min_y: f32::MAX, max_x: f32::MIN, max_y: f32::MIN };
    for ch in text.chars() {
        let Some(id) = face.glyph_index(ch) else { continue };
        let mut glyph = Bounds { min_x: f32::MAX, min_y: f32::MAX, max_x: f32::MIN, max_y: f32::MIN };
        if face.outline_glyph(id, &mut glyph).is_some() {
            ink.add(pen + glyph.min_x, glyph.min_y);
            ink.add(pen + glyph.max_x, glyph.max_y);
        }
        pen += face.glyph_hor_advance(id).unwrap_or(0) as f32;
    }
    let em = |v: f32| v / upm;
    let ascent = em(face.ascender() as f32);
    let descent = em(-(face.descender() as f32));
    if ink.min_x > ink.max_x {
        return Ok(Extent { width: em(pen), ascent, descent, ..Extent::default() });
    }
    Ok(Extent {
        top: em(ink.max_y),
        bottom: em(-ink.min_y),
        left: em(-ink.min_x),
        right: em(ink.max_x - pen),
        width: em(pen),
        ascent,
        descent,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn variable_font() -> Option<Vec<u8>> {
        walkdir::WalkDir::new("/usr/share/fonts")
            .into_iter()
            .filter_map(|e| e.ok())
            .map(|e| e.into_path())
            .filter(|p| p.to_string_lossy().contains("wght") && p.extension().is_some_and(|e| e == "ttf"))
            .find_map(|p| std::fs::read(p).ok())
    }

    /// By hand: `TYPICAL_VF=<font> cargo test --lib -- ink_real --ignored --nocapture`.
    #[test]
    #[ignore]
    fn ink_real() {
        let Ok(path) = std::env::var("TYPICAL_VF") else { return };
        let data = std::fs::read(path).unwrap();
        for grow in [0.0, 250.0, 500.0, 1000.0] {
            let e = measure(&data, 0, "The quick brown fox jumps over the lazy dog", &[("grow".into(), grow)]).unwrap();
            println!("grow {grow}: {e:?}");
        }
    }

    #[test]
    fn a_heavier_setting_reaches_further_and_runs_wider() {
        let Some(data) = variable_font() else { return };
        let light = measure(&data, 0, "Hamburgefonstiv", &[("wght".into(), 100.0)]).unwrap();
        let heavy = measure(&data, 0, "Hamburgefonstiv", &[("wght".into(), 900.0)]).unwrap();
        assert!(heavy.width > light.width, "{heavy:?} vs {light:?}");
        assert!(light.top > 0.5 && light.top < 1.2);
        assert!(light.ascent > 0.5 && light.descent > 0.0);
        let none = measure(&data, 0, "   ", &[]).unwrap();
        assert_eq!((none.top, none.bottom), (0.0, 0.0));
    }
}
