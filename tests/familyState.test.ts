import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bulkToggleTarget,
  familyActivation,
  formatLabel,
  pathsToToggle,
  previewFace,
  previewText,
  sortFormats,
  styleGroups,
} from "../src/lib/familyState.ts";
import type { FontFace } from "../src/lib/ipc.ts";
import { TEXT, library, of } from "./fixtures.ts";

test("a family is inactive, partly active or active", () => {
  const faces = of(library(), TEXT);
  assert.deepEqual(familyActivation(faces), { active: false, partial: false, activeCount: 0 });
  faces[0].active = true;
  assert.deepEqual(familyActivation(faces), { active: false, partial: true, activeCount: 1 });
  for (const f of faces) f.active = true;
  assert.deepEqual(familyActivation(faces), { active: true, partial: false, activeCount: 12 });
});

test("an empty family is not active", () => {
  assert.deepEqual(familyActivation([]), { active: false, partial: false, activeCount: 0 });
});

test("activating a partly active family sends only the missing files", () => {
  const faces = of(library(), TEXT);
  const regular = faces.find((f) => f.style === "Regular")!;
  regular.active = true;
  const paths = pathsToToggle(faces, true);
  assert.equal(paths.length, 11);
  assert.ok(!paths.includes(regular.path));
});

test("deactivating sends only the files that are on", () => {
  const faces = of(library(), TEXT);
  const regular = faces.find((f) => f.style === "Regular")!;
  regular.active = true;
  assert.deepEqual(pathsToToggle(faces, false), [regular.path]);
});

test("a collection file with several faces is sent once", () => {
  const faces = of(library(), TEXT).map((f) => ({ ...f, path: "/fonts/family.ttc" }));
  assert.deepEqual(pathsToToggle(faces, true), ["/fonts/family.ttc"]);
});

test("fonts the OS manages are never toggled", () => {
  const faces = of(library(), TEXT).map((f) => ({ ...f, deactivatable: false }));
  assert.deepEqual(pathsToToggle(faces, true), []);
});

const asFormat = (face: FontFace, format: FontFace["format"], installable = true): FontFace => ({
  ...face,
  id: face.id.replace(".otf", `.${format}`),
  path: face.path.replace(".otf", `.${format}`),
  format,
  installable,
  deactivatable: installable,
});

test("formats of the same style are one style, not several", () => {
  const otf = of(library(), TEXT);
  const regular = otf.find((f) => f.style === "Regular")!;
  const faces = [...otf, asFormat(regular, "ttf"), asFormat(regular, "woff2"), asFormat(regular, "woff")];
  const groups = styleGroups(faces);
  assert.equal(groups.length, 12);
  const reg = groups.find((g) => g.style === "Regular")!;
  assert.deepEqual(reg.formats, ["otf", "ttf", "woff2", "woff"]);
  assert.equal(reg.lead.format, "otf");
  assert.equal(groups[0].weight, 200);
});

test("web fonts the system can't install don't make a family partly active", () => {
  const otf = of(library(), TEXT).map((f) => ({ ...f, active: true }));
  const webOnly = asFormat(otf[0], "woff2", false);
  webOnly.active = false;
  const state = familyActivation([...otf, webOnly]);
  assert.deepEqual(state, { active: true, partial: false, activeCount: 12 });
  assert.ok(!pathsToToggle([...otf, webOnly], true).includes(webOnly.path));
});

test("a style that only exists as a web font is marked web only", () => {
  const face = asFormat(of(library(), TEXT)[0], "woff2", false);
  const [group] = styleGroups([face]);
  assert.ok(group.webOnly);
  assert.ok(!group.deactivatable);
  assert.equal(group.lead.format, "woff2");
});

test("an installable copy leads a style before an uninstallable one", () => {
  const face = of(library(), TEXT)[0];
  const [group] = styleGroups([asFormat(face, "woff2", false), asFormat(face, "ttf")]);
  assert.equal(group.lead.format, "ttf");
  assert.ok(!group.webOnly);
});

const state = (active: boolean, partial = false, deactivatable = true) => ({ active, partial, deactivatable });

test("space on a selection turns everything off when any of it is on", () => {
  assert.equal(bulkToggleTarget([state(true), state(false), state(true)]), false);
  assert.equal(bulkToggleTarget([state(false), state(false, true)]), false);
});

