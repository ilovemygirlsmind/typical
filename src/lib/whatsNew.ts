// What's new: the changes each update brings, in plain words, newest first. Add an entry
// whenever a change people will notice ships (see CLAUDE.md). Entries are dated, not versioned:
// CI numbers each build when it runs, so a version isn't known when the entry is written.

export interface WhatsNewEntry {
  /** Unique and increasing: the date plus a letter for a second entry that day. */
  id: string;
  /** The day it shipped (YYYY-MM-DD). */
  date: string;
  items: string[];
}

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "2026-12-18b",
    date: "2026-12-17",
    items: [
      "Your fonts stay on screen while the library refreshes, instead of blank cards while a folder fills up or repos arrive.",
      "The first sync on a new computer shows how many followed repos it has brought in, and their fonts appear as they come.",
      "Typical remembers what it read from each font file, so it opens much faster, and fonts Dropbox keeps online-only are fetched in the background instead of holding up the library.",
      "On a Mac, Typical's icon is the same size as other apps' icons in the Dock and Finder.",
      "Sync waits until your library has loaded, and stops instead of going ahead if a computer's library suddenly looks empty, so it can never clear your tags, collections and favorites everywhere.",
    ],
  },
  {
    id: "2026-12-18a",
    date: "2026-12-17",
    items: [
      "Typical is built for Mac (Apple Silicon and Intel) with every update, and a Mac copy updates itself like the Windows one.",
    ],
  },
  {
    id: "2026-12-17c",
    date: "2026-12-17",
    items: [
      "What's new: this window. It opens once after an update that brings changes, and from About or the command palette (Ctrl+K) any time.",
      "Variable fonts can preview at your own axis values: set the sliders in the details panel and choose Use on card. Click a slider's number to type an exact value.",
      "Fonts with only capitals, or only small letters, preview your sample in the case they have instead of leaving gaps.",
      "The mouse's back and forward buttons (and Alt+← / Alt+→) step through the views you've visited.",
      "Right-click a font in a group of related families and choose Show first in its group. Upright families now lead before italic ones.",
      "The Version font keeps only its complete builds, and its repo explains the idea behind it.",
      "Preview weight: the Aa button beside AA and AV shows every card from Thin to Black.",
    ],
  },
  {
    id: "2026-12-17b",
    date: "2026-12-17",
    items: [
      "Click the letters of any preview to type your own sample text; F2 does it for the selected font.",
      "Even spacing (AV) is a touch looser.",
      "Adobe Fonts can be shown in your library, read-only, from Settings → Online and apps. With sync on, your other computers list the ones they're missing.",
    ],
  },
  {
    id: "2026-12-17a",
    date: "2026-12-16",
    items: [
      "Drag cards, tiles and list rows onto a collection, a tag or Favorites in the sidebar.",
      "Tag chips are tinted with their tag's colour; right-click one to choose the colour.",
      "Makers have their own list in the sidebar, and a card's maker opens it.",
      "Files in more than one format get a badge that blends each format's colour.",
      "Ctrl+U checks for updates.",
    ],
  },
];

export const LATEST_WHATS_NEW = WHATS_NEW[0]?.id ?? "";

/** The entries newer than the one last seen. Someone who has never seen the window gets only the
 *  latest entry, not the whole history. */
export function unseenEntries(seen: string | null, entries: readonly WhatsNewEntry[] = WHATS_NEW): WhatsNewEntry[] {
  if (entries.length === 0) return [];
  if (!seen) return [entries[0]];
  return entries.filter((e) => e.id > seen);
}

/** "Thursday 17 December" style label for an entry's day. */
export function dayLabel(date: string, locale?: string): string {
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
}
