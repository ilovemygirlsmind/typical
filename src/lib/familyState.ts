import type { FontFace } from "./ipc";

export interface FamilyActivation {
  active: boolean;
  partial: boolean;
  activeCount: number;
}

export interface StyleGroup {
  key: string;
  style: string;
  weight: number;
  italic: boolean;
  faces: FontFace[];
  lead: FontFace;
  formats: string[];
  webOnly: boolean;
  deactivatable: boolean;
  active: boolean;
  partial: boolean;
}

const FORMAT_RANK: Record<string, number> = { otf: 0, ttf: 1, woff2: 2, woff: 3 };

export const isWebFormat = (format: string) => format === "woff" || format === "woff2";

export function previewText(sample: string, fallback: string, uppercase: boolean): string {
  const text = sample.trim() || fallback;
  return uppercase ? text.toLocaleUpperCase() : text;
}

export function sortFormats(formats: string[]): string[] {
  return [...formats].sort((a, b) => (FORMAT_RANK[a] ?? 9) - (FORMAT_RANK[b] ?? 9));
}

export function formatLabel(formats: string[], max = 3): string {
  const shown = formats.slice(0, max).map((f) => f.toUpperCase()).join(" · ");
  const hidden = formats.length - max;
  return hidden > 0 ? `${shown} +${hidden}` : shown;
}

export function familyActivation(faces: FontFace[]): FamilyActivation {
  const counted = faces.filter((f) => f.installable !== false);
  const activeCount = counted.filter((f) => f.active).length;
  const active = counted.length > 0 && activeCount === counted.length;
  return { active, partial: activeCount > 0 && !active, activeCount };
}

export interface ToggleState {
  active: boolean;
  partial: boolean;
  deactivatable: boolean;
}

export function bulkToggleTarget(items: ToggleState[]): boolean | null {
  const usable = items.filter((f) => f.deactivatable);
  if (usable.length === 0) return null;
  return !usable.some((f) => f.active || f.partial);
}

export function pathsToToggle(faces: FontFace[], active: boolean): string[] {
  // Switching on: a static file whose every style a variable file here also has is left off,
  // so apps see one copy of each style and it is the variable one. The static file stays in the
  // library for apps that only see static fonts, and can still be switched on by hand.
  const key = (f: FontFace) => f.postscriptName ?? `${f.family} ${f.style}`;
  const variableKeys = new Set(faces.filter((f) => f.isVariable).map(key));
  const covered = (path: string) => {
    const own = faces.filter((f) => f.path === path);
    return own.every((f) => !f.isVariable && variableKeys.has(key(f)));
  };
  const paths = faces
    .filter((f) => f.deactivatable && f.active !== active)
    .map((f) => f.path)
    .filter((p) => !active || variableKeys.size === 0 || !covered(p));
  return [...new Set(paths)];
}

export function styleKey(face: FontFace): string {
  return `${face.weight}|${face.italic ? 1 : 0}|${face.style.trim().toLowerCase()}`;
}

export function styleGroups(faces: FontFace[]): StyleGroup[] {
  const byKey = new Map<string, FontFace[]>();
  for (const face of faces) {
    const key = styleKey(face);
    const list = byKey.get(key);
    if (list) list.push(face);
    else byKey.set(key, [face]);
  }
  const groups: StyleGroup[] = [];
  for (const [key, list] of byKey) {
    const sorted = [...list].sort(
      (a, b) =>
        Number(b.installable !== false) - Number(a.installable !== false) ||
        (FORMAT_RANK[a.format] ?? 9) - (FORMAT_RANK[b.format] ?? 9),
    );
    const formats = [...new Set(sorted.map((f) => f.format))];
    const state = familyActivation(sorted);
    groups.push({
      key,
      style: sorted[0].style,
      weight: sorted[0].weight,
      italic: sorted[0].italic,
      faces: sorted,
      lead: sorted[0],
      formats,
      webOnly: sorted.every((f) => f.installable === false),
      deactivatable: sorted.some((f) => f.deactivatable),
      active: state.active,
      partial: state.partial,
    });
  }
  return groups.sort((a, b) => a.weight - b.weight || Number(a.italic) - Number(b.italic));
}

/** The weights the toolbar's weight choice offers for previews. 400 is the family's own
 *  Regular, as previews have always shown it. */
export const PREVIEW_WEIGHTS = [100, 300, 400, 500, 700, 900] as const;

interface WeightedFace {
  style: string;
  weight: number;
  italic: boolean;
  isVariable: boolean;
  axes: { tag: string; min: number; max: number }[];
}

/** The style a family previews in at a chosen weight. A family with that weight shows it; a
 *  variable font is set to it along its weight axis (`variation`); otherwise the nearest weight
 *  it has, leaning the way asked (heavier for bold, lighter for thin). Never a faked weight:
 *  a family with one style always shows that style. Upright styles come before italics. */
export function previewFace<F extends WeightedFace>(
  faces: readonly F[],
  weight: number | null,
): { face: F; variation?: string } {
  const regular = faces.find((f) => f.style === "Regular") ?? faces[0];
  if (weight === null || weight === 400 || faces.length === 0) return { face: regular };
  const upright = faces.filter((f) => !f.italic);
  const pool = upright.length > 0 ? upright : [...faces];

  const exact = pool.find((f) => !f.isVariable && f.weight === weight);
  if (exact) return { face: exact };
  for (const f of pool) {
    const axis = f.isVariable ? f.axes.find((a) => a.tag === "wght") : undefined;
    if (axis && axis.max > axis.min) {
      const w = Math.min(axis.max, Math.max(axis.min, weight));
      return { face: f, variation: `"wght" ${w}` };
    }
  }
  const lean = weight > 400 ? 1 : -1;
  const best = [...pool].sort((a, b) => {
    const d = Math.abs(a.weight - weight) - Math.abs(b.weight - weight);
    return d !== 0 ? d : lean * (b.weight - a.weight);
  })[0];
  return { face: best };
}