test("space on a selection turns everything on when all of it is off", () => {
  assert.equal(bulkToggleTarget([state(false), state(false)]), true);
});

test("fonts the OS manages do not decide what space does", () => {
  assert.equal(bulkToggleTarget([state(true, false, false), state(false)]), true);
  assert.equal(bulkToggleTarget([state(true, false, false)]), null);
  assert.equal(bulkToggleTarget([]), null);
});

test("installable formats come before web formats", () => {
  assert.deepEqual(sortFormats(["woff", "ttf"]), ["ttf", "woff"]);
  assert.deepEqual(sortFormats(["woff", "woff2", "ttf", "otf"]), ["otf", "ttf", "woff2", "woff"]);
});

test("a family label names every format, up to the limit", () => {
  assert.equal(formatLabel(["ttf"]), "TTF");
  assert.equal(formatLabel(["ttf", "woff"]), "TTF · WOFF");
  assert.equal(formatLabel(["otf", "ttf", "woff2", "woff"]), "OTF · TTF · WOFF2 +1");
  assert.equal(formatLabel(["otf", "ttf", "woff2"], 2), "OTF · TTF +1");
});

test("previews use the sample text, or the name when it is empty", () => {
  assert.equal(previewText("  Hamburg ", "Lato", false), "Hamburg");
  assert.equal(previewText("   ", "Lato", false), "Lato");
});

test("uppercase previews change the text, not the sample", () => {
  assert.equal(previewText("Hamburg", "Lato", true), "HAMBURG");
  assert.equal(previewText("", "Lato", true), "LATO");
});

test("switching on a family with a variable and a static copy of a style uses the variable one", () => {
  const base = of(library(), TEXT)[4]; // Regular
  const stat: FontFace = { ...base, path: "/f/AMONO-regular.otf", id: "/f/AMONO-regular.otf#0", postscriptName: "AMONO-regular" };
  const vf = (style: string, ps: string): FontFace => ({ ...base, path: "/f/AMONOVF.ttf", id: `/f/AMONOVF.ttf#${ps}`, style, postscriptName: ps, isVariable: true, format: "ttf" });
  const faces = [stat, vf("Regular", "AMONO-regular"), vf("Black", "AMONO-black")];
  assert.deepEqual(pathsToToggle(faces, true), ["/f/AMONOVF.ttf"]);
  // switching off takes both, in case the static one was switched on by hand
  for (const f of faces) f.active = true;
  assert.deepEqual(pathsToToggle(faces, false), ["/f/AMONO-regular.otf", "/f/AMONOVF.ttf"]);
  // a static file with a style the variable one lacks is still switched on
  const extra: FontFace = { ...stat, path: "/f/AMONO-outline.otf", id: "x", style: "Outline", postscriptName: "AMONO-outline", active: false };
  for (const f of faces) f.active = false;
  assert.deepEqual(pathsToToggle([...faces, extra], true), ["/f/AMONOVF.ttf", "/f/AMONO-outline.otf"]);
});

test("previews pick the weight asked for, the nearest one, or a variable font's own axis", () => {
  const f = (style: string, weight: number, extra: Partial<FontFace> = {}) =>
    ({ style, weight, italic: false, isVariable: false, axes: [], ...extra }) as unknown as FontFace;
  const statics = [f("Light", 300), f("Regular", 400), f("Bold Italic", 700, { italic: true }), f("Semibold", 600), f("ExtraBold", 800)];
  assert.equal(previewFace(statics, null).face.style, "Regular");
  assert.equal(previewFace(statics, 400).face.style, "Regular");
  assert.equal(previewFace(statics, 300).face.style, "Light");
  assert.equal(previewFace(statics, 100).face.style, "Light", "nearest lighter");
  assert.equal(previewFace(statics, 700).face.style, "ExtraBold", "upright first, leaning heavier on a tie");
  assert.equal(previewFace(statics, 900).face.style, "ExtraBold");

  const vf = [f("Regular", 400, { isVariable: true, axes: [{ tag: "wght", min: 200, max: 800, default: 400 }] })];
  assert.deepEqual(previewFace(vf, 700), { face: vf[0], variation: '"wght" 700' });
  assert.deepEqual(previewFace(vf, 100), { face: vf[0], variation: '"wght" 200' }, "held inside the axis");

  const single = [f("Regular", 400)];
  assert.deepEqual(previewFace(single, 900), { face: single[0] }, "never a faked weight");
});
