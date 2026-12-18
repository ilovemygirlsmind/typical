import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { ipc, type RefList, type Repo, type RepoTrack, type SyncInfo } from "../lib/ipc";
import {
  parseDoc,
  sameCuration,
  syncStep,
  looksLikeWipe,
  type Curation,
  type Flat,
  type RepoSpec,
} from "../lib/sync/core";
import { planChanges } from "../lib/sync/plan";
import { parseRepoList } from "../lib/repoList";
import { inFolder } from "../lib/folders";
import { cloudFontsDir } from "../lib/cloud";
import { adobeFamilies, type AdobeDeviceList } from "../lib/adobeFonts";
import { toast } from "../design/primitives/Toast";
import { t } from "../lib/i18n";
import { useFontStore } from "./fontStore";

export type SyncStatus = "off" | "idle" | "syncing" | "error";

export interface SyncDevice {
  id: string;
  name: string;
  updatedAt: string;
}

interface CloudStore {
  info: SyncInfo | null;
  status: SyncStatus;
  /** Followed repos being brought in by a sync (first sync on a new computer). */
  repoProgress: { done: number; total: number } | null;
  error: string | null;
  lastSyncedAt: number | null;
  devices: SyncDevice[];
  /** The Adobe Fonts families each other computer says it has (empty while the Adobe setting
   *  is off here). */
  adobeLists: AdobeDeviceList[];
  repos: Repo[];
  /** ids of repos with work in flight */
  busy: string[];
  adding: boolean;
  checking: boolean;
  toolsReady: boolean;
  toolsSettingUp: boolean;
  /** A list being followed one repository at a time. */
  importing: { done: number; total: number; current: string } | null;
  /** Addresses from the last list that couldn't be followed, with the reason. */
  importFailures: { url: string; reason: string }[];
  /** A repo the Repos screen should scroll to and briefly mark; set when coming from a font. */
  focusRepo: string | null;

