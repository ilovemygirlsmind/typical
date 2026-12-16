// Who made a font, for the "Made by" filter and the detail panel. A family's maker is, in order:
// the one set by hand; the font file's own manufacturer (or designer, when it names no
// manufacturer), tidied; a maker known for that family where the file names nobody; and for a
// font from a followed repo, the repo's owner. The rules were worked out against a real library,
// where four in ten free fonts name nobody and the rest spell the same maker several ways.

/** Same maker, written differently. Keys are lower case. */
const ALIASES: Record<string, string> = {
  vtf: "Velvetyne",
  velvetyne: "Velvetyne",
  "velvetyne type foundry": "Velvetyne",
  "peter wioegel": "Peter Wiegel",
  "studio muchogusto": "Studio Mucho Gusto",
  "studio mucho gusto": "Studio Mucho Gusto",
  "giulia b.": "Giulia Boggio",
  osp: "OSP",
  "open source publishing": "OSP",
  "osp (open source publishing)": "OSP",
  "erwan le retif": "Erwan Le Rétif",
  fonderiz: "Fond de riz",
  "fond de riz": "Fond de riz",
  klotter: "Klotter Supply",
  "klotter supply": "Klotter Supply",
  pepite: "Pépite",
  "pépite": "Pépite",
  "esa le 75": "Le 75",
  "le75": "Le 75",
};

/** Repo owners (as in their web address) and who they are. */
const OWNERS: Record<string, string> = {
  velvetyne: "Velvetyne",
  osp: "OSP",
  googlefonts: "Google Fonts",
  "adobe-fonts": "Adobe",
  theleagueof: "The League of Moveable Type",
  "bonjour-monde": "Bonjour Monde",
  luuse: "Luuse",
  phantomfoundry: "Phantom Foundry",
  raphaelbastide: "Raphaël Bastide",
  "omnibus-type": "Omnibus-Type",
  silnrsi: "SIL International",
  larsenwork: "Larsenwork",
};

/** Families whose files name nobody, and who made them (from where they were downloaded). */
const KNOWN_EXACT: Record<string, string> = {
  aquis: "Erwan Le Rétif",
  kikuta: "Erwan Le Rétif",
  "kikuta thin": "Erwan Le Rétif",
  nighthawk02022021: "Erwan Le Rétif",
  "panchi mono": "Erwan Le Rétif",
  westernic: "Erwan Le Rétif",
  goozette: "Le 75",
  "space notorious": "Le 75",
  spacenotoriousrounded: "Le 75",
  wavy: "Le 75",
  "not comic": "Harrisson",
  pecita: "Philippe Cochy",
  ipaexmincho: "IPA",
  astloch: "Dan Rhatigan",
};
const KNOWN_PREFIX: [string, string][] = [
  ["0xa000", "Øyvind Kolås"],
  ["cmu ", "Andrey V. Panov"],
  ["ume ", "Ume font project"],
  ["profont", "Tobias Jung"],
  ["railway", "Greg Fleming"],
];

/** A maker's name as written in a font file, tidied so the same maker reads the same. */
export function cleanMaker(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.replace(/\s+/g, " ").trim();
  if (!s) return null;
  const alias = ALIASES[s.toLowerCase()];
  if (alias) return alias;
  s = s.replace(/^(?:©|\(c\)|copyright)\s*/i, "");
  // Credit sentences: "Reproduced by Mario Arturo. Taken from the Dover book: …"
  s = s.replace(/^(?:(?:originally\s+)?(?:designed|created|drawn|made|reproduced|digitized|digitised|font)\s+by|by)\s+/i, "");
  s = s.split(/\.\s+(?=[A-Z])/)[0];
  // "Tiro Typeworks for Adobe Systems Incorporated": the maker is the one doing the work.
  s = s.replace(/\s+for\s+.+$/i, "");
  s = s.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/.*$/, (m) => (s.includes(" ") ? m : ""));
  // "Daytona Mess (Anne-Dauphine Borione)": the part in brackets is a person behind the name.
  s = s.replace(/\s*\([^)]*\)\s*$/, "");
  // Several makers, or a credit line: the first name stands for the font.
  s = s.split(/\s*(?:,|;|\s+based on\s+|\s+and\s+|\s+&\s+)\s*/i)[0];
  s = s.replace(/[,.\s]+(?:ltd|inc|incorporated|llc|corp|corporation|gmbh|co)\.?$/i, "").trim();
  s = s.replace(/[\s.]+$/, "");
  // Anything still long is a sentence, not a name: let the other sources answer.
  if (!s || s.length > 40 || s.split(" ").length > 5) return null;
  return ALIASES[s.toLowerCase()] ?? s;
}

/** Who made a family whose files name nobody, where that is known. */
export function knownMaker(family: string): string | null {
  const f = family.trim().toLowerCase();
  if (KNOWN_EXACT[f]) return KNOWN_EXACT[f];
  for (const [prefix, maker] of KNOWN_PREFIX) if (f.startsWith(prefix)) return maker;
  return null;
}

