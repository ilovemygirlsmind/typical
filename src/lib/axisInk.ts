import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { extentPadding, visibleExtent, type AxisValues } from "./cardAxes";
import { ipc, type FontFace, type InkExtent } from "./ipc";

const extents = new Map<string, InkExtent | null>();

/** Like useInkPadding, for a face set at axis values other than its defaults: the browser
 *  measures only the defaults, so the reach is read from the font file instead. Returns
 *  undefined while that is under way, or when `axes` is null (use useInkPadding then). */
export function useAxisInkPadding(
  face: FontFace | null,
  axes: AxisValues | null,
  text: string,
  size: number,
  lineHeight: number,
  /** How wide the preview is, in pixels; ink from letters past it is cut off and needs no room. */
  shownWidth: number | null = null,
): CSSProperties | undefined {
  const key = face && axes ? `${face.previewPath ?? face.path}#${face.faceIndex}|${JSON.stringify(axes)}|${text}` : "";
  const [, bump] = useState(0);
  useEffect(() => {
    if (!key || !face || !axes || extents.has(key)) return;
    let alive = true;
    extents.set(key, null);
    ipc
      .inkExtent(face.previewPath ?? face.path, face.faceIndex, text, Object.entries(axes))
      .then((e) => {
        extents.set(key, e);
        if (alive) bump((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, face, axes, text]);
  const e = key ? extents.get(key) : undefined;
  return useMemo(() => {
    if (!e) return undefined;
    // A little past the box: the letter the ellipsis cuts into still shows its start.
    const widthEm = shownWidth ? shownWidth / size : null;
    const pad = extentPadding(visibleExtent(e, widthEm), size, lineHeight);
    return { paddingTop: pad.top, paddingRight: pad.right, paddingBottom: pad.bottom, paddingLeft: pad.left };
  }, [e, size, lineHeight, shownWidth]);
}

/** The width of an element, kept up to date as it resizes (rounded to 8px to spare redraws). */
export function useShownWidth<T extends HTMLElement>(): [(el: T | null) => void, number | null] {
  const [width, setWidth] = useState<number | null>(null);
  const [el, setEl] = useState<T | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width / 8) * 8));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}
