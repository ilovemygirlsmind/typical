import { useMemo } from "react";
import { cloudFontsDir, repoOf } from "../lib/cloud";
import { foundryFolderMaker, makerOf, type Maker } from "../lib/makers";
import { useCloudStore } from "../state/cloudStore";
import type { Repo } from "../lib/ipc";
import { useFontStore, type Family } from "../state/fontStore";

type MakerOf = (family: Family) => Maker | null;

// One answer per family, shared by every card, the sidebar and the filters. It is rebuilt only
// when what it depends on changes: hand-set makers, which repos are followed (not their status,
// which changes on every check), and where the cloud library is.
let shared: { makers: Record<string, string>; repoKey: string; cloudDir: string | null; fn: MakerOf } | null = null;

function build(makers: Record<string, string>, repos: readonly Repo[], cloudDir: string | null): MakerOf {
  const cache = new Map<Family, Maker | null>();
  return (family: Family) => {
    if (cache.has(family)) return cache.get(family) ?? null;
    const paths = family.faces.map((f) => f.path);
    const repo = repoOf(paths, repos);
    const maker = makerOf(family, makers[family.name], repo && !repo.local ? repo.url : null, foundryFolderMaker(paths, cloudDir));
    cache.set(family, maker);
    return maker;
  };
}

/** Who made each family, as `makerOf` works it out with this library's hand-set makers and repos. */
export function useMakerOf(): MakerOf {
  const makers = useFontStore((s) => s.makers);
  // Strings compare by value, so a repo check that only changes statuses doesn't rebuild this.
  const repoKey = useCloudStore((s) => s.repos.map((r) => `${r.fontsDir}|${r.url}|${r.local ? 1 : 0}`).join("\n"));
  const cloudDir = useCloudStore((s) => cloudFontsDir(s.info));
  return useMemo(() => {
    if (shared && shared.makers === makers && shared.repoKey === repoKey && shared.cloudDir === cloudDir) return shared.fn;
    const fn = build(makers, useCloudStore.getState().repos, cloudDir);
    shared = { makers, repoKey, cloudDir, fn };
    return fn;
  }, [makers, repoKey, cloudDir]);
}
