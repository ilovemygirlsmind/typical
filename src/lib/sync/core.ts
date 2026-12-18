// Cloud sync core, shared by the desktop app and the web app.
//
// Every device writes exactly one file into the shared folder,
// sync/<deviceId>.json, and never touches another device's file. That keeps a
// file-sync service (Dropbox) from ever producing "conflicted copy" files.
// Each file holds the whole library as last-writer-wins entries, with
// tombstones, so removing a tag on one machine removes it everywhere.

import { cleanAxes } from "../cardAxes.ts";
import { cleanAdobeList, sameAdobeList, type AdobeDeviceList, type AdobeFamily } from "../adobeFonts.ts";

export interface RepoSpec {
  url: string;
  pin: string | null;
  track: "releases" | "branch";
  build: boolean;
}

export interface Curation {
  tags: Record<string, string[]>;
  collections: Record<string, string[]>;
  favorites: string[];
  notes: Record<string, string>;
  /** Who made a family, where set by hand. */
  makers: Record<string, string>;
  repos: Record<string, RepoSpec>;
  /** Tag colours chosen by hand (hex). */
  tagColors?: Record<string, string>;
  /** Variable-axis values a family's card previews at ("Use on card"). */
  cardAxes?: Record<string, Record<string, number>>;
}

export interface Entry {
  v: string | null;
  t: string;
}

export interface DeviceDoc {
  app: "typical-sync";
  version: 1;
  device: string;
  name: string;
  updatedAt: string;
  entries: Record<string, Entry>;
  /** The Adobe Fonts families switched on on this device: names and links, never files. Unlike
   *  `entries` this is the device's own and isn't merged: which Adobe fonts a computer has
   *  depends on the Adobe account signed in there. Absent when the device doesn't share one. */
  adobe?: AdobeFamily[];
}

export type Flat = Record<string, string>;

const SEP = "\u001f";
const key = (...parts: string[]) => parts.join(SEP);

export const emptyCuration = (): Curation => ({
  tags: {},
  collections: {},
  favorites: [],
  notes: {},
  makers: {},
  repos: {},
  tagColors: {},
  cardAxes: {},
});

export function flatten(c: Curation): Flat {
  const flat: Flat = {};
  for (const [family, tags] of Object.entries(c.tags)) {
    for (const tag of tags) flat[key("t", family, tag)] = "1";
  }
  for (const [name, members] of Object.entries(c.collections)) {
    flat[key("c", name)] = "1";
    for (const family of members) flat[key("m", name, family)] = "1";
  }
  for (const family of c.favorites) flat[key("f", family)] = "1";
  for (const [family, note] of Object.entries(c.notes)) {
    if (note.trim()) flat[key("n", family)] = note;
  }
  for (const [family, maker] of Object.entries(c.makers ?? {})) {
    if (maker.trim()) flat[key("w", family)] = maker;
  }
  for (const [family, axes] of Object.entries(c.cardAxes ?? {})) {
    if (Object.keys(axes).length > 0) flat[key("v", family)] = JSON.stringify(axes);
  }
  for (const [tag, color] of Object.entries(c.tagColors ?? {})) {
    if (color.trim()) flat[key("k", tag)] = color;
  }
  for (const [url, spec] of Object.entries(c.repos ?? {})) {
    flat[key("r", url)] = JSON.stringify({
      pin: spec.pin ?? null,
      track: spec.track,
      build: Boolean(spec.build),
    });
  }
  return flat;
}

function liveInOrder(entries: Record<string, Entry>): [string, string][] {
  return Object.entries(entries)
    .filter((e): e is [string, Entry & { v: string }] => e[1].v !== null)
    .sort((a, b) => (a[1].t < b[1].t ? -1 : a[1].t > b[1].t ? 1 : a[0] < b[0] ? -1 : 1))
    .map(([k, e]) => [k, e.v]);
}

