import { useEffect, useRef, type CSSProperties } from "react";
import { create } from "zustand";
import { useFontStore } from "../state/fontStore";
import { useT } from "../lib/i18n";

// Click the letters of a font's preview to type straight into it, like usemodify.com: the text
// you type becomes the sample for every font. Only the letters start it (the rest of the card
// still opens the details), and only one preview is edited at a time. F2 does the same for the
// selected font.
export const useInlineEdit = create<{
  family: string | null;
  before: string;
  /** Where the caret goes: the character clicked, or null to select everything. */
  caret: number | null;
}>(() => ({ family: null, before: "", caret: null }));

export function startInlineEdit(family: string, caret: number | null = null) {
  useInlineEdit.setState({ family, before: useFontStore.getState().sampleText, caret });
}

/** Starts typing from a click on a preview's letters, with the caret at the letter clicked.
 *  The caret is only placed when the preview shows the sample text itself (not a family's name
 *  or a font's own characters standing in for it). */
export function editFromClick(e: React.MouseEvent<HTMLElement>, family: string) {
  e.stopPropagation();
  const el = e.currentTarget;
  const sample = useFontStore.getState().sampleText;
  let caret: number | null = null;
  if (sample && (el.textContent ?? "").toLowerCase() === sample.toLowerCase()) {
    const at = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (at && el.contains(at.startContainer)) {
      const before = document.createRange();
      before.selectNodeContents(el);
      before.setEnd(at.startContainer, at.startOffset);
      caret = before.toString().length;
    }
  }
  startInlineEdit(family, caret);
}

/** The editable line shown in place of a preview while it is being typed into. */
export function InlineSampleInput({
  style,
  className,
  multiline = false,
}: {
  style: CSSProperties;
  className: string;
  /** A tile's specimen wraps, so it edits in a text box that wraps too. */
  multiline?: boolean;
}) {
  const t = useT();
  const sampleText = useFontStore((s) => s.sampleText);
  const setSampleText = useFontStore((s) => s.setSampleText);
  const uppercase = useFontStore((s) => s.previewUppercase);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const caret = useInlineEdit.getState().caret;
    if (caret === null) el.select();
    else el.setSelectionRange(caret, caret);
  }, []);

  // Emptying the preview and leaving it brings the default sentence back.
  const done = () => {
    if (!useFontStore.getState().sampleText.trim()) setSampleText(t("preview.defaultSample"));
    useInlineEdit.setState({ family: null });
  };
  const props = {
    ref,
    className: `${className} inline-sample`,
    style: { ...style, textTransform: uppercase ? ("uppercase" as const) : undefined },
    value: sampleText,
    spellCheck: false,
    "aria-label": t("card.sampleText"),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setSampleText(e.target.value.replace(/\n/g, " ")),
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        done();
      }
      if (e.key === "Escape") {
        setSampleText(useInlineEdit.getState().before);
        done();
      }
    },
    onBlur: done,
  };
  return multiline ? <textarea {...props} /> : <input {...props} />;
}
