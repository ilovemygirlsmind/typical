import { useEffect, useRef, type CSSProperties } from "react";
import { create } from "zustand";
import { useFontStore } from "../state/fontStore";
import { useT } from "../lib/i18n";

// Double-click a font's preview to type straight into it, like usemodify.com: the text you type
// becomes the sample for every font. Only one preview is edited at a time.
export const useInlineEdit = create<{ family: string | null; before: string }>(() => ({ family: null, before: "" }));

export function startInlineEdit(family: string) {
  useInlineEdit.setState({ family, before: useFontStore.getState().sampleText });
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
    el.select();
  }, []);

  const done = () => useInlineEdit.setState({ family: null });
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
