import { useRef, type MouseEvent as ReactMouseEvent } from "react";
import { Popover } from "../design/primitives/Popover";
import { openContextMenu } from "../design/primitives/ContextMenu";
import { t as translate, useT } from "../lib/i18n";
import { TAG_SWATCHES, tagColor } from "../lib/tagColors";
import { useFontStore } from "../state/fontStore";
import { ColorPicker } from "./ColorPicker";

/** Right-click on a tag chip: open the tag, or change its colour. */
export function openTagChipMenu(e: ReactMouseEvent, tag: string) {
  const { clientX: x, clientY: y } = e;
  openContextMenu(e, [
    { label: translate("menu.tagColour"), action: () => useFontStore.getState().setEditTagColor({ tag, x, y }) },
    { label: translate("card.openTag", { tag }), action: () => useFontStore.getState().setNav({ kind: "tag", tag }) },
  ]);
}

/** The colour picker for one tag, opened where it was asked for. Mounted once, in App. */
export function TagColorPicker() {
  const t = useT();
  const edit = useFontStore((s) => s.editTagColor);
  const tagColors = useFontStore((s) => s.tagColors);
  const setTagColor = useFontStore((s) => s.setTagColor);
  const close = () => useFontStore.getState().setEditTagColor(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const tag = edit?.tag ?? "";
  const value = tagColor(tag, tagColors);
  return (
    <>
      <span
        ref={anchor}
        aria-hidden="true"
        style={{ position: "fixed", left: edit?.x ?? 0, top: edit?.y ?? 0, width: 1, height: 1, pointerEvents: "none" }}
      />
      <Popover
        anchorRef={anchor}
        open={Boolean(edit)}
        onClose={close}
        width={232}
        label={t("tagColour.title", { tag })}
      >
        <div className="tag-colour-head">
          <span className="tag-chip-preview" style={{ ["--tag" as string]: value }}>{tag}</span>
        </div>
        <ColorPicker value={value} onChange={(hex) => setTagColor(tag, hex)} swatches={TAG_SWATCHES} />
        {tagColors[tag] && (
          <button className="tag-colour-auto" onClick={() => setTagColor(tag, null)}>
            {t("tagColour.auto")}
          </button>
        )}
      </Popover>
    </>
  );
}
