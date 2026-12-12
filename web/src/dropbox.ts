// Dropbox, from the browser: sign-in with PKCE (no secret, no server of ours)
// and the handful of file calls the web app needs.

import type { RemoteFile, RemoteFS } from "./remote.ts";

const AUTH_URL = "https://www.dropbox.com/oauth2/authorize";
const TOKEN_URL = "https://api.dropboxapi.com/oauth2/token";
const API = "https://api.dropboxapi.com/2";
const CONTENT = "https://content.dropboxapi.com/2";
const STORE = "typecase.dropbox";
const PENDING = "typecase.dropbox.pending";

export interface Session {
  appKey: string;
  refreshToken: string;
  accessToken: string;
  expiresAt: number;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function redirectUri(): string {
  return location.origin + location.pathname;
}

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Session | null;
    return s && s.appKey && s.refreshToken ? s : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
  } catch {
    // private browsing: the session lasts for this visit only
  }
}

export function signOut() {
  saveSession(null);
}

/** Sends the browser to Dropbox to ask for access. */
export async function beginSignIn(appKey: string): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem(PENDING, JSON.stringify({ appKey, verifier, state }));
  const q = new URLSearchParams({
    client_id: appKey,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    token_access_type: "offline",
    redirect_uri: redirectUri(),
    state,
  });
  location.assign(`${AUTH_URL}?${q}`);
}

/** Finishes sign-in when Dropbox sends the browser back with a code. */
export async function finishSignIn(): Promise<Session | null | "failed"> {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const pendingRaw = sessionStorage.getItem(PENDING);
  if (!code && !params.get("error")) return null;
  history.replaceState(null, "", redirectUri());
  sessionStorage.removeItem(PENDING);
  if (!code || !pendingRaw) return "failed";
  const pending = JSON.parse(pendingRaw) as { appKey: string; verifier: string; state: string };
  if (params.get("state") !== pending.state) return "failed";
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      code,
      grant_type: "authorization_code",
      code_verifier: pending.verifier,
      client_id: pending.appKey,
      redirect_uri: redirectUri(),
    }),
  });
  if (!res.ok) return "failed";
  const tok = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  const session: Session = {
    appKey: pending.appKey,
    refreshToken: tok.refresh_token,
    accessToken: tok.access_token,
    expiresAt: Date.now() + (tok.expires_in - 60) * 1000,
  };
  saveSession(session);
  return session;
}

export class SignedOutError extends Error {
  constructor() {
    super("Dropbox sign-in has expired");
  }
}

/** JSON for the Dropbox-API-Arg header, which must be plain ASCII. */
export function headerJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

interface DbxEntry {
  ".tag": string;
  path_display?: string;
  size?: number;
  rev?: string;
  content_hash?: string;
}

export class DropboxFS implements RemoteFS {
  private session: Session;
  /** Folder inside Dropbox that holds the shared library: "" or "/Something". */
  root: string;
  private refreshing: Promise<void> | null = null;

  constructor(session: Session, root: string) {
    this.session = session;
    this.root = normalizeRoot(root);
  }

  private async token(): Promise<string> {
    if (Date.now() < this.session.expiresAt) return this.session.accessToken;
    this.refreshing ??= (async () => {
      const res = await fetch(TOKEN_URL, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: this.session.refreshToken,
          client_id: this.session.appKey,
        }),
      });
      if (!res.ok) {
        if (res.status === 400 || res.status === 401) {
          saveSession(null);
          throw new SignedOutError();
        }
        throw new Error(`Dropbox sign-in refresh failed (${res.status})`);
      }
      const tok = (await res.json()) as { access_token: string; expires_in: number };
      this.session = {
        ...this.session,
        accessToken: tok.access_token,
        expiresAt: Date.now() + (tok.expires_in - 60) * 1000,
      };
      saveSession(this.session);
    })().finally(() => {
      this.refreshing = null;
    });
    await this.refreshing;
    return this.session.accessToken;
  }

  private abs(path: string): string {
    return `${this.root}/${path}`.replace(/\/+/g, "/").replace(/\/$/, "");
  }

  private rel(display: string): string {
    return display.slice(this.root.length).replace(/^\//, "");
  }

  private async call(url: string, init: RequestInit, attempt = 0): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await this.token()}` },
    });
    if (res.status === 401 && attempt === 0) {
      this.session.expiresAt = 0;
      return this.call(url, init, 1);
    }
    if (res.status === 429 && attempt < 3) {
      const wait = Number(res.headers.get("Retry-After") ?? "1");
      await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
      return this.call(url, init, attempt + 1);
    }
    return res;
  }

  private rpc(endpoint: string, body: unknown): Promise<Response> {
    return this.call(`${API}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async list(dir: string): Promise<RemoteFile[]> {
    const out: RemoteFile[] = [];
    let res = await this.rpc("/files/list_folder", {
      path: this.abs(dir),
      recursive: true,
      limit: 2000,
    });
    for (;;) {
      if (res.status === 409) return out; // the folder doesn't exist yet
      if (!res.ok) throw new Error(`Dropbox couldn't list ${dir || "the folder"} (${res.status})`);
      const page = (await res.json()) as { entries: DbxEntry[]; cursor: string; has_more: boolean };
      for (const e of page.entries) {
        if (e[".tag"] !== "file" || !e.path_display) continue;
        out.push({
          path: this.rel(e.path_display),
          size: e.size ?? 0,
          rev: e.content_hash ?? e.rev ?? "",
        });
      }
      if (!page.has_more) return out;
      res = await this.rpc("/files/list_folder/continue", { cursor: page.cursor });
    }
  }

  async read(path: string): Promise<Uint8Array> {
    const res = await this.call(`${CONTENT}/files/download`, {
      method: "POST",
      headers: { "Dropbox-API-Arg": headerJson({ path: this.abs(path) }) },
    });
    if (!res.ok) throw new Error(`Dropbox couldn't open ${path} (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async write(path: string, bytes: Uint8Array): Promise<RemoteFile> {
    const res = await this.call(`${CONTENT}/files/upload`, {
      method: "POST",
      headers: {
        "Dropbox-API-Arg": headerJson({ path: this.abs(path), mode: "overwrite", mute: true }),
        "Content-Type": "application/octet-stream",
      },
      body: bytes as BodyInit,
    });
    if (!res.ok) throw new Error(`Dropbox couldn't save ${path} (${res.status})`);
    const e = (await res.json()) as DbxEntry;
    return { path, size: e.size ?? bytes.byteLength, rev: e.content_hash ?? e.rev ?? "" };
  }

  async remove(path: string): Promise<void> {
    const res = await this.rpc("/files/delete_v2", { path: this.abs(path) });
    if (!res.ok && res.status !== 409) throw new Error(`Dropbox couldn't delete ${path} (${res.status})`);
  }
}

export function normalizeRoot(root: string): string {
  const clean = root.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "");
  if (!clean) return "";
  return clean.startsWith("/") ? clean : `/${clean}`;
}