export function inflate(entries: Record<string, Entry>): Curation {
  const c = emptyCuration();
  const members: [string, string][] = [];
  for (const [k, v] of liveInOrder(entries)) {
    const parts = k.split(SEP);
    switch (parts[0]) {
      case "t":
        (c.tags[parts[1]] ??= []).push(parts[2]);
        break;
      case "c":
        c.collections[parts[1]] ??= [];
        break;
      case "m":
        members.push([parts[1], parts[2]]);
        break;
      case "f":
        c.favorites.push(parts[1]);
        break;
      case "n":
        c.notes[parts[1]] = v;
        break;
      case "w":
        c.makers[parts[1]] = v;
        break;
      case "k":
        (c.tagColors ??= {})[parts[1]] = v;
        break;
      case "v":
        try {
          const axes = cleanAxes(JSON.parse(v));
          if (axes) (c.cardAxes ??= {})[parts[1]] = axes;
        } catch {
          // unreadable entry: leave it out
        }
        break;
      case "r":
        try {
          const spec = JSON.parse(v) as Partial<RepoSpec>;
          c.repos[parts[1]] = {
            url: parts[1],
            pin: typeof spec.pin === "string" ? spec.pin : null,
            track: spec.track === "branch" ? "branch" : "releases",
            build: Boolean(spec.build),
          };
        } catch {
          // an unreadable entry is skipped, not fatal
        }
        break;
    }
  }
  for (const [name, family] of members) (c.collections[name] ??= []).push(family);
  return c;
}

/** Rebuilds a library from a remembered flat snapshot. */
export function fromFlat(flat: Flat): Curation {
  return inflate(Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, { v, t: "0" }])));
}

export function liveFlat(entries: Record<string, Entry>): Flat {
  const flat: Flat = {};
  for (const [k, e] of Object.entries(entries)) if (e.v !== null) flat[k] = e.v;
  return flat;
}

/** Last writer wins per key; ties cannot happen because the stamp ends in the device id. */
export function mergeEntries(docs: Pick<DeviceDoc, "entries">[]): Record<string, Entry> {
  const out: Record<string, Entry> = {};
  for (const doc of docs) {
    for (const [k, e] of Object.entries(doc.entries ?? {})) {
      if (!e || typeof e.t !== "string") continue;
      const cur = out[k];
      if (!cur || e.t > cur.t) out[k] = { v: e.v ?? null, t: e.t };
    }
  }
  return out;
}

// Hybrid logical clock: sortable as plain text, never runs backwards even if
// a computer's clock does, and unique per device.
export class Clock {
  private ms = 0;
  private n = 0;
  private device: string;
  constructor(device: string) {
    this.device = device.replace(/[^a-zA-Z0-9]/g, "").slice(0, 24) || "device";
  }
  observe(stamp: string) {
    const [ms, n] = parseStamp(stamp);
    if (ms > this.ms || (ms === this.ms && n > this.n)) {
      this.ms = ms;
      this.n = n;
    }
  }
  next(now: number): string {
    if (now > this.ms) {
      this.ms = now;
      this.n = 0;
    } else {
      this.n += 1;
    }
    return `${this.ms.toString(36).padStart(9, "0")}-${this.n.toString(36).padStart(5, "0")}-${this.device}`;
  }
}

function parseStamp(stamp: string): [number, number] {
  const [ms, n] = stamp.split("-");
  return [parseInt(ms, 36) || 0, parseInt(n, 36) || 0];
}

export function parseDoc(text: string): DeviceDoc | null {
  try {
    const d = JSON.parse(text) as Partial<DeviceDoc>;
    if (d?.app !== "typical-sync" || typeof d.device !== "string" || !d.entries) return null;
    return {
      app: "typical-sync",
      version: 1,
      device: d.device,
      name: typeof d.name === "string" ? d.name : d.device,
      updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : "",
      entries: d.entries,
      ...(Array.isArray(d.adobe) ? { adobe: cleanAdobeList(d.adobe) } : {}),
    };
  } catch {
    return null;
  }
}

export interface SyncInput {
  device: string;
  name: string;
  /** What this device holds right now. */
  local: Curation;
  /** The library as it stood after this device's last sync; null the first time. */
  base: Flat | null;
  /** Every device file found in the shared folder, this device's own included. */
  docs: DeviceDoc[];
  now: number;
  /** This device's Adobe Fonts families, to tell the others. null: it shares none (the feature
   *  is off); left out: not known right now, so whatever its file already says stands. */
  adobe?: AdobeFamily[] | null;
}

