// Dragging font cards, tiles and list rows onto the sidebar: drop on a collection or a tag to add
// the fonts to it, or on Favorites to star them. Pointer-based rather than HTML drag-and-drop,
// because the window's own file-drop handling swallows HTML drag events on Windows.

import { create } from "zustand";
import { toast } from "../design/primitives/Toast";
import { t } from "./i18n";
import { useFontStore } from "../state/fontStore";

interface DragState {
  /** The families being dragged, once the pointer has moved far enough to count as a drag. */
  names: string[] | null;
  x: number;
  y: number;
  /** The drop target under the pointer (`collection:<name>`, `tag:<tag>` or `favorites`). */
  over: string | null;
}

export const useCardDrag = create<DragState>(() => ({ names: null, x: 0, y: 0, over: null }));

const THRESHOLD = 6;
let suppressClickUntil = 0;

/** True right after a drag ended, so the card under the pointer doesn't also take it as a click. */
export function justDragged(): boolean {
  return performance.now() < suppressClickUntil;
}

/** Starts watching a pointer press on a card; becomes a drag once it moves a few pixels. */
export function startCardDrag(e: React.PointerEvent, family: string) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const target = e.target as HTMLElement;
  if (target.closest("button, input, a, select, textarea, [role='slider'], .no-drag")) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let started = false;

  const move = (ev: PointerEvent) => {
    if (!started) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < THRESHOLD) return;
      started = true;
      const selection = useFontStore.getState().selection;
      const names = selection.includes(family) ? selection : [family];
      document.body.classList.add("card-dragging");
      useCardDrag.setState({ names });
    }
    const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
    const over = el?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;
    useCardDrag.setState({ x: ev.clientX, y: ev.clientY, over });
  };
  const end = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    if (!started) return;
    document.body.classList.remove("card-dragging");
    suppressClickUntil = performance.now() + 250;
    const { names, over } = useCardDrag.getState();
    useCardDrag.setState({ names: null, over: null });
    if (names && over) void dropOn(over, names);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

async function dropOn(target: string, names: string[]) {
  const store = useFontStore.getState();
  const count = names.length;
  if (target === "favorites") {
    await store.setFavorites(names, true);
    toast.success(t("drag.starred", { count }));
    return;
  }
  const [kind, ...rest] = target.split(":");
  const name = rest.join(":");
  if (kind === "collection") {
    const current = store.collections[name] ?? [];
    const adding = names.filter((n) => !current.includes(n));
    if (adding.length === 0) return;
    if (await store.addToCollections(new Map([[name, adding]]))) {
      toast.success(t("drag.addedToCollection", { count: adding.length, name }));
    }
  } else if (kind === "tag") {
    const missing = names.filter((n) => !(store.tags[n] ?? []).includes(name));
    if (missing.length === 0) return;
    await store.applyTagToFamilies(name, missing);
    toast.success(t("drag.tagged", { count: missing.length, tag: name }));
  }
}
