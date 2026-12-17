import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adobeElsewhere,
  adobeFamilies,
  adobePage,
  cleanAdobeList,
  familyAdobe,
  osOnly,
  ownFaces,
  sameAdobeList,
} from "../src/lib/adobeFonts.ts";
import { parseDoc, syncStep, emptyCuration, type DeviceDoc } from "../src/lib/sync/core.ts";
import type { FontFace } from "../src/lib/ipc.ts";

const din = { url: "https://fonts.adobe.com/fonts/din-2014", allApps: false };

function face(family: string, style: string, extra: Partial<FontFace> = {}): FontFace {
  const path = extra.path ?? `/fonts/${family}-${style}.otf`;
  return {
    id: `${path}#0`,
    path,
    previewPath: null,
    faceIndex: 0,
    family,
    style,
    postscriptName: `${family.replace(/ /g, "")}-${style}`,
    foundry: null,
    license: null,
    licenseUrl: null,
    format: "otf",
    isVariable: false,
    axes: [],
    weight: 400,
    italic: false,
    monospaced: false,
    classification: "sans",
    scripts: [],
    features: [],
    glyphCount: 200,
    fileSize: 1000,
    source: "user",
    installable: true,
    deactivatable: true,
    active: true,
    ...extra,
  };
}
const adobeFace = (family: string, style: string, info = din) =>
  face(family, style, {
    path: `C:/Users/me/AppData/Roaming/Adobe/CoreSync/plugins/livetype/w/${family}-${style}`,
    source: "system",
    installable: false,
    deactivatable: false,
    adobe: info,
  });

test("a family knows whether all, some or none of it comes from Adobe Fonts", () => {
  assert.equal(familyAdobe([face("Lato", "Regular")]), null);
  assert.deepEqual(familyAdobe([adobeFace("DIN 2014", "Regular"), adobeFace("DIN 2014", "Bold")]), {
    partial: false,
    url: din.url,
    allApps: false,
  });
  const mixed = familyAdobe([face("Roboto", "Regular"), adobeFace("Roboto", "Regular", { url: "", allApps: true })]);
  assert.deepEqual(mixed, { partial: true, url: "", allApps: true });
});

test("only your own files are handed to export, editors and the cloud library", () => {
  const faces = [face("Roboto", "Regular"), adobeFace("Roboto", "Bold")];
  assert.deepEqual(ownFaces(faces).map((f) => f.style), ["Regular"]);
  assert.equal(ownFaces([adobeFace("DIN 2014", "Regular")]).length, 0);
});

test("Adobe's fonts are not counted as the operating system's", () => {
  assert.equal(osOnly([face("Arial", "Regular", { source: "system" })]), true);
  assert.equal(osOnly([adobeFace("DIN 2014", "Regular")]), false);
  assert.equal(osOnly([]), false);
});

test("a family's Adobe page is used only when it really is one", () => {
  assert.equal(adobePage("DIN 2014", din.url), din.url);
  assert.equal(adobePage("DIN 2014", ""), "https://fonts.adobe.com/search?query=DIN%202014");
  assert.equal(
    adobePage("Evil", "https://fonts.adobe.com.evil.example/fonts/x"),
    "https://fonts.adobe.com/search?query=Evil",
  );
  assert.equal(adobePage("Evil", "javascript:alert(1)"), "https://fonts.adobe.com/search?query=Evil");
});

test("the list for other computers has one row per Adobe family, by name", () => {
  const list = adobeFamilies([
    adobeFace("Pirulen", "Regular", { url: "https://fonts.adobe.com/fonts/pirulen", allApps: true }),
    adobeFace("DIN 2014", "Regular"),
    adobeFace("DIN 2014", "Bold"),
    face("Lato", "Regular"),
  ]);
  assert.deepEqual(list, [
    { name: "DIN 2014", url: din.url, styles: 2 },
    { name: "Pirulen", url: "https://fonts.adobe.com/fonts/pirulen", styles: 1 },
  ]);
});

test("a list read from a synced file keeps only what is well-formed", () => {
  const clean = cleanAdobeList([
    { name: "DIN 2014", url: din.url, styles: 2 },
    { name: "din 2014", url: din.url, styles: 9 },
    { name: "Odd", url: "http://elsewhere.example/x", styles: -3 },
    { name: "   " },
    { url: din.url },
    "nonsense",
    null,
  ]);
  assert.deepEqual(clean, [
    { name: "DIN 2014", url: din.url, styles: 2 },
    { name: "Odd", url: "", styles: 1 },
  ]);
  assert.deepEqual(cleanAdobeList("nope"), []);
});

test("families only other computers have are listed with where they are", () => {
  const lists = [
    { device: "a", name: "Work PC", families: [{ name: "DIN 2014", url: din.url, styles: 8 }, { name: "Roboto", url: "", styles: 4 }] },
    { device: "b", name: "Studio Mac", families: [{ name: "din 2014", url: "", styles: 2 }, { name: "Acumin Pro", url: "", styles: 3 }] },
  ];
  const out = adobeElsewhere(lists, ["Roboto", "Lato"]);
  assert.deepEqual(out, [
    { name: "Acumin Pro", url: "", styles: 3, on: ["Studio Mac"] },
    { name: "DIN 2014", url: din.url, styles: 8, on: ["Work PC", "Studio Mac"] },
  ]);
  assert.deepEqual(adobeElsewhere(lists, ["DIN 2014", "roboto", "Acumin Pro"]), []);
});

test("each computer's Adobe list rides in its own sync file and reaches the others", () => {
  const folder = new Map<string, DeviceDoc>();
  const step = (device: string, adobe?: { name: string; url: string; styles: number }[] | null) => {
    const out = syncStep({
      device,
      name: device,
      local: emptyCuration(),
      base: {},
      docs: [...folder.values()].map((d) => parseDoc(JSON.stringify(d)) as DeviceDoc),
      now: 1000,
      ...(adobe === undefined ? {} : { adobe }),
    });
    if (out.write) folder.set(device, out.doc);
    return out;
  };

  const work = [{ name: "DIN 2014", url: din.url, styles: 8 }];
  assert.equal(step("work", work).write, true);
  assert.equal(step("work", work).write, false, "an unchanged list isn't written again");

  const home = step("home", []);
  assert.deepEqual(home.adobeLists, [{ device: "work", name: "work", families: work }]);
  assert.deepEqual(step("work", work).adobeLists, [], "a computer with nothing switched on has nothing to list");

  // Not known yet (library still being read): the file keeps what it said.
  const midScan = step("work");
  assert.equal(midScan.write, false);
  assert.deepEqual(midScan.doc.adobe, work);

  // Switched off: the list is taken out of the file, and the others stop seeing it.
  const off = step("work", null);
  assert.equal(off.write, true);
  assert.equal("adobe" in off.doc, false);
  assert.deepEqual(step("home", []).adobeLists, []);

  // A computer on an older version has no list and is simply not in the picture.
  folder.set("old", { app: "typical-sync", version: 1, device: "old", name: "old", updatedAt: "", entries: {} });
  assert.deepEqual(step("home", []).adobeLists, []);
  assert.equal(sameAdobeList(undefined, undefined), true);
  assert.equal(sameAdobeList([], undefined), false);
});
