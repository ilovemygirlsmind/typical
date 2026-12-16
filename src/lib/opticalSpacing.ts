// "Even spacing" preview: respaces the sample from the letters' shapes rather than the font's own
// sidebearings and kerning, like a layout app's optical kerning. It shows how a font (a monospace
// or pixel face with a lonely I, a display face with loose kerning) would look set with evened-out
// gaps. It is a preview aid only: the font file is never changed.
//
// Model: each glyph is drawn once on a canvas and reduced to its ink box plus, for every pixel row
// of a band from the cap height to the baseline, how far the ink sits in from the box's left and
// right edges (capped, so open shapes like L and T don't count as a hole). The white between two
// neighbours is the box gap plus the mean of those depths over the band. Every pair is moved so
// that its white matches the font's typical white (the median over the sample), so round and open
// letters come closer and straight ones move apart, while the overall colour stays the font's own.

import { createElement, useMemo } from "react";

/** One glyph reduced to what spacing needs. Units are pixels at RASTER_SIZE. */
export interface GlyphShape {
  /** Advance width. */
  advance: number;
  /** Ink box, from the glyph's origin. Null when the glyph draws nothing (a space, a gap). */
  inkLeft: number | null;
  inkRight: number | null;
  /** Per band row: how far in from the ink box the ink starts (capped at the depth limit), or
   *  NaN for a row the glyph has no ink in. Only rows both neighbours have ink in are compared,
   *  so a lowercase pair is judged on its x-height and a capital pair on its full height. */
  left: number[];
  right: number[];
}

export const RASTER_SIZE = 100;
/** How deep a counter or open side counts, as a share of the size. */
const DEPTH = 0.12;
/** The furthest any one pair may move, as a share of the size. */
const MAX_SHIFT = 0.25;
/** The least white kept where two letters face each other, as a share of the size. */
const MIN_GAP = 0.02;

/** The white between two glyphs, or null when they share no inked row. */
function pairWhite(a: GlyphShape, b: GlyphShape): { box: number; depth: number; closest: number } | null {
  if (a.inkLeft === null || a.inkRight === null || b.inkLeft === null || b.inkRight === null) return null;
  const box = a.advance - a.inkRight + b.inkLeft;
  const rows = Math.min(a.right.length, b.left.length);
  let sum = 0;
  let used = 0;
  let closest = Infinity;
  for (let r = 0; r < rows; r++) {
    const d = a.right[r] + b.left[r];
    if (Number.isNaN(d)) continue;
    sum += d;
    used++;
    closest = Math.min(closest, d);
  }
  return used === 0 ? null : { box, depth: sum / used, closest };
}

const inkRows = (g: GlyphShape) => g.left.filter((v) => !Number.isNaN(v)).length;

/** The font's H and n: tell capitals from small letters, and stand in for the typical gap
 *  when the sample has too few pairs of a kind. */
export interface SpacingRefs {
  H?: GlyphShape | null;
  n?: GlyphShape | null;
}

