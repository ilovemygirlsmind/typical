// Groups families whose names say they belong together. Display only: nothing about the fonts
// changes. The rule was worked out against a real 1,200-family library:
//
//   1. A family's key is the word its name opens with ("Futura Bk BT" -> "futura"). Families
//      with the same key are one group. That covers offshoots of a base family ("0xA000-Dots"),
//      weights sold as separate families ("Cachet Bold", "Cachet Book") and sets with no base
//      at all ("Baskerville Cyrillic LT Std", "Baskerville Old Face").
//   2. An opening word that is a maker's mark or a plain adjective ("GT-", "Adobe", "Old", a
//      number) says nothing about the design, so the key takes the next word as well
//      ("GT-Garamond Bold" -> "gt garamond").
//   3. A name with the parts run together joins the group its opening letters name, when a
//      capital starts the next part: "BaseNineSC" joins "BaseNine", "FuturaBlack BT" joins
//      "Futura". Short keys only take a part that is a type term ("SeanSans" joins "Sean", but
//      "InterFace" does not join "Inter"). Two or more such names that open with the same part
//      also go together ("CityDBol", "CityDLig").
//
// The family named exactly like the shared part leads its group; without one, the first in the
// list does. Only the given list is looked at, so a filtered list groups what is in it.

export type Row<F> =
  | { kind: "one"; family: F }
  /** `stem` is the part of the name the group shares; `members` excludes `base`. */
  | { kind: "group"; base: F; members: F[]; stem: string };

const SPLIT = /[\s\-_]+/;

// Opening words that are a maker's mark or a plain adjective, not the name of a design.
const NOT_A_NAME = new Set([
  "a", "an", "the", "le", "la", "el", "de", "der", "die", "das", "old", "new", "neue", "alte", "big", "little", "sans",
  "serif", "mono", "script", "gothic", "modern", "classic", "black", "white", "free", "font", "adobe", "itc",
  "linotype", "monotype", "microsoft", "ms", "mt", "lt", "apple", "google", "urw", "bitstream", "ff", "fs", "tt",
  "pf", "hp", "gt",
]);

// Parts that describe a cut of a design, as they appear run together with its name.
const TYPE_TERMS = new Set([
  "sans", "serif", "slab", "mono", "sc", "caps", "smallcaps", "bold", "black", "light", "medium", "thin", "italic",
  "condensed", "cond", "narrow", "wide", "extended", "ext", "display", "text", "rounded", "script", "outline",
  "inline", "shadow", "alt", "alternate", "pro", "std", "vf", "variable",
]);

const isMark = (word: string) => NOT_A_NAME.has(word) || !/\p{L}/u.test(word);

/** What a family is grouped by, lower-cased; null when its name gives nothing to group by. */
export function groupKey(name: string): string | null {
  const words = name.trim().toLowerCase().split(SPLIT).filter(Boolean);
  if (words.length === 0) return null;
  if (!isMark(words[0])) return words[0].length >= 2 ? words[0] : null;
  if (words.length < 2 || isMark(words[1])) return null;
  return `${words[0]} ${words[1]}`;
}

/** Where the opening word of `name` runs parts together: each lower-cased head, longest first,
 *  with whether what follows it is a type term ("SeanSans" -> sean + term). */
function humps(name: string): { head: string; term: boolean }[] {
  const word = name.trim().split(SPLIT)[0] ?? "";
  const out: { head: string; term: boolean }[] = [];
  for (let i = word.length - 1; i >= 2; i--) {
    if (!/\p{Lu}/u.test(word[i]) || !/[\p{Ll}\p{N}]/u.test(word[i - 1])) continue;
    const next = (word.slice(i).match(/^\p{Lu}+[\p{Ll}\p{N}]*/u)?.[0] ?? "").toLowerCase();
    out.push({ head: word.slice(0, i).toLowerCase(), term: TYPE_TERMS.has(next) });
  }
  return out;
}

/** The leading whole words every name shares, as written in the first name. */
function sharedStem(names: string[]): string {
  const split = names.map((n) => n.trim().split(/([\s\-_]+)/));
  let end = 0;
  for (let i = 0; i < split[0].length; i += 2) {
    const word = split[0][i].toLowerCase();
    if (!split.every((parts) => parts[i]?.toLowerCase() === word)) break;
    end = i + 1;
  }
  return split[0].slice(0, end).join("");
}

/** Rows in the order of `families`; a group sits where its leading family is. */
export interface GroupOptions<F> {
  /** Families chosen by hand to lead their group. */
  leads?: ReadonlySet<string>;
  /** True for a family that is italic only; such a family leads only when nothing upright can. */
  italicOnly?: (f: F) => boolean;
}

