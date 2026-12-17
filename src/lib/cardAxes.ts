// Variable-axis values a family is previewed at on its card, chosen in the detail panel
// ("Use on card"), so a font like Fungal can show itself fully grown. Plain functions, so the
// tests can run them without the app.

export type AxisValues = Record<string, number>;

interface VariableFace {
  isVariable: boolean;
  axes: { tag: string; min: number; max: number; default: number }[];
}

/** Keeps only finite values for real 4-letter tags, so a synced entry can't carry anything else. */
export function cleanAxes(raw: unknown): AxisValues | null {
  if (!raw || typeof raw !== "object") return null;
  const out: AxisValues = {};
  for (const [tag, v] of Object.entries(raw as Record<string, unknown>)) {
    if (/^[\x20-\x7e]{4}$/.test(tag) && typeof v === "number" && Number.isFinite(v)) out[tag] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** The axis values to set a face in: the card's own, held inside the face's range, with any
 *  `base` value (the toolbar's preview weight) for axes the card doesn't set. Only axes the face
 *  has are used; returns null when nothing differs from the face's defaults. */
export function cardSettings(face: VariableFace, card: AxisValues | undefined, base?: AxisValues): AxisValues | null {
  if (!face.isVariable || face.axes.length === 0) return null;
  const out: AxisValues = {};
  for (const a of face.axes) {
    const want = card?.[a.tag] ?? base?.[a.tag];
    if (want === undefined) continue;
    const v = Math.min(a.max, Math.max(a.min, want));
    if (v !== a.default) out[a.tag] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** As CSS `font-variation-settings`. */
export function variationCss(values: AxisValues | null | undefined): string | undefined {
  if (!values) return undefined;
  const parts = Object.entries(values).map(([tag, v]) => `"${tag}" ${Math.round(v * 100) / 100}`);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

/** Reads a `font-variation-settings` string (the preview weight's) back into values. */
export function parseVariation(css: string | undefined): AxisValues | undefined {
  if (!css) return undefined;
  const out: AxisValues = {};
  for (const m of css.matchAll(/"(.{4})"\s+(-?[\d.]+)/g)) out[m[1]] = Number(m[2]);
  return out;
}

/** "grow 1000 · THCK 300", for the card's marker. */
export function describeAxes(values: AxisValues): string {
  return Object.entries(values)
    .map(([tag, v]) => `${tag} ${Math.round(v)}`)
    .join(" · ");
}

/** The extent of only the glyphs that start within `widthEm` of the line's start: a long line
 *  is cut off with an ellipsis, and what reaches out from the hidden part needs no room. */
export function visibleExtent<
  E extends { top: number; bottom: number; left: number; right: number; width: number; glyphs?: number[][] },
>(e: E, widthEm: number | null): E {
  if (!e.glyphs || widthEm === null || widthEm >= e.width) return e;
  const shown = e.glyphs.filter((g) => g[0] < widthEm);
  if (shown.length === 0) return { ...e, top: 0, bottom: 0, left: 0, right: 0 };
  return {
    ...e,
    top: Math.max(...shown.map((g) => g[4])),
    bottom: Math.max(...shown.map((g) => -g[3])),
    left: Math.max(0, ...shown.map((g) => -g[1])),
    right: 0,
  };
}

/** Padding that gives a line room for ink measured from the font file (ems, see ink_extent.rs),
 *  inside a line box of `lineHeight`, up to `maxEm` on each side. */
export function extentPadding(
  e: { top: number; bottom: number; left: number; right: number; ascent: number; descent: number },
  size: number,
  lineHeight: number,
  maxEm = 2.5,
): { top: number; right: number; bottom: number; left: number } {
  const line = lineHeight;
  const baseline = (line - (e.ascent + e.descent)) / 2 + e.ascent;
  const room = (em: number) => Math.ceil(Math.min(maxEm, Math.max(0, em)) * size);
  return {
    top: room(e.top - baseline),
    bottom: room(e.bottom - (line - baseline)),
    left: room(e.left),
    right: room(e.right),
  };
}
