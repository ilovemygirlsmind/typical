// Reads what the web app needs to know about a font file (family, style,
// weight, italic, variable) straight from its bytes, in the browser.

export interface FaceMeta {
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  variable: boolean;
  monospaced: boolean;
  classification: string;
  faceIndex: number;
}

type TableReader = (tag: string) => Promise<DataView | null>;

const tagAt = (v: DataView, o: number) =>
  String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

function sfntTables(view: DataView, offset: number): TableReader | null {
  if (offset + 12 > view.byteLength) return null;
  const magic = view.getUint32(offset);
  if (![0x00010000, 0x4f54544f, 0x74727565].includes(magic)) return null;
  const count = view.getUint16(offset + 4);
  const dir = new Map<string, [number, number]>();
  for (let i = 0; i < count; i++) {
    const rec = offset + 12 + i * 16;
    if (rec + 16 > view.byteLength) break;
    dir.set(tagAt(view, rec), [view.getUint32(rec + 8), view.getUint32(rec + 12)]);
  }
  return async (tag) => {
    const hit = dir.get(tag);
    if (!hit || hit[0] + hit[1] > view.byteLength) return null;
    return new DataView(view.buffer, view.byteOffset + hit[0], hit[1]);
  };
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function woffTables(view: DataView): TableReader | null {
  if (view.byteLength < 44 || view.getUint32(0) !== 0x774f4646) return null;
  const count = view.getUint16(12);
  const dir = new Map<string, [number, number, number]>();
  for (let i = 0; i < count; i++) {
    const rec = 44 + i * 20;
    if (rec + 20 > view.byteLength) break;
    dir.set(tagAt(view, rec), [view.getUint32(rec + 4), view.getUint32(rec + 8), view.getUint32(rec + 12)]);
  }
  return async (tag) => {
    const hit = dir.get(tag);
    if (!hit || hit[0] + hit[1] > view.byteLength) return null;
    const raw = new Uint8Array(view.buffer, view.byteOffset + hit[0], hit[1]);
    if (hit[1] === hit[2]) return new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    try {
      const out = await inflate(raw);
      return new DataView(out.buffer, out.byteOffset, out.byteLength);
    } catch {
      return null;
    }
  };
}

function decodeName(view: DataView, platform: number, offset: number, length: number): string {
  let out = "";
  if (platform === 1) {
    for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
  } else {
    for (let i = 0; i + 1 < length; i += 2) out += String.fromCharCode(view.getUint16(offset + i));
  }
  return out.trim();
}

function readNames(name: DataView): Map<number, string> {
  const best = new Map<number, [number, string]>();
  if (name.byteLength < 6) return new Map();
  const count = name.getUint16(2);
  const storage = name.getUint16(4);
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    if (rec + 12 > name.byteLength) break;
    const platform = name.getUint16(rec);
    const lang = name.getUint16(rec + 4);
    const id = name.getUint16(rec + 6);
    const length = name.getUint16(rec + 8);
    const offset = storage + name.getUint16(rec + 10);
    if (![1, 2, 4, 16, 17].includes(id) || offset + length > name.byteLength) continue;
    // Windows English first, then any Windows or Unicode name, then Mac Roman.
    const score = platform === 3 && lang === 0x409 ? 3 : platform === 3 || platform === 0 ? 2 : platform === 1 && lang === 0 ? 1 : 0;
    if (score === 0) continue;
    const text = decodeName(name, platform, offset, length);
    if (!text) continue;
    const cur = best.get(id);
    if (!cur || score > cur[0]) best.set(id, [score, text]);
  }
  return new Map([...best].map(([id, [, text]]) => [id, text]));
}

async function readFace(table: TableReader, faceIndex: number): Promise<FaceMeta | null> {
  const name = await table("name");
  if (!name) return null;
  const names = readNames(name);
  const family = names.get(16) ?? names.get(1);
  if (!family) return null;
  const style = names.get(17) ?? names.get(2) ?? "Regular";
  const os2 = await table("OS/2");
  const head = await table("head");
  const post = await table("post");
  const weight = os2 && os2.byteLength >= 6 ? os2.getUint16(4) : /bold/i.test(style) ? 700 : 400;
  const fsSelection = os2 && os2.byteLength >= 64 ? os2.getUint16(62) : 0;
  const macStyle = head && head.byteLength >= 46 ? head.getUint16(44) : 0;
  const italic = (fsSelection & 1) === 1 || (macStyle & 2) === 2 || /italic|oblique/i.test(style);
  const monospaced = post !== null && post.byteLength >= 16 && post.getUint32(12) !== 0;
  const familyClass = os2 && os2.byteLength >= 32 ? os2.getInt16(30) >> 8 : 0;
  const classification = monospaced
    ? "mono"
    : familyClass >= 1 && familyClass <= 7
      ? "serif"
      : familyClass === 8
        ? "sans"
        : familyClass === 10
          ? "script"
          : familyClass === 9 || familyClass === 12
            ? "display"
            : "unknown";
  return {
    family,
    style,
    weight: weight >= 1 && weight <= 1000 ? weight : 400,
    italic,
    variable: (await table("fvar")) !== null,
    monospaced,
    classification,
    faceIndex,
  };
}

function fromFileName(fileName: string): FaceMeta {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const [rawFamily, rawStyle] = stem.split(/-(?=[^-]*$)/);
  const spaced = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_]+/g, " ").trim();
  const style = rawStyle ? spaced(rawStyle.replace(/\[.*\]/, "")) || "Regular" : "Regular";
  return {
    family: spaced(rawFamily.replace(/\[.*\]/, "")) || stem,
    style,
    weight: /bold/i.test(style) ? 700 : /light/i.test(style) ? 300 : 400,
    italic: /italic|oblique/i.test(style),
    variable: /\[.*\]|variable|VF\b/.test(stem),
    monospaced: /mono/i.test(stem),
    classification: "unknown",
    faceIndex: 0,
  };
}

export const FONT_EXT = /\.(ttf|otf|ttc|otc|woff2?)$/i;

/** Every face in a font file. Falls back to the file name when the bytes can't be read (WOFF2). */
export async function readFontMeta(bytes: Uint8Array, fileName: string): Promise<FaceMeta[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const faces: FaceMeta[] = [];
  try {
    if (view.byteLength >= 12 && view.getUint32(0) === 0x74746366) {
      const count = Math.min(view.getUint32(8), 64);
      for (let i = 0; i < count; i++) {
        const table = sfntTables(view, view.getUint32(12 + i * 4));
        const face = table && (await readFace(table, i));
        if (face) faces.push(face);
      }
    } else {
      const table = sfntTables(view, 0) ?? woffTables(view);
      const face = table && (await readFace(table, 0));
      if (face) faces.push(face);
    }
  } catch {
    // fall through to the file name
  }
  return faces.length > 0 ? faces : [fromFileName(fileName)];
}
