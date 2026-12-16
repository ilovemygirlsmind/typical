// Which fonts reach every computer that syncs: those whose files are in the cloud library's
// fonts/ folder, and those from a followed repo (the list of repos syncs and each computer
// fetches them itself). Plain functions, so the tests can run them without the app.

export type CloudKind = "cloud" | "repo";

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The cloud library's fonts folder, written with the sync folder's own slashes. */
export function cloudFontsDir(info: { enabled: boolean; dir: string | null } | null): string | null {
  if (!info?.enabled || !info.dir) return null;
  const sep = info.dir.includes("\\") ? "\\" : "/";
  return `${info.dir.replace(/[\\/]+$/, "")}${sep}fonts`;
}

/** Finds which of many folders holds a path by looking up the path's own parent folders, so the
 *  cost doesn't grow with the number of folders (a library can follow hundreds of repos). */
function folderIndex<T>(entries: readonly (readonly [string, T])[]): (path: string) => T | null {
  const map = new Map<string, T>();
  for (const [dir, value] of entries) if (!map.has(norm(dir))) map.set(norm(dir), value);
  return (path: string) => {
    if (map.size === 0) return null;
    let p = norm(path);
    for (let cut = p.lastIndexOf("/"); cut > 0; cut = p.lastIndexOf("/")) {
      p = p.slice(0, cut);
      const hit = map.get(p);
      if (hit !== undefined) return hit;
    }
    return null;
  };
}

/** Sorts font paths into the cloud library, a followed repo, or neither. Paths are compared
 *  ignoring letter case and slash direction, as Windows and macOS treat them. */
export function makeCloudMatcher(cloudDir: string | null, repoDirs: readonly string[]) {
  const cloud = cloudDir ? `${norm(cloudDir)}/` : null;
  const inRepo = folderIndex(cloudDir ? repoDirs.map((d) => [d, true] as const) : []);
  return (path: string): CloudKind | null => {
    if (cloud && norm(path).startsWith(cloud)) return "cloud";
    if (inRepo(path)) return "repo";
    return null;
  };
}

/** How a family's files sit: all of them synced (and how), some of them, or none. */
export function familyCloud(
  paths: readonly string[],
  match: (path: string) => CloudKind | null,
): { kind: CloudKind; partial: boolean } | null {
  const kinds = paths.map(match);
  const synced = kinds.filter((k): k is CloudKind => k !== null);
  if (synced.length === 0) return null;
  return { kind: synced.includes("cloud") ? "cloud" : "repo", partial: synced.length < kinds.length };
}

/** Where a followed repo stands, as its fonts' mark shows it. Only "update" and "failed" draw a
 *  dot; the rest say what they are in the tooltip. A pin is deliberate, so it wins over an update. */
export type RepoStatus = "current" | "update" | "pinned" | "failed" | "local";

export function repoStatus(repo: {
  error: string | null;
  updateAvailable: boolean;
  pin: string | null;
  local: string | null;
}): RepoStatus {
  if (repo.error) return "failed";
  if (repo.local) return "local";
  if (repo.pin) return "pinned";
  if (repo.updateAvailable) return "update";
  return "current";
}

const repoIndexes = new WeakMap<readonly object[], (path: string) => unknown>();

/** The repo whose fonts folder holds one of `paths`, if any. */
export function repoOf<R extends { fontsDir: string }>(paths: readonly string[], repos: readonly R[]): R | null {
  let find = repoIndexes.get(repos) as ((path: string) => R | null) | undefined;
  if (!find) {
    find = folderIndex(repos.map((r) => [r.fontsDir, r] as const));
    repoIndexes.set(repos, find);
  }
  for (const p of paths) {
    const hit = find(p);
    if (hit) return hit;
  }
  return null;
}
