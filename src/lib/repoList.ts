// A repo list is a plain text file: one repository address per line. Lines
// starting with # are comments, except "# collection: Name", which names a
// collection the fonts are added to as each repository arrives, and
// "# tag: Name", which names a tag put on each of those fonts.
//
// A list can hold several sections: each "# collection:" after the first
// starts a new one, with its own tag. A line "folder: some/path" adds the
// fonts already in that folder (relative to the cloud library's fonts folder,
// or a full path) to the section's collection, for fonts that came as
// downloads rather than from a repository.

export interface RepoListSection {
  collection: string | null;
  tag: string | null;
  urls: string[];
  folders: string[];
}

export interface RepoList {
  /** The first section's collection and tag, and every address, for lists of one section. */
  collection: string | null;
  tag: string | null;
  urls: string[];
  sections: RepoListSection[];
}

export function parseRepoList(text: string): RepoList {
  const sections: RepoListSection[] = [];
  let cur: RepoListSection = { collection: null, tag: null, urls: [], folders: [] };
  const seen = new Set<string>();
  const startsFresh = (s: RepoListSection) => s.urls.length === 0 && s.folders.length === 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const m = /^#\s*collection\s*:\s*(.+)$/i.exec(line);
      if (m) {
        if (!(startsFresh(cur) && !cur.collection)) {
          sections.push(cur);
          cur = { collection: null, tag: null, urls: [], folders: [] };
        }
        cur.collection = m[1].trim() || null;
      }
      const tg = /^#\s*tag\s*:\s*(.+)$/i.exec(line);
      if (tg && !cur.tag) cur.tag = tg[1].trim() || null;
      continue;
    }
    const folder = /^folder\s*:\s*(.+)$/i.exec(line);
    if (folder) {
      const path = folder[1].trim();
      if (path && !cur.folders.includes(path)) cur.folders.push(path);
      continue;
    }
    // anything after the address on the same line is a note
    const url = line.split(/\s+/)[0].replace(/\/+$/, "").replace(/\.git$/, "");
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cur.urls.push(url);
  }
  if (!startsFresh(cur) || cur.collection || cur.tag || sections.length === 0) sections.push(cur);
  const live = sections.filter((s) => !startsFresh(s) || s.collection || s.tag);
  const first = live[0] ?? { collection: null, tag: null };
  return {
    collection: first.collection,
    tag: first.tag,
    urls: live.flatMap((s) => s.urls),
    sections: live,
  };
}
