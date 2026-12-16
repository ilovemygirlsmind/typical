import { Cloud } from "lucide-react";
import { useMemo } from "react";
import { cloudFontsDir, familyCloud, makeCloudMatcher } from "../lib/cloud";
import { useT } from "../lib/i18n";
import { useCloudStore } from "../state/cloudStore";

export function useCloudMatcher() {
  const info = useCloudStore((s) => s.info);
  const repos = useCloudStore((s) => s.repos);
  return useMemo(() => makeCloudMatcher(cloudFontsDir(info), repos.map((r) => r.fontsDir)), [info, repos]);
}

/** A small cloud after a family's name when its files reach every computer that syncs. */
export function CloudMark({ paths }: { paths: readonly string[] }) {
  const t = useT();
  const match = useCloudMatcher();
  const state = useMemo(() => familyCloud(paths, match), [paths, match]);
  if (!state) return null;
  const label = t(state.partial ? "cloud.partial" : state.kind === "cloud" ? "cloud.inLibrary" : "cloud.fromRepo");
  return (
    <span className={`cloud-mark ${state.partial ? "is-partial" : ""}`} title={label} aria-label={label} role="img">
      <Cloud size={12} strokeWidth={2} />
    </span>
  );
}
