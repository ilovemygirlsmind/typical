# Typical: notes for Claude

Read this first when picking the project up in a new chat. `TYPICAL.md` explains the features for people; this file is the working state.

## What this is

Typical is Sethy's font manager: a GPL-3.0 fork of [ZFontManager](https://github.com/TheHolyOneZ/ZFontManager) (Tauri 2: Rust backend in `src-tauri/`, React + TypeScript + Zustand frontend in `src/`). The repo is `ilovemygirlsmind/typical` (public), with upstream's full history underneath the fork's commits. It must stay GPL-3.0 if distributed.

The fork adds three things:

1. **Cloud sync** through a Dropbox folder (Settings → Sync).
2. **A web app** (`web/`) that opens the same library from a browser.
3. **Fonts from git** (sidebar → Repos): follow, pin, build from source, link a local project, import a list.

It has its own name, app id (`app.typical.desktop`) and data folder (`Typical`), so it never touches an installed ZFontManager.

## Where things are

| Path | What |
| --- | --- |
| `src/lib/sync/core.ts` | The merge. Last-writer-wins entries with tombstones and a hybrid logical clock. Shared by desktop and web. |
| `src/lib/sync/plan.ts` | Diff between two libraries, used to apply a merge locally. |
| `src/state/cloudStore.ts` | Desktop sync runner, repo actions, list import. |
| `src/components/ReposView.tsx`, `src/components/settings/SyncPage.tsx` | The two new screens. |
| `src/lib/related.ts`, `src/components/FontGrid.tsx` | Grouping of related families in the card view. |
| `src-tauri/src/cloud_inbox.rs`, `src/lib/cloud.ts`, `src/components/CloudMark.tsx` | Zips unpacked in the cloud library; which fonts are synced, and the cloud mark. |
| `src-tauri/src/adobe_fonts.rs`, `src/lib/adobeFonts.ts`, `src/components/AdobeView.tsx`, `src/components/AdobeMark.tsx` | Adobe Fonts: read in place, shown read-only, names synced. |
| `src/lib/repoList.ts` | Parser for repo list files (`# collection: Name`, `# tag: Name`, one address per line). |
| `src-tauri/src/sync.rs` | Finds Dropbox, reads/writes `sync/<device>.json`, writes `catalog/<device>.json`. |
| `src-tauri/src/gitfonts.rs` | Everything git: address parsing, refs, picking fonts, release assets, building. |
| `src-tauri/src/cloud_cmds.rs` | Tauri commands for sync and repos. |
| `web/src/` | Web app: `dropbox.ts` (PKCE + file calls), `library.ts`, `fontmeta.ts`, `App.tsx`. |
| `lists/use-modify.txt` | 96 repos for the fonts on usemodify.com. `lists/use-modify-no-repo.md` lists the rest; `lists/use-modify-download-status.md` says which of those were downloaded and which hit a wall. |
| `scripts/fork-keys.json` | English wording for the fork's screens; `pnpm i18n:fork` copies it into every locale. |

Sync folder layout: `fonts/` (font files), `sync/<device>.json` (one per device, written only by that device), `catalog/<device>.json` (what is in `fonts/`, for the web app).

## Commands

```
pnpm install
pnpm tauri dev          # desktop
pnpm web:dev            # web app
pnpm test               # node tests: sync, plan, repo list, web library
npx tsc --noEmit && npx tsc -p tsconfig.web.json --noEmit
node check-locales.mjs
cd src-tauri && cargo test --lib
cd src-tauri && cargo test --lib -- live_ --ignored --nocapture   # talks to GitHub
```

Pushing to `main` runs `.github/workflows/workflowLatest_.yml`, which builds Windows only and publishes the release (about 5 minutes). macOS (Apple Silicon and Intel) and Linux are built only when the workflow is started by hand (Actions → Run workflow, or `gh workflow run workflowLatest_.yml`); a push-built release therefore has no Mac or Linux files. `.github/workflows/web.yml` builds the web app and deploys it to GitHub Pages.

## State as of 2026-12-15

