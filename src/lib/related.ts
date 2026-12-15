// Groups families that are named as offshoots of another family in the same list:
// "0xA000-Dots" and "0xA000 Mono" sit under "0xA000". Display only: nothing about the fonts
// changes, and a family is only tucked under a base that is itself in the list.

export type Row<F> = { kind: "one"; family: F } | { kind: "group"; base: F; members: F[] };

const SEPARATOR = /[\s\-_]/;

/** The name of the family `name` is an offshoot of, if one is in `known` (lower-cased names). */
export function baseOf(name: string, known: ReadonlySet<string>): string | null {
  const lower = name.toLowerCase();
  // Shortest first, so "A-B-C" goes under "A" even when "A-B" is there too: one level of groups.
  for (let i = 2; i < lower.length; i++) {
    if (!SEPARATOR.test(lower[i])) continue;
    const head = lower.slice(0, i);
    if (SEPARATOR.test(head[head.length - 1])) continue;
    if (known.has(head)) return head;
  }
  return null;
}

/** Rows in the order of `families`; a group sits where its base family is. */
export function groupRelated<F extends { name: string }>(families: readonly F[]): Row<F>[] {
  const known = new Set(families.map((f) => f.name.toLowerCase()));
  const members = new Map<string, F[]>();
  const tucked = new Set<F>();
  for (const f of families) {
    const base = baseOf(f.name, known);
    if (!base) continue;
    tucked.add(f);
    const list = members.get(base);
    if (list) list.push(f);
    else members.set(base, [f]);
  }
  const rows: Row<F>[] = [];
  const used = new Set<string>();
  for (const f of families) {
    if (tucked.has(f)) continue;
    const key = f.name.toLowerCase();
    const own = used.has(key) ? undefined : members.get(key);
    used.add(key);
    rows.push(own ? { kind: "group", base: f, members: own } : { kind: "one", family: f });
  }
  return rows;
}

/** What a member's name adds to its base's: "0xA000-Dots-Mono" under "0xA000" is "Dots-Mono". */
export function suffixOf(member: string, base: string): string {
  return member.slice(base.length).replace(/^[\s\-_]+/, "") || member;
}
