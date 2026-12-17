import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  ArrowUpToLine,
  Cloud,
  CloudOff,
  Columns2,
  Copy,
  Plus,
  Download,
  ExternalLink,
  FilePen,
  FileText,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  ImageOff,
  ImagePlus,
  PencilRuler,
  PenTool,
  Power,
  Star,
  Timer,
  Trash2,
  Type,
} from "lucide-react";
import type { MenuItem } from "../design/primitives/ContextMenu";
import { toast } from "../design/primitives/Toast";
import { allTags, familiesFor, useFontStore, type Family } from "../state/fontStore";
import { ipc, type FontFace } from "./ipc";
import { exportSpecimen } from "./specimen";
import { STUDIO_URL, studioPaths } from "./studio";
import { adobePage, familyAdobe, ownFaces } from "./adobeFonts";
import { groupOf } from "./related";
import { t } from "./i18n";
import { cloudFontsDir, makeCloudMatcher } from "./cloud";
import { useCloudStore } from "../state/cloudStore";

/** Says why nothing happened when every font asked for belongs to Adobe Fonts. */
function adobeStays() {
  toast.info(t("adobe.staysTitle"), t("adobe.staysBody"));
}

export async function exportFamily(family: Family) {
  if (ownFaces(family.faces).length === 0) return adobeStays();
  const dir = await open({
    directory: true,
    title: t("menu.exportFamilyTitle", { name: family.name }),
  });
  if (!dir) return;
  const paths = [...new Set(ownFaces(family.faces).map((f) => f.path))];
  try {
    const n = await ipc.exportFonts(paths, dir);
    toast.success(
      t("toast.exported", { name: family.name }),
      t("toast.filesCopied", { count: n, dir }),
    );
  } catch (e) {
    toast.error(t("toast.exportFailed"), String(e));
  }
}

export async function exportFace(path: string, suggestedName: string) {
  const dest = await save({
    defaultPath: suggestedName,
    title: t("menu.exportFontFile"),
  });
  if (!dest) return;
  try {
    await ipc.exportFont(path, dest);
    toast.success(t("toast.fontExported"), dest);
  } catch (e) {
    toast.error(t("toast.exportFailed"), String(e));
  }
}

function copyText(text: string, what: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(t("toast.copied", { what }), undefined, "tick"))
    .catch((e) => toast.error(t("toast.couldntCopy"), String(e)));
}

async function exportFamilies(families: Family[]) {
  if (families.every((f) => ownFaces(f.faces).length === 0)) return adobeStays();
  const dir = await open({
    directory: true,
    title: t("menu.exportFamiliesTitle", { count: families.length }),
  });
  if (!dir) return;
  const paths = [...new Set(families.flatMap((f) => ownFaces(f.faces).map((x) => x.path)))];
  try {
    const n = await ipc.exportFonts(paths, dir);
    toast.success(
      t("toast.exportedFamilies", { count: families.length }),
      t("toast.filesCopied", { count: n, dir }),
    );
  } catch (e) {
    toast.error(t("toast.exportFailed"), String(e));
  }
}

export async function exportCollection(name: string) {
  const s = useFontStore.getState();
  const map = familiesFor(s.fonts, s.tags);
  const members = (s.collections[name] ?? [])
    .map((n) => map.get(n))
    .filter((f): f is Family => Boolean(f));
  if (members.length === 0) {
    toast.error(t("toast.collectionEmpty", { name }));
    return;
  }
  // Fonts Adobe Fonts keeps are left out: their files stay with Creative Cloud.
  const families = members.filter((f) => ownFaces(f.faces).length > 0);
  if (families.length === 0) return adobeStays();
  const dir = await open({
    directory: true,
    title: t("menu.exportCollectionTitle", { name }),
  });
  if (!dir) return;
  const groups = families.map((f) => ({
    name: f.name,
    files: [...new Map(ownFaces(f.faces).map((x) => [x.path, x.previewPath])).entries()].map(
      ([path, readFrom]) => ({ path, readFrom }),
    ),
  }));
  try {
    const report = await ipc.exportCollection(dir, name, groups);
    if (report.failed.length > 0) {
      toast.error(t("toast.someFilesFailed", { count: report.failed.length }), report.failed[0]);
    }
    if (report.files === 0) return;
    toast.success(
      t("toast.collectionExported", { name }),
      t("toast.collectionExportedSub", { count: report.families, dir: report.folder }),
      undefined,
      {
        label: t("toast.showFolder"),
        run: () =>
          void revealItemInDir(report.folder).catch((e) =>
            toast.error(t("toast.couldntOpenFileManager"), String(e)),
          ),
      },
    );
  } catch (e) {
    toast.error(t("toast.exportFailed"), String(e));
  }
}

