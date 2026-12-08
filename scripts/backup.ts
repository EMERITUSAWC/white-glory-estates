/**
 * Makes one backup: the whole database, the uploaded files (when they are kept on this machine), and a manifest
 * with checksums and a row count for every table. Run it on a schedule and copy the folder somewhere else.
 *   npx tsx scripts/backup.ts
 * Settings: DATABASE_URL, BACKUP_DIR (default ./backups), BACKUP_KEEP (default 14), STORAGE_DRIVER, STORAGE_LOCAL_DIR.
 */
import { spawn } from "node:child_process";
import { chmod, mkdir } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { backupName, parsePgUrl, pruneBackups, sha256File, verifyBackup, writeManifest, type Manifest } from "../src/lib/backup/files";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set.");
const root = path.resolve(process.env.BACKUP_DIR ?? "backups");
const keep = Number(process.env.BACKUP_KEEP ?? 14);
const driver = process.env.STORAGE_DRIVER ?? "local";

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env, stdio: ["ignore", "inherit", "inherit"] });
    p.on("error", (e) => reject(new Error(`${cmd} could not start: ${e.message}. Is it installed?`)));
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} stopped with code ${code}.`))));
  });
}

await mkdir(root, { recursive: true, mode: 0o700 });
const dir = path.join(root, backupName(new Date()));
await mkdir(dir, { mode: 0o700 });

// Count the rows and take the dump from the same frozen view of the database, so the two always agree.
const client = new Client({ connectionString: url });
await client.connect();
const tables: Record<string, number> = {};
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const snapshot = (await client.query("SELECT pg_export_snapshot() AS id")).rows[0].id as string;
  const names = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).rows.map((r) => r.tablename as string);
  for (const t of names) tables[t] = Number((await client.query(`SELECT count(*) AS n FROM public."${t.replace(/"/g, '""')}"`)).rows[0].n);
  const dumpFile = path.join(dir, "database.dump");
  await run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--snapshot=${snapshot}`, `--file=${dumpFile}`], { ...process.env, ...parsePgUrl(url) });
  await client.query("COMMIT");
} catch (e) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw e;
} finally {
  await client.end();
}

let files: Manifest["files"] = null;
if (driver === "local") {
  const storageRoot = path.resolve(process.env.STORAGE_LOCAL_DIR ?? "storage");
  const archive = path.join(dir, "files.tar.gz");
  await run("tar", ["-czf", archive, "-C", storageRoot, "."]);
  files = { file: "files.tar.gz", sha256: await sha256File(archive) };
}

const manifest: Manifest = {
  version: 1,
  createdAt: new Date().toISOString(),
  database: { file: "database.dump", sha256: await sha256File(path.join(dir, "database.dump")), tables },
  files,
  storageDriver: driver,
};
await writeManifest(dir, manifest);
for (const f of ["database.dump", "files.tar.gz"]) await chmod(path.join(dir, f), 0o600).catch(() => undefined);

const check = await verifyBackup(dir);
if (!check.ok) throw new Error("The backup was written but failed its own check: " + check.problems.join(" "));
const removed = await pruneBackups(root, keep);

const rows = Object.values(tables).reduce((a, b) => a + b, 0);
console.log(`Backup written to ${dir}`);
console.log(`  database: ${Object.keys(tables).length} tables, ${rows} rows`);
console.log(files ? "  files: uploaded photos and documents archived" : `  files: not archived here (storage driver is ${driver}); protect them with versioning in that service`);
if (removed.length) console.log(`  removed ${removed.length} old backup(s) beyond the newest ${keep}`);
console.log("A backup is only proven once it has been restored: run scripts/restore-check.ts on it.");
