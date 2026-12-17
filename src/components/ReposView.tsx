import { open } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { motion } from "motion/react";
import {
  ArrowUpCircle,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  GitBranch,
  ListPlus,
  Hammer,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "../design/primitives/Toast";
import { spring } from "../design/springs";
import { ipc, type RefList, type Repo } from "../lib/ipc";
import { useT } from "../lib/i18n";
import { since } from "../lib/since";
import { repoName, repoWebUrl, useCloudStore } from "../state/cloudStore";
import { useFontStore } from "../state/fontStore";

export function ReposView() {
  const t = useT();
  const repos = useCloudStore((s) => s.repos);
  const adding = useCloudStore((s) => s.adding);
  const checking = useCloudStore((s) => s.checking);
  const addRepo = useCloudStore((s) => s.addRepo);
  const linkLocal = useCloudStore((s) => s.linkLocal);
  const checkAll = useCloudStore((s) => s.checkAll);
  const importing = useCloudStore((s) => s.importing);
  const importFailures = useCloudStore((s) => s.importFailures);
  const importList = useCloudStore((s) => s.importList);
  const clearImportFailures = useCloudStore((s) => s.clearImportFailures);
  const [url, setUrl] = useState("");

  const pickList = async () => {
    const file = await open({
      multiple: false,
      title: t("repos.importTitle"),
      filters: [{ name: t("repos.importFilter"), extensions: ["txt", "list", "md"] }],
    });
    if (typeof file !== "string") return;
    try {
      await importList(await ipc.readTextFile(file));
    } catch (e) {
      toast.error(t("repos.couldntAdd"), String(e));
    }
  };

  const submit = async () => {
    if (!url.trim() || adding) return;
    if (await addRepo(url, "releases")) setUrl("");
  };

  const pickLocal = async () => {
    const dir = await open({ directory: true, multiple: false, title: t("repos.linkTitle") });
    if (typeof dir === "string") await linkLocal(dir);
  };

  return (
    <div className="repos-view">
      <div className="repos-head">
        <form
          className="repos-add"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            className="repos-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={t("repos.urlPlaceholder")}
            aria-label={t("repos.urlLabel")}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button type="submit" className="repos-btn repos-btn-primary" disabled={adding || !url.trim()}>
            {adding ? <Loader2 size={13} className="spin" /> : <Plus size={13} strokeWidth={1.75} />}
            <span>{t("repos.follow")}</span>
          </button>
        </form>
        <div className="repos-joined">
          <button className="repos-btn" onClick={() => void pickLocal()} disabled={adding}>
            <FolderGit2 size={13} strokeWidth={1.5} />
            <span>{t("repos.linkLocal")}</span>
          </button>
          <button className="repos-btn" onClick={() => void pickList()} disabled={adding || importing !== null}>
            <ListPlus size={13} strokeWidth={1.5} />
            <span>{t("repos.importList")}</span>
          </button>
          <button className="repos-btn" onClick={() => void checkAll()} disabled={checking || repos.length === 0}>
            <RefreshCw size={13} strokeWidth={1.5} className={checking ? "spin" : ""} />
            <span>{t("repos.check")}</span>
          </button>
        </div>
      </div>

      {importing && (
        <div className="repos-progress" role="status">
          <Loader2 size={13} className="spin" />
          <span className="repos-progress-text">
            {t("repos.importProgress", { done: importing.done + 1, total: importing.total })}
            <span className="repos-progress-url"> · {importing.current.replace(/^https:\/\//, "")}</span>
          </span>
          <span className="repos-progress-bar" aria-hidden>
            <span style={{ width: `${(importing.done / importing.total) * 100}%` }} />
          </span>
        </div>
      )}
      {importFailures.length > 0 && !importing && (
        <div className="repos-failures">
          <div className="repos-failures-head">
            <span>{t("repos.importFailed", { count: importFailures.length })}</span>
            <button className="repos-btn repos-btn-icon" onClick={clearImportFailures} aria-label={t("repos.cancel")}>
              <X size={13} strokeWidth={1.5} />
            </button>
          </div>
          <ul>
            {importFailures.map((f) => (
              <li key={f.url}>
                <span className="repos-failure-url">{f.url.replace(/^https:\/\//, "")}</span>
                <span className="repos-failure-why">{f.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {repos.length === 0 && !importing ? (
        <motion.div
          className="empty-state"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring}
        >
          <span className="empty-tile">
            <GitBranch size={26} strokeWidth={1.5} />
          </span>
          <h2>{t("repos.emptyTitle")}</h2>
          <p>{t("repos.emptyBody")}</p>
        </motion.div>
      ) : (
        <div className="repos-list">
          {repos.map((repo) => (
            <RepoCard key={repo.id} repo={repo} />
          ))}
        </div>
      )}
    </div>
  );
}

function RepoCard({ repo }: { repo: Repo }) {
  const t = useT();
  const busy = useCloudStore((s) => s.busy.includes(repo.id));
  const focused = useCloudStore((s) => s.focusRepo === repo.id);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focused) return;
    cardRef.current?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => useCloudStore.setState({ focusRepo: null }), 2400);
    return () => window.clearTimeout(timer);
  }, [focused]);
  const toolsReady = useCloudStore((s) => s.toolsReady);
  const toolsSettingUp = useCloudStore((s) => s.toolsSettingUp);
  const updateRepo = useCloudStore((s) => s.updateRepo);
  const setRepo = useCloudStore((s) => s.setRepo);
  const removeRepo = useCloudStore((s) => s.removeRepo);
  const buildRepo = useCloudStore((s) => s.buildRepo);
  const setupTools = useCloudStore((s) => s.setupTools);
  const loadRefs = useCloudStore((s) => s.loadRefs);
  const setNav = useFontStore((s) => s.setNav);
  const [refs, setRefs] = useState<RefList | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmBuild, setConfirmBuild] = useState(false);
  const local = repo.local !== null;
  const web = repoWebUrl(repo);

  useEffect(() => {
    if (!confirmRemove) return;
    const id = setTimeout(() => setConfirmRemove(false), 4000);
    return () => clearTimeout(id);
  }, [confirmRemove]);

  const openPins = async () => {
    if (!refs) setRefs(await loadRefs(repo.id));
  };

  const build = async () => {
    if (!confirmBuild) {
      setConfirmBuild(true);
      return;
    }
    setConfirmBuild(false);
    if (!toolsReady && !(await setupTools())) return;
    await buildRepo(repo.id);
  };

  const status: string[] = [];
  if (local) {
    if (repo.branch) status.push(repo.branch);
    if (repo.rev) status.push(repo.rev);
    status.push(repo.dirty > 0 ? t("repos.dirty", { count: repo.dirty }) : t("repos.clean"));
  } else {
    if (repo.refName) status.push(repo.refName);
    if (repo.rev) status.push(repo.rev);
    if (repo.fromReleaseAssets) status.push(t("repos.fromRelease"));
    if (repo.checkedAt) status.push(t("repos.checked", { when: since(repo.checkedAt * 1000) }));
  }

  const pinValue = repo.pin ?? "";
  const pinKnown =
    !repo.pin ||
    (refs !== null &&
      (refs.tags.includes(repo.pin) ||
        refs.branches.includes(repo.pin) ||
        refs.commits.some(([sha]) => sha === repo.pin)));

  return (
    <div ref={cardRef} className={`repo-card${busy ? " is-busy" : ""}${focused ? " is-focused" : ""}`}>
      <div className="repo-main">
        <div className="repo-title">
          <span className="repo-icon">
            {local ? <FolderGit2 size={15} strokeWidth={1.5} /> : <GitBranch size={15} strokeWidth={1.5} />}
          </span>
          <span className="repo-name" title={repo.local ?? repo.url}>
            {repoName(repo)}
          </span>
          {local && <span className="repo-badge">{t("repos.localBadge")}</span>}
          {repo.pin && (
            <span className="repo-badge">
              <Pin size={10} strokeWidth={1.75} /> {t("repos.pinned", { ref: repo.pin })}
            </span>
          )}
          {repo.updateAvailable && !local && (
            <span className="repo-badge repo-badge-accent">
              {t("repos.newer", { ref: repo.latest ?? "" })}
            </span>
          )}
        </div>
        <div className="repo-status">{status.join(" · ")}</div>
        {repo.about && <div className="repo-about">{repo.about}</div>}
        <div className="repo-families">
          {repo.fonts === 0
            ? t(repo.hasSources ? "repos.sourcesOnly" : "repos.noFonts")
            : `${t("repos.fontCount", { count: repo.fonts })} · ${repo.families.slice(0, 6).join(", ")}${
                repo.families.length > 6 ? "…" : ""
              }`}
        </div>
        {repo.error && <div className="repo-error">{repo.error}</div>}
        {confirmBuild && (
          <div className="repo-confirm">
            <span>{t(toolsReady ? "repos.buildWarn" : "repos.buildWarnSetup")}</span>
            <div className="repos-joined">
              <button className="repos-btn repos-btn-primary" onClick={() => void build()}>
                <span>{t("repos.buildGo")}</span>
              </button>
              <button className="repos-btn" onClick={() => setConfirmBuild(false)}>
                <span>{t("repos.cancel")}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="repo-controls">
        {!local && (
          <div className="repo-follow">
            <div className="seg" role="radiogroup" aria-label={t("repos.trackLabel")}>
              {(["releases", "branch"] as const).map((track) => (
                <button
                  key={track}
                  role="radio"
                  aria-checked={repo.track === track}
                  className={`seg-btn ${repo.track === track ? "is-on" : ""}`}
                  disabled={busy}
                  onClick={() => repo.track !== track && void setRepo(repo.id, { track })}
                >
                  {t(track === "releases" ? "repos.trackReleases" : "repos.trackBranch")}
                </button>
              ))}
            </div>
            <select
              className="repo-pin"
              value={pinValue}
              disabled={busy}
              aria-label={t("repos.pinLabel")}
              onFocus={() => void openPins()}
              onMouseDown={() => void openPins()}
              onChange={(e) => void setRepo(repo.id, { pin: e.target.value || null })}
            >
              <option value="">{t("repos.pinNone")}</option>
              {!pinKnown && repo.pin && <option value={repo.pin}>{repo.pin}</option>}
              {refs === null && <option disabled>{t("repos.pinLoading")}</option>}
              {refs && refs.tags.length > 0 && (
                <optgroup label={t("repos.pinTags")}>
                  {refs.tags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </optgroup>
              )}
              {refs && refs.branches.length > 0 && (
                <optgroup label={t("repos.pinBranches")}>
                  {refs.branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </optgroup>
              )}
              {refs && refs.commits.length > 0 && (
                <optgroup label={t("repos.pinCommits")}>
                  {refs.commits.map(([sha, subject]) => (
                    <option key={sha} value={sha}>
                      {sha} {subject}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        )}

        <div className="repos-joined repo-actions">
          {repo.fonts > 0 && (
            <button
              className="repos-btn"
              onClick={() => setNav({ kind: "folder", path: repo.fontsDir })}
              title={t("repos.showFontsTitle")}
            >
              <Type size={13} strokeWidth={1.5} />
              <span>{t("repos.showFonts")}</span>
            </button>
          )}
          {!local && (
            <button
              className={`repos-btn${repo.updateAvailable && !repo.pin ? " repos-btn-primary" : ""}`}
              disabled={busy}
              onClick={() => void updateRepo(repo.id)}
            >
              {busy ? <Loader2 size={13} className="spin" /> : <ArrowUpCircle size={13} strokeWidth={1.5} />}
              <span>{t("repos.update")}</span>
            </button>
          )}
          {repo.hasSources && (
            <button
              className="repos-btn"
              disabled={busy || toolsSettingUp}
              onClick={() => void build()}
              title={t("repos.buildTitle")}
            >
              {toolsSettingUp ? <Loader2 size={13} className="spin" /> : <Hammer size={13} strokeWidth={1.5} />}
              <span>{t("repos.build")}</span>
            </button>
          )}
          {local ? (
            <button
              className="repos-btn repos-btn-icon"
              onClick={() => void revealItemInDir(repo.local ?? "").catch(() => {})}
              title={t("repos.reveal")}
              aria-label={t("repos.reveal")}
            >
              <FolderOpen size={13} strokeWidth={1.5} />
            </button>
          ) : (
            web && (
              <button
                className="repos-btn repos-btn-icon"
                onClick={() => void openUrl(web).catch(() => {})}
                title={t("repos.openWeb")}
                aria-label={t("repos.openWeb")}
              >
                <ExternalLink size={13} strokeWidth={1.5} />
              </button>
            )
          )}
          <button
            className={`repos-btn${confirmRemove ? " repos-btn-danger" : " repos-btn-icon"}`}
            disabled={busy}
            onClick={() => (confirmRemove ? void removeRepo(repo.id) : setConfirmRemove(true))}
            title={t(local ? "repos.unlink" : "repos.remove")}
            aria-label={t(local ? "repos.unlink" : "repos.remove")}
          >
            <Trash2 size={13} strokeWidth={1.5} />
            {confirmRemove && <span>{t("repos.confirmRemove")}</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