export async function exportFontList(families: Family[], title: string) {
  const dest = await save({
    defaultPath: `${title.replace(/[^\w-]+/g, "-").toLowerCase()}-fonts.md`,
    title: t("menu.exportListTitle"),
  });
  if (!dest) return;
  const lines = [
    `# ${t("fontlist.title", { title })}`,
    "",
    t("fontlist.sub", { count: families.length }),
    "",
    ...families.flatMap((f) => [
      `## ${f.name}`,
      `- ${t("fontlist.styles")}: ${f.faces.map((x) => x.style).join(", ")}`,
      `- ${t("fontlist.format")}: ${f.formats.join(", ").toUpperCase()}${
        f.isVariable ? ` (${t("fontlist.variable")})` : ""
      }`,
      ...(f.foundry ? [`- ${t("fontlist.foundry")}: ${f.foundry}`] : []),
      "",
    ]),
  ];
  try {
    await ipc.writeTextFile(dest, lines.join("\n"));
    toast.success(t("toast.fontListExported"), dest);
  } catch (e) {
    toast.error(t("toast.exportFailed"), String(e));
  }
}

const styleKey = (f: FontFace) => f.postscriptName ?? `${f.family} ${f.style}`;

function cloudMatch() {
  const dir = cloudFontsDir(useCloudStore.getState().info);
  return dir ? makeCloudMatcher(dir, []) : null;
}

/** For each family, one file per style that the cloud library doesn't have yet. Several copies
 *  of a style (Windows' own, one in your user fonts) would otherwise all be copied, side by side. */
function filesToCopy(families: Family[], match: (p: string) => string | null): [string, string[]][] {
  return families
    .map((fam): [string, string[]] => {
      const faces = ownFaces(fam.faces).filter((f) => !f.path.startsWith("http"));
      const inCloud = new Set(faces.filter((f) => match(f.path) === "cloud").map(styleKey));
      const pick = new Map<string, FontFace>();
      for (const f of faces) {
        if (match(f.path) === "cloud" || inCloud.has(styleKey(f))) continue;
        const cur = pick.get(styleKey(f));
        if (!cur || (f.active && !cur.active)) pick.set(styleKey(f), f);
      }
      return [fam.name, [...new Set([...pick.values()].map((f) => f.path))]];
    })
    .filter(([, paths]) => paths.length > 0);
}

/** "Copy to cloud library" and "Remove from cloud library", while sync is on. */
function cloudItems(families: Family[], copyLabel: string, removeLabel: string): MenuItem[] {
  const match = cloudMatch();
  if (!match) return [];
  const inCloud = families.some((f) => f.faces.some((face) => match(face.path) === "cloud"));
  return [
    {
      label: copyLabel,
      icon: <Cloud size={14} strokeWidth={1.5} />,
      disabled: filesToCopy(families, match).length === 0,
      action: () => void copyToCloud(families),
    },
    ...(inCloud
      ? [
          {
            label: removeLabel,
            icon: <CloudOff size={14} strokeWidth={1.5} />,
            action: () => void removeFromCloud(families),
          } satisfies MenuItem,
        ]
      : []),
  ];
}

/** Moves a family's files in the cloud library to Typical's Trash. Copies elsewhere on this
 *  computer stay; the other computers lose the cloud copy when Dropbox catches up. */
