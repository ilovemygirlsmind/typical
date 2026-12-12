// The web app's view of the shared library: which font files exist, what
// families they belong to, and the synced tags, collections, favorites, notes.

import {
  emptyCuration,
  fromFlat,
  parseDoc,
  syncStep,
  type Curation,
  type DeviceDoc,
  type Flat,
} from "../../src/lib/sync/core.ts";
import { FONT_EXT, readFontMeta, type FaceMeta } from "./fontmeta.ts";
import { bytesOf, text, type RemoteFS } from "./remote.ts";

export interface WebFile {
  /** Path below fonts/. */
  path: string;
  size: number;
  rev: string;
  faces: FaceMeta[];
}

export interface WebFace {
  file: WebFile;
  face: FaceMeta;
}

export interface WebFamily {
  name: string;
  faces: WebFace[];
  variable: boolean;
  classification: string;
}

export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Device {
  id: string;
  name: string;
}

interface CatalogFile {
  path: string;
  size: number;
  faces: FaceMeta[];
}

interface Catalog {
  app: "typecase-catalog";
  version: 1;
  device: string;
  files: CatalogFile[];
}

function parseCatalog(raw: string): Catalog | null {
  try {
    const c = JSON.parse(raw) as Partial<Catalog>;
    return c?.app === "typecase-catalog" && Array.isArray(c.files) ? (c as Catalog) : null;
  } catch {
    return null;
  }
}