export function groupRelated<F extends { name: string }>(families: readonly F[], opts: GroupOptions<F> = {}): Row<F>[] {
  const byKey = new Map<string, F[]>();
  for (const f of families) {
    const key = groupKey(f.name);
    if (!key) continue;
    const list = byKey.get(key);
    if (list) list.push(f);
    else byKey.set(key, [f]);
  }
  const moveInto = (from: string, to: string) => {
    const moved = byKey.get(from)!;
    byKey.delete(from);
    const list = byKey.get(to);
    if (list) list.push(...moved);
    else byKey.set(to, moved);
  };

  // Rule 3: names with the parts run together join the group their opening letters name.
  // Longest keys first, so "FagoNoBoldLf" has joined "FagoNoBold" before that is looked at.
  for (const key of [...byKey.keys()].sort((a, b) => b.length - a.length)) {
    if (key.includes(" ")) continue;
    const target = humps(byKey.get(key)![0].name).find(
      (h) => h.head !== key && byKey.has(h.head) && (h.head.length >= 6 || h.term),
    );
    if (target) moveInto(key, target.head);
  }
  // And two or more such names that open with the same part make a group of their own, or
  // join the one that part names ("FagoNoBold-" and "FagoNoMed-", "CityDBol" and "CityDLig").
  const byHead = new Map<string, string[]>();
  for (const [key, list] of byKey) {
    if (key.includes(" ")) continue;
    for (const { head } of humps(list[0].name)) {
      if (head.length < 5 || NOT_A_NAME.has(head) || head === key) continue;
      byHead.set(head, [...(byHead.get(head) ?? []), key]);
    }
  }
  for (const [head, keys] of [...byHead].sort((a, b) => b[0].length - a[0].length)) {
    const live = keys.filter((k) => byKey.has(k));
    if (live.length < 2) continue;
    for (const key of live) moveInto(key, head);
  }

  const lead = new Map<F, { members: F[]; stem: string }>();
  const follows = new Set<F>();
  for (const [key, list] of byKey) {
    if (list.length < 2) continue;
    const members = new Set(list);
    const inOrder = families.filter((f) => members.has(f));
    // Names that joined by running parts together share letters, not a whole word.
    const worded = inOrder.filter((f) => groupKey(f.name) === key);
    const stem = worded.length > 0 ? sharedStem(worded.map((f) => f.name)) : inOrder[0].name.trim().slice(0, key.length);
    // A family chosen by hand leads; then the one named like the shared part; failing that, the
    // plainest (shortest) name, upright before italic.
    const pool = worded.length > 0 ? worded : inOrder;
    const upright = opts.italicOnly ? pool.filter((f) => !opts.italicOnly!(f)) : pool;
    const base =
      inOrder.find((f) => opts.leads?.has(f.name)) ??
      inOrder.find((f) => f.name.trim().toLowerCase() === stem.toLowerCase()) ??
      (upright.length > 0 ? upright : pool).reduce((best, f) => (f.name.length < best.name.length ? f : best));
    lead.set(base, { members: inOrder.filter((f) => f !== base), stem });
    for (const f of inOrder) if (f !== base) follows.add(f);
  }

  const rows: Row<F>[] = [];
  for (const f of families) {
    if (follows.has(f)) continue;
    const group = lead.get(f);
    rows.push(group ? { kind: "group", base: f, ...group } : { kind: "one", family: f });
  }
  return rows;
}

/** The names in each group the card view last drew, by family, so the font menu can offer
 *  "Show first in group". */
let lastGroups = new Map<string, readonly string[]>();
export function rememberGroups<F extends { name: string }>(rows: readonly Row<F>[]) {
  const next = new Map<string, readonly string[]>();
  for (const r of rows) {
    if (r.kind !== "group") continue;
    const names = [r.base.name, ...r.members.map((m) => m.name)];
    for (const n of names) next.set(n, names);
  }
  lastGroups = next;
}
/** The group a family was drawn in, with whether it leads it; null when it isn't in one. */
export function groupOf(name: string): { names: readonly string[]; leads: boolean } | null {
  const names = lastGroups.get(name);
  return names ? { names, leads: names[0] === name } : null;
}

/** What a member's name adds to the group's stem: "0xA000-Dots-Mono" under "0xA000" is "Dots-Mono". */
export function suffixOf(member: string, stem: string): string {
  if (!member.toLowerCase().startsWith(stem.toLowerCase())) return member;
  return member.slice(stem.length).replace(/^[\s\-_]+/, "") || member;
}
