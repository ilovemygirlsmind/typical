import { test } from "node:test";
import assert from "node:assert/strict";
import { cardSettings, cleanAxes, describeAxes, extentPadding, parseVariation, variationCss, visibleExtent } from "../src/lib/cardAxes.ts";

const fungal = {
  isVariable: true,
  axes: [
    { tag: "THCK", min: 0, max: 1000, default: 0 },
    { tag: "grow", min: 0, max: 1000, default: 0 },
  ],
};

test("a card's axis values are held inside the font's range and defaults are left out", () => {
  assert.deepEqual(cardSettings(fungal, { grow: 1200, THCK: 0 }), { grow: 1000 });
  assert.equal(cardSettings(fungal, { wght: 700 }), null, "an axis the font hasn't is ignored");
  assert.equal(cardSettings({ isVariable: false, axes: [] }, { grow: 500 }), null);
  const vf = { isVariable: true, axes: [{ tag: "wght", min: 100, max: 900, default: 400 }, ...fungal.axes] };
  assert.deepEqual(cardSettings(vf, { grow: 500 }, { wght: 700 }), { wght: 700, grow: 500 }, "the preview weight fills in");
  assert.deepEqual(cardSettings(vf, { wght: 300 }, { wght: 700 }), { wght: 300 }, "the card's own value wins");
});

test("values read back from sync keep only real tags and numbers", () => {
  assert.deepEqual(cleanAxes({ grow: 1000, "bad tag": 2, wght: "700", THCK: Infinity }), { grow: 1000 });
  assert.equal(cleanAxes("nope"), null);
  assert.equal(cleanAxes({}), null);
});

test("values become CSS and back", () => {
  assert.equal(variationCss({ grow: 1000, THCK: 250.456 }), '"grow" 1000, "THCK" 250.46');
  assert.deepEqual(parseVariation('"wght" 700'), { wght: 700 });
  assert.equal(describeAxes({ grow: 1000, THCK: 300 }), "grow 1000 · THCK 300");
});

test("a fully grown Fungal gets room from its real outlines, up to 2.5 em a side", () => {
  // Measured from FungalVF.ttf: the sample line reaches 2.28 em up, 1.62 down, 1.26 left.
  const e = { top: 2.28, bottom: 1.62, left: 1.26, right: -0.09, ascent: 0.76, descent: 0.24 };
  const pad = extentPadding(e, 48, 1.15);
  assert.equal(pad.left, Math.ceil(1.26 * 48));
  assert.equal(pad.right, 0);
  assert.ok(pad.top > 60 && pad.top < 2.5 * 48);
  assert.ok(pad.bottom > 50);
  assert.equal(extentPadding({ ...e, top: 9 }, 48, 1.15).top, 120, "capped at 2.5 em");
});

test("only the letters that show count toward the room", () => {
  const e = {
    top: 2.28, bottom: 1.62, left: 1.26, right: 0, width: 22, ascent: 0.76, descent: 0.24,
    // T reaches far left; d (near the end) reaches far up.
    glyphs: [[0, -1.26, 2.1, -0.1, 1.1], [1, 0.9, 2.0, -0.3, 0.9], [20, 19.9, 21, -0.4, 2.28]],
  };
  const v = visibleExtent(e, 6);
  assert.equal(v.top, 1.1);
  assert.equal(v.bottom, 0.3);
  assert.equal(v.left, 1.26);
  assert.equal(visibleExtent(e, 30), e, "the whole line shows");
});
