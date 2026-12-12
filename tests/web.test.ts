import { test } from "node:test";
import assert from "node:assert/strict";
import { readFontMeta } from "../web/src/fontmeta.ts";
import { Library, coverFace, groupFamilies, safeFileName, type KV } from "../web/src/library.ts";
import { MemoryFS, bytesOf, text } from "../web/src/remote.ts";
import { headerJson, normalizeRoot } from "../web/src/dropbox.ts";

// Builds a minimal but well-formed font file holding just the tables the reader looks at.
function fakeFont(opts: { family: string; style: string; weight: number; italic?: boolean; variable?: boolean; typoFamily?: string }) {
  const u16 = (s: string) => {
    const b = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) new DataView(b.buffer).setUint16(i * 2, s.charCodeAt(i));
    return b;
  };
  const records: [number, Uint8Array][] = [
    [1, u16(opts.family)],
    [2, u16(opts.style)],
  ];
  if (opts.typoFamily) records.push([16, u16(opts.typoFamily)], [17, u16(opts.style)]);
  const strings = records.map((r) => r[1]);
  const nameLen = 6 + records.length * 12 + strings.reduce((n, s) => n + s.length, 0);
  const name = new DataView(new ArrayBuffer(nameLen));
  name.setUint16(2, records.length);
  name.setUint16(4, 6 + records.length * 12);
  let so = 0;
  records.forEach(([id, bytes], i) => {
    const r = 6 + i * 12;
    name.setUint16(r, 3);
    name.setUint16(r + 2, 1);
    name.setUint16(r + 4, 0x409);
    name.setUint16(r + 6, id);
    name.setUint16(r + 8, bytes.length);
    name.setUint16(r + 10, so);
    new Uint8Array(name.buffer).set(bytes, 6 + records.length * 12 + so);
    so += bytes.length;
  });
  const os2 = new DataView(new ArrayBuffer(96));
  os2.setUint16(4, opts.weight);
  os2.setInt16(30, 8 << 8);
  os2.setUint16(62, opts.italic ? 1 : 0);
  const tables: [string, Uint8Array][] = [
    ["OS/2", new Uint8Array(os2.buffer)],
    ["name", new Uint8Array(name.buffer)],
  ];
  if (opts.variable) tables.push(["fvar", new Uint8Array(16)]);
  tables.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const head = 12 + tables.length * 16;
  const total = head + tables.reduce((n, t) => n + t[1].length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x00010000);
  v.setUint16(4, tables.length);
  let off = head;
  tables.forEach(([tag, bytes], i) => {
    const r = 12 + i * 16;
    for (let c = 0; c < 4; c++) v.setUint8(r + c, tag.charCodeAt(c));
    v.setUint32(r + 8, off);
    v.setUint32(r + 12, bytes.length);
    out.set(bytes, off);
    off += bytes.length;
  });
  return out;
}

const kv = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};

test("family, style, weight, italic and variable are read from the font itself", async () => {
  const [a] = await readFontMeta(fakeFont({ family: "Lato", style: "Bold Italic", weight: 700, italic: true }), "x.ttf");
  assert.deepEqual(
    [a.family, a.style, a.weight, a.italic, a.variable, a.classification],
    ["Lato", "Bold Italic", 700, true, false, "sans"],
  );
  const [b] = await readFontMeta(
    fakeFont({ family: "Inter Light", typoFamily: "Inter", style: "Light", weight: 300, variable: true }),
    "x.ttf",
  );
  assert.deepEqual([b.family, b.weight, b.variable], ["Inter", 300, true]);
});

test("a file that can't be parsed is named after its file name", async () => {
  const [a] = await readFontMeta(new Uint8Array([1, 2, 3]), "SpaceGrotesk-BoldItalic.woff2");
  assert.deepEqual([a.family, a.style, a.weight, a.italic], ["Space Grotesk", "Bold Italic", 700, true]);
  const [b] = await readFontMeta(new Uint8Array(0), "Recursive[wght].ttf");
  assert.deepEqual([b.family, b.variable], ["Recursive", true]);
});

test("the library uses a desktop catalog and only parses files nobody has described", async () => {
  const fs = new MemoryFS();
  await fs.write("fonts/Lato/Lato-Regular.ttf", new Uint8Array(10)); // unparseable: the catalog must supply it
  await fs.write("fonts/New-Bold.ttf", fakeFont({ family: "New", style: "Bold", weight: 700 }));
  await fs.write("fonts/readme.txt", bytesOf("hi"));
  await fs.write(
    "catalog/desk01.json",
    bytesOf(
      JSON.stringify({
        app: "typecase-catalog",
        version: 1,
        device: "desk01",
        files: [
          {
            path: "Lato/Lato-Regular.ttf",
            size: 10,
            faces: [{ family: "Lato", style: "Regular", weight: 400, italic: false, variable: false, monospaced: false, classification: "sans", faceIndex: 0 }],
          },
        ],
      }),
    ),
  );
  const lib = new Library(fs, { id: "web001", name: "Browser" }, kv());
  await lib.loadFiles();
  const families = groupFamilies(lib.files);
  assert.deepEqual(families.map((f) => f.name), ["Lato", "New"]);
  const own = JSON.parse(text(await fs.read("catalog/web001.json")));
  assert.deepEqual(own.files.map((f: { path: string }) => f.path), ["New-Bold.ttf"]);
});

