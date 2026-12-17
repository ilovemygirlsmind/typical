import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { extentPadding, type AxisValues } from "./cardAxes";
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
    const pad = extentPadding(e, size, lineHeight);
    return { paddingTop: pad.top, paddingRight: pad.right, paddingBottom: pad.bottom, paddingLeft: pad.left };
  }, [e, size, lineHeight]);
}
