import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export type Manifest = {
  version: 1;
  createdAt: string;
  database: { file: string; sha256: string; tables: Record<string, number> };
  /** The archive of uploaded photos and documents, or null when they live in R2 and are protected there. */
  files: { file: string; sha256: string } | null;
  storageDriver: string;
};

export const MANIFEST_FILE = "manifest.json";

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(file).on("data", (c) => h.update(c)).on("error", reject).on("end", () => resolve(h.digest("hex")));
  });
}

export async function writeManifest(dir: string, m: Manifest): Promise<void> {
  await writeFile(path.join(dir, MANIFEST_FILE), JSON.stringify(m, null, 2) + "\n", { mode: 0o600 });
}

export async function readManifest(dir: string): Promise<Manifest> {
  return JSON.parse(await readFile(path.join(dir, MANIFEST_FILE), "utf8")) as Manifest;
}

/** Checks that every file the manifest names is there and has not changed since the backup was made. */
export async function verifyBackup(dir: string): Promise<{ ok: boolean; problems: string[] }> {
  const problems: string[] = [];
  let m: Manifest;
  try {
    m = await readManifest(dir);
  } catch {
    return { ok: false, problems: ["The manifest is missing or cannot be read."] };
  }
  const entries = [m.database, ...(m.files ? [m.files] : [])];
  for (const e of entries) {
    const f = path.join(dir, e.file);
    try {
      await stat(f);
    } catch {
      problems.push(`${e.file} is missing.`);
      continue;
    }
    if ((await sha256File(f)) !== e.sha256) problems.push(`${e.file} has changed since the backup was made (checksum does not match).`);
  }
  return { ok: problems.length === 0, problems };
}

const NAME = /^wg-\d{8}T\d{6}Z$/;

export function backupName(at: Date): string {
  return "wg-" + at.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

/** Deletes the oldest backup folders beyond `keep`. Only folders named like our own backups are ever touched. */
export async function pruneBackups(root: string, keep: number): Promise<string[]> {
  if (!Number.isInteger(keep) || keep < 1) throw new Error("Keep at least one backup.");
  const names = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory() && NAME.test(d.name)).map((d) => d.name).sort();
  const old = names.slice(0, Math.max(0, names.length - keep));
  for (const n of old) await rm(path.join(root, n), { recursive: true, force: true });
  return old;
}

/** pg_dump and pg_restore read the connection from environment variables, so the password never appears in a process list. */
export function parsePgUrl(url: string): Record<string, string> {
  const u = new URL(url);
  const env: Record<string, string> = {
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")),
  };
  const ssl = u.searchParams.get("sslmode");
  if (ssl) env.PGSSLMODE = ssl;
  return env;
}