  init: () => Promise<void>;
  configureSync: (dir: string | null, enabled: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
  addRepo: (url: string, track: RepoTrack) => Promise<boolean>;
  importList: (text: string) => Promise<void>;
  clearImportFailures: () => void;
  linkLocal: (path: string) => Promise<void>;
  updateRepo: (id: string) => Promise<void>;
  setRepo: (id: string, patch: { pin?: string | null; track?: RepoTrack }) => Promise<void>;
  removeRepo: (id: string) => Promise<void>;
  buildRepo: (id: string) => Promise<void>;
  setupTools: () => Promise<boolean>;
  checkAll: (quiet?: boolean) => Promise<void>;
  loadRefs: (id: string) => Promise<RefList | null>;
}

// Repos the user removed here, so sync passes the removal on instead of
// treating the repo as "not cloned yet".
const removedUrls = new Set<string>();
let started = false;
let running = false;
let again = false;
let lastStamp = "";
let debounce: ReturnType<typeof setTimeout> | undefined;
let catalogTimer: ReturnType<typeof setTimeout> | undefined;

const specOf = (r: Repo): RepoSpec => ({ url: r.url, pin: r.pin, track: r.track, build: r.build });

/** What this computer tells the others about its Adobe Fonts: the family names while the
 *  setting is on, null (share nothing) while it is off, and undefined while the library is
 *  still being read, so a half-read library never empties the list the others see. */
function localAdobe() {
  const s = useFontStore.getState();
  if (!s.settings.adobeFontsEnabled) return null;
  if (s.phase !== "ready") return undefined;
  return adobeFamilies(s.fonts);
}

let adobeSig = "";
/** True when the Adobe families (or the setting) changed since the last look. */
function adobeChanged(): boolean {
  const list = localAdobe();
  const sig = list === undefined ? adobeSig : list === null ? "off" : list.map((f) => `${f.name}\t${f.styles}`).join("\n");
  if (sig === adobeSig) return false;
  adobeSig = sig;
  return true;
}

function localCuration(base: Flat | null): Curation {
  const s = useFontStore.getState();
  const repos: Record<string, RepoSpec> = {};
  for (const r of useCloudStore.getState().repos) {
    if (!r.local && r.url) repos[r.url] = specOf(r);
  }
  // A repo the shared library lists but this computer hasn't cloned yet is
  // still wanted, unless it was removed here on purpose.
  if (base) {
    for (const [key, value] of Object.entries(base)) {
      if (!key.startsWith("r\u001f")) continue;
      const url = key.slice(2);
      if (repos[url] || removedUrls.has(url)) continue;
      try {
        const spec = JSON.parse(value) as Partial<RepoSpec>;
        repos[url] = {
          url,
          pin: spec.pin ?? null,
          track: spec.track === "branch" ? "branch" : "releases",
          build: Boolean(spec.build),
        };
      } catch {
        // unreadable entry: leave it out
      }
    }
  }
  return {
    tags: s.tags,
    collections: s.collections,
    favorites: s.favorites,
    notes: s.notes,
    makers: s.makers,
    tagColors: s.tagColors,
    cardAxes: s.cardAxes,
    repos,
  };
}

async function refreshLibrary() {
  const fonts = useFontStore.getState();
  try {
    useFontStore.setState({ settings: await ipc.getSettings() });
  } catch {
    return;
  }
  if (fonts.phase !== "scanning") await fonts.rescan();
}

async function applyMerged(local: Curation, merged: Curation) {
  const plan = planChanges(local, merged);
  for (const [family, tags] of plan.tags) await ipc.setTags(family, tags);
  for (const name of plan.deletedCollections) await ipc.deleteCollection(name);
  for (const [name, members] of plan.collections) await ipc.setCollection(name, members);
  for (const [family, on] of plan.favorites) await ipc.setFavorite(family, on);
  for (const [family, note] of plan.notes) await ipc.setNote(family, note);
  for (const [family, maker] of plan.makers) await ipc.setMaker(family, maker);
  useFontStore.setState({
    tags: merged.tags,
    collections: merged.collections,
    favorites: merged.favorites,
    notes: merged.notes,
    makers: merged.makers,
  });
  if (JSON.stringify(merged.tagColors ?? {}) !== JSON.stringify(useFontStore.getState().tagColors)) {
    useFontStore.getState().setTagColors(merged.tagColors ?? {});
  }
  if (JSON.stringify(merged.cardAxes ?? {}) !== JSON.stringify(useFontStore.getState().cardAxes)) {
    useFontStore.getState().setAllCardAxes(merged.cardAxes ?? {});
  }

  const repos = useCloudStore.getState().repos;
  const byUrl = new Map(repos.filter((r) => !r.local).map((r) => [r.url, r]));
  let touched = false;
  for (const url of plan.removeRepos) {
    const repo = byUrl.get(url);
    if (!repo) continue;
    await ipc.repoRemove(repo.id).catch(() => {});
    touched = true;
  }
  for (const spec of plan.changeRepos) {
    const repo = byUrl.get(spec.url);
    if (!repo) continue;
    await ipc.repoSet(repo.id, spec.pin, spec.track, spec.build).catch(() => {});
    touched = true;
  }
  const toAdd = plan.addRepos.filter((spec) => !byUrl.has(spec.url));
  let added = 0;
  if (toAdd.length > 0) useCloudStore.setState({ repoProgress: { done: 0, total: toAdd.length } });
  for (const spec of toAdd) {
    // Cloning can take a while and can fail offline; either way the repo stays
    // wanted and is tried again on the next start.
    try {
      await ipc.repoAdd(spec.url, spec.pin, spec.track, spec.build);
      touched = true;
    } catch {
      // stays listed in the shared library
    }
    added++;
    useCloudStore.setState({ repoProgress: { done: added, total: toAdd.length } });
    // Show fonts as they arrive rather than all at the end.
    if (touched && added % 10 === 0 && added < toAdd.length) {
      useCloudStore.setState({ repos: await ipc.repoList() });
      await refreshLibrary();
    }
  }
  if (toAdd.length > 0) useCloudStore.setState({ repoProgress: null });
  if (touched) {
    useCloudStore.setState({ repos: await ipc.repoList() });
    await refreshLibrary();
  }
}

let waitingForLibrary = false;

async function runSync(): Promise<void> {
  const cloud = useCloudStore.getState();
  if (!cloud.info?.enabled) return;
  if (running) {
    again = true;
    return;
  }
  // Until the library has been read, this computer's tags, collections and
  // favorites look empty, and syncing then would remove them everywhere.
  if (!useFontStore.getState().loaded) {
    if (!waitingForLibrary) {
      waitingForLibrary = true;
      const unsub = useFontStore.subscribe((s) => {
        if (!s.loaded) return;
        unsub();
        waitingForLibrary = false;
        void runSync();
      });
    }
    return;
  }
  running = true;
  useCloudStore.setState({ status: "syncing" });
  try {
    const read = await ipc.syncRead();
    const docs = read.docs.map(parseDoc).filter((d) => d !== null);
    let base: Flat | null = null;
    try {
      base = read.base ? (JSON.parse(read.base) as Flat) : null;
    } catch {
      base = null;
    }
    const local = localCuration(base);
    const adobe = localAdobe();
    const out = syncStep({
      device: cloud.info.deviceId,
      name: cloud.info.deviceName,
      local,
      base,
      docs,
      now: Date.now(),
      ...(adobe === undefined ? {} : { adobe }),
    });
    if (looksLikeWipe(out)) {
      // Leave both this computer and the shared library as they are.
      useCloudStore.setState({ status: "error", error: t("sync.heldWipe", { count: out.removed }) });
      return;
    }
    if (!sameCuration(out.curation, local)) await applyMerged(local, out.curation);
    lastStamp = await ipc.syncCommit(out.write ? JSON.stringify(out.doc) : null, JSON.stringify(out.base));
    for (const url of [...removedUrls]) if (!(url in out.curation.repos)) removedUrls.delete(url);
    const devices = docs
      .filter((d) => d.device !== cloud.info!.deviceId)
      .map((d) => ({ id: d.device, name: d.name, updatedAt: d.updatedAt }));
    useCloudStore.setState({
      status: "idle",
      error: null,
      lastSyncedAt: Date.now(),
      devices,
      adobeLists: useFontStore.getState().settings.adobeFontsEnabled ? out.adobeLists : [],
    });
  } catch (e) {
    useCloudStore.setState({ status: "error", error: String(e) });
  } finally {
    running = false;
    if (again) {
      again = false;
      void runSync();
    }
  }
}

function scheduleSync(delay = 1200) {
  if (!useCloudStore.getState().info?.enabled) return;
  clearTimeout(debounce);
  debounce = setTimeout(() => void runSync(), delay);
}

function scheduleCatalog() {
  if (!useCloudStore.getState().info?.enabled) return;
  clearTimeout(catalogTimer);
  catalogTimer = setTimeout(() => void ipc.syncCatalog().catch(() => {}), 4000);
}

const withBusy = async <T,>(id: string, work: () => Promise<T>): Promise<T | undefined> => {
  useCloudStore.setState((s) => ({ busy: [...s.busy, id] }));
  try {
    return await work();
  } finally {
    useCloudStore.setState((s) => ({ busy: s.busy.filter((b) => b !== id) }));
  }
};

const putRepo = (repo: Repo) =>
  useCloudStore.setState((s) => ({
    repos: s.repos.some((r) => r.id === repo.id)
      ? s.repos.map((r) => (r.id === repo.id ? repo : r))
      : [...s.repos, repo],
  }));

// Tags are lowercase everywhere else in the app. An early build of list import wrote the list's
// tag as typed ("Use & Modify"), which made a second tag beside the lowercase one. Fold them.
async function foldTagCase(): Promise<void> {
  const tags = { ...useFontStore.getState().tags };
  let changed = false;
  for (const [family, list] of Object.entries(tags)) {
    const folded = [...new Set(list.map((x) => x.trim().toLowerCase()).filter(Boolean))];
    if (folded.length === list.length && folded.every((x, i) => x === list[i])) continue;
    try {
      await ipc.setTags(family, folded);
      tags[family] = folded;
      changed = true;
    } catch {
      // left as it was; tried again next launch
    }
  }
  if (changed) useFontStore.setState({ tags });
}

const RECHECK_REPOS_MS = 4 * 60 * 60 * 1000;

export const useCloudStore = create<CloudStore>((set, get) => ({
  info: null,
  status: "off",
  repoProgress: null,
  error: null,
  lastSyncedAt: null,
  devices: [],
  adobeLists: [],
  repos: [],
  busy: [],
  adding: false,
  checking: false,
  toolsReady: false,
  toolsSettingUp: false,
  importing: null,
  importFailures: [],
  focusRepo: null,

  init: async () => {
    if (started) return;
    started = true;
    try {
      const [info, repos, toolsReady] = await Promise.all([
        ipc.syncInfo(),
        ipc.repoList(),
        ipc.buildToolsReady(),
      ]);
      set({ info, repos, toolsReady, status: info.enabled ? "idle" : "off" });
      void foldTagCase();
    } catch {
      return;
    }
    await listen("repos:changed", () => {
      void ipc.repoList().then((repos) => set({ repos }));
    });

    // Any change to the things that sync starts a sync shortly after.
    useFontStore.subscribe((s, prev) => {
      if (
        s.tags !== prev.tags ||
        s.collections !== prev.collections ||
        s.favorites !== prev.favorites ||
        s.notes !== prev.notes ||
        s.makers !== prev.makers ||
        s.tagColors !== prev.tagColors ||
        s.cardAxes !== prev.cardAxes
      ) {
        scheduleSync();
      }
      if (s.fonts !== prev.fonts) scheduleCatalog();
      if ((s.fonts !== prev.fonts || s.settings !== prev.settings || s.phase !== prev.phase) && adobeChanged()) {
        // Turning the setting off also forgets what the other computers listed.
        if (!s.settings.adobeFontsEnabled) set({ adobeLists: [] });
        scheduleSync();
      }
    });

    // Other devices' changes arrive as files; poll for them cheaply.
    setInterval(() => {
      if (!get().info?.enabled || running) return;
      void ipc
        .syncStamp()
        .then((stamp) => {
          if (stamp !== lastStamp) void runSync();
        })
        .catch(() => {});
    }, 8000);
    window.addEventListener("focus", () => scheduleSync(200));

    if (get().info?.enabled) {
      void runSync();
      scheduleCatalog();
    }
    // Look for new releases once a session, quietly, a little after launch.
    if (get().repos.some((r) => !r.local)) setTimeout(() => void get().checkAll(true), 15000);
    // ...and again every few hours for as long as the app stays open.
    setInterval(() => {
      if (get().repos.some((r) => !r.local)) void get().checkAll(true);
    }, RECHECK_REPOS_MS);
  },

  configureSync: async (dir, enabled) => {
    try {
      const info = await ipc.syncConfigure(dir, enabled);
      set({ info, status: info.enabled ? "idle" : "off", error: null, devices: [] });
      lastStamp = "";
      await refreshLibrary();
      if (info.enabled) {
        await runSync();
        scheduleCatalog();
      }
    } catch (e) {
      toast.error(t("sync.couldntSetUp"), String(e));
    }
  },

  syncNow: async () => {
    await runSync();
    void ipc.syncCatalog().catch(() => {});
  },

  addRepo: async (url, track) => {
    set({ adding: true });
    try {
      const repo = await ipc.repoAdd(url.trim(), null, track, false);
      removedUrls.delete(repo.url);
      putRepo(repo);
      await refreshLibrary();
      scheduleSync(0);
      if (repo.fonts > 0) {
        toast.success(t("repos.added"), t("repos.addedSub", { count: repo.fonts, name: repoName(repo) }));
      } else {
        toast.success(t("repos.added"), t(repo.hasSources ? "repos.addedSourcesOnly" : "repos.addedNoFonts"));
      }
      return true;
    } catch (e) {
      toast.error(t("repos.couldntAdd"), String(e));
      return false;
    } finally {
      set({ adding: false });
    }
  },

  importList: async (text) => {
    if (get().importing) return;
    const { sections, urls } = parseRepoList(text);
    if (urls.length === 0 && sections.every((sec) => sec.folders.length === 0)) {
      toast.error(t("repos.importEmpty"));
      return;
    }
    const failures: { url: string; reason: string }[] = [];
    const familiesBySection = sections.map(() => new Set<string>());
    let added = 0;
    let already = 0;
    let done = 0;
    set({ importing: { done: 0, total: urls.length, current: urls[0] ?? "" }, importFailures: [] });
    for (let si = 0; si < sections.length; si++) {
      for (const url of sections[si].urls) {
        set({ importing: { done, total: urls.length, current: url } });
        done++;
        try {
          const repo = await ipc.repoAdd(url, null, "releases", false);
          removedUrls.delete(repo.url);
          putRepo(repo);
          added++;
          for (const f of repo.families) familiesBySection[si].add(f);
        } catch (e) {
          const reason = String(e);
          if (reason.includes("already followed")) {
            already++;
            const known = get().repos.find((r) => r.url.toLowerCase() === url.toLowerCase());
            for (const f of known?.families ?? []) familiesBySection[si].add(f);
          } else failures.push({ url, reason });
        }
      }
    }
    set({ importing: null, importFailures: failures });
    await refreshLibrary();

    // "folder:" lines: the fonts already in those folders join the section's collection too.
    const cloudDir = cloudFontsDir(get().info);
    const fonts = useFontStore.getState().fonts;
    sections.forEach((sec, si) => {
      for (const folder of sec.folders) {
        const full = /^([a-z]:[\\/]|[\\/])/i.test(folder)
          ? folder
          : cloudDir
            ? `${cloudDir}${cloudDir.includes("\\") ? "\\" : "/"}${folder.replace(/[\\/]/g, cloudDir.includes("\\") ? "\\" : "/")}`
            : null;
        if (!full) continue;
        for (const f of fonts) if (inFolder(f.path, full)) familiesBySection[si].add(f.family);
      }
    });

    for (let si = 0; si < sections.length; si++) {
      const { collection, tag } = sections[si];
      const families = familiesBySection[si];
      if (collection && families.size > 0) {
        const store = useFontStore.getState();
        const members = [...new Set([...(store.collections[collection] ?? []), ...families])];
        try {
          await ipc.setCollection(collection, members);
          useFontStore.setState({ collections: { ...store.collections, [collection]: members } });
        } catch {
          // the fonts are still there; only the grouping was skipped
        }
      }
      const cleanTag = tag?.trim().toLowerCase();
      if (cleanTag && families.size > 0) {
        const tags = { ...useFontStore.getState().tags };
        for (const family of families) {
          const have = tags[family] ?? [];
          if (have.includes(cleanTag)) continue;
          try {
            await ipc.setTags(family, [...have, cleanTag]);
            tags[family] = [...have, cleanTag];
          } catch {
            // the font is still there; only its tag was skipped
          }
        }
        useFontStore.setState({ tags });
      }
    }
    scheduleSync(0);
    const summary = t("repos.importSummary", { added, already, failed: failures.length });
    if (failures.length > 0) toast.error(t("repos.importDone"), summary);
    else toast.success(t("repos.importDone"), summary);
  },

  clearImportFailures: () => set({ importFailures: [] }),

  linkLocal: async (path) => {
    set({ adding: true });
    try {
      const repo = await ipc.repoLinkLocal(path);
      putRepo(repo);
      await refreshLibrary();
      toast.success(t("repos.linked"), t("repos.addedSub", { count: repo.fonts, name: repoName(repo) }));
    } catch (e) {
      toast.error(t("repos.couldntAdd"), String(e));
    } finally {
      set({ adding: false });
    }
  },

  updateRepo: async (id) => {
    await withBusy(id, async () => {
      try {
        const repo = await ipc.repoUpdate(id);
        putRepo(repo);
        await refreshLibrary();
        if (repo.error) toast.error(t("repos.couldntUpdate"), repo.error);
        else toast.success(t("repos.updated"), `${repoName(repo)} · ${repo.refName ?? ""}`);
      } catch (e) {
        toast.error(t("repos.couldntUpdate"), String(e));
      }
    });
  },

  setRepo: async (id, patch) => {
    const cur = get().repos.find((r) => r.id === id);
    if (!cur) return;
    const pin = patch.pin !== undefined ? patch.pin : cur.pin;
    const track = patch.track ?? cur.track;
    await withBusy(id, async () => {
      try {
        const repo = await ipc.repoSet(id, pin, track, cur.build);
        putRepo(repo);
        await refreshLibrary();
        if (repo.error) toast.error(t("repos.couldntUpdate"), repo.error);
        scheduleSync(0);
      } catch (e) {
        toast.error(t("repos.couldntUpdate"), String(e));
      }
    });
  },

  removeRepo: async (id) => {
    const repo = get().repos.find((r) => r.id === id);
    if (!repo) return;
    await withBusy(id, async () => {
      try {
        await ipc.repoRemove(id);
        if (!repo.local && repo.url) removedUrls.add(repo.url);
        set((s) => ({ repos: s.repos.filter((r) => r.id !== id) }));
        const nav = useFontStore.getState().nav;
        if (nav.kind === "folder" && nav.path === repo.fontsDir) {
          useFontStore.getState().setNav({ kind: "repos" });
        }
        await refreshLibrary();
        scheduleSync(0);
      } catch (e) {
        toast.error(t("repos.couldntRemove"), String(e));
      }
    });
  },

  setupTools: async () => {
    set({ toolsSettingUp: true });
    try {
      await ipc.buildToolsSetup();
      set({ toolsReady: true });
      toast.success(t("repos.toolsReady"));
      return true;
    } catch (e) {
      toast.error(t("repos.couldntSetUpTools"), String(e));
      return false;
    } finally {
      set({ toolsSettingUp: false });
    }
  },

  buildRepo: async (id) => {
    await withBusy(id, async () => {
      try {
        const { repo } = await ipc.repoBuild(id);
        putRepo(repo);
        await refreshLibrary();
        scheduleSync(0);
        toast.success(t("repos.built"), t("repos.addedSub", { count: repo.fonts, name: repoName(repo) }));
      } catch (e) {
        toast.error(t("repos.couldntBuild"), String(e));
      }
    });
  },

  checkAll: async (quiet = false) => {
    if (get().checking) return;
    set({ checking: true });
    try {
      const repos = await ipc.repoCheckAll();
      set({ repos });
      const fresh = repos.filter((r) => r.updateAvailable && !r.pin).length;
      if (fresh > 0) toast.success(t("repos.updatesFound", { count: fresh }));
      else if (!quiet) toast.success(t("repos.upToDate"));
    } catch (e) {
      if (!quiet) toast.error(t("repos.couldntCheck"), String(e));
    } finally {
      set({ checking: false });
    }
  },

  loadRefs: async (id) => {
    try {
      return await ipc.repoRefs(id);
    } catch (e) {
      toast.error(t("repos.couldntCheck"), String(e));
      return null;
    }
  },
}));

export function repoName(repo: Pick<Repo, "url" | "local" | "id">): string {
  if (repo.url) {
    const parts = repo.url.replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
    return parts.slice(-2).join("/");
  }
  if (repo.local) return repo.local.split(/[\\/]/).filter(Boolean).pop() ?? repo.id;
  return repo.id;
}

export function repoWebUrl(repo: Pick<Repo, "url">): string | null {
  if (repo.url.startsWith("https://")) return repo.url;
  const m = /^git@([^:]+):(.+?)(\.git)?$/.exec(repo.url);
  return m ? `https://${m[1]}/${m[2]}` : null;
}
