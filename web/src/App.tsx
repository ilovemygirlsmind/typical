import {
  Cloud,
  CloudOff,
  Download,
  FolderPlus,
  GitBranch,
  Library as LibraryIcon,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Curation } from "../../src/lib/sync/core.ts";
import {
  DropboxFS,
  SignedOutError,
  beginSignIn,
  finishSignIn,
  loadSession,
  normalizeRoot,
  redirectUri,
  signOut,
  type Session,
} from "./dropbox.ts";
import { FONT_EXT } from "./fontmeta.ts";
import { Library, coverFace, groupFamilies, type KV, type WebFace, type WebFamily } from "./library.ts";

const store: KV = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      // storage unavailable: this visit still works, it just isn't remembered
    }
  },
};

function thisDevice() {
  let id = store.get("typecase.device");
  if (!id || !/^[a-z0-9]{12}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
    store.set("typecase.device", id);
  }
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return { id, name: `Web · ${browser}${os ? ` on ${os}` : ""}` };
}

type Boot =
  | { phase: "starting" }
  | { phase: "signedOut"; failed?: boolean }
  | { phase: "ready"; library: Library };

export function App() {
  const [boot, setBoot] = useState<Boot>({ phase: "starting" });

  useEffect(() => {
    void (async () => {
      let session: Session | null = null;
      let failed = false;
      try {
        const finished = await finishSignIn();
        if (finished === "failed") failed = true;
        else session = finished;
      } catch {
        failed = true;
      }
      session ??= loadSession();
      if (!session) {
        setBoot({ phase: "signedOut", failed });
        return;
      }
      const fs = new DropboxFS(session, store.get("typecase.root") ?? "");
      setBoot({ phase: "ready", library: new Library(fs, thisDevice(), store) });
    })();
  }, []);

  if (boot.phase === "starting") {
    return (
      <div className="center">
        <Loader2 className="spin" size={22} />
      </div>
    );
  }
  if (boot.phase === "signedOut") return <Connect failed={boot.failed} />;
  return (
    <Main
      library={boot.library}
      onSignedOut={() => {
        signOut();
        setBoot({ phase: "signedOut" });
      }}
    />
  );
}

