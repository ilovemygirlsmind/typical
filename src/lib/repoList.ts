// A repo list is a plain text file: one repository address per line. Lines
// starting with # are comments, except "# collection: Name", which names a
// collection the fonts are added to as each repository arrives, and
// "# tag: Name", which names a tag put on each of those fonts.

export interface RepoList {
  collection: string | null;
  tag: string | null;
  urls: string[];
}

export function parseRepoList(text: string): RepoList {
  let collection: string | null = null;
  let tag: string | null = null;
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const m = /^#\s*collection\s*:\s*(.+)$/i.exec(line);
      if (m && !collection) collection = m[1].trim() || null;
      const tg = /^#\s*tag\s*:\s*(.+)$/i.exec(line);
      if (tg && !tag) tag = tg[1].trim() || null;
      continue;
    }
    // anything after the address on the same line is a note
    const url = line.split(/\s+/)[0].replace(/\/+$/, "").replace(/\.git$/, "");
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(url);
  }
  return { collection, tag, urls };
}
