# Typical: notes for Claude

Read this first when picking the project up in a new chat. `TYPICAL.md` explains the features for people; this file is the working state.

## What this is

Typical is Sethy's font manager: a GPL-3.0 fork of [ZFontManager](https://github.com/TheHolyOneZ/ZFontManager) (Tauri 2: Rust backend in `src-tauri/`, React + TypeScript + Zustand frontend in `src/`). The repo is `ilovemygirlsmind/typical` (private), with upstream's full history underneath the fork's commits. It must stay GPL-3.0 if distributed.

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
| `src/lib/repoList.ts` | Parser for repo list files (`# collection: Name`, one address per line). |
| `src-tauri/src/sync.rs` | Finds Dropbox, reads/writes `sync/<device>.json`, writes `catalog/<device>.json`. |
| `src-tauri/src/gitfonts.rs` | Everything git: address parsing, refs, picking fonts, release assets, building. |
| `src-tauri/src/cloud_cmds.rs` | Tauri commands for sync and repos. |
| `web/src/` | Web app: `dropbox.ts` (PKCE + file calls), `library.ts`, `fontmeta.ts`, `App.tsx`. |
| `lists/use-modify.txt` | 93 repos for the fonts on usemodify.com. `lists/use-modify-no-repo.md` lists the rest. |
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

Pushing to `main` runs `.github/workflows/workflowLatest_.yml`, which builds Windows, macOS (Apple Silicon and Intel) and Linux and attaches them to the run as artifacts. `.github/workflows/web.yml` builds the web app and deploys it to GitHub Pages.

## State as of 2026-12-15

- All four desktop builds pass. Nobody has run the app on a real machine yet; that is the first thing to check.
- Web app builds; the Pages deploy fails because Pages isn't enabled on the repo (a private repo needs a paid plan, or make the repo public).
- Sethy has not set up sync or imported the Use & Modify list yet.

### Not yet tested for real

- Dropbox sign-in and file calls from the web app (only tested against a stand-in).
- Downloading fonts attached to GitHub releases (`fetch_release_assets`); the build sandbox blocked api.github.com.
- Building from source with fontmake/gftools.
- The 10 GitLab repos in `lists/use-modify.txt`.
- Anything Windows-specific: Dropbox folder detection (`%LOCALAPPDATA%\Dropbox\info.json`), `git` being on PATH, the build-tools venv (`Scripts\*.exe`), and `core.hooksPath=/dev/null` in `git_cmd`.

### Known gaps

- The fork's screens are English-only; the other nine locales carry English text for those keys.
- The logo is still ZFontManager's Z.
- The web app uses `prompt()`/`confirm()` for naming a collection and confirming deletes.
- Web sign-in needs a Dropbox app the user registers (App folder access; scopes `files.metadata.read`, `files.content.read`, `files.content.write`). The desktop sync folder should then be `Dropbox/Apps/<app name>`.
- Removing a followed repo is passed on to other devices only if sync runs before the app quits.

## House rules for UI work

- No button may have text that doesn't fit or runs into its neighbour. Check before shipping.
- Buttons that sit next to each other share a side (no gutter), within reason. See `.repos-joined` in `src/app.css` and `.joined` in `web/src/styles.css`.
- Icons and glyphs must sit centred in their boxes.
