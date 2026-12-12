// The shared folder, as the web app sees it. Dropbox in real use; an
// in-memory folder for tests and the demo.

export interface RemoteFile {
  /** Path inside the shared folder, forward slashes, no leading slash. */
  path: string;
  size: number;
  /** Changes whenever the content does. */
  rev: string;
}

export interface RemoteFS {
  /** Every file below `dir` ("" is the shared folder itself). A missing folder is just empty. */
  list(dir: string): Promise<RemoteFile[]>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, bytes: Uint8Array): Promise<RemoteFile>;
  remove(path: string): Promise<void>;
}

export class MemoryFS implements RemoteFS {
  files = new Map<string, Uint8Array>();
  private revs = new Map<string, number>();
  private counter = 0;

  private entry(path: string): RemoteFile {
    return { path, size: this.files.get(path)!.byteLength, rev: String(this.revs.get(path)) };
  }
  async list(dir: string): Promise<RemoteFile[]> {
    const prefix = dir ? dir.replace(/\/$/, "") + "/" : "";
    return [...this.files.keys()]
      .filter((p) => p.startsWith(prefix))
      .sort()
      .map((p) => this.entry(p));
  }
  async read(path: string): Promise<Uint8Array> {
    const bytes = this.files.get(path);
    if (!bytes) throw new Error(`not found: ${path}`);
    return bytes;
  }
  async write(path: string, bytes: Uint8Array): Promise<RemoteFile> {
    this.files.set(path, bytes);
    this.revs.set(path, ++this.counter);
    return this.entry(path);
  }
  async remove(path: string): Promise<void> {
    this.files.delete(path);
    this.revs.delete(path);
  }
}

export const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
export const bytesOf = (s: string) => new TextEncoder().encode(s);
