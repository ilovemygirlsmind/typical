// "Even spacing" preview: respaces the sample from the letters' shapes rather than the font's own
// sidebearings and kerning, like a layout app's optical kerning. It shows how a font (a monospace
// or pixel face with a lonely I, a display face with loose kerning) would look set with evened-out
// gaps. It is a preview aid only: the font file is never changed.
//
// Model (the one type designers space by): each glyph is drawn once on a canvas and reduced to
// where its ink starts and ends on every pixel row. For a pair of neighbours, the white on each row
// of their shared zone is the distance between the left one's ink and the right one's ink, capped
// so a wide opening (the arms of T and L, an open c) counts as "a lot of white", not as a hole. The
// zone is the x-height for anything involving a small letter, and the cap height when both are
// capitals. Every pair is moved until its average white equals the font's own white between two
// n's (small letters) or two H's (capitals), the letters a font is spaced from, so round and open
// letters close up, straight ones open out, and the font keeps its own colour.

import { createElement, useMemo } from "react";

/** One glyph reduced to what spacing needs. Units are pixels at RASTER_SIZE. */
export interface GlyphShape {
  /** Advance width. */
  advance: number;
  /** Per raster row: where the ink starts and ends, from the glyph's origin; NaN for no ink. */
  left: number[];
  right: number[];
  /** How far the ink reaches above the baseline (0 when the glyph draws nothing). */
  top: number;
  /** False for a space or a character the font doesn't have. */
  ink: boolean;
}

export const RASTER_SIZE = 100;
/** The baseline's row in the raster. */
export const BASELINE = Math.round(RASTER_SIZE * 1.3);
/** White on one row counts up to this share of the x-height. */
const CAP = 0.6;
/** Where two letters come closest, they keep at least this share of the typical white. */
const KEEP = 0.45;
/** Opens every pair a little past the font's own n-n or H-H: matched exactly, a whole line
 *  read a touch tight. */
const LOOSEN = 1.1;
/** The furthest a pair may move, as a share of the size. */
const MAX_IN = 0.4;
const MAX_OUT = 0.6;

export const EMPTY_GLYPH: GlyphShape = { advance: 0, left: [], right: [], top: 0, ink: false };

/** The white between two glyphs on each row from `from` to `to`; NaN where either has no ink. */
function rowWhite(a: GlyphShape, b: GlyphShape, from: number, to: number): number[] {
  const out: number[] = [];
  for (let y = from; y <= to; y++) {
    const ra = a.right[y];
    const lb = b.left[y];
    out.push(ra === undefined || lb === undefined || Number.isNaN(ra) || Number.isNaN(lb) ? NaN : a.advance - ra + lb);
  }
  return out;
}

/** The white a reader sees: each row's white moved by `shift` and capped, averaged. A row one of
 *  the two has no ink on counts as fully open. */
function seen(rows: number[], shift: number, cap: number): number {
  if (rows.length === 0) return 0;
  let sum = 0;
  for (const v of rows) sum += Number.isNaN(v) ? cap : Math.min(cap, Math.max(0, v + shift));
  return sum / rows.length;
}

/** The font's H, n and x: tell capitals from small letters, and stand in for the typical white
 *  when the sample has too few pairs of a kind. */
export interface SpacingRefs {
  H?: GlyphShape | null;
  n?: GlyphShape | null;
  x?: GlyphShape | null;
}