export function groupFamilies(files: WebFile[]): WebFamily[] {
  const map = new Map<string, WebFace[]>();
  for (const file of files) {
    for (const face of file.faces) {
      const list = map.get(face.family) ?? [];
      list.push({ file, face });
      map.set(face.family, list);
    }
  }
  return [...map.entries()]
    .map(([name, faces]) => {
      faces.sort(
        (a, b) =>
          Number(a.face.italic) - Number(b.face.italic) ||
          a.face.weight - b.face.weight ||
          a.face.style.localeCompare(b.face.style),
      );
      return {
        name,
        faces,
        variable: faces.some((f) => f.face.variable),
        classification: faces.find((f) => f.face.classification !== "unknown")?.face.classification ?? "unknown",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The face that best stands for a family on its card: upright, closest to regular weight. */
export function coverFace(family: WebFamily): WebFace {
  return [...family.faces].sort(
    (a, b) =>
      Number(a.face.italic) - Number(b.face.italic) ||
      Number(b.face.variable) - Number(a.face.variable) ||
      Math.abs(a.face.weight - 400) - Math.abs(b.face.weight - 400),
  )[0];
}

export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "font";
  const cleaned = base.replace(/[^\p{L}\p{N}._ \-\[\],()+]/gu, "_").replace(/^\.+/, "");
  return cleaned || "font";
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

export class Library {
  fs: RemoteFS;
  device: Device;
  kv: KV;
  files: WebFile[] = [];
  curation: Curation = emptyCuration();
  devices: { id: string; name: string; updatedAt: string }[] = [];
  private docCache = new Map<string, DeviceDoc | null>();
  private otherCatalogs = new Map<string, CatalogFile>();
  private ownCatalogJson = "";
  private fontCache = new Map<string, Promise<Uint8Array>>();
  private syncing: Promise<void> | null = null;
  private queued = false;

  constructor(fs: RemoteFS, device: Device, kv: KV) {
    this.fs = fs;
    this.device = device;
    this.kv = kv;
    const base = this.base();
    if (base) this.curation = fromFlat(base);
  }

  private base(): Flat | null {
    try {
      const raw = this.kv.get("typecase.base");
      return raw ? (JSON.parse(raw) as Flat) : null;
    } catch {
      return null;
    }
  }

  /** Reads the list of fonts, using the catalogs so most files never need downloading. */
  async loadFiles(onProgress?: (done: number, total: number) => void): Promise<void> {
    const [fontFiles, catalogFiles] = await Promise.all([this.fs.list("fonts"), this.fs.list("catalog")]);
    const known = new Map<string, CatalogFile>();
    this.otherCatalogs.clear();
    let own: Catalog | null = null;
    await pool(catalogFiles.filter((f) => f.path.endsWith(".json")), 4, async (f) => {
      const cat = parseCatalog(text(await this.fs.read(f.path)));
      if (!cat) return;
      if (cat.device === this.device.id) own = cat;
      else for (const file of cat.files) this.otherCatalogs.set(`${file.path}\n${file.size}`, file);
    });
    for (const [k, v] of this.otherCatalogs) known.set(k, v);
    for (const file of (own as Catalog | null)?.files ?? []) known.set(`${file.path}\n${file.size}`, file);

    const fonts = fontFiles
      .map((f) => ({ ...f, path: f.path.replace(/^fonts\//, "") }))
      .filter((f) => FONT_EXT.test(f.path));
    const out: WebFile[] = [];
    const unknown: typeof fonts = [];
    for (const f of fonts) {
      const hit = known.get(`${f.path}\n${f.size}`);
      if (hit) out.push({ ...f, faces: hit.faces });
      else unknown.push(f);
    }
    let done = 0;
    onProgress?.(0, unknown.length);
    await pool(unknown, 4, async (f) => {
      try {
        const bytes = await this.fontBytes(f);
        out.push({ ...f, faces: await readFontMeta(bytes, f.path.split("/").pop() ?? f.path) });
      } catch {
        // a file that can't be read is left out rather than stopping the load
      }
      onProgress?.(++done, unknown.length);
    });
    out.sort((a, b) => a.path.localeCompare(b.path));
    this.files = out;
    await this.saveCatalog();
  }

  /** Records what only this browser has worked out, so the next visit is quick. */
  private async saveCatalog(): Promise<void> {
    const mine = this.files
      .filter((f) => !this.otherCatalogs.has(`${f.path}\n${f.size}`))
      .map((f) => ({ path: f.path, size: f.size, faces: f.faces }));
    const json = JSON.stringify({ app: "typecase-catalog", version: 1, device: this.device.id, files: mine });
    if (json === this.ownCatalogJson) return;
    const path = `catalog/${this.device.id}.json`;
    if (mine.length === 0 && this.ownCatalogJson === "") {
      this.ownCatalogJson = json;
      return;
    }
    await this.fs.write(path, bytesOf(json));
    this.ownCatalogJson = json;
  }

  fontBytes(file: { path: string; rev: string }): Promise<Uint8Array> {
    const key = `${file.path}\n${file.rev}`;
    let hit = this.fontCache.get(key);
    if (!hit) {
      hit = this.fs.read(`fonts/${file.path}`);
      this.fontCache.set(key, hit);
      hit.catch(() => this.fontCache.delete(key));
    }
    return hit;
  }

  /** Merges with the other devices. Safe to call often; calls made meanwhile are folded into one more run. */
  sync(): Promise<void> {
    if (this.syncing) {
      this.queued = true;
      return this.syncing;
    }
    this.syncing = this.syncOnce().finally(() => {
      this.syncing = null;
      if (this.queued) {
        this.queued = false;
        void this.sync();
      }
    });
    return this.syncing;
  }

  private async syncOnce(): Promise<void> {
    const listed = (await this.fs.list("sync")).filter(
      (f) => f.path.endsWith(".json") && !f.path.includes(" "),
    );
    const docs: DeviceDoc[] = [];
    await pool(listed, 4, async (f) => {
      const key = `${f.path}\n${f.rev}`;
      if (!this.docCache.has(key)) {
        this.docCache.set(key, parseDoc(text(await this.fs.read(f.path))));
      }
      const doc = this.docCache.get(key);
      if (doc) docs.push(doc);
    });
    const local = this.curation;
    const out = syncStep({
      device: this.device.id,
      name: this.device.name,
      local,
      base: this.base(),
      docs,
      now: Date.now(),
    });
    if (out.write) {
      const path = `sync/${this.device.id}.json`;
      const written = await this.fs.write(path, bytesOf(JSON.stringify(out.doc)));
      this.docCache.set(`${path}\n${written.rev}`, out.doc);
    }
    this.kv.set("typecase.base", JSON.stringify(out.base));
    // Edits made while this ran are kept: they differ from the new base and go out next time.
    if (this.curation === local) this.curation = out.curation;
    else this.queued = true;
    this.devices = docs
      .filter((d) => d.device !== this.device.id)
      .map((d) => ({ id: d.device, name: d.name, updatedAt: d.updatedAt }));
  }

  /** Changes the library; the caller follows up with sync(). */
  edit(change: (c: Curation) => void): void {
    const next = structuredClone(this.curation);
    change(next);
    this.curation = next;
  }

  async upload(fileName: string, bytes: Uint8Array): Promise<WebFile> {
    const name = safeFileName(fileName);
    if (!FONT_EXT.test(name)) throw new Error(`${fileName} isn't a font file`);
    const taken = new Set(this.files.map((f) => f.path.toLowerCase()));
    let path = name;
    for (let n = 2; taken.has(path.toLowerCase()); n++) {
      path = name.replace(/(\.[^.]+)$/, `-${n}$1`);
    }
    const faces = await readFontMeta(bytes, name);
    const written = await this.fs.write(`fonts/${path}`, bytes);
    const file: WebFile = { path, size: written.size, rev: written.rev, faces };
    this.fontCache.set(`${path}\n${file.rev}`, Promise.resolve(bytes));
    this.files = [...this.files, file].sort((a, b) => a.path.localeCompare(b.path));
    await this.saveCatalog();
    return file;
  }

  async removeFile(path: string): Promise<void> {
    await this.fs.remove(`fonts/${path}`);
    this.files = this.files.filter((f) => f.path !== path);
    await this.saveCatalog();
  }
}
