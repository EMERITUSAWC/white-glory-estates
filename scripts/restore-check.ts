/**
 * Proves a backup works. Checks the files against the manifest, restores the database into a throw-away scratch
 * database, compares every table's row count with the manifest, then deletes the scratch database.
 *   npx tsx scripts/restore-check.ts backups/wg-20261207T100000Z
 * The scratch database is made on the same server as DATABASE_URL unless RESTORE_CHECK_ADMIN_URL points elsewhere.
 * That login needs permission to create databases.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { parsePgUrl, readManifest, verifyBackup } from "../src/lib/backup/files";

const dir = process.argv[2];
if (!dir) {
  console.error("Say which backup folder to check, for example: npx tsx scripts/restore-check.ts backups/wg-20261207T100000Z");
  process.exit(2);
}
const base = process.env.RESTORE_CHECK_ADMIN_URL ?? process.env.DATABASE_URL;
if (!base) throw new Error("Set DATABASE_URL (or RESTORE_CHECK_ADMIN_URL).");

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env, quiet = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env, stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"] });
    p.on("error", (e) => reject(new Error(`${cmd} could not start: ${e.message}`)));
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} stopped with code ${code}.`))));
  });
}

let failed = false;
const say = (ok: boolean, msg: string) => {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
};

const folder = path.resolve(dir);
const files = await verifyBackup(folder);
say(files.ok, files.ok ? "Files match their checksums" : files.problems.join(" "));
if (!files.ok) process.exit(1);
const manifest = await readManifest(folder);

if (manifest.files) {
  try {
    await run("tar", ["-tzf", path.join(folder, manifest.files.file)], { ...process.env }, true);
    say(true, "Files archive can be read");
  } catch (e) {
    say(false, `Files archive cannot be read: ${(e as Error).message}`);
  }
}

const conn = parsePgUrl(base);
const scratch = `wg_restore_check_${Date.now()}`;
const admin = new Client({ connectionString: base });
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${scratch}"`);
  await run("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${scratch}`, path.join(folder, manifest.database.file)], { ...process.env, ...conn });
  say(true, "Database restored into a scratch database");

  const target = new Client({ ...(await clientConfig(base)), database: scratch });
  await target.connect();
  try {
    const restored = (await target.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((r) => r.tablename as string);
    for (const [table, expected] of Object.entries(manifest.database.tables)) {
      if (!restored.includes(table)) {
        say(false, `Table ${table} is missing after restore`);
        continue;
      }
      const n = Number((await target.query(`SELECT count(*) AS n FROM public."${table.replace(/"/g, '""')}"`)).rows[0].n);
      say(n === expected, `${table}: ${n} rows${n === expected ? "" : ` (backup recorded ${expected})`}`);
    }
    const extra = restored.filter((t) => !(t in manifest.database.tables));
    say(extra.length === 0, extra.length ? `Tables not in the manifest: ${extra.join(", ")}` : "No unexpected tables");
  } finally {
    await target.end();
  }
} catch (e) {
  say(false, (e as Error).message);
} finally {
  await admin.query(`DROP DATABASE IF EXISTS "${scratch}"`).catch((e) => console.error("Could not remove the scratch database:", e.message));
  await admin.end();
}

console.log(failed ? "\nRESTORE CHECK FAILED. Do not rely on this backup." : "\nRestore check passed: this backup can be restored and its data is complete.");
process.exit(failed ? 1 : 0);

async function clientConfig(url: string) {
  const c = parsePgUrl(url);
  return { host: c.PGHOST, port: Number(c.PGPORT), user: c.PGUSER, password: c.PGPASSWORD, ssl: c.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined };
}