function Connect({ failed }: { failed?: boolean }) {
  const [appKey, setAppKey] = useState(store.get("typecase.appKey") ?? "");
  const [root, setRoot] = useState(store.get("typecase.root") ?? "");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const key = appKey.trim();
    if (!key) return;
    setBusy(true);
    store.set("typecase.appKey", key);
    store.set("typecase.root", normalizeRoot(root));
    await beginSignIn(key);
  };
  return (
    <div className="center">
      <form
        className="connect"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <h1>Typecase</h1>
        <p className="lead">Your font library, from any browser. It reads the same Dropbox folder the desktop app syncs through.</p>
        {failed && <p className="error">Dropbox sign-in didn't complete. Try again.</p>}
        <ol className="steps">
          <li>
            In the <a href="https://www.dropbox.com/developers/apps" target="_blank" rel="noreferrer">Dropbox App Console</a>, create an app with <b>Scoped access</b> and <b>App folder</b> access.
          </li>
          <li>
            Under Permissions, tick <code>files.metadata.read</code>, <code>files.content.read</code> and <code>files.content.write</code>.
          </li>
          <li>
            Under Settings, add this redirect URI: <code className="wrap">{redirectUri()}</code>
          </li>
          <li>Paste the app key below. In the desktop app, choose the app's folder (Dropbox/Apps/your app name) as the sync folder.</li>
        </ol>
        <label>
          <span>Dropbox app key</span>
          <input value={appKey} onChange={(e) => setAppKey(e.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" required />
        </label>
        <label>
          <span>Folder inside Dropbox</span>
          <input value={root} onChange={(e) => setRoot(e.target.value)} placeholder="Leave empty for an App folder app" spellCheck={false} autoCapitalize="off" />
        </label>
        <button className="btn primary wide" type="submit" disabled={busy || !appKey.trim()}>
          {busy ? <Loader2 className="spin" size={14} /> : <Cloud size={14} />}
          <span>Connect Dropbox</span>
        </button>
        <p className="fine">Nothing passes through a server of ours: this page talks to Dropbox directly, and the sign-in stays in this browser.</p>
      </form>
    </div>
  );
}

type Nav =
  | { kind: "all" }
  | { kind: "favorites" }
  | { kind: "collection"; name: string }
  | { kind: "tag"; tag: string }
  | { kind: "repos" };

type SyncState = "syncing" | "ok" | "error";

function Main({ library, onSignedOut }: { library: Library; onSignedOut: () => void }) {
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((n) => n + 1), []);
  const [loading, setLoading] = useState<{ done: number; total: number } | null>({ done: 0, total: 0 });
  const [syncState, setSyncState] = useState<SyncState>("syncing");
  const [message, setMessage] = useState<string | null>(null);
  const [nav, setNav] = useState<Nav>({ kind: "all" });
  const [query, setQuery] = useState("");
  const [sample, setSample] = useState(store.get("typecase.sample") ?? "");
  const [size, setSize] = useState(Number(store.get("typecase.size")) || 34);
  const [selected, setSelected] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof SignedOutError) onSignedOut();
      else {
        setSyncState("error");
        setMessage(e instanceof Error ? e.message : String(e));
      }
    },
    [onSignedOut],
  );

  const sync = useCallback(async () => {
    setSyncState("syncing");
    try {
      await library.sync();
      setSyncState("ok");
      setMessage(null);
    } catch (e) {
      fail(e);
    }
    bump();
  }, [library, bump, fail]);

  const reload = useCallback(
    async (quiet: boolean) => {
      if (!quiet) setLoading({ done: 0, total: 0 });
      try {
        await library.loadFiles(quiet ? undefined : (done, total) => setLoading({ done, total }));
      } catch (e) {
        fail(e);
      }
      setLoading(null);
      bump();
    },
    [library, bump, fail],
  );

  useEffect(() => {
    void sync();
    void reload(false);
    const fast = setInterval(() => void sync(), 20000);
    const slow = setInterval(() => void reload(true), 120000);
    const onFocus = () => {
      void sync();
      void reload(true);
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(fast);
      clearInterval(slow);
      window.removeEventListener("focus", onFocus);
    };
  }, [sync, reload]);

  const edit = useCallback(
    (change: (c: Curation) => void) => {
      library.edit(change);
      bump();
      void sync();
    },
    [library, bump, sync],
  );

  const upload = useCallback(
    async (files: File[]) => {
      const fonts = files.filter((f) => FONT_EXT.test(f.name));
      if (fonts.length === 0) {
        setMessage("Those aren't font files (TTF, OTF, TTC, WOFF, WOFF2).");
        return;
      }
      setUploading(fonts.length);
      for (const file of fonts) {
        try {
          await library.upload(file.name, new Uint8Array(await file.arrayBuffer()));
        } catch (e) {
          fail(e);
        }
        setUploading((n) => n - 1);
        bump();
      }
      setUploading(0);
    },
    [library, bump, fail],
  );

  const c = library.curation;
  const families = useMemo(() => groupFamilies(library.files), [library.files]);
  const tags = useMemo(() => {
    const count = new Map<string, number>();
    for (const list of Object.values(c.tags)) for (const t of list) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [c.tags]);
  const collections = Object.keys(c.collections).sort((a, b) => a.localeCompare(b));

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return families.filter((f) => {
      if (nav.kind === "favorites" && !c.favorites.includes(f.name)) return false;
      if (nav.kind === "collection" && !(c.collections[nav.name] ?? []).includes(f.name)) return false;
      if (nav.kind === "tag" && !(c.tags[f.name] ?? []).includes(nav.tag)) return false;
      if (!q) return true;
      return (
        f.name.toLocaleLowerCase().includes(q) ||
        (c.tags[f.name] ?? []).some((t) => t.toLocaleLowerCase().includes(q))
      );
    });
  }, [families, nav, query, c]);

  const selectedFamily = families.find((f) => f.name === selected) ?? null;
  const title =
    nav.kind === "all" ? "All fonts" : nav.kind === "favorites" ? "Favorites" : nav.kind === "collection" ? nav.name : nav.kind === "tag" ? `#${nav.tag}` : "Repos";

  const newCollection = () => {
    const name = prompt("Name the collection")?.trim();
    if (!name || name in c.collections) return;
    edit((cur) => {
      cur.collections[name] = [];
    });
    setNav({ kind: "collection", name });
  };

  return (
    <div
      className={`shell${dragging ? " dragging" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      <aside className="side">
        <div className="brand">Typecase</div>
        <nav className="side-scroll">
          <SideRow icon={<LibraryIcon size={15} />} label="All fonts" count={families.length} on={nav.kind === "all"} onClick={() => setNav({ kind: "all" })} />
          <SideRow icon={<Star size={15} />} label="Favorites" count={c.favorites.length} on={nav.kind === "favorites"} onClick={() => setNav({ kind: "favorites" })} />
          <div className="side-head">
            <span>Collections</span>
            <button className="icon-btn" onClick={newCollection} title="New collection" aria-label="New collection">
              <Plus size={14} />
            </button>
          </div>
          {collections.map((name) => (
            <SideRow
              key={name}
              icon={<FolderPlus size={15} />}
              label={name}
              count={c.collections[name].length}
              on={nav.kind === "collection" && nav.name === name}
              onClick={() => setNav({ kind: "collection", name })}
            />
          ))}
          {collections.length === 0 && <div className="side-empty">None yet</div>}
          <div className="side-head">
            <span>Tags</span>
          </div>
          {tags.map(([tag, count]) => (
            <SideRow key={tag} icon={<Tag size={15} />} label={tag} count={count} on={nav.kind === "tag" && nav.tag === tag} onClick={() => setNav({ kind: "tag", tag })} />
          ))}
          {tags.length === 0 && <div className="side-empty">None yet</div>}
        </nav>
        <div className="side-foot">
          <SideRow icon={<GitBranch size={15} />} label="Repos" count={Object.keys(c.repos).length} on={nav.kind === "repos"} onClick={() => setNav({ kind: "repos" })} />
          <div className={`sync-line ${syncState}`} title={message ?? undefined}>
            {syncState === "syncing" ? <RefreshCw size={13} className="spin" /> : syncState === "ok" ? <Cloud size={13} /> : <CloudOff size={13} />}
            <span>
              {syncState === "syncing"
                ? "Syncing…"
                : syncState === "error"
                  ? "Sync problem"
                  : library.devices.length === 0
                    ? "Synced · no other devices yet"
                    : `Synced with ${library.devices.length} ${library.devices.length === 1 ? "device" : "devices"}`}
            </span>
          </div>
          <button className="side-row" onClick={onSignedOut}>
            <span className="side-icon">
              <LogOut size={15} />
            </span>
            <span className="side-label">Disconnect</span>
          </button>
        </div>
      </aside>

      <main className="content">
        <header className="bar">
          <label className="field grow">
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search" />
          </label>
          <label className="field grow2">
            <input
              value={sample}
              onChange={(e) => {
                setSample(e.target.value);
                store.set("typecase.sample", e.target.value);
              }}
              placeholder="Type your own preview text"
              aria-label="Preview text"
            />
          </label>
          <label className="slider" title="Preview size">
            <input
              type="range"
              min={14}
              max={96}
              value={size}
              onChange={(e) => {
                setSize(Number(e.target.value));
                store.set("typecase.size", e.target.value);
              }}
              aria-label="Preview size"
            />
            <span>{size}px</span>
          </label>
          <button className="btn primary" onClick={() => fileInput.current?.click()} disabled={uploading > 0}>
            {uploading > 0 ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
            <span>{uploading > 0 ? `Uploading ${uploading}` : "Upload"}</span>
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".ttf,.otf,.ttc,.otc,.woff,.woff2"
            hidden
            onChange={(e) => {
              void upload([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </header>

        {message && (
          <div className="notice">
            <span>{message}</span>
            <button className="icon-btn" onClick={() => setMessage(null)} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        )}

        <div className="heading">
          <h2>{title}</h2>
          {nav.kind !== "repos" && <span className="muted">{shown.length} {shown.length === 1 ? "family" : "families"}</span>}
          {nav.kind === "collection" && (
            <button
              className="btn small"
              onClick={() => {
                if (!confirm(`Delete the collection “${nav.name}”? The fonts stay.`)) return;
                edit((cur) => {
                  delete cur.collections[nav.name];
                });
                setNav({ kind: "all" });
              }}
            >
              <Trash2 size={13} />
              <span>Delete collection</span>
            </button>
          )}
        </div>

        {nav.kind === "repos" ? (
          <Repos curation={c} edit={edit} />
        ) : loading ? (
          <div className="empty">
            <Loader2 className="spin" size={22} />
            <p>{loading.total > 0 ? `Reading new fonts… ${loading.done} of ${loading.total}` : "Opening your library…"}</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="empty">
            <h3>{families.length === 0 ? "No fonts in the sync folder yet" : "Nothing matches"}</h3>
            <p>{families.length === 0 ? "Drop font files anywhere on this page, or put them in the folder's “fonts” folder from any computer." : "Try a different search or section."}</p>
          </div>
        ) : (
          <div className="grid">
            {shown.map((family) => (
              <Card
                key={family.name}
                family={family}
                library={library}
                sample={sample}
                size={size}
                favorite={c.favorites.includes(family.name)}
                tags={c.tags[family.name] ?? []}
                selected={selected === family.name}
                onOpen={() => setSelected(family.name)}
                onFavorite={() =>
                  edit((cur) => {
                    cur.favorites = cur.favorites.includes(family.name)
                      ? cur.favorites.filter((f) => f !== family.name)
                      : [...cur.favorites, family.name];
                  })
                }
              />
            ))}
          </div>
        )}
      </main>

      {selectedFamily && (
        <Detail
          family={selectedFamily}
          library={library}
          sample={sample}
          curation={c}
          edit={edit}
          onClose={() => setSelected(null)}
          onRemoved={() => {
            bump();
          }}
          fail={fail}
        />
      )}
      {dragging && <div className="drop-veil">Drop fonts to add them to the library</div>}
    </div>
  );
}

function SideRow({ icon, label, count, on, onClick }: { icon: ReactNode; label: string; count?: number; on: boolean; onClick: () => void }) {
  return (
    <button className={`side-row${on ? " on" : ""}`} onClick={onClick} title={label}>
      <span className="side-icon">{icon}</span>
      <span className="side-label">{label}</span>
      {count !== undefined && <span className="side-count">{count}</span>}
    </button>
  );
}

let fontSerial = 0;
const loadedFonts = new Map<string, Promise<string>>();

/** Loads a font from the library into the page and returns the CSS family name to use. */
function loadFace(library: Library, wf: WebFace): Promise<string> {
  const key = `${wf.file.path}\n${wf.file.rev}`;
  let hit = loadedFonts.get(key);
  if (!hit) {
    hit = (async () => {
      const bytes = await library.fontBytes(wf.file);
      const name = `tc-font-${++fontSerial}`;
      const face = new FontFace(name, bytes as BufferSource);
      await face.load();
      document.fonts.add(face);
      return name;
    })();
    loadedFonts.set(key, hit);
    hit.catch(() => loadedFonts.delete(key));
  }
  return hit;
}

function useFace(library: Library, wf: WebFace, active: boolean): { css: string | null; failed: boolean } {
  const [css, setCss] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const key = `${wf.file.path}\n${wf.file.rev}`;
  useEffect(() => {
    if (!active) return;
    let live = true;
    setCss(null);
    setFailed(false);
    loadFace(library, wf).then(
      (name) => live && setCss(name),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, key, active]);
  return { css, failed };
}

function useVisible<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

function faceStyle(css: string | null, wf: WebFace): React.CSSProperties {
  return {
    fontFamily: css ? `"${css}"` : "inherit",
    fontWeight: wf.face.variable ? wf.face.weight : "normal",
    fontStyle: "normal",
    opacity: css ? 1 : 0.25,
  };
}

function Card({
  family,
  library,
  sample,
  size,
  favorite,
  tags,
  selected,
  onOpen,
  onFavorite,
}: {
  family: WebFamily;
  library: Library;
  sample: string;
  size: number;
  favorite: boolean;
  tags: string[];
  selected: boolean;
  onOpen: () => void;
  onFavorite: () => void;
}) {
  const cover = coverFace(family);
  const [ref, visible] = useVisible<HTMLDivElement>();
  const { css, failed } = useFace(library, cover, visible);
  return (
    <div ref={ref} className={`card${selected ? " on" : ""}`}>
      <button className="card-open" onClick={onOpen} aria-label={`Open ${family.name}`}>
        <div className="card-sample" style={{ ...faceStyle(css, cover), fontSize: size }}>
          {failed ? "Preview unavailable" : sample.trim() || family.name}
        </div>
        <div className="card-meta">
          <span className="card-name">{family.name}</span>
          <span className="muted">
            {family.faces.length} {family.faces.length === 1 ? "style" : "styles"}
            {family.variable ? " · variable" : ""}
          </span>
        </div>
        {tags.length > 0 && (
          <div className="chips">
            {tags.slice(0, 4).map((t) => (
              <span key={t} className="chip">
                {t}
              </span>
            ))}
            {tags.length > 4 && <span className="chip">+{tags.length - 4}</span>}
          </div>
        )}
      </button>
      <button className={`star${favorite ? " on" : ""}`} onClick={onFavorite} aria-label={favorite ? "Remove from favorites" : "Add to favorites"} aria-pressed={favorite}>
        <Star size={15} fill={favorite ? "currentColor" : "none"} />
      </button>
    </div>
  );
}

function saveBytes(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Detail({
  family,
  library,
  sample,
  curation,
  edit,
  onClose,
  onRemoved,
  fail,
}: {
  family: WebFamily;
  library: Library;
  sample: string;
  curation: Curation;
  edit: (change: (c: Curation) => void) => void;
  onClose: () => void;
  onRemoved: () => void;
  fail: (e: unknown) => void;
}) {
  const name = family.name;
  const tags = curation.tags[name] ?? [];
  const [tagDraft, setTagDraft] = useState("");
  const [note, setNote] = useState(curation.notes[name] ?? "");
  const savedNote = curation.notes[name] ?? "";
  useEffect(() => setNote(savedNote), [name, savedNote]);
  const collections = Object.keys(curation.collections).sort((a, b) => a.localeCompare(b));
  const files = [...new Map(family.faces.map((f) => [f.file.path, f.file])).values()];

  const addTag = () => {
    const tag = tagDraft.trim();
    setTagDraft("");
    if (!tag || tags.includes(tag)) return;
    edit((c) => {
      c.tags[name] = [...(c.tags[name] ?? []), tag];
    });
  };

  const download = async (path: string, rev: string) => {
    try {
      saveBytes(await library.fontBytes({ path, rev }), path.split("/").pop() ?? "font");
    } catch (e) {
      fail(e);
    }
  };

  const remove = async (path: string) => {
    if (!confirm(`Delete ${path.split("/").pop()} from the shared folder? It disappears from every device.`)) return;
    try {
      await library.removeFile(path);
      onRemoved();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <aside className="detail">
      <div className="detail-head">
        <h2 title={name}>{name}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <div className="detail-scroll">
        <section>
          <h4>Styles</h4>
          {family.faces.map((wf) => (
            <StyleRow key={`${wf.file.path}#${wf.face.faceIndex}#${wf.face.style}`} wf={wf} library={library} sample={sample || name} />
          ))}
        </section>

        <section>
          <h4>Tags</h4>
          <div className="chips">
            {tags.map((t) => (
              <span key={t} className="chip removable">
                {t}
                <button
                  aria-label={`Remove tag ${t}`}
                  onClick={() =>
                    edit((c) => {
                      const next = (c.tags[name] ?? []).filter((x) => x !== t);
                      if (next.length) c.tags[name] = next;
                      else delete c.tags[name];
                    })
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
          <form
            className="joined"
            onSubmit={(e) => {
              e.preventDefault();
              addTag();
            }}
          >
            <input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="Add a tag" aria-label="Add a tag" />
            <button className="btn" type="submit" disabled={!tagDraft.trim()}>
              <Plus size={13} />
              <span>Add</span>
            </button>
          </form>
        </section>

        <section>
          <h4>Collections</h4>
          {collections.length === 0 && <p className="muted">No collections yet. Make one from the sidebar.</p>}
          {collections.map((col) => {
            const inIt = curation.collections[col].includes(name);
            return (
              <label key={col} className="check">
                <input
                  type="checkbox"
                  checked={inIt}
                  onChange={() =>
                    edit((c) => {
                      c.collections[col] = inIt ? c.collections[col].filter((f) => f !== name) : [...c.collections[col], name];
                    })
                  }
                />
                <span>{col}</span>
              </label>
            );
          })}
        </section>

        <section>
          <h4>Note</h4>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (note !== savedNote) {
                edit((c) => {
                  if (note.trim()) c.notes[name] = note;
                  else delete c.notes[name];
                });
              }
            }}
            placeholder="Licensing reminders, where it's used…"
            rows={3}
          />
        </section>

        <section>
          <h4>Files</h4>
          {files.map((f) => (
            <div key={f.path} className="file-row">
              <span className="file-name" title={f.path}>
                {f.path}
              </span>
              <span className="muted">{(f.size / 1024).toFixed(0)} KB</span>
              <div className="joined">
                <button className="btn icon" onClick={() => void download(f.path, f.rev)} title="Download" aria-label={`Download ${f.path}`}>
                  <Download size={13} />
                </button>
                <button className="btn icon" onClick={() => void remove(f.path)} title="Delete from the shared folder" aria-label={`Delete ${f.path}`}>
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </section>
      </div>
    </aside>
  );
}

function StyleRow({ wf, library, sample }: { wf: WebFace; library: Library; sample: string }) {
  const { css } = useFace(library, wf, true);
  return (
    <div className="style-row">
      <div className="muted">
        {wf.face.style} · {wf.face.weight}
        {wf.face.variable ? " · variable" : ""}
      </div>
      <div className="style-sample" style={faceStyle(css, wf)}>
        {sample}
      </div>
    </div>
  );
}

function Repos({ curation, edit }: { curation: Curation; edit: (change: (c: Curation) => void) => void }) {
  const [url, setUrl] = useState("");
  const repos = Object.values(curation.repos).sort((a, b) => a.url.localeCompare(b.url));
  const add = () => {
    let clean = url.trim().replace(/\/+$/, "").replace(/\.git$/, "");
    if (/^[\w.-]+\/[\w.-]+$/.test(clean)) clean = `https://github.com/${clean}`;
    if (/^github\.com\//.test(clean)) clean = `https://${clean}`;
    if (!/^https:\/\/[\w.-]+\/[\w./~-]+$/.test(clean) || clean in curation.repos) return;
    edit((c) => {
      c.repos[clean] = { url: clean, pin: null, track: "releases", build: false };
    });
    setUrl("");
  };
  return (
    <div className="repos">
      <p className="muted">Repos you follow. A browser can't fetch or build them; each computer running the desktop app does that and the fonts show up there.</p>
      <form
        className="joined"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="github.com/owner/font or owner/font" aria-label="Repository address" spellCheck={false} />
        <button className="btn primary" type="submit" disabled={!url.trim()}>
          <Plus size={13} />
          <span>Follow</span>
        </button>
      </form>
      {repos.map((r) => (
        <div key={r.url} className="repo-row">
          <GitBranch size={15} />
          <a href={r.url} target="_blank" rel="noreferrer" className="repo-url">
            {r.url.replace(/^https:\/\//, "")}
          </a>
          <span className="chip">{r.pin ? `Pinned to ${r.pin}` : r.track === "branch" ? "Latest commit" : "Latest release"}</span>
          <button
            className="btn icon"
            title="Stop following"
            aria-label={`Stop following ${r.url}`}
            onClick={() => {
              if (!confirm("Stop following this repo on every device?")) return;
              edit((c) => {
                delete c.repos[r.url];
              });
            }}
          >
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      {repos.length === 0 && <p className="muted">None yet.</p>}
    </div>
  );
}