/** Extra space after each glyph (in em) that evens the gaps; 0 for pairs that aren't two letters. */
export function evenSpacing(glyphs: readonly GlyphShape[], refs: SpacingRefs = {}, size = RASTER_SIZE): number[] {
  const after = glyphs.map(() => 0);
  const capH = refs.H?.ink ? refs.H.top : size * 0.7;
  const xh = refs.x?.ink ? refs.x.top : refs.n?.ink ? refs.n.top : size * 0.5;
  const cap = CAP * xh;
  const zone = (tall: boolean): [number, number] => [BASELINE - Math.round(tall ? capH : xh), BASELINE];
  const isTall = (g: GlyphShape) => g.top > (xh + capH) / 2;

  const pairs: { i: number; tall: boolean; rows: number[]; closest: number; white: number }[] = [];
  for (let i = 0; i + 1 < glyphs.length; i++) {
    const a = glyphs[i];
    const b = glyphs[i + 1];
    if (!a.ink || !b.ink) continue;
    const tall = isTall(a) && isTall(b);
    const [from, to] = zone(tall);
    const rows = rowWhite(a, b, from, to);
    if (rows.every(Number.isNaN)) continue;
    let closest = Infinity;
    for (const v of rowWhite(a, b, 0, Math.min(a.right.length, b.left.length) - 1)) {
      if (!Number.isNaN(v)) closest = Math.min(closest, v);
    }
    pairs.push({ i, tall, rows, closest, white: seen(rows, 0, cap) });
  }
  if (pairs.length === 0) return after;

  const median = (tall: boolean) => {
    const w = pairs.filter((p) => p.tall === tall).map((p) => p.white).sort((x, y) => x - y);
    return w.length >= 3 ? w[Math.floor(w.length / 2)] : null;
  };
  const refWhite = (g: GlyphShape | null | undefined, tall: boolean) => {
    if (!g?.ink) return null;
    const [from, to] = zone(tall);
    const rows = rowWhite(g, g, from, to);
    return rows.every(Number.isNaN) ? null : seen(rows, 0, cap);
  };
  // The font's own n-n and H-H, as a designer spaces from; the sample's median only stands in
  // when the font has no n or H (a sample's median is pulled loose by the very gaps being fixed).
  const loosen = (w: number | null) => (w === null ? null : w * LOOSEN);
  const capTarget = loosen(refWhite(refs.H, true) ?? median(true));
  const smallTarget = loosen(refWhite(refs.n, false) ?? median(false));

  for (const p of pairs) {
    const target = (p.tall ? capTarget : smallTarget) ?? capTarget ?? smallTarget;
    if (target === null) continue;
    // Search for the shift that gives the pair the typical white (seen() only grows with it).
    let lo = -MAX_IN * size;
    let hi = MAX_OUT * size;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) / 2;
      if (seen(p.rows, mid, cap) < target) lo = mid;
      else hi = mid;
    }
    // Wherever the two come closest (serifs, accents, descenders), keep some white.
    const floor = Number.isFinite(p.closest) ? KEEP * target - p.closest : -MAX_IN * size;
    after[p.i] = Math.max(lo, floor) / size;
  }
  return after;
}

const shapes = new Map<string, GlyphShape>();
let canvas: HTMLCanvasElement | undefined;

/** Draws one character and measures it. Cached per font and character. */
export function glyphShape(fontFamily: string, ch: string, italic: boolean): GlyphShape {
  const key = `${fontFamily}|${italic ? 1 : 0}|${ch}`;
  const hit = shapes.get(key);
  if (hit) return hit;
  const size = RASTER_SIZE;
  canvas ??= document.createElement("canvas");
  const w = size * 3;
  const h = size * 2;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return EMPTY_GLYPH;
  ctx.font = `${italic ? "italic " : ""}${size}px "${fontFamily}"`;
  ctx.textBaseline = "alphabetic";
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  const originX = size;
  ctx.fillText(ch, originX, BASELINE);
  const advance = ctx.measureText(ch).width;
  const data = ctx.getImageData(0, 0, w, h).data;
  const left: number[] = [];
  const right: number[] = [];
  let topRow = Infinity;
  for (let y = 0; y < h; y++) {
    let l = NaN;
    let r = NaN;
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 100) {
        if (Number.isNaN(l)) l = x;
        r = x + 1;
      }
    }
    left.push(Number.isNaN(l) ? NaN : l - originX);
    right.push(Number.isNaN(r) ? NaN : r - originX);
    if (!Number.isNaN(l) && y < topRow) topRow = y;
  }
  const ink = Number.isFinite(topRow);
  const shape: GlyphShape = { advance, left, right, top: ink ? BASELINE - topRow : 0, ink };
  if (shapes.size > 20000) shapes.clear();
  shapes.set(key, shape);
  return shape;
}

/** The sample split into characters with the extra space each needs after it, or null when off. */
export function useEvenSpacing(
  fontFamily: string | null,
  text: string,
  italic: boolean,
  on: boolean,
): { ch: string; after: number }[] | null {
  return useMemo(() => {
    if (!on || !fontFamily || !text) return null;
    const chars = Array.from(text);
    if (chars.length > 400) return null;
    const glyphs = chars.map((ch) => (/\s/.test(ch) ? EMPTY_GLYPH : glyphShape(fontFamily, ch, italic)));
    const after = evenSpacing(glyphs, {
      H: glyphShape(fontFamily, "H", italic),
      n: glyphShape(fontFamily, "n", italic),
      x: glyphShape(fontFamily, "x", italic),
    });
    return chars.map((ch, i) => ({ ch, after: after[i] }));
  }, [fontFamily, text, italic, on]);
}

/** Renders the spaced sample: one span per character, with its extra space as a margin. */
export function spacedText(runs: { ch: string; after: number }[] | null, text: string) {
  if (!runs) return text;
  return runs.map((r, i) =>
    r.after === 0 ? r.ch : createElement("span", { key: i, style: { marginRight: `${r.after.toFixed(4)}em` } }, r.ch),
  );
}
