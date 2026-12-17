import { test } from "node:test";
import assert from "node:assert/strict";
import { inkOverflow } from "../src/lib/inkFit.ts";

const metrics = (over: Partial<Parameters<typeof inkOverflow>[0]>) => ({
  width: 100,
  actualBoundingBoxAscent: 18,
  actualBoundingBoxDescent: 4,
  actualBoundingBoxLeft: 0,
  actualBoundingBoxRight: 100,
  fontBoundingBoxAscent: 19,
  fontBoundingBoxDescent: 5,
  ...over,
});

test("ordinary text needs no extra room", () => {
  assert.deepEqual(inkOverflow(metrics({}), 24, 1.15), { top: 0, right: 0, bottom: 0, left: 0 });
});

test("glyphs taller than the line get room above and below", () => {
  const pad = inkOverflow(metrics({ actualBoundingBoxAscent: 28, actualBoundingBoxDescent: 11 }), 24, 1.15);
  assert.ok(pad.top >= 5);
  assert.ok(pad.bottom >= 3);
  assert.equal(pad.left, 0);
});

test("swashes past the start and end of the text get room on the sides", () => {
  const pad = inkOverflow(metrics({ actualBoundingBoxLeft: 7.2, actualBoundingBoxRight: 109 }), 48, 1.15);
  assert.equal(pad.left, 8);
  assert.equal(pad.right, 9);
});

test("older engines without font metrics still get a sensible answer", () => {
  const pad = inkOverflow(
    metrics({
      fontBoundingBoxAscent: undefined,
      fontBoundingBoxDescent: undefined,
      actualBoundingBoxAscent: 40,
    }),
    24,
    1.15,
  );
  assert.ok(pad.top > 0);
});

test("ink far outside the line is padded only up to a quarter of the size", () => {
  const pad = inkOverflow(
    { width: 500, actualBoundingBoxAscent: 140, actualBoundingBoxDescent: 120, actualBoundingBoxLeft: 60, actualBoundingBoxRight: 600, fontBoundingBoxAscent: 40, fontBoundingBoxDescent: 10 },
    48,
    1.15,
  );
  assert.deepEqual(pad, { top: 12, right: 12, bottom: 12, left: 12 });
});
