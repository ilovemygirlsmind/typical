import { useCardDrag } from "../lib/cardDrag";
import { useT } from "../lib/i18n";

/** The label that follows the pointer while fonts are dragged towards the sidebar. */
export function DragGhost() {
  const t = useT();
  const { names, x, y, over } = useCardDrag();
  if (!names) return null;
  return (
    <div className={`drag-ghost ${over ? "drag-ghost-over" : ""}`} style={{ left: x + 14, top: y + 12 }} aria-hidden="true">
      {names.length === 1 ? names[0] : t("drag.ghost", { count: names.length })}
    </div>
  );
}