/** The owner of a GitHub or GitLab repo, by name where known. */
export function repoOwner(url: string | null | undefined): string | null {
  const m = url?.match(/^https?:\/\/(?:www\.)?(?:[\w-]+\.)*?(?:github|gitlab|codeberg)(?:\.[\w-]+)+\/([^/]+)/i);
  if (!m) return null;
  return OWNERS[m[1].toLowerCase()] ?? m[1];
}

/** Makers' own sites, for makers whose fonts don't carry one. Keyed by `makerKey`. */
const SITES: Record<string, string> = {
  velvetyne: "https://velvetyne.fr",
  osp: "https://osp.kitchen/foundry/",
  "le 75": "https://typotheque.le75.be",
  "erwan le retif": "https://erwanleretif.xyz/typotheque",
  "fonderie.download": "https://fonderie.download",
  "studio mucho gusto": "https://studiomuchogusto.ch/typefoundry",
  "giulia boggio": "https://giuliaboggio.xyz",
  "klotter supply": "https://klotter.supply/typefaces",
  "fond de riz": "https://fonderiz.fr",
  pepite: "https://www.typo.pepite.world/fonderie/",
  "peter wiegel": "https://www.peter-wiegel.de",
  "øyvind kolas": "http://pippin.gimp.org/0xA000/",
  "oyvind kolas": "http://pippin.gimp.org/0xA000/",
  harrisson: "https://notcomic.harrisson.be",
  "philippe cochy": "http://pecita.eu",
  "tobias jung": "https://tobiasjung.name/profont",
  "greg fleming": "https://www.fontspace.com/greg-fleming",
  "google fonts": "https://fonts.google.com",
  adobe: "https://github.com/adobe-fonts",
  "the league of moveable type": "https://www.theleagueofmoveabletype.com",
  "sil international": "https://software.sil.org/fonts/",
  "k-type": "https://www.k-type.com",
  mckl: "https://mckltype.com",
  paratype: "https://www.paratype.com",
  "daytona mess": "https://daytonamess.itch.io",
  gstl: "https://gstl.fr",
  "bonjour monde": "https://gitlab.com/bonjour-monde",
  luuse: "https://gitlab.com/Luuse",
  "raphael bastide": "https://raphaelbastide.com",
  "ume font project": "https://sourceforge.jp/projects/ume-font/wiki/FrontPage",
  "mark simonson": "https://www.marksimonson.com",
  "yann linguinou": "https://linguinouyann.com",
  "nathan laurent": "https://nathanlaurent.github.io/frames.html",
  viler: "https://int10h.org",
  abstrkt: "http://abstrkt.ru",
};

/** A web address as found in a font file, made openable; null when it isn't one. */
export function siteUrl(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^https?:\/\/[^/]+\.[^/]+/i.test(s)) return s;
  if (/^www\.[^/]+\.[^/]+/i.test(s)) return `https://${s}`;
  return null;
}

/** A maker set by hand: the name, and on a second line its site if one was given. */
export function parseManual(value: string | undefined): { name: string; url: string | null } | null {
  if (!value?.trim()) return null;
  const [name, url] = value.split("\n");
  return name.trim() ? { name: name.trim(), url: siteUrl(url) } : null;
}

export const formatManual = (name: string, url: string) =>
  name.trim() ? (url.trim() ? `${name.trim()}\n${url.trim()}` : name.trim()) : "";

export interface Maker {
  name: string;
  url: string | null;
  /** Where the name came from; "repo" means it is only the repo account's name. */
  from: "hand" | "folder" | "file" | "known" | "repo";
}

/** The cloud library keeps downloads filed by who made them: fonts/foundries/<Maker>/<font>/.
 *  A font in there is made by that folder's maker, whatever its file says. */
export function foundryFolderMaker(paths: readonly string[], cloudFontsDir: string | null): string | null {
  if (!cloudFontsDir) return null;
  const base = `${cloudFontsDir.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()}/foundries/`;
  for (const p of paths) {
    const norm = p.replace(/\\/g, "/");
    if (!norm.toLowerCase().startsWith(base)) continue;
    const name = norm.slice(base.length).split("/")[0];
    if (name && norm.slice(base.length).includes("/")) return name;
  }
  return null;
}

export function makerOf(
  family: { name: string; foundry: string | null; makerUrl?: string | null },
  manual: string | undefined,
  repoUrl: string | null,
  folderMaker: string | null = null,
): Maker | null {
  const hand = parseManual(manual);
  const fromFile = folderMaker ? null : cleanMaker(family.foundry);
  const known = knownMaker(family.name);
  const owner = repoOwner(repoUrl);
  const name = hand?.name ?? folderMaker ?? fromFile ?? known ?? owner;
  if (!name) return null;
  const from = hand ? "hand" : folderMaker ? "folder" : fromFile ? "file" : known ? "known" : "repo";
  const ownerPage = repoUrl?.match(/^https?:\/\/[^/]+\/[^/]+/i)?.[0] ?? null;
  const url =
    hand?.url ??
    (hand ? null : fromFile || folderMaker ? siteUrl(family.makerUrl) : null) ??
    SITES[makerKey(name)] ??
    (!hand && !fromFile && !knownMaker(family.name) ? ownerPage : null);
  return { name, url, from };
}

/** The key a maker is filtered by: case and accents don't split one maker in two. */
export const makerKey = (maker: string) =>
  maker
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
