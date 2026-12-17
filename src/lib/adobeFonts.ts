// Adobe Fonts in the library: fonts Creative Cloud keeps, which Typical shows where they sit
// and never copies, exports, edits or moves. Plain functions, so the tests can run them without
// the app.

export interface AdobeInfo {
  /** The family's page on fonts.adobe.com. */
  url: string;
  /** Installed for every app; otherwise only Adobe's own apps can use it. */
  allApps: boolean;
}

interface MaybeAdobe {
  adobe?: AdobeInfo | null;
}

/** One Adobe family as a computer tells the others about it: a name, never a file. */
export interface AdobeFamily {
  name: string;
  url: string;
  styles: number;
}

/** The Adobe families one computer has switched on. */
export interface AdobeDeviceList {
  device: string;
  name: string;
  families: AdobeFamily[];
}

/** An Adobe family that other computers have and this one doesn't. */
export interface AdobeElsewhere {
  name: string;
  url: string;
  styles: number;
  /** Names of the computers that have it. */
  on: string[];
}

export const ADOBE_FONTS_HOME = "https://fonts.adobe.com/";
const ADOBE_PAGE = /^https:\/\/fonts\.adobe\.com\/[\w\-./%]*$/;

export const isAdobe = (face: MaybeAdobe): boolean => Boolean(face.adobe);

/** The faces that are the person's own files: everything Typical may copy, export, open in an
 *  editor or move. */
export const ownFaces = <T extends MaybeAdobe>(faces: readonly T[]): T[] => faces.filter((f) => !f.adobe);

/** A family that is nothing but fonts the operating system looks after. Adobe's are read the
 *  same careful way but are not the system's. */
export const osOnly = (faces: readonly (MaybeAdobe & { source: string })[]): boolean =>
  faces.length > 0 && faces.every((f) => f.source === "system" && !f.adobe);

/** How a family relates to Adobe Fonts: null when none of it comes from there. */
export function familyAdobe(
  faces: readonly MaybeAdobe[],
): { partial: boolean; url: string; allApps: boolean } | null {
  const adobe = faces.filter((f) => f.adobe).map((f) => f.adobe as AdobeInfo);
  if (adobe.length === 0) return null;
  return {
    partial: adobe.length < faces.length,
    url: adobe.find((a) => a.url)?.url ?? "",
    allApps: adobe.every((a) => a.allApps),
  };
}

/** Where a family is found on Adobe Fonts: its own page when Adobe gave one, else a search for
 *  its name. Anything that isn't a fonts.adobe.com page (the list travels in a synced file) is
 *  treated as missing. */
export function adobePage(name: string, url: string | null | undefined): string {
  if (url && ADOBE_PAGE.test(url)) return url;
  return `${ADOBE_FONTS_HOME}search?query=${encodeURIComponent(name)}`;
}

/** The Adobe families among `fonts`, by name, for telling other computers. */
export function adobeFamilies(
  fonts: readonly (MaybeAdobe & { family: string })[],
): AdobeFamily[] {
  const byName = new Map<string, AdobeFamily>();
  for (const f of fonts) {
    if (!f.adobe) continue;
    const row = byName.get(f.family);
    if (row) {
      row.styles++;
      row.url ||= f.adobe.url;
    } else {
      byName.set(f.family, { name: f.family, url: f.adobe.url, styles: 1 });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Reads a list out of a synced file, keeping only what is well-formed. */
export function cleanAdobeList(raw: unknown): AdobeFamily[] {
  if (!Array.isArray(raw)) return [];
  const out: AdobeFamily[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 5000)) {
    const r = item as Partial<AdobeFamily> | null;
    if (!r || typeof r.name !== "string") continue;
    const name = r.name.trim().slice(0, 200);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({
      name,
      url: typeof r.url === "string" && ADOBE_PAGE.test(r.url) ? r.url : "",
      styles: typeof r.styles === "number" && r.styles > 0 ? Math.min(Math.floor(r.styles), 999) : 1,
    });
  }
  return out;
}

export function sameAdobeList(a: readonly AdobeFamily[] | undefined, b: readonly AdobeFamily[] | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.length === b.length &&
    a.every((x, i) => x.name === b[i].name && x.url === b[i].url && x.styles === b[i].styles)
  );
}

/** Adobe families other computers have that this one doesn't have under that name (from Adobe
 *  or anywhere else), with the computers that have each. */
export function adobeElsewhere(lists: readonly AdobeDeviceList[], localFamilies: Iterable<string>): AdobeElsewhere[] {
  const here = new Set([...localFamilies].map((n) => n.toLowerCase()));
  const byName = new Map<string, AdobeElsewhere>();
  for (const list of lists) {
    for (const fam of list.families) {
      const key = fam.name.toLowerCase();
      if (here.has(key)) continue;
      const row = byName.get(key);
      if (row) {
        if (!row.on.includes(list.name)) row.on.push(list.name);
        row.styles = Math.max(row.styles, fam.styles);
        row.url ||= fam.url;
      } else {
        byName.set(key, { name: fam.name, url: fam.url, styles: fam.styles, on: [list.name] });
      }
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}
