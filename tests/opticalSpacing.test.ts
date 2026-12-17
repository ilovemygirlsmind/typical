import { test } from "node:test";
import assert from "node:assert/strict";
import { BASELINE, evenSpacing, type GlyphShape } from "../src/lib/opticalSpacing.ts";

// A glyph drawn as one box of ink from `l` to `r` (from its origin), `height` rows tall,
// optionally pulled in by `round` at its top and bottom rows (like an O).
function box(advance: number, l: number, r: number, height: number, round = 0): GlyphShape {
  const left: number[] = [];
  const right: number[] = [];
  for (let y = 0; y < BASELINE + 40; y++) {
    const inside = y > BASELINE - height && y <= BASELINE;
    const edge = Math.min(y - (BASELINE - height), BASELINE - y);
    const pull = round > 0 && edge < height / 4 ? round * (1 - edge / (height / 4)) : 0;
    left.push(inside ? l + pull : NaN);
    right.push(inside ? r - pull : NaN);
  }
  return { advance, left, right, top: height, ink: true };
}

const H = box(60, 8, 52, 70);
const n = box(50, 6, 44, 50);
const x = box(50, 4, 46, 50);
const refs = { H, n, x };

test("a lonely I in a monospace face is pulled in; H H opens only a touch", () => {
  const I = box(60, 28, 32, 70);
  const after = evenSpacing([H, H, I, H], refs);
  assert.ok(after[0] > 0 && after[0] < 0.03, "H H is the reference, opened slightly");
  assert.ok(after[1] < -0.05 && after[2] < -0.05, "the space around the I shrinks");
});

test("round letters come closer than straight ones", () => {
  const O = box(60, 8, 52, 70, 6);
  const after = evenSpacing([H, O, O, H], refs);
  assert.ok(after[1] < 0, "O O tightens");
});

test("spaces are left alone, and nothing collides", () => {
  const space: GlyphShape = { advance: 25, left: [], right: [], top: 0, ink: false };
  const after = evenSpacing([H, space, H], refs);
  assert.deepEqual(after, [0, 0, 0]);
  const wide = box(60, 0, 60, 70);
  const tight = evenSpacing([wide, wide], refs);
  assert.ok(tight[0] >= 0, "a pair with no white is not pushed together");
});