- All four desktop builds pass.
- Run for real on Windows 11 (a Windows 11 PC, 0.21.1 installer): first launch, Dropbox folder detection, sync folder at `Dropbox/Typical` (not under `Apps/`; it must move to `Dropbox/Apps/<app name>` before web sign-in can see it), and Repos → Import list with `lists/use-modify.txt`. 91 of 93 repos imported (222 fonts in the "Use & Modify" collection), including the release-download path (3270).
- Monoid and Recursive failed on Windows with "invalid path": their trees hold names Windows can't have (`*`, `:`). `checkout()` in `gitfonts.rs` now leaves such files out on Windows (sparse-checkout rules plus `core.protectNTFS=false` for that one command). Confirmed on Windows for Monoid (0.21.5). Recursive then failed with "Filename too long" (Windows' 260-character paths), so git now runs with `core.longpaths=true`; confirmed on Windows in 0.21.10 (Recursive follows and brings in 9 families).
- Font cards already show a badge for each collection a font is in (upstream, `FamilyCard.tsx`), so the Use & Modify list no longer sets a tag; the collection is the one marker. Seen working on Windows in 0.21.5: list import can tag fonts (`# tag:`). The sidebar's "From repos" row (2026-12-16) shows every repo font at once (nav kind `fromRepos`); single repos are reached from Repos → Show fonts, so repo folders are no longer listed in the sidebar.
- Added 2026-12-15, not yet seen running: the detail panel shows a "Repository" line for fonts that came from a followed repo (click jumps to that repo's row in Repos and outlines it; `focusRepo` in `cloudStore.ts`), repos are re-checked every 4 hours while the app stays open (as well as once after launch), and a watched folder's menu has "Tag all".
- Previews show only a font's own glyphs (2026-12-15, Windows/Chromium only): `fontLoader.ts` adds a 624-byte blank font under each preview family before the real one, so missing characters are quarter-em gaps instead of borrowed serif letters; a font with none of the sample's characters previews a run of its own (`font_sample_chars` in `lib.rs`, `useOwnText`). Checked in headless Chrome, not yet seen in the app. Applied to the font card only; the detail panel, compare and waterfall views still use the plain sample text (they get the gaps but not the own-characters fallback).
- Even spacing (2026-12-16, checked in headless Chrome on eight real fonts, not yet seen in the app): the AV toggle beside AA in the toolbar's text group (`evenSpacing` pref) respaces previews from the letters' shapes, like optical kerning (`src/lib/opticalSpacing.ts`: each glyph drawn on a canvas; the white between two neighbours is measured row by row between their real ink over the x-height zone, or the cap-height zone when both are tall, capped at 0.6 x-height; each pair is shifted until that white matches the font's own n-n white, or H-H for capitals, opened 10% past it (`LOOSEN`, 2026-12-17: matched exactly it read a touch tight); a pair keeps at least 45% of the target where it comes closest; shifts are limited to -0.4/+0.6 em). Applied to the card preview, its style rows and the tile view. It is a preview aid.
- Adobe Fonts (2026-12-17, off until switched on in Settings → Connections; the reader was run against Sethy's real list, the screens were only checked as static pages, nothing yet seen in the app): `src-tauri/src/adobe_fonts.rs` reads the fonts Creative Cloud keeps under `<app data>/Adobe/CoreSync/plugins/livetype` (`c/entitlements.xml` is the list; files have numeric names in `r` (installed for every app), `w` (Adobe apps only) and `t`; `e` is encrypted and ignored; the folders are dot-hidden on macOS; expired entries are skipped). `scan_fonts` appends them as `source: system` faces with an `adobe: { url, allApps }` note and Adobe's own family and style names, so every existing guard for OS fonts covers them. **They are read in place and never copied, moved, exported, edited or switched** (Adobe's licence): `adobe_fonts::guard` refuses in every command that takes font paths, and the frontend leaves them out first (`ownFaces` in `src/lib/adobeFonts.ts`). In the app: a red "Adobe" lock where a family's switch would be (`ManagedLock`), an "Adobe" pill on list rows and on families that mix your own files with Adobe's (`AdobeMark`), an "Adobe Fonts" sidebar row (nav kind `adobe`), "From Adobe Fonts" in the filter menu's Show list, "Open on Adobe Fonts" in the font menu, an Adobe Fonts line in the detail panel instead of the file's location, and no clash warnings for an Adobe copy beside your own. With sync on, each computer writes the names of its Adobe families (not files) into its own `sync/<device>.json` as `adobe` (per device, not merged: `syncStep`'s `adobe` input and `adobeLists` output); the Adobe Fonts screen (`AdobeView.tsx`) gains an "On other computers" tab listing families this computer lacks, each with "Activate in Adobe Fonts" (opens the family's page; only fonts.adobe.com links are accepted from a synced file). Typical cannot activate Adobe fonts itself. On Sethy's PC the list holds 434 fonts in 95 families, 4 expired.
- Tag colours (2026-12-16, not yet seen running): tag chips are soft pills tinted with the tag's colour (`src/lib/tagColors.ts`: chosen by hand, else picked from a 12-swatch palette by the tag's name). "Tag colour…" on a chip's or a sidebar tag row's right-click menu opens `TagColorPicker` (mounted in `App.tsx`). Hand-picked colours live in prefs (`tagColors`) and sync as `k` entries. Sidebar tag rows show a dot in the tag's colour.
- Makers in the sidebar (2026-12-16, not yet seen running): a "Makers" section (`SECTION_IDS` gains `makers`) lists makers by family count, twelve at a time with Show all; a row is nav kind `maker` (filtered in `selectVisibleFamilies` with `makerOf`). The detail panel's maker name opens that row.
- Drag to the sidebar (2026-12-16, not yet seen running): cards, tiles and list rows can be dragged onto a collection, a tag or Favorites (`src/lib/cardDrag.ts`, pointer-based because the window's file-drop handler swallows HTML drag events on Windows; `NavRow`'s `drop` prop marks targets; `DragGhost` follows the pointer). Dragging a selected font carries the whole selection.
- Speed (2026-12-16): `useMakerOf` and `useCloudMatcher` are shared module-level caches keyed on their real inputs, and repo lookups go through a folder index (`folderIndex` in `lib/cloud.ts`); 0.21.33 had built them per card and rebuilt them on every repo status change, which made the app laggy.
- Multi-format badges (2026-12-16) blend each format's colour left to right (`badge-multi`, `--badge-grad`).
- Type into a preview (2026-12-16; click-to-type 2026-12-17, not yet seen running): one click on the letters of a card's or tile's preview (`.preview-edit`, text cursor) swaps it for a field in the same font with the caret at the letter clicked (`editFromClick` in `InlineSample.tsx`); the rest of the card still opens the details. F2 does it for the selected font, with everything selected. Typing sets the sample text for every font, Enter or clicking away keeps it, Escape puts the old text back. Double-click was dropped because the first click opened the details panel. This is the only place to type it: the toolbar's sample field is gone, leaving a joined AA / AV / reset group (`.text-tools`) and more room for search.
- Preview weight (2026-12-17, checked as a static page, not yet seen in the app): an "Aa" button in the toolbar's text tools (after AV) opens a row of weights (Thin 100, Light 300, Regular 400, Medium 500, Bold 700, Black 900; `previewWeight` pref, null = Regular). Cards and tiles preview `previewFace(faces, weight)` from `familyState.ts`: the exact static weight, else a variable font set along its `wght` axis (`font-variation-settings`, clamped), else the nearest weight leaning the way asked; upright before italic; never a faked weight. The detail panel, style rows, list, compare and waterfall views are unchanged.
- Known repos (2026-12-17): `known_repo` in `gitfonts.rs` holds rules for a few repos (which font files to keep, and an `about` line shown on the Repos screen and in the detail panel). First rule: xavierKlein/versionFont keeps only its complete "skeletor" builds; the other builds hold only some letters by design. Repos picked before a rule existed are re-picked when the repo list is read (`apply_known_rules` in `repo_list`).
- Group leads (2026-12-17): in a related-families group, an upright family leads before an italic-only one, and "Show first in its group" in the font menu (card view, grouping on) makes any member lead (`groupLeads` pref; `rememberGroups`/`groupOf` in `related.ts`).
- Back and forward (2026-12-17): the mouse's side buttons and Alt+←/→ step through the views visited (`navBack`/`navForward`; history kept beside the store, 100 steps, restoring the selected font).
- Ink padding (2026-12-17): the room a preview gets for ink past the line is capped at a quarter of the size (`MAX_OVERHANG` in `inkFit.ts`); Fungal's far-reaching outlines had floated its text in a tall empty card.
- Case fit (2026-12-17, the letter count checked in headless Chrome with a capitals-only font): a font with capitals only previews the sample in capitals, one with small letters only in small letters (`fitCase` in `fontLoader.ts`: each letter measured on its own, a missing one draws no ink over the blank underlay; at least 13 of one case and under 5 of the other). Cards, their style rows and tiles; Windows/Chromium only, like the underlay.
- Card axis values (2026-12-17, checked as a static page with Fungal; not yet seen in the app): the detail panel's Variable axes heading has "Use on card" (saves the sliders' values for that family) and "Reset card"; the panel opens on the saved values. Cards, their style rows (a style drawn by weight keeps its weight) and tiles preview at them, winning over the toolbar's preview weight (`cardSettings` in `src/lib/cardAxes.ts`); an accent sliders mark after the name says so. Stored in prefs as `cardAxes`, synced as `v` entries. Room for ink at those values is read from the font file (`ink_extent.rs`, command `ink_extent`, hook `useAxisInkPadding` in `src/lib/axisInk.ts`), up to 2.5 em a side; browsers only measure a font's defaults. Only letters that start inside the preview's width count (`visibleExtent`, width from `useShownWidth`), and bounds come from the curves themselves, not their control points. Each axis value in the detail panel can be clicked and typed (`AxisValue`; Enter or click away keeps it, Escape cancels, arrows step 1, Shift+arrows 10). Fungal: its tendrils reach the same place at every grow value (2.3 em up, 1.6 down, 1.3 left on the sample line) and only show with Thickness up too.
- What's new (2026-12-17, checked as a static page): `src/lib/whatsNew.ts` lists changes in plain words, newest first, by dated id (versions are stamped by CI, so entries can't name one). The window (`WhatsNew.tsx`) opens once 1.5 s after launch when there are entries newer than `whatsNewSeen` (pref); never on a first launch (marks all seen); opened by hand from About ("What's new" beside Check for updates) or the command palette, it shows everything with "New" on unseen items.
- Ctrl+U checks for updates (2026-12-16), listed in the shortcuts overlay.
- View buttons (2026-12-16): the wide-row view (`grid` mode) has a rows icon and is labelled "cards"; the tile view (`cards` mode) has the grid icon.
- Related families are grouped in the card view (2026-12-15; seen in the live build on Windows): `src/lib/related.ts` keys each family by its opening word (a maker's mark, adjective or number takes the next word too; run-together names join the group their opening letters name) and `FontGrid.tsx` draws a group as its leading card plus a bar that opens the rest. Toolbar toggle, on by default (`groupRelated` pref). The rule was tuned on Sethy's 1,205-family library (696 rows, 139 groups); known misses and false matches are in the comments and tests. List and cover views are not grouped.
- Cloud library (2026-12-15, not yet seen running): with sync on, the drop overlay's second choice is "Add to cloud library" (install mode `cloud`, `install_to_cloud` in `lib.rs`): a zip or folder goes into `fonts/<its name>/`, loose files into `fonts/`, dropped zips are recycled. Zips that land in the sync folder's `fonts/` by any other route are unpacked beside themselves and recycled (`cloud_inbox.rs`, run by the watcher, at launch and when folders change; skipped when the folder already exists, so only one computer unpacks). Fonts that reach every computer get a blue mark on cards (a cloud for the cloud library, a branch for followed repos); a repo font's branch carries its repo's state from `repoStatus` (amber dot: update waiting; red dot: last check failed; pinned, linked or up-to-date-as-of in the tooltip), list rows and the sidebar's folder rows (`src/lib/cloud.ts`, `CloudMark.tsx`); the sync folder's `fonts` is listed as "Cloud library". Settings → Library lists repo folders under one read-only row. The filter menu's Show list adds In cloud library / From repos / Only on this computer while sync is on (`SourceFilter` cloud/repo/local, matched with `useCloudMatcher`). A font's right-click menu (and the menu for a selection) has "Copy to cloud library" (`copy_to_cloud`, `cloud_inbox::copy_families`): copies the files into `fonts/<family>/` and leaves the originals, for fonts the OS manages; it copies one file per style (`filesToCopy` in `menus.tsx`) and skips styles the cloud library already has. "Remove from cloud library" moves a family's cloud files to Typical's Trash. A copy in the cloud library beside this computer's own is not flagged as a duplicate on the card; the detail panel badges it "Cloud library", lists it last, and titles an all-cloud-copies section calmly.
- Variable and static copies of one style (2026-12-16): `computeConflicts` marks a group of exactly one variable and one static file as `formats`; such groups get no warning on the card, the detail panel titles them "Variable and static versions" with Variable/Static badges (variable first), and `pathsToToggle` switches on only the variable file when the family is switched on. Sethy keeps static copies on purpose.
- Makers (2026-12-16): `src/lib/makers.ts` works out who made a family: hand-set ("Set maker…" in the font menu or the pencil on the detail panel's "Made by" row; stored in `makers`, synced as `w` entries like notes), else the file's manufacturer/designer tidied (aliases like VTF → Velvetyne), else a small table of known makers for families whose files name nobody, else the repo owner. Links come from the file's vendor/designer URL (`makerUrl`, name IDs 11/12), a known-sites table, or the repo owner's page. The filter menu has a "Made by" group with counts (plus "Nobody named"); clicking a maker in the detail panel filters to them. Classification moved out of the filter menu into its own toolbar button (`StyleMenu` in `TopBar.tsx`: a row of joined tiles, each "Ag" in a typeface of that kind with a family count); Made by is folded at the bottom of the filter menu with Language support (2026-12-16). Same pass: tags show as round chips on cards, the font menu has a Tags section, Variable moved into File format (it widens the choice like a format), and Language support is folded at the bottom of the filter menu.
- Live mode on Sethy's PC: a clone at `C:\Users\Sethy\typical-dev` run with `pnpm tauri dev` (or the untracked `Typical live.cmd` there). Edits written into that folder hot-reload; the dev build shows a LIVE badge in the titlebar and never offers updates. Files there are CRLF. It is a working copy only: commits and pushes happen from Claude's own clone, so its git state lags.
- In-app updates (merged; first release v0.21.5, repo now public): Tauri updater plugin, `src/lib/updater.ts`, About → Check for updates, and a check 8 s after launch. CI stamps each build `major.minor.<run number>` (`scripts/ci-version.mjs`), signs it, and publishes a release with `latest.json` (`scripts/make-latest-json.mjs`). Needs the `TAURI_SIGNING_PRIVATE_KEY` secret matching the pubkey in `tauri.conf.json`; builds fail without it. Confirmed on Windows: 0.21.5 updated itself to 0.21.7. Releases from a push are Windows-only (see Commands).
- Web app builds; the Pages deploy fails because Pages isn't enabled on the repo (a private repo needs a paid plan, or make the repo public).
- Use & Modify fonts without a repo: 63 downloaded and unpacked into the sync folder at `fonts/use-modify/`, 12 from Google Fonts are in `fonts/ofl/`. What's left and why is in `lists/use-modify-download-status.md`.

### Not yet tested for real

- Dropbox sign-in and file calls from the web app (only tested against a stand-in).
- Building from source with fontmake/gftools, and the build-tools venv on Windows (`Scripts\*.exe`).
- Whether each of the 10 GitLab repos and the other release-only repos came up with fonts (the import reported no error for them; nobody has looked at each one).
- macOS and Linux on a real machine.

### Known gaps

- The fork's screens are English-only; the other nine locales carry English text for those keys.
- The icon is a first pick ("T, full stop", source `src-tauri/icons/typical-icon.svg`; regenerate with `pnpm tauri icon` plus the three PNGs in `public/`). Sethy chose it "for now".
- The web app uses `prompt()`/`confirm()` for naming a collection and confirming deletes.
- Web sign-in needs a Dropbox app the user registers (App folder access; scopes `files.metadata.read`, `files.content.read`, `files.content.write`). The desktop sync folder should then be `Dropbox/Apps/<app name>`.
- Removing a followed repo is passed on to other devices only if sync runs before the app quits.

## What's new

Every push that changes something people will notice gets a line in `WHATS_NEW` (`src/lib/whatsNew.ts`): a new entry at the top with a later id (`YYYY-MM-DD` plus a letter), written for Sethy, in plain words. Fixes too small to notice don't need one.

## House rules for UI work

- No button may have text that doesn't fit or runs into its neighbour. Check before shipping.
- Buttons that sit next to each other share a side (no gutter), within reason. See `.repos-joined` in `src/app.css` and `.joined` in `web/src/styles.css`.
- Icons and glyphs must sit centred in their boxes.
