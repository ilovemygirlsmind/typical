// Tag colours. Every tag has one: chosen by hand (stored in prefs and synced as "k" entries), or
// else picked from a small palette by the tag's name, so a tag keeps its colour everywhere.

export const TAG_SWATCHES = [
  "#a78bfa", // violet
  "#f472b6", // pink
  "#fb7185", // rose
  "#fb923c", // orange
  "#facc15", // yellow
  "#a3e635", // lime
  "#34d399", // green
  "#2dd4bf", // teal
  "#38bdf8", // sky
  "#818cf8", // indigo
  "#c084fc", // purple
  "#a8a29e", // stone
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A tag's colour: the one set by hand, or one from the palette chosen by its name. */
export function tagColor(tag: string, chosen: Record<string, string> | undefined): string {
  const hand = chosen?.[tag];
  if (hand && /^#[0-9a-f]{6}$/i.test(hand)) return hand;
  // Stone is kept for picking by hand; names spread over the coloured ones.
  return TAG_SWATCHES[hash(tag.toLowerCase()) % (TAG_SWATCHES.length - 1)];
}
