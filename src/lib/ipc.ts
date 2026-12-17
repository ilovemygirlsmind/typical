import { invoke } from "@tauri-apps/api/core";
import type { AdobeInfo } from "./adobeFonts";

export type FontFormat = "otf" | "ttf" | "woff" | "woff2" | "unknown";
export type FontSource = "system" | "user" | "managed";
export type Classification = "serif" | "sans" | "mono" | "display" | "script" | "unknown";

export interface VariationAxis {
  tag: string;
  min: number;
  default: number;
  max: number;
}

export interface FontFace {
  id: string;
  path: string;

  previewPath: string | null;
  faceIndex: number;
  family: string;
  style: string;
  postscriptName: string | null;
  foundry: string | null;
  makerUrl?: string | null;
  license: string | null;
  licenseUrl: string | null;
  format: FontFormat;
  isVariable: boolean;
  axes: VariationAxis[];
  weight: number;
  italic: boolean;
  monospaced: boolean;
  classification: Classification;
  scripts: string[];
  features: string[];
  glyphCount: number;
  fileSize: number;
  source: FontSource;
  installable: boolean;
  deactivatable: boolean;
  active: boolean;
  /** Set for a font Creative Cloud keeps (Adobe Fonts); read in place, never copied. */
  adobe?: AdobeInfo | null;
}

/** How far a line reaches in a font at chosen axis values, in ems (see ink_extent.rs). */
export interface InkExtent {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  ascent: number;
  descent: number;
  /** Each inked glyph: [pen x, left, right, bottom, top] in ems. */
  glyphs?: [number, number, number, number, number][];
}

export interface AdobeFontsStatus {
  /** Creative Cloud's font list was found on this computer. */
  found: boolean;
  fonts: number;
  families: number;
}

export interface TrashEntry {
  id: string;
  originalPath: string;
  trashedPath: string;
  family: string;
  trashedAt: number;
}

export interface ExportGroup {
  name: string;
  files: { path: string; readFrom: string | null }[];
}

export interface ExportReport {
  folder: string;
  families: number;
  files: number;
  failed: string[];
}

export interface InstallResult {
  installed: FontFace[];
  errors: string[];
  duplicates: string[];
  folders: { name: string; families: string[] }[];
  families: string[];
  skippedStatic: string[];
}

export interface ScanProgress {
  done: number;
  total: number;
}

export interface InstallProgress {
  file: string;
  done: number;
  total: number;
  ok: boolean;
  error: string | null;
}

export type AdobeApp = "photoshop" | "illustrator";

export interface Editor {
  id: string;
  name: string;
  program: string;
  args: string;
}

export interface EditorsInfo {
  editors: Editor[];
  suggested: Editor | null;
}

export interface AppSettings {
  extraDirs: string[];
  watchEnabled: boolean;
  autoActivateImports: boolean;
  libraryDir: string | null;
  libraryDirEnabled: boolean;
  affinityEnabled: boolean;
  affinityDeactivateOnQuit: boolean;
  onlineFontsEnabled: boolean;
  keepStaticStyles: boolean;
  /** Show the fonts Creative Cloud keeps (Adobe Fonts) in the library. */
  adobeFontsEnabled: boolean;
}

export interface OnlineFamily {
  id: string;
  family: string;
  category: string;
  weights: number[];
  styles: string[];
  subsets: string[];
  variable: boolean;
  license: string;
  lastModified: string;
}

export interface OnlineCatalogue {
  fetchedAt: number;
  fromCache: boolean;
  families: OnlineFamily[];
}

export interface OnlineFile {
  name: string;
  style: string;
  weight: number;
  filename: string;
  postScriptName: string;
  fullName: string;
  copyright: string;
}

export interface OnlineFamilyDetail {
  id: string;
  family: string;
  designer: string;
  category: string;
  license: string;
  licenseName: string;
  licenseUrl: string;
  reservedFontName: string | null;
  copyright: string;
  files: OnlineFile[];
  licenseText: string;
  sourceDir: string;
}

export interface OnlineDownloadResult {
  family: string;
  families: string[];
  paths: string[];
  licensePath: string;
}

export interface OnlineProgress {
  id: string;
  file: string;
  done: number;
  total: number;
  bytes: boolean;
}

export interface NerdFamily {
  id: string;
  family: string;
  patchedName: string;
  original: string;
  description: string;
  license: string;
  licenseName: string;
  licenseShort: string;
  reservedName: boolean;
  monospaced: boolean;
  version: string;
  previewSource: string;
  sha256: string;
}

export interface NerdCatalogue {
  fetchedAt: number;
  fromCache: boolean;
  release: string;
  families: NerdFamily[];
}

export type NerdVariant = "standard" | "mono" | "propo";

export interface AffinityConnection {
  reachable: boolean;
  version: string | null;
  docCount: number;
  error: string | null;
}

