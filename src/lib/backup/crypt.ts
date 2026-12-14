import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

/**
 * Backup encryption: AES-256-GCM with a 32-byte key kept outside the backup (BACKUP_ENCRYPTION_KEY).
 * File layout: "WGBK1\n" (6 bytes), a fresh 12-byte nonce, the encrypted bytes, then the 16-byte check tag.
 * Anyone who copies the file from the bucket sees only noise, and any change to the file makes it refuse to decrypt.
 */
const MAGIC = Buffer.from("WGBK1\n");
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class BackupKeyError extends Error {}

/** Reads the key from base64. Make one with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" */
export function parseBackupKey(raw: string | undefined): Buffer {
  const text = (raw ?? "").trim();
  if (!text) throw new BackupKeyError("BACKUP_ENCRYPTION_KEY is not set.");
  const key = Buffer.from(text, "base64");
  if (key.length !== 32 || key.toString("base64").replace(/=+$/, "") !== text.replace(/=+$/, "")) {
    throw new BackupKeyError("BACKUP_ENCRYPTION_KEY must be 32 random bytes written in base64 (44 characters).");
  }
  return key;
}

export async function encryptFile(source: string, target: string, key: Buffer): Promise<void> {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const out = createWriteStream(target, { mode: 0o600 });
  out.write(MAGIC);
  out.write(iv);
  await pipeline(createReadStream(source), cipher, out, { end: false });
  await new Promise<void>((resolve, reject) => out.end(cipher.getAuthTag(), (e?: Error | null) => (e ? reject(e) : resolve())));
}

/**
 * Decrypts into `target`. The result is written to a temporary name first and only renamed into place once the
 * check tag matches, so a damaged or tampered file never leaves a half-trusted copy behind.
 */
export async function decryptFile(source: string, target: string, key: Buffer): Promise<void> {
  const size = (await stat(source)).size;
  if (size < MAGIC.length + IV_BYTES + TAG_BYTES) throw new Error("This is not a White Glory backup file (too short).");
  const fh = await open(source, "r");
  const head = Buffer.alloc(MAGIC.length + IV_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    await fh.read(head, 0, head.length, 0);
    await fh.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    await fh.close();
  }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("This is not a White Glory backup file.");
  const decipher = createDecipheriv("aes-256-gcm", key, head.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  const temp = `${target}.partial`;
  try {
    await pipeline(createReadStream(source, { start: head.length, end: size - TAG_BYTES - 1 }), decipher, createWriteStream(temp, { mode: 0o600 }));
  } catch {
    await rm(temp, { force: true });
    throw new Error("The backup could not be decrypted: the key is wrong or the file was damaged or changed.");
  }
  await rename(temp, target);
}
