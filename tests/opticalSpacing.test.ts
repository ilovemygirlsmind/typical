import { test } from "node:test";
import assert from "node:assert/strict";
import { evenSpacing, type GlyphShape } from "../src/lib/opticalSpacing.ts";

const rows = 10;
const box = (advance: number, l: number, r: number, depth = 0): GlyphShape => ({
  advance,
  inkLeft: l,
  inkRight: r,
  left: Array(rows).fill(depth),
  right: Array(rows).fill(depth),
});

test("a lonely I in a monospace face is pulled in, wide letters keep their gap", () => {
  // Monospace: every advance 60; H fills 10..50, I is a thin stem 28..32.
  const H = box(60, 10, 50);
  const I = box(60, 28, 32);
  const after = evenSpacing([H, H, H, I, H, H, H]);
  assert.equal(after[0], 0); // H H: the typical gap
  assert.ok(after[2] < 0 && after[3] < 0, "space around the I shrinks");
  assert.equal(after[5], 0);
});

test("round letters come closer than straight ones", () => {
  const H = box(60, 10, 50, 0);
  const O = box(60, 10, 50, 6); // ink sits further in, on average, at top and bottom
  const after = evenSpacing([H, H, H, O, O, H, H]);
  assert.ok(after[3] < 0, "O O tightens");
});

test("spaces and gaps are left alone, and nothing collides", () => {
  const H = box(60, 10, 50);
  const space: GlyphShape = { advance: 25, inkLeft: null, inkRight: null, left: [], right: [] };
  const after = evenSpacing([H, space, H, H]);
  assert.equal(after[0], 0);
  assert.equal(after[1], 0);
  const tight = evenSpacing([box(60, 0, 60), box(60, 0, 60), box(60, 25, 35)]);
  // the pair with no white at all may not be pushed together
  assert.ok(tight[0] >= 0);
});
