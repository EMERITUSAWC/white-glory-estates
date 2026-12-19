import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { presignUrl } from "@/lib/storage/sigv4";

/**
 * Copies an encrypted backup to a bucket somewhere else: Cloudflare R2, Amazon S3, or anything that speaks S3.
 * Old copies are never deleted from here. Set an expiry rule on the bucket instead, so a stolen server key cannot wipe the history.
 */
export type OffsiteConfig = {
  endpointHost: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  fetchImpl?: typeof fetch;
};

/** Reads the off-site settings. Returns null when off-site copies are not switched on (BACKUP_S3_BUCKET is empty). */
export function offsiteFromEnv(env: Record<string, string | undefined> = process.env): OffsiteConfig | null {
  const bucket = (env.BACKUP_S3_BUCKET ?? "").trim();
  if (!bucket) return null;
  const need = ["BACKUP_S3_ENDPOINT", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY"].filter((k) => !(env[k] ?? "").trim());
  if (need.length) throw new Error(`Off-site backups are switched on (BACKUP_S3_BUCKET) but these settings are missing: ${need.join(", ")}`);
  const host = env.BACKUP_S3_ENDPOINT!.trim().replace(/^https:\/\//, "").replace(/\/.*$/, "");
  if (!/^[a-z0-9.-]+$/i.test(host) || env.BACKUP_S3_ENDPOINT!.trim().startsWith("http://")) {
    throw new Error("BACKUP_S3_ENDPOINT must be a host name reached over https, for example <account id>.r2.cloudflarestorage.com.");
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error("BACKUP_S3_BUCKET is not a valid bucket name.");
  const prefix = (env.BACKUP_S3_PREFIX ?? "white-glory/").trim().replace(/^\/+/, "");
  if (prefix && (!/^[\w./-]+\/$/.test(prefix) || prefix.split("/").some((part) => part === "." || part === ".."))) throw new Error("BACKUP_S3_PREFIX must be letters, numbers, dots, dashes or slashes, ending in a slash.");
  return {
    endpointHost: host,
    region: (env.BACKUP_S3_REGION ?? "auto").trim() || "auto",
    bucket,
    prefix,
    accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY!.trim(),
  };
}

function signed(c: OffsiteConfig, method: "PUT" | "HEAD", key: string): string {
  return presignUrl({ method, host: c.endpointHost, path: `/${c.bucket}/${c.prefix}${key}`, accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, region: c.region, expiresSeconds: 900 });
}

/** A single upload can be at most 5 GB on S3 and R2. Backups here are far smaller, because photos live in R2 once it is set up. */
const MAX_BYTES = 4.5 * 1024 ** 3;

/**
 * Uploads one file, then a small file holding its SHA-256, then asks the bucket how big the stored copy is.
 * Only a matching size counts as success.
 */
export async function uploadBackupFile(c: OffsiteConfig, file: string, name: string): Promise<{ key: string; bytes: number; sha256: string }> {
  if (!/^[\w.-]+$/.test(name)) throw new Error("Backup names may only hold letters, numbers, dots and dashes.");
  const size = (await stat(file)).size;
  if (size > MAX_BYTES) throw new Error("This backup is too big for one upload. Move photos to R2 first (STORAGE_DRIVER=r2).");
  const f = c.fetchImpl ?? fetch;
  const body = await readFile(file);
  const sha256 = createHash("sha256").update(body).digest("hex");
  const put = async (key: string, data: Uint8Array, type: string) => {
    const res = await f(signed(c, "PUT", key), { method: "PUT", body: data as BodyInit, headers: { "content-type": type } });
    if (!res.ok) throw new Error(`Off-site upload of ${key} failed (${res.status}).`);
  };
  await put(name, new Uint8Array(body), "application/octet-stream");
  await put(`${name}.sha256`, new TextEncoder().encode(`${sha256}  ${name}\n`), "text/plain");
  const head = await f(signed(c, "HEAD", name), { method: "HEAD" });
  const stored = Number(head.headers.get("content-length") ?? -1);
  if (!head.ok || stored !== size) throw new Error(`The off-site copy could not be confirmed (status ${head.status}, ${stored} of ${size} bytes).`);
  return { key: `${c.prefix}${name}`, bytes: size, sha256 };
}
