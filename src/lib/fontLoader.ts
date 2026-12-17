import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { ipc, type FontFace as ZFontFace } from "./ipc";

type LoadState = "loading" | "loaded" | "failed";
const cache = new Map<string, LoadState>();
const listeners = new Map<string, Set<() => void>>();

function cssName(face: ZFontFace): string {
  return `zfm-${hash(face.id)}`;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function ensureLoaded(face: ZFontFace): void {
  ensurePathLoaded(cssName(face), face.previewPath ?? face.path, face);
}

// A 624-byte font that maps every character to an empty glyph a quarter-em wide. It is added
// under each preview font's own name, before the real font, so a character the real font lacks
// shows as a gap instead of being borrowed from the browser's default serif. Chromium gives the
// later-added face priority and falls through to the earlier one per character; other engines
// are not known to, so this is only done where the webview is Chromium (Windows).
const BLANK_FONT_B64 =
  "AAEAAAAKAIAAAwAgT1MvMkUAQpUAAAEoAAAAYGNtYXAAIrhhAAABkAAAADRnbHlmAAAAAAAAAcwAAAABaGVhZC2lG14AAACsAAAANmhoZWEDIgA0AAAA5AAAACRobXR4APoAAAAAAYgAAAAGbG9jYQAAAAAAAAHEAAAABm1heHAAAwACAAABCAAAACBuYW1lCTLnOgAAAdAAAABycG9zdG1nc80AAAJEAAAALAABAAAAAQAAypW51F8PPPUAAwPoAAAAAOdHbT8AAAAA50dtPwAAAAAAAAAAAAAAAwACAAAAAAAAAAEAAAMg/zgAAAD6AAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwD6AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPz8/PwAAACD//wMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAAA+gAAAAAAAAAAAAEAAwAKAAAADAANAAAAAAAoAAAAAAAAAAIAAAAgAADX/wAAAAEAAOAAABD//wAAAAEAAAAAAAAAAAAAAAAAAAAEADYAAQAAAAAAAQANAAAAAQAAAAAAAgAHAA0AAwABBAkAAQAaABQAAwABBAkAAgAOAC5UeXBpY2FsIEJsYW5rUmVndWxhcgBUAHkAcABpAGMAYQBsACAAQgBsAGEAbgBrAFIAZQBnAHUAbABhAHIAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAECBWJsYW5r";
export const BLANK_ADVANCE_EM = 0.25;
const blankUnderlay = /\b(Chrome|Edg)\//.test(navigator.userAgent);
let blankBytes: ArrayBuffer | null = null;

function addBlankUnder(name: string): Promise<void> {
  if (!blankUnderlay) return Promise.resolve();
  if (!blankBytes) blankBytes = Uint8Array.from(atob(BLANK_FONT_B64), (c) => c.charCodeAt(0)).buffer;
  const blank = new FontFace(name, blankBytes.slice(0));
  return blank.load().then(
    () => {
      document.fonts.add(blank);
    },
    () => {},
  );
}

function loadSource(name: string, source: string | ArrayBuffer): Promise<void> {
  const ff = new FontFace(name, source);
  return ff.load().then(() =>
    addBlankUnder(name).then(() => {
      document.fonts.add(ff);
    }),
  );
}

/** True when `text`, set in the preview font `fontFamily`, would draw nothing at all. */
export function drawsNothing(fontFamily: string, text: string): boolean {
  if (!blankUnderlay || !text.trim()) return false;
  const ctx = (probe ??= document.createElement("canvas").getContext("2d"));
  if (!ctx) return false;
  ctx.font = `40px "${fontFamily}"`;
  const m = ctx.measureText(text);
  return m.actualBoundingBoxAscent + m.actualBoundingBoxDescent <= 0 || m.actualBoundingBoxRight + m.actualBoundingBoxLeft <= 0;
}
let probe: CanvasRenderingContext2D | null | undefined;

const caseOf = new Map<string, "upper" | "lower" | "both">();

/** Which letters a font has: only capitals, only small letters, or both. A missing letter draws
 *  no ink (the blank underlay stands in), so each letter is measured on its own. */
function letterCase(fontFamily: string): "upper" | "lower" | "both" {
  const known = caseOf.get(fontFamily);
  if (known) return known;
  const ctx = (probe ??= document.createElement("canvas").getContext("2d"));
  if (!blankUnderlay || !ctx) return "both";
  ctx.font = `40px "${fontFamily}"`;
  const inked = (letters: string) =>
    [...letters].filter((ch) => {
      const m = ctx.measureText(ch);
      return m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0 && m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0;
    }).length;
  const upper = inked("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  const lower = inked("abcdefghijklmnopqrstuvwxyz");
  const result = upper >= 13 && lower < 5 ? "upper" : lower >= 13 && upper < 5 ? "lower" : "both";
  caseOf.set(fontFamily, result);
  return result;
}

/** The preview text in the case the font has: a capitals-only font shows it in capitals, a
 *  font of small letters only in small letters, instead of leaving gaps. */
export function fitCase(fontFamily: string | null, text: string): string {
  if (!fontFamily) return text;
  const c = letterCase(fontFamily);
  return c === "upper" ? text.toLocaleUpperCase() : c === "lower" ? text.toLocaleLowerCase() : text;
}

const ownSamples = new Map<string, string>();

/** The preview text to show: the usual sample, or a run of the font's own characters when the
 *  font has none of the sample's (symbol, icon and guide-line fonts). */
export function useOwnText(fontFamily: string | null, face: ZFontFace | null, text: string): string {
  const [, bump] = useState(0);
  const empty = Boolean(fontFamily && face && drawsNothing(fontFamily, text));
  const key = face ? `${face.path}#${face.faceIndex ?? 0}` : "";
  useEffect(() => {
    if (!empty || !face || ownSamples.has(key)) return;
    let alive = true;
    ipc
      .fontSampleChars(face.previewPath ?? face.path, face.faceIndex ?? 0, 32)
      .then((chars) => {
        ownSamples.set(key, chars);
        if (alive) bump((n) => n + 1);
      })
      .catch(() => ownSamples.set(key, ""));
    return () => {
      alive = false;
    };
  }, [empty, face, key]);
  if (!empty) return text;
  const own = ownSamples.get(key);
  // Symbols and icons read better with a little air between them than packed edge to edge.
  return own ? Array.from(own).join(" ") : text;
}

function systemSources(face: ZFontFace): string {
  const names = [face.postscriptName, `${face.family} ${face.style}`];
  if (/^(regular|normal|book|roman)$/i.test(face.style)) names.push(face.family);
  return names
    .filter((n): n is string => Boolean(n))
    .map((n) => `local("${n.replace(/["\\]/g, "\\$&")}")`)
    .join(", ");
}

function ensurePathLoaded(name: string, path: string, face?: ZFontFace): void {
  if (cache.has(name)) return;
  cache.set(name, "loading");

  loadSource(name, `url("${convertFileSrc(path)}")`)
    .catch(() =>
      ipc.getPreviewFont(path, face?.faceIndex ?? 0).then((bytes) => loadSource(name, bytes)),
    )
    .catch((e) => {
      if (!face?.active) throw e;
      return loadSource(name, systemSources(face));
    })
    .then(() => {
      cache.set(name, "loaded");
    })
    .catch(() => {
      cache.set(name, "failed");
    })
    .finally(() => {
      listeners.get(name)?.forEach((fn) => fn());
      listeners.delete(name);
    });
}

export function useFontCss(face: ZFontFace | null): {
  fontFamily: string | null;
  failed: boolean;
} {
  const name = face ? cssName(face) : null;
  const [, bump] = useState(0);

  useEffect(() => {
    if (!face || !name) return;
    ensureLoaded(face);
    if (cache.get(name) === "loading") {
      const set = listeners.get(name) ?? new Set();
      const fn = () => bump((n) => n + 1);
      set.add(fn);
      listeners.set(name, set);
      return () => {
        set.delete(fn);
      };
    }
  }, [face, name]);

  const state = name ? cache.get(name) : undefined;
  return {
    fontFamily: state === "loaded" && name ? name : null,
    failed: state === "failed",
  };
}

export function usePathFontCss(key: string | null, path: string | null): string | null {
  const name = key ? `zfm-p-${hash(key)}` : null;
  const [, bump] = useState(0);

  useEffect(() => {
    if (!name || !path) return;
    ensurePathLoaded(name, path);
    if (cache.get(name) === "loading") {
      const set = listeners.get(name) ?? new Set();
      const fn = () => bump((n) => n + 1);
      set.add(fn);
      listeners.set(name, set);
      return () => {
        set.delete(fn);
      };
    }
  }, [name, path]);

  return name && path && cache.get(name) === "loaded" ? name : null;
}

export function loadFaceCss(face: ZFontFace): Promise<string> {
  const name = cssName(face);
  ensureLoaded(face);
  const state = cache.get(name);
  if (state === "loaded") return Promise.resolve(name);
  if (state === "failed") return Promise.reject(new Error("font failed to load"));
  return new Promise((resolve, reject) => {
    const set = listeners.get(name) ?? new Set();
    set.add(() => {
      if (cache.get(name) === "loaded") resolve(name);
      else reject(new Error("font failed to load"));
    });
    listeners.set(name, set);
  });
}

export function pathBasename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
