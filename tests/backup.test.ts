import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { backupName, parsePgUrl, pruneBackups, sha256File, verifyBackup, writeManifest, type Manifest } from "@/lib/backup/files";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), "wg-backup-test-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

async function makeBackup(): Promise<string> {
  const b = path.join(dir, "wg-20261207T100000Z");
  await mkdir(b);
  await writeFile(path.join(b, "database.dump"), "pretend dump");
  await writeFile(path.join(b, "files.tar.gz"), "pretend files");
  const manifest: Manifest = {
    version: 1,
    createdAt: "2026-12-07T10:00:00.000Z",
    database: { file: "database.dump", sha256: await sha256File(path.join(b, "database.dump")), tables: { users: 3, audit_log: 40 } },
    files: { file: "files.tar.gz", sha256: await sha256File(path.join(b, "files.tar.gz")) },
    storageDriver: "local",
  };
  await writeManifest(b, manifest);
  return b;
}

describe("backup folder checks", () => {
  it("passes a folder whose files match the manifest", async () => {
    expect(await verifyBackup(await makeBackup())).toEqual({ ok: true, problems: [] });
  });
  it("reports a file that was changed after the backup", async () => {
    const b = await makeBackup();
    await writeFile(path.join(b, "database.dump"), "tampered");
    const r = await verifyBackup(b);
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/database\.dump.*(changed|does not match)/i);
  });
  it("reports a missing file and a missing manifest", async () => {
    const b = await makeBackup();
    await rm(path.join(b, "files.tar.gz"));
    expect((await verifyBackup(b)).problems.join(" ")).toMatch(/files\.tar\.gz.*missing/i);
    await rm(path.join(b, "manifest.json"));
    expect((await verifyBackup(b)).problems.join(" ")).toMatch(/manifest/i);
  });
  it("accepts a backup with no files archive, such as when photos live in R2", async () => {
    const b = await makeBackup();
    const m: Manifest = JSON.parse(await (await import("node:fs/promises")).readFile(path.join(b, "manifest.json"), "utf8"));
    await writeManifest(b, { ...m, files: null, storageDriver: "r2" });
    await rm(path.join(b, "files.tar.gz"));
    expect((await verifyBackup(b)).ok).toBe(true);
  });
});

describe("pruneBackups", () => {
  it("keeps the newest N backup folders and never touches anything else", async () => {
    for (const n of ["wg-20261201T000000Z", "wg-20261202T000000Z", "wg-20261203T000000Z", "wg-20261204T000000Z"]) await mkdir(path.join(dir, n));
    await mkdir(path.join(dir, "my-own-notes"));
    await writeFile(path.join(dir, "readme.txt"), "keep");
    const removed = await pruneBackups(dir, 2);
    expect(removed.sort()).toEqual(["wg-20261201T000000Z", "wg-20261202T000000Z"]);
    expect((await readdir(dir)).sort()).toEqual(["my-own-notes", "readme.txt", "wg-20261203T000000Z", "wg-20261204T000000Z"]);
  });
  it("refuses to keep fewer than one", async () => {
    await expect(pruneBackups(dir, 0)).rejects.toThrow(/at least one/i);
  });
});

describe("helpers", () => {
  it("names a backup by its UTC time", () => {
    expect(backupName(new Date("2026-12-07T09:05:03.000Z"))).toBe("wg-20261207T090503Z");
  });
  it("splits a database address into the pieces pg_dump needs, decoding the password", () => {
    expect(parsePgUrl("postgres://wg:p%40ss%2Fword@db.example.com:5433/white_glory?sslmode=require")).toEqual({
      PGHOST: "db.example.com", PGPORT: "5433", PGUSER: "wg", PGPASSWORD: "p@ss/word", PGDATABASE: "white_glory", PGSSLMODE: "require",
    });
    expect(parsePgUrl("postgres://u:p@localhost/db")).toMatchObject({ PGHOST: "localhost", PGPORT: "5432", PGDATABASE: "db" });
  });
});