/** Extra space after each glyph (in em) that evens the gaps; 0 for pairs that aren't two letters. */
export function evenSpacing(glyphs: readonly GlyphShape[], size = RASTER_SIZE, refs: SpacingRefs = {}): number[] {
  const after = glyphs.map(() => 0);
  const pairs: { i: number; box: number; depth: number; closest: number; tall: boolean }[] = [];
  const capRows = refs.H ? inkRows(refs.H) : 0;
  for (let i = 0; i + 1 < glyphs.length; i++) {
    const w = pairWhite(glyphs[i], glyphs[i + 1]);
    if (!w) continue;
    // A pair of letters that both reach (most of) the cap height is spaced like H H.
    const tall = capRows > 0 && Math.min(inkRows(glyphs[i]), inkRows(glyphs[i + 1])) >= capRows * 0.8;
    pairs.push({ i, ...w, tall });
  }
  if (pairs.length === 0) return after;
  const whites = pairs.map((p) => p.box + p.depth).sort((x, y) => x - y);
  const median = whites[Math.floor(whites.length / 2)];
  const white = (g: GlyphShape | null | undefined) => {
    const w = g ? pairWhite(g, g) : null;
    return w ? w.box + w.depth : null;
  };
  // Each kind of pair keeps the font's own typical white for that kind (the median), so the
  // overall colour doesn't change; the reference letter only stands in when the sample has
  // too few pairs of that kind to judge.
  const kindMedian = (tall: boolean) => {
    const w = pairs.filter((p) => p.tall === tall).map((p) => p.box + p.depth).sort((x, y) => x - y);
    return w.length >= 3 ? w[Math.floor(w.length / 2)] : null;
  };
  const capTarget = kindMedian(true) ?? white(refs.H) ?? median;
  const smallTarget = kindMedian(false) ?? white(refs.n) ?? median;
  for (const p of pairs) {
    const target = p.tall ? capTarget : smallTarget;
    let box = target - p.depth;
    // Where the two come closest (serif to serif), keep at least half the typical white.
    box = Math.max(box, Math.max(size * MIN_GAP, target * 0.5) - p.closest);
    const shift = Math.max(-size * MAX_SHIFT, Math.min(size * MAX_SHIFT, box - p.box));
    after[p.i] = shift / size;
  }
  return after;
}

const shapes = new Map<string, GlyphShape>();
let canvas: HTMLCanvasElement | undefined;

/** Draws one character and measures it. Cached per font and character. */
export function glyphShape(fontFamily: string, ch: string, italic: boolean): GlyphShape | null {
  const key = `${fontFamily}|${italic ? 1 : 0}|${ch}`;
  const hit = shapes.get(key);
  if (hit) return hit;
  canvas ??= document.createElement("canvas");
  const size = RASTER_SIZE;
  const w = size * 3;
  const h = size * 2;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const font = `${italic ? "italic " : ""}${size}px "${fontFamily}"`;
  ctx.font = font;
  const originX = size;
  const baseline = Math.round(size * 1.3);
  // The band: from the cap height (an H's top, or 0.7 em) down to the baseline.
  const capTop = Math.round(ctx.measureText("H").actualBoundingBoxAscent) || Math.round(size * 0.7);
  const top = Math.max(0, baseline - capTop);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(ch, originX, baseline);
  const advance = ctx.measureText(ch).width;
  const data = ctx.getImageData(0, 0, w, h).data;
  const inked = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 96;
  // Ink box over the whole glyph, so accents and descenders can't collide either.
  let minX = Infinity;
  let maxX = -Infinity;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (inked(x, y)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
  const depth = size * DEPTH;
  let shape: GlyphShape;
  if (minX === Infinity) {
    shape = { advance, inkLeft: null, inkRight: null, left: [], right: [] };
  } else {
    const left: number[] = [];
    const right: number[] = [];
    for (let y = top; y <= baseline; y++) {
      let any = false;
      for (let x = minX; x <= maxX && !any; x++) any = inked(x, y);
      if (!any) {
        left.push(NaN);
        right.push(NaN);
        continue;
      }
      let l = depth;
      let r = depth;
      for (let x = minX; x <= maxX && x - minX < depth; x++)
        if (inked(x, y)) {
          l = x - minX;
          break;
        }
      for (let x = maxX; x >= minX && maxX - x < depth; x--)
        if (inked(x, y)) {
          r = maxX - x;
          break;
        }
      left.push(l);
      right.push(r);
    }
    shape = { advance, inkLeft: minX - originX, inkRight: maxX + 1 - originX, left, right };
  }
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
    const glyphs: GlyphShape[] = [];
    for (const ch of chars) {
      const g = /\s/.test(ch) ? null : glyphShape(fontFamily, ch, italic);
      glyphs.push(g ?? { advance: 0, inkLeft: null, inkRight: null, left: [], right: [] });
    }
    const after = evenSpacing(glyphs, RASTER_SIZE, {
      H: glyphShape(fontFamily, "H", italic),
      n: glyphShape(fontFamily, "n", italic),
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
