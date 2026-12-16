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

/** Sorts font paths into the cloud library, a followed repo, or neither. Paths are compared
 *  ignoring letter case and slash direction, as Windows and macOS treat them. */
export function makeCloudMatcher(cloudDir: string | null, repoDirs: readonly string[]) {
  const cloud = cloudDir ? `${norm(cloudDir)}/` : null;
  const repos = cloudDir ? repoDirs.map((d) => `${norm(d)}/`) : [];
  return (path: string): CloudKind | null => {
    const p = norm(path);
    if (cloud && p.startsWith(cloud)) return "cloud";
    if (repos.some((d) => p.startsWith(d))) return "repo";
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
