# Typecase

Typecase is a fork of [ZFontManager](https://github.com/TheHolyOneZ/ZFontManager) by TheHolyOneZ,
under the same GPL-3.0 licence. Everything ZFontManager does, it still does. The fork adds:

- **Cloud sync** through a folder in your Dropbox (or any folder a sync service keeps up to date).
- **A web app** that opens the same library from a browser.
- **Fonts from git**: follow a repository, pin a version, build from source, or link a project of your own.

It keeps its own settings and data folders ("Typecase"), so it can sit beside an installed ZFontManager.

## How sync works

The sync folder holds three things:

| Folder | What is in it |
| --- | --- |
| `fonts/` | Font files. Watched like any other folder; fonts stay off on each computer until switched on. |
| `sync/<device>.json` | One file per device with tags, collections, favorites, notes and followed repos. |
| `catalog/<device>.json` | A description of `fonts/` so the web app doesn't have to download every file. |

Each device writes only its own file, so Dropbox never has two writers for one file. Every entry is
stamped; the newest stamp wins, and removals are kept as entries too, so removing a tag on one
computer removes it everywhere. The merge is `src/lib/sync/core.ts`, shared by the desktop app and
the web app.

Which fonts are switched on, watched folders and appearance stay per computer.

Turn it on under Settings → Sync.

## The web app

`pnpm web:dev` runs it locally; `pnpm web:build` writes a static site to `dist-web/`. The workflow
in `.github/workflows/web.yml` publishes it to GitHub Pages.

It signs in to Dropbox from the browser (PKCE; there is no server). You need a Dropbox app of your own:

1. Create one in the [Dropbox App Console](https://www.dropbox.com/developers/apps): Scoped access, App folder.
2. Permissions: `files.metadata.read`, `files.content.read`, `files.content.write`.
3. Add the site's address as a redirect URI.
4. Paste the app key into the web app. In the desktop app, choose `Dropbox/Apps/<app name>` as the sync folder.

In the browser you can browse and preview fonts, edit tags, collections, favorites and notes, upload
and download font files, and manage the list of followed repos. A browser can't switch fonts on.

## Fonts from git

Sidebar → Repos.

- **Follow** takes an https or ssh address, or `owner/name` for GitHub. "Releases" follows the newest
  version tag; "Latest" follows the default branch.
- **Pin** holds a repo at a tag, branch or commit.
- For GitHub repos, fonts attached to a release are used when there are any; otherwise the fonts
  committed in the repo. One file per style is kept, and only the variable font where there is one
  (unless "keep static styles" is on).
- **Build** compiles `.glyphs`, `.designspace` or `.ufo` sources with fontmake, installed into a
  private Python environment on first use. Building runs the repo's recipe on your computer.
- **Link project** points at a working copy on disk. Its fonts are re-read whenever the font files change.

Needs `git` on the computer; building needs Python 3.

## Developing

```
pnpm install
pnpm tauri dev      # desktop
pnpm web:dev        # web
pnpm test           # sync, web library and UI helper tests
cd src-tauri && cargo test
```

New wording goes in `scripts/fork-keys.json`, then `pnpm i18n:fork`. Other languages carry the
English text for the fork's screens until translated.