export async function removeFromCloud(families: Family[]) {
  const match = cloudMatch();
  if (!match) return;
  const paths = [...new Set(families.flatMap((f) => f.faces.map((face) => face.path)).filter((p) => match(p) === "cloud"))];
  const s = useFontStore.getState();
  for (const p of paths) await s.uninstallFontFile(p);
  if (paths.length > 0) toast.success(t("cloud.removed", { count: paths.length }), t("cloud.removedSub"));
}

export async function copyToCloud(families: Family[]) {
  const match = cloudMatch();
  if (!match) return;
  const groups = filesToCopy(families, match);
  try {
    const res = await ipc.copyToCloud(groups);
    if (res.copied > 0) {
      toast.success(t("cloud.copied", { count: res.copied }), t("cloud.copiedSub"));
    } else if (res.errors.length === 0) {
      toast.info(t("cloud.alreadyThere"));
    }
    for (const err of res.errors.slice(0, 3)) toast.error(t("cloud.copyFailed"), err);
  } catch (e) {
    toast.error(t("cloud.copyFailed"), String(e));
  }
}

export function buildSelectionMenu(names: string[]): MenuItem[] {
  const s = useFontStore.getState();
  const familyMap = familiesFor(s.fonts, s.tags);
  const families = names
    .map((n) => familyMap.get(n))
    .filter((f): f is Family => Boolean(f));
  const collectionNames = Object.keys(s.collections).sort((a, b) => a.localeCompare(b));
  const n = names.length;
  const allFavorite = names.every((f) => s.favorites.includes(f));

  return [
    { kind: "heading", label: t("menu.selectedCount", { count: n }) },
    {
      label: t("menu.compareCount", { count: Math.min(n, 4) }),
      icon: <Columns2 size={14} strokeWidth={1.5} />,
      disabled: n < 2,
      action: () => s.openCompare(names),
    },
    { kind: "separator" },
    {
      label: t("menu.activateCount", { count: n }),
      icon: <Power size={14} strokeWidth={1.5} />,
      action: () => void s.setFamiliesActiveBulk(names, true),
    },
    {
      label: t("menu.deactivateCount", { count: n }),
      icon: <Power size={14} strokeWidth={1.5} />,
      action: () => void s.setFamiliesActiveBulk(names, false),
    },
    {
      label: t(allFavorite ? "sel.unfavorite" : "sel.favorite"),
      icon: <Star size={14} strokeWidth={1.5} />,
      action: () => void s.setFavorites(names, !allFavorite),
    },
    { kind: "separator" },
    { kind: "heading", label: t("menu.addAllToCollection") },
    ...collectionNames.map(
      (name): MenuItem => ({
        kind: "check",
        label: name,
        checked: names.every((f) => (s.collections[name] ?? []).includes(f)),
        action: () => void s.toggleFamiliesInCollection(name, names),
      }),
    ),
    { kind: "separator" },
    { kind: "heading", label: t("menu.tagAll") },
    ...[...allTags(s.tags).keys()].map(
      (tag): MenuItem => ({
        kind: "check",
        label: tag,
        checked: names.every((f) => (s.tags[f] ?? []).includes(tag)),
        action: () => void s.applyTagToFamilies(tag, names),
      }),
    ),
    {
      label: t("menu.newTag"),
      icon: <Plus size={14} strokeWidth={1.5} />,
      action: () => s.setBulkTagFor(names),
    },
    { kind: "separator" },
    ...cloudItems(families, t("cloud.copyCount", { count: n }), t("cloud.removeCount", { count: n })),
    {
      label: t("menu.exportFamiliesCount", { count: n }),
      icon: <Download size={14} strokeWidth={1.5} />,
      disabled: families.every((f) => ownFaces(f.faces).length === 0),
      action: () => void exportFamilies(families),
    },
    {
      label: t("menu.exportFontList"),
      icon: <FileText size={14} strokeWidth={1.5} />,
      action: () => void exportFontList(families, t("menu.selection")),
    },
    {
      label: t("menu.moveCountToTrash", { count: n }),
      icon: <Trash2 size={14} strokeWidth={1.5} />,
      danger: true,
      action: () => void s.uninstallFamilies(names),
    },
  ];
}