export type InstallMode = "link" | "move" | "cloud";

export interface SyncInfo {
  deviceId: string;
  deviceName: string;
  dir: string | null;
  enabled: boolean;
  dropboxDir: string | null;
  suggestedDir: string | null;
}

export interface SyncRead {
  docs: string[];
  base: string | null;
  stamp: string;
}

export type RepoTrack = "releases" | "branch";

export interface Repo {
  id: string;
  url: string;
  local: string | null;
  pin: string | null;
  track: RepoTrack;
  build: boolean;
  refName: string | null;
  rev: string | null;
  latest: string | null;
  latestRev: string | null;
  updateAvailable: boolean;
  checkedAt: number;
  fonts: number;
  families: string[];
  fontsDir: string;
  hasSources: boolean;
  /** A line about the typeface, for repos Typical knows something about. */
  about?: string | null;
  fromReleaseAssets: boolean;
  branch: string | null;
  dirty: number;
  error: string | null;
}

export interface RefList {
  tags: string[];
  branches: string[];
  commits: [string, string][];
}

export const ipc = {
  getSettings: () => invoke<AppSettings>("get_settings"),
  setSettings: (settings: AppSettings) => invoke<void>("set_settings", { settings }),
  defaultLibraryDir: () => invoke<string>("default_library_dir"),
  portableDir: () => invoke<string | null>("portable_dir"),
  affinityConnection: () => invoke<AffinityConnection>("affinity_connection"),
  affinitySessionActivate: (paths: string[]) =>
    invoke<string[]>("affinity_session_activate", { paths }),
  onlineCatalogue: (force: boolean) => invoke<OnlineCatalogue>("online_catalogue", { force }),
  onlineFamily: (id: string) => invoke<OnlineFamilyDetail>("online_family", { id }),
  onlineDownload: (id: string) => invoke<OnlineDownloadResult>("online_download", { id }),
  onlinePreview: (id: string) => invoke<string>("online_preview", { id }),
  onlineCardPreview: (id: string) => invoke<ArrayBuffer>("online_card_preview", { id }),
  onlineClearStaging: (id: string) => invoke<void>("online_clear_staging", { id }),
  onlineHosts: () => invoke<string[]>("online_hosts"),
  nerdCatalogue: (force: boolean) => invoke<NerdCatalogue>("nerd_catalogue", { force }),
  nerdPreview: (id: string) => invoke<string>("nerd_preview", { id }),
  nerdDownload: (id: string, variants: NerdVariant[]) =>
    invoke<OnlineDownloadResult>("nerd_download", { id, variants }),
  nerdClearStaging: (id: string) => invoke<void>("nerd_clear_staging", { id }),
  getCovers: () => invoke<Record<string, string>>("get_covers"),
  setCover: (family: string, source: string) => invoke<string>("set_cover", { family, source }),
  removeCover: (family: string) => invoke<void>("remove_cover", { family }),
  scanFonts: () => invoke<FontFace[]>("scan_fonts"),
  adobeFontsStatus: () => invoke<AdobeFontsStatus>("adobe_fonts_status"),
  inkExtent: (path: string, faceIndex: number, text: string, axes: [string, number][]) =>
    invoke<InkExtent>("ink_extent", { path, faceIndex, text, axes }),
  setFontActive: (path: string, active: boolean) =>
    invoke<void>("set_font_active", { path, active }),
  setFontsActive: (paths: string[], active: boolean) =>
    invoke<void>("set_fonts_active", { paths, active }),
  setFontsActiveSession: (paths: string[]) =>
    invoke<void>("set_fonts_active_session", { paths }),
  installFonts: (paths: string[], existing: string[], mode: InstallMode) =>
    invoke<InstallResult>("install_fonts", { paths, existing, mode }),
  uninstallFont: (path: string, family: string) =>
    invoke<TrashEntry>("uninstall_font", { path, family }),
  listTrash: () => invoke<TrashEntry[]>("list_trash"),
  restoreFromTrash: (entryId: string) => invoke<void>("restore_from_trash", { entryId }),
  deleteTrashEntry: (entryId: string) => invoke<void>("delete_trash_entry", { entryId }),
  emptyTrash: () => invoke<void>("empty_trash"),
  getTags: () => invoke<Record<string, string[]>>("get_tags"),
  setTags: (family: string, tags: string[]) => invoke<void>("set_tags", { family, tags }),
  getFavorites: () => invoke<string[]>("get_favorites"),
  getNotes: () => invoke<Record<string, string>>("get_notes"),
  setNote: (family: string, note: string) => invoke<void>("set_note", { family, note }),
  getMakers: () => invoke<Record<string, string>>("get_makers"),
  setMaker: (family: string, maker: string) => invoke<void>("set_maker", { family, maker }),
  setFavorite: (family: string, favorite: boolean) =>
    invoke<void>("set_favorite", { family, favorite }),
  getCharset: (path: string, faceIndex: number) =>
    invoke<number[]>("get_charset", { path, faceIndex }),
  getFeatures: (path: string, faceIndex: number) =>
    invoke<string[]>("get_features", { path, faceIndex }),
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
  writeBinaryFile: (path: string, data: number[]) =>
    invoke<void>("write_binary_file", { path, data }),
  getCollections: () => invoke<Record<string, string[]>>("get_collections"),
  setCollection: (name: string, families: string[]) =>
    invoke<void>("set_collection", { name, families }),
  deleteCollection: (name: string) => invoke<void>("delete_collection", { name }),
  renameCollection: (from: string, to: string) =>
    invoke<void>("rename_collection", { from, to }),
  exportFont: (src: string, dest: string) => invoke<void>("export_font", { src, dest }),
  writeTextFile: (path: string, content: string) =>
    invoke<void>("write_text_file", { path, content }),
  exportCollection: (destDir: string, name: string, families: ExportGroup[]) =>
    invoke<ExportReport>("export_collection", { destDir, name, families }),
  exportFonts: (paths: string[], destDir: string) =>
    invoke<number>("export_fonts", { paths, destDir }),
  adobeAvailable: () => invoke<boolean>("adobe_available"),
  studioAvailable: () => invoke<boolean>("studio_available"),
  openInStudio: (paths: string[]) => invoke<void>("studio_open", { paths }),
  editorsGet: () => invoke<EditorsInfo>("editors_get"),
  editorAdd: (title: string) => invoke<Editor[] | null>("editor_add", { title }),
  editorAddDetected: () => invoke<Editor[]>("editor_add_detected"),
  editorUpdate: (id: string, name: string, args: string) =>
    invoke<Editor[]>("editor_update", { id, name, args }),
  editorRemove: (id: string) => invoke<Editor[]>("editor_remove", { id }),
  editorOpen: (id: string, path: string) => invoke<void>("editor_open", { id, path }),
  applyFontInApp: (app: AdobeApp, postscriptName: string, label: string) =>
    invoke<string>("apply_font_in_app", { app, postscriptName, label }),
  affinityLink: () => invoke<AffinityConnection | null>("affinity_link"),
  setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
  getAutostart: () => invoke<boolean>("get_autostart"),
  getPreviewFont: (path: string, faceIndex: number) =>
    invoke<ArrayBuffer>("get_preview_font", { path, faceIndex }),
  getPrefs: () => invoke<Record<string, unknown> | null>("get_prefs"),
  setPrefs: (prefs: Record<string, unknown>) => invoke<void>("set_prefs", { prefs }),
  fontsWithChar: (paths: string[], codepoint: number) =>
    invoke<string[]>("fonts_with_char", { paths, codepoint }),
  copyToCloud: (families: [string, string[]][]) =>
    invoke<{ copied: number; already: number; errors: string[] }>("copy_to_cloud", { families }),
  fontSampleChars: (path: string, faceIndex: number, max: number) =>
    invoke<string>("font_sample_chars", { path, faceIndex, max }),
  setUiScale: (scale: number | null) => invoke<number>("set_ui_scale", { scale }),
  syncInfo: () => invoke<SyncInfo>("sync_info"),
  syncConfigure: (dir: string | null, enabled: boolean) =>
    invoke<SyncInfo>("sync_configure", { dir, enabled }),
  syncRead: () => invoke<SyncRead>("sync_read"),
  syncStamp: () => invoke<string>("sync_stamp"),
  syncCommit: (doc: string | null, base: string) => invoke<string>("sync_commit", { doc, base }),
  syncCatalog: () => invoke<number>("sync_catalog"),
  repoList: () => invoke<Repo[]>("repo_list"),
  repoAdd: (url: string, pin: string | null, track: RepoTrack, build: boolean) =>
    invoke<Repo>("repo_add", { url, pin, track, build }),
  repoUpdate: (id: string) => invoke<Repo>("repo_update", { id }),
  repoSet: (id: string, pin: string | null, track: RepoTrack, build: boolean) =>
    invoke<Repo>("repo_set", { id, pin, track, build }),
  repoCheckAll: () => invoke<Repo[]>("repo_check_all"),
  repoRefs: (id: string) => invoke<RefList>("repo_refs", { id }),
  repoRemove: (id: string) => invoke<void>("repo_remove", { id }),
  repoLinkLocal: (path: string) => invoke<Repo>("repo_link_local", { path }),
  repoBuild: (id: string) => invoke<{ repo: Repo; log: string }>("repo_build", { id }),
  buildToolsReady: () => invoke<boolean>("build_tools_ready"),
  buildToolsSetup: () => invoke<void>("build_tools_setup"),
};
