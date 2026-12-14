import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BackupKeyError, decryptFile, encryptFile, parseBackupKey } from "@/lib/backup/crypt";
import { offsiteFromEnv, uploadBackupFile } from "@/lib/backup/offsite";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), "wg-offsite-test-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const key = randomBytes(32);
async function sealed(bytes = randomBytes(200_000)) {
  const plain = path.join(dir, "plain.bin");
  await writeFile(plain, bytes);
  const enc = path.join(dir, "plain.enc");
  await encryptFile(plain, enc, key);
  return { bytes, enc };
}

describe("backup encryption", () => {
  it("decrypts back to exactly what went in, and the stored file looks nothing like it", async () => {
    const { bytes, enc } = await sealed();
    const stored = await readFile(enc);
    expect(stored.includes(bytes.subarray(0, 64))).toBe(false);
    const out = path.join(dir, "out.bin");
    await decryptFile(enc, out, key);
    expect((await readFile(out)).equals(bytes)).toBe(true);
  });

  it("refuses a wrong key and leaves no half-written file", async () => {
    const { enc } = await sealed();
    const out = path.join(dir, "out.bin");
    await expect(decryptFile(enc, out, randomBytes(32))).rejects.toThrow(/key is wrong or the file was damaged/);
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.partial`)).toBe(false);
  });

  it("refuses a file that was changed by even one bit", async () => {
    const { enc } = await sealed();
    const b = await readFile(enc);
    b[b.length - 40] ^= 1;
    await writeFile(enc, b);
    await expect(decryptFile(enc, path.join(dir, "out.bin"), key)).rejects.toThrow();
  });

  it("refuses files that are not our backups", async () => {
    const f = path.join(dir, "random.enc");
    await writeFile(f, randomBytes(100));
    await expect(decryptFile(f, path.join(dir, "out.bin"), key)).rejects.toThrow(/not a White Glory backup/);
  });

  it("only accepts a 32-byte key in base64", () => {
    expect(parseBackupKey(key.toString("base64")).equals(key)).toBe(true);
    for (const bad of [undefined, "", "short", randomBytes(16).toString("base64"), "!".repeat(44)]) expect(() => parseBackupKey(bad)).toThrow(BackupKeyError);
  });
});

describe("off-site copy", () => {
  const env = { BACKUP_S3_BUCKET: "wg-backups", BACKUP_S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com", BACKUP_S3_ACCESS_KEY_ID: "id", BACKUP_S3_SECRET_ACCESS_KEY: "secret" };

  it("is off when no bucket is set, and complains clearly about half-done settings", () => {
    expect(offsiteFromEnv({})).toBeNull();
    expect(() => offsiteFromEnv({ BACKUP_S3_BUCKET: "wg-backups" })).toThrow(/BACKUP_S3_ENDPOINT/);
    expect(() => offsiteFromEnv({ ...env, BACKUP_S3_ENDPOINT: "http://acct.example.com" })).toThrow(/https/);
    expect(() => offsiteFromEnv({ ...env, BACKUP_S3_PREFIX: "../" })).toThrow(/PREFIX/);
    expect(offsiteFromEnv(env)).toMatchObject({ endpointHost: "acct.r2.cloudflarestorage.com", region: "auto", prefix: "white-glory/" });
  });

  it("uploads the file and its checksum, then confirms the stored size", async () => {
    const { enc } = await sealed();
    const size = (await readFile(enc)).length;
    const calls: string[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      const u = new URL(url);
      calls.push(`${init.method} ${u.host}${u.pathname}`);
      expect(u.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
      return new Response(null, { status: 200, headers: init.method === "HEAD" ? { "content-length": String(size) } : {} });
    }) as unknown as typeof fetch;
    const r = await uploadBackupFile({ ...offsiteFromEnv(env)!, fetchImpl: fake }, enc, "wg-20261214T020000Z.tar.gz.enc");
    expect(r.key).toBe("white-glory/wg-20261214T020000Z.tar.gz.enc");
    expect(calls).toEqual([
      "PUT acct.r2.cloudflarestorage.com/wg-backups/white-glory/wg-20261214T020000Z.tar.gz.enc",
      "PUT acct.r2.cloudflarestorage.com/wg-backups/white-glory/wg-20261214T020000Z.tar.gz.enc.sha256",
      "HEAD acct.r2.cloudflarestorage.com/wg-backups/white-glory/wg-20261214T020000Z.tar.gz.enc",
    ]);
  });

  it("does not report success when the bucket holds a different size", async () => {
    const { enc } = await sealed();
    const fake = (async (_: string, init: RequestInit) => new Response(null, { status: 200, headers: init.method === "HEAD" ? { "content-length": "10" } : {} })) as unknown as typeof fetch;
    await expect(uploadBackupFile({ ...offsiteFromEnv(env)!, fetchImpl: fake }, enc, "wg-20261214T020000Z.tar.gz.enc")).rejects.toThrow(/could not be confirmed/);
  });

  it("stops when the bucket refuses the upload", async () => {
    const { enc } = await sealed();
    const fake = (async () => new Response("denied", { status: 403 })) as unknown as typeof fetch;
    await expect(uploadBackupFile({ ...offsiteFromEnv(env)!, fetchImpl: fake }, enc, "wg-20261214T020000Z.tar.gz.enc")).rejects.toThrow(/failed \(403\)/);
  });
});
