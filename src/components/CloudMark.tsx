import { Cloud, GitBranch } from "lucide-react";
import { useMemo } from "react";
import { cloudFontsDir, familyCloud, makeCloudMatcher, repoOf, repoStatus, type RepoStatus } from "../lib/cloud";
import { useT } from "../lib/i18n";
import { since } from "../lib/since";
import { useCloudStore } from "../state/cloudStore";

// One matcher for every card, rebuilt only when the cloud folder or the followed repos' folders
// change (not on every repo status check).
let sharedMatcher: { key: string; fn: ReturnType<typeof makeCloudMatcher> } | null = null;

export function useCloudMatcher() {
  const cloudDir = useCloudStore((s) => cloudFontsDir(s.info));
  const dirs = useCloudStore((s) => s.repos.map((r) => r.fontsDir).join("\n"));
  return useMemo(() => {
    const key = `${cloudDir ?? ""}\n${dirs}`;
    if (sharedMatcher?.key !== key) {
      sharedMatcher = { key, fn: makeCloudMatcher(cloudDir, dirs ? dirs.split("\n") : []) };
    }
    return sharedMatcher.fn;
  }, [cloudDir, dirs]);
}

/** A small mark after a family's name when its files reach every computer that syncs: a cloud
 *  for the cloud library, a branch for a followed repo (each computer downloads those itself).
 *  A repo's mark also carries where that repo stands: a dot when an update waits or the last
 *  check failed, and the rest in its tooltip. */
export function CloudMark({ paths }: { paths: readonly string[] }) {
  const t = useT();
  const match = useCloudMatcher();
  const repos = useCloudStore((s) => s.repos);
  const state = useMemo(() => familyCloud(paths, match), [paths, match]);
  const repo = useMemo(() => (state?.kind === "repo" ? repoOf(paths, repos) : null), [state, paths, repos]);
  if (!state) return null;

  let label: string;
  let status: RepoStatus | null = null;
  if (state.partial) label = t("cloud.partial");
  else if (state.kind === "cloud") label = t("cloud.inLibrary");
  else {
    label = t("cloud.fromRepo");
    if (repo) {
      status = repoStatus(repo);
      const when = repo.checkedAt ? since(repo.checkedAt * 1000) : null;
      const line =
        status === "failed"
          ? t("repoMark.failed", { reason: repo.error ?? "" })
          : status === "update"
            ? t("repoMark.update")
            : status === "pinned"
              ? t("repoMark.pinned", { ref: repo.pin ?? "" })
              : status === "local"
                ? t("repoMark.local")
                : when
                  ? t("repoMark.current", { when })
                  : t("repoMark.notChecked");
      label = `${line}\n${label}`;
    }
  }
  const dot = status === "update" || status === "failed";
  return (
    <span
      className={`cloud-mark ${state.partial ? "is-partial" : ""} ${dot ? `has-dot dot-${status}` : ""}`}
      title={label}
      aria-label={label}
      role="img"
    >
      {state.kind === "repo" ? <GitBranch size={12} strokeWidth={2} /> : <Cloud size={12} strokeWidth={2} />}
    </span>
  );
}