export interface SyncOutput {
  /** The merged library to show and store locally. */
  curation: Curation;
  /** New base to remember for the next run. */
  base: Flat;
  /** This device's file, to write when `write` is true. */
  doc: DeviceDoc;
  write: boolean;
  /** Changes this device contributed. */
  pushed: number;
  /** Changes that arrived from other devices. */
  pulled: number;
  /** Things this device removed from the shared library in this step. */
  removed: number;
  /** Live entries (other than repos) the shared library held before this step. */
  liveBefore: number;
  /** The Adobe Fonts families each other device says it has. */
  adobeLists: AdobeDeviceList[];
}

export function syncStep(input: SyncInput): SyncOutput {
  const merged = mergeEntries(input.docs);
  const clock = new Clock(input.device);
  for (const e of Object.values(merged)) clock.observe(e.t);

  const local = flatten(input.local);
  let pushed = 0;
  let removed = 0;
  let liveBefore = 0;
  for (const [k, e] of Object.entries(merged)) if (e.v !== null && !k.startsWith("r" + SEP)) liveBefore++;

  if (input.base === null) {
    // Joining: bring along what the shared library doesn't know yet, and let
    // the shared library win wherever it already has an opinion.
    for (const [k, v] of Object.entries(local)) {
      const cur = merged[k];
      if (!cur) {
        merged[k] = { v, t: clock.next(input.now) };
        pushed++;
      }
    }
  } else {
    for (const [k, v] of Object.entries(local)) {
      if (input.base[k] !== v) {
        if (merged[k]?.v !== v) {
          merged[k] = { v, t: clock.next(input.now) };
          pushed++;
        }
      }
    }
    for (const k of Object.keys(input.base)) {
      if (!(k in local) && merged[k] && merged[k].v !== null) {
        merged[k] = { v: null, t: clock.next(input.now) };
        pushed++;
        if (!k.startsWith("r" + SEP)) removed++;
      }
    }
  }

  // A collection that was deleted takes its members with it, even ones another
  // device added before it heard about the deletion.
  for (const [k, e] of Object.entries(merged)) {
    if (e.v === null || !k.startsWith("m" + SEP)) continue;
    const owner = merged[key("c", k.split(SEP)[1])];
    if (owner && owner.v === null && owner.t > e.t) merged[k] = { v: null, t: owner.t };
  }

  const base = liveFlat(merged);
  let pulled = 0;
  for (const k of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (base[k] !== local[k]) pulled++;
  }

  const own = input.docs.find((d) => d.device === input.device);
  const adobe = input.adobe === undefined ? own?.adobe : (input.adobe ?? undefined);
  const write = !own || !sameEntries(own.entries, merged) || !sameAdobeList(own.adobe, adobe);
  const adobeLists = input.docs
    .filter((d) => d.device !== input.device && d.adobe && d.adobe.length > 0)
    .map((d) => ({ device: d.device, name: d.name, families: d.adobe as AdobeFamily[] }));
  return {
    curation: inflate(merged),
    base,
    doc: {
      app: "typical-sync",
      version: 1,
      device: input.device,
      name: input.name,
      updatedAt: new Date(input.now).toISOString(),
      entries: merged,
      ...(adobe ? { adobe } : {}),
    },
    write,
    pushed,
    pulled,
    removed,
    liveBefore,
    adobeLists,
  };
}

function sameEntries(a: Record<string, Entry>, b: Record<string, Entry>): boolean {
  const ak = Object.keys(a);
  if (ak.length !== Object.keys(b).length) return false;
  for (const k of ak) {
    const x = a[k];
    const y = b[k];
    if (!y || x.t !== y.t || x.v !== y.v) return false;
  }
  return true;
}

export function sameCuration(a: Curation, b: Curation): boolean {
  const fa = flatten(a);
  const fb = flatten(b);
  const ka = Object.keys(fa);
  if (ka.length !== Object.keys(fb).length) return false;
  return ka.every((k) => fa[k] === fb[k]);
}

/**
 * A step that would remove most of the shared library is far more likely to be
 * a computer whose library hadn't loaded (or was lost) than someone deleting
 * everything on purpose. Such a step is held back.
 */
export function looksLikeWipe(out: Pick<SyncOutput, "removed" | "liveBefore">): boolean {
  return out.removed >= 10 && out.removed * 2 > out.liveBefore;
}
