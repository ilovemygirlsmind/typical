import { useMemo } from "react";
import { cloudFontsDir, repoOf } from "../lib/cloud";
import { foundryFolderMaker, makerOf, type Maker } from "../lib/makers";
import { useCloudStore } from "../state/cloudStore";
import { useFontStore, type Family } from "../state/fontStore";

/** Who made each family, as `makerOf` works it out with this library's hand-set makers and repos. */
export function useMakerOf(): (family: Family) => Maker | null {
  const makers = useFontStore((s) => s.makers);
  const repos = useCloudStore((s) => s.repos);
  const cloudDir = cloudFontsDir(useCloudStore((s) => s.info));
  return useMemo(() => {
    const cache = new Map<Family, Maker | null>();
    return (family: Family) => {
      if (cache.has(family)) return cache.get(family) ?? null;
      const repo = repoOf(
        family.faces.map((f) => f.path),
        repos,
      );
      const paths = family.faces.map((f) => f.path);
      const maker = makerOf(
        family,
        makers[family.name],
        repo && !repo.local ? repo.url : null,
        foundryFolderMaker(paths, cloudDir),
      );
      cache.set(family, maker);
      return maker;
    };
  }, [makers, repos, cloudDir]);
}