/** Opens a family's page on Adobe Fonts (or a search for it there) in the browser. */
export async function openAdobePage(name: string, url: string | null | undefined) {
  const page = adobePage(name, url);
  try {
    await openUrl(page);
  } catch {
    toast.error(t("toast.couldntOpenLink"), page);
  }
}

export async function openInStudio(family: Family) {
  const installed = await ipc.studioAvailable().catch(() => false);
  useFontStore.setState({ studioAvailable: installed });
  if (!installed) {
    try {
      await openUrl(STUDIO_URL);
      toast.info(t("toast.studioNotInstalled"), t("toast.studioNotInstalledDetail"));
    } catch {
      toast.error(t("toast.couldntOpenLink"), STUDIO_URL);
    }
    return;
  }
  try {
    await ipc.openInStudio(studioPaths(ownFaces(family.faces)));
  } catch (e) {
    toast.error(t("toast.couldntOpenInStudio"), String(e));
  }
}

export function buildFamilyMenu(family: Family): MenuItem[] {
  const s = useFontStore.getState();
  if (s.selection.length > 1 && s.selection.includes(family.name)) {
    return buildSelectionMenu(s.selection);
  }
  const own = ownFaces(family.faces);
  // The first of the person's own files; an Adobe font's file isn't shown or handed out.
  const lead = own[0] ?? null;
  const adobe = familyAdobe(family.faces);
  const group = s.groupRelated && s.viewMode === "grid" ? groupOf(family.name) : null;
  const collectionNames = Object.keys(s.collections).sort((a, b) =>
    a.localeCompare(b),
  );
  const canUninstall = family.faces.some((f) => f.source !== "system");

  const favorite = s.favorites.includes(family.name);
  const items: MenuItem[] = [
    ...(adobe
      ? [
          {
            label: t("adobe.openPage"),
            icon: <ExternalLink size={14} strokeWidth={1.5} />,
            action: () => void openAdobePage(family.name, adobe.url),
          } satisfies MenuItem,
        ]
      : []),
    {
      label: t(family.active ? "menu.deactivate" : "menu.activate"),
      icon: <Power size={14} strokeWidth={1.5} />,
      disabled: !family.deactivatable,
      action: () => void s.setFamilyActive(family.name, !family.active),
    },
    ...(!family.active && family.deactivatable
      ? [
          {
            label: t("menu.activateUntilClose"),
            icon: <Timer size={14} strokeWidth={1.5} />,
            action: () => void useFontStore.getState().activateFamilySession(family.name),
          } satisfies MenuItem,
        ]
      : []),
    ...(group && !group.leads
      ? [
          {
            label: t("menu.leadGroup"),
            icon: <ArrowUpToLine size={14} strokeWidth={1.5} />,
            action: () => s.setGroupLead(family.name, group.names),
          } satisfies MenuItem,
        ]
      : []),
    {
      label: t(favorite ? "menu.removeFromFavorites" : "menu.addToFavorites"),
      icon: <Star size={14} strokeWidth={1.5} />,
      action: () => void s.toggleFavorite(family.name),
    },
    // Opening a font in an editor needs one of your own files.
    ...(lead
      ? [
          {
            label: t("menu.openInStudio"),
            icon: <PencilRuler size={14} strokeWidth={1.5} />,
            action: () => void openInStudio(family),
          } satisfies MenuItem,
          ...s.editors.map(
            (editor): MenuItem => ({
              label: t("menu.editWith", { name: editor.name }),
              icon: <FilePen size={14} strokeWidth={1.5} />,
              action: () => void useFontStore.getState().openInEditor(editor, family),
            }),
          ),
        ]
      : []),
    ...(s.adobeAvailable
      ? [
          { kind: "separator" } satisfies MenuItem,
          ...(["photoshop", "illustrator"] as const).map(
            (app): MenuItem => ({
              label: t("menu.applyInApp", { app: t(`adobe.${app}`) }),
              icon: <PenTool size={14} strokeWidth={1.5} />,
              action: () => void useFontStore.getState().applyFamilyInApp(family.name, app),
            }),
          ),
        ]
      : []),
    { kind: "separator" },
    { kind: "heading", label: t("menu.collections") },
    ...collectionNames.map(
      (name): MenuItem => ({
        kind: "check",
        label: name,
        checked: (s.collections[name] ?? []).includes(family.name),
        action: () => void s.toggleFamilyInCollection(name, family.name),
      }),
    ),
    {
      label: t("menu.newCollection"),
      icon: <FolderPlus size={14} strokeWidth={1.5} />,
      action: () => useFontStore.setState({ pendingCollectionFor: { families: [family.name], name: "" } }),
    },
    { kind: "separator" },
    { kind: "heading", label: t("menu.tags") },
    ...[...allTags(s.tags).keys()].map(
      (tag): MenuItem => ({
        kind: "check",
        label: tag,
        checked: (s.tags[family.name] ?? []).includes(tag),
        action: () => void s.applyTagToFamilies(tag, [family.name]),
      }),
    ),
    {
      label: t("menu.newTag"),
      icon: <Plus size={14} strokeWidth={1.5} />,
      action: () => s.setBulkTagFor([family.name]),
    },
    { kind: "separator" },
    {
      label: t("maker.set"),
      icon: <PenTool size={14} strokeWidth={1.5} />,
      action: () => {
        s.select(family.name);
        s.setEditMakerFor(family.name);
      },
    },
    {
      label: t(s.covers[family.name] ? "cover.change" : "cover.set"),
      icon: <ImagePlus size={14} strokeWidth={1.5} />,
      action: () => void s.chooseCover(family.name),
    },
    ...(s.covers[family.name]
      ? [
          {
            label: t("cover.remove"),
            icon: <ImageOff size={14} strokeWidth={1.5} />,
            action: () => void s.removeCover(family.name),
          } satisfies MenuItem,
        ]
      : []),
    { kind: "separator" },
    {
      label: t("menu.exportFamily"),
      icon: <Download size={14} strokeWidth={1.5} />,
      disabled: !lead,
      action: () => void exportFamily(family),
    },
    {
      label: t("menu.exportSpecimen"),
      icon: <ImageIcon size={14} strokeWidth={1.5} />,
      action: () => void exportSpecimen(family, useFontStore.getState().sampleText),
    },
    {
      label: t(
        s.appearance.font === family.name ? "menu.resetInterfaceFont" : "menu.useAsInterfaceFont",
      ),
      icon: <Type size={14} strokeWidth={1.5} />,
      disabled: family.webOnly && s.appearance.font !== family.name,
      action: () =>
        s.setAppearance({
          ...s.appearance,
          font: s.appearance.font === family.name ? null : family.name,
        }),
    },
    {
      label: t("menu.copyFamilyName"),
      icon: <Copy size={14} strokeWidth={1.5} />,
      action: () => copyText(family.name, t("copy.familyName")),
    },
    ...(lead
      ? [
          {
            label: t("menu.copyFilePath"),
            icon: <Copy size={14} strokeWidth={1.5} />,
            action: () => copyText(lead.path, t("copy.filePath")),
          } satisfies MenuItem,
          {
            label: t("menu.showInFileManager"),
            icon: <FolderOpen size={14} strokeWidth={1.5} />,
            action: () =>
              revealItemInDir(lead.path).catch((e) =>
                toast.error(t("toast.couldntOpenFileManager"), String(e)),
              ),
          } satisfies MenuItem,
        ]
      : []),
    ...cloudItems([family], t("cloud.copy"), t("cloud.remove")),
  ];

  if (canUninstall) {
    items.push(
      { kind: "separator" },
      {
        label: t("menu.moveToTrash"),
        icon: <Trash2 size={14} strokeWidth={1.5} />,
        danger: true,
        action: () => void s.uninstallFamily(family.name),
      },
    );
  }
  return items;
}
