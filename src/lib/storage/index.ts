import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { presignUrl } from "./sigv4";

export type Visibility = "public" | "private";

export type PrivateAccess = { kind: "url"; url: string } | { kind: "bytes"; body: Buffer };

export interface Storage {
  put(visibility: Visibility, key: string, body: Buffer, contentType: string): Promise<void>;
  /** Reads an object. Used by the local driver and by tests; null when it does not exist. */
  get(visibility: Visibility, key: string): Promise<Buffer | null>;
  remove(visibility: Visibility, key: string): Promise<void>;
  /** Address that browsers use for public media. */
  publicUrl(key: string): string;
  /** A short-lived way to download a private object. Never cached, never permanent. */
  privateAccess(key: string, opts: { ttlSeconds: number; filename: string }): Promise<PrivateAccess>;
}

/** Keys are made by the app, never typed by users. This stops a bad key from escaping the storage folder. */
export function assertSafeKey(key: string): void {
  if (!/^[a-z0-9][a-z0-9/_.-]{0,300}$/.test(key) || key.includes("..") || key.includes("//") || key.endsWith("/")) {
    throw new Error("Unsafe storage key");
  }
}

/** Files on this machine. For development, tests and a single small server. Public and private live in separate folders. */
export class LocalStorage implements Storage {
  constructor(private root: string) {}

  private file(visibility: Visibility, key: string) {
    assertSafeKey(key);
    const base = path.resolve(this.root, visibility);
    const full = path.resolve(base, key);
    if (!full.startsWith(base + path.sep)) throw new Error("Unsafe storage key");
    return full;
  }
  async put(visibility: Visibility, key: string, body: Buffer, _contentType?: string) {
    const f = this.file(visibility, key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }
  async get(visibility: Visibility, key: string) {
    try {
      return await readFile(this.file(visibility, key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  async remove(visibility: Visibility, key: string) {
    await rm(this.file(visibility, key), { force: true });
  }
  publicUrl(key: string) {
    assertSafeKey(key);
    return `/media/${key}`;
  }
  async privateAccess(key: string): Promise<PrivateAccess> {
    const body = await this.get("private", key);
    if (!body) throw new Error("File is missing from storage");
    return { kind: "bytes", body };
  }
}

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBucket: string;
  privateBucket: string;
  publicBaseUrl: string;
  /** Test hook. */
  fetchImpl?: typeof fetch;
};

/** Cloudflare R2 (S3 compatible). Public media sits in one bucket, private documents in another that has no public address. */
export class R2Storage implements Storage {
  private host: string;
  constructor(private c: R2Config) {
    this.host = `${c.accountId}.r2.cloudflarestorage.com`;
  }
  private bucket(v: Visibility) {
    return v === "public" ? this.c.publicBucket : this.c.privateBucket;
  }
  private url(method: "GET" | "PUT" | "DELETE", v: Visibility, key: string, query?: Record<string, string>, expiresSeconds = 60) {
    assertSafeKey(key);
    return presignUrl({
      method,
      host: this.host,
      path: `/${this.bucket(v)}/${key}`,
      accessKeyId: this.c.accessKeyId,
      secretAccessKey: this.c.secretAccessKey,
      region: "auto",
      expiresSeconds,
      query,
    });
  }
  private get f() {
    return this.c.fetchImpl ?? fetch;
  }
  async put(v: Visibility, key: string, body: Buffer, contentType: string) {
    const res = await this.f(this.url("PUT", v, key), { method: "PUT", body: new Uint8Array(body), headers: { "content-type": contentType } });
    if (!res.ok) throw new Error(`Storage upload failed (${res.status})`);
  }
  async get(v: Visibility, key: string) {
    const res = await this.f(this.url("GET", v, key));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Storage read failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
  async remove(v: Visibility, key: string) {
    const res = await this.f(this.url("DELETE", v, key), { method: "DELETE" });
    if (!res.ok && res.status !== 404) throw new Error(`Storage delete failed (${res.status})`);
  }
  publicUrl(key: string) {
    assertSafeKey(key);
    return `${this.c.publicBaseUrl.replace(/\/$/, "")}/${key}`;
  }
  async privateAccess(key: string, opts: { ttlSeconds: number; filename: string }): Promise<PrivateAccess> {
    const safeName = opts.filename.replace(/[^\w. -]/g, "_").slice(0, 120);
    return {
      kind: "url",
      url: this.url("GET", "private", key, { "response-content-disposition": `attachment; filename="${safeName}"` }, opts.ttlSeconds),
    };
  }
}

let cached: Storage | undefined;

/** Chooses the storage from environment settings. Local files unless STORAGE_DRIVER=r2. */
export function getStorage(): Storage {
  if (cached) return cached;
  if (process.env.STORAGE_DRIVER === "r2") {
    const need = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PUBLIC_BUCKET", "R2_PRIVATE_BUCKET", "MEDIA_PUBLIC_BASE_URL"];
    const missing = need.filter((k) => !process.env[k]);
    if (missing.length) throw new Error(`Storage is set to r2 but these settings are missing: ${missing.join(", ")}`);
    cached = new R2Storage({
      accountId: process.env.R2_ACCOUNT_ID!,
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
      publicBucket: process.env.R2_PUBLIC_BUCKET!,
      privateBucket: process.env.R2_PRIVATE_BUCKET!,
      publicBaseUrl: process.env.MEDIA_PUBLIC_BASE_URL!,
    });
  } else {
    cached = new LocalStorage(process.env.STORAGE_LOCAL_DIR ?? path.resolve(process.cwd(), "storage"));
  }
  return cached;
}