test("the browser and a desktop device sync both ways, removals included", async () => {
  const fs = new MemoryFS();
  const store = kv();
  // a desktop device has already synced a tag and a favorite
  const { syncStep, emptyCuration } = await import("../src/lib/sync/core.ts");
  const desk = { local: { ...emptyCuration(), tags: { Lato: ["client"] }, favorites: ["Lato"] }, base: null as null | Record<string, string> };
  const deskSync = async (now: number) => {
    const docs = [];
    for (const f of await fs.list("sync")) docs.push(JSON.parse(text(await fs.read(f.path))));
    const out = syncStep({ device: "desk01", name: "Mac", local: desk.local, base: desk.base, docs, now });
    desk.local = out.curation;
    desk.base = out.base;
    if (out.write) await fs.write("sync/desk01.json", bytesOf(JSON.stringify(out.doc)));
  };
  await deskSync(Date.now() - 5000);

  const web = new Library(fs, { id: "web001", name: "Browser" }, store);
  await web.sync();
  assert.deepEqual(web.curation.tags, { Lato: ["client"] });
  assert.deepEqual(web.devices.map((d) => d.name), ["Mac"]);

  web.edit((c) => {
    c.tags.Lato = ["client", "web-tag"];
    c.favorites = [];
    c.collections.Signage = ["Lato"];
  });
  await web.sync();
  await deskSync(Date.now() + 1000);
  assert.deepEqual(new Set(desk.local.tags.Lato), new Set(["client", "web-tag"]));
  assert.deepEqual(desk.local.favorites, []);
  assert.deepEqual(desk.local.collections, { Signage: ["Lato"] });

  // a new visit in the same browser starts from what it remembered and stays in step
  const again = new Library(fs, { id: "web001", name: "Browser" }, store);
  assert.deepEqual(again.curation.collections, { Signage: ["Lato"] });
  desk.local.collections = {};
  await deskSync(Date.now() + 2000);
  await again.sync();
  assert.deepEqual(again.curation.collections, {});
});

test("uploads land in fonts/, never overwrite, and can be removed", async () => {
  const fs = new MemoryFS();
  const lib = new Library(fs, { id: "web001", name: "Browser" }, kv());
  await lib.loadFiles();
  const bytes = fakeFont({ family: "Up", style: "Regular", weight: 400 });
  const a = await lib.upload("C:\\fonts\\Up-Regular.ttf", bytes);
  const b = await lib.upload("Up-Regular.ttf", bytes);
  assert.equal(a.path, "Up-Regular.ttf");
  assert.equal(b.path, "Up-Regular-2.ttf");
  assert.ok(fs.files.has("fonts/Up-Regular.ttf"));
  await assert.rejects(lib.upload("notes.txt", bytes));
  assert.equal(groupFamilies(lib.files)[0].faces.length, 2);
  await lib.removeFile("Up-Regular-2.ttf");
  assert.ok(!fs.files.has("fonts/Up-Regular-2.ttf"));
  assert.equal(lib.files.length, 1);
});

test("the card shows the upright regular, and file names are made safe", () => {
  const mk = (style: string, weight: number, italic: boolean) => ({
    path: `${style}.ttf`, size: 1, rev: "1",
    faces: [{ family: "F", style, weight, italic, variable: false, monospaced: false, classification: "sans", faceIndex: 0 }],
  });
  const [family] = groupFamilies([mk("Black", 900, false), mk("Italic", 400, true), mk("Regular", 400, false)]);
  assert.equal(coverFace(family).face.style, "Regular");
  assert.equal(safeFileName("../../etc/pass wd.ttf"), "pass wd.ttf");
  assert.equal(safeFileName("Récursive[wght].ttf"), "Récursive[wght].ttf");
});

test("Dropbox paths: header JSON stays ASCII and the root is normalised", () => {
  assert.equal(headerJson({ path: "/fonts/Récursive.ttf" }), '{"path":"/fonts/R\\u00e9cursive.ttf"}');
  assert.equal(normalizeRoot("Typecase/"), "/Typecase");
  assert.equal(normalizeRoot(" / "), "");
  assert.equal(normalizeRoot("/Apps//Typecase"), "/Apps/Typecase");
});
