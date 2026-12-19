/**
 * Opens an encrypted off-site backup, so it can be checked and restored.
 *   npx tsx scripts/backup-decrypt.ts wg-20261214T020000Z.tar.gz.enc ./restored
 * Needs BACKUP_ENCRYPTION_KEY. Afterwards run scripts/restore-check.ts on the folder it prints.
 */
import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { decryptFile, parseBackupKey } from "../src/lib/backup/crypt";
import { verifyBackup } from "../src/lib/backup/files";

const [source, targetArg] = process.argv.slice(2);
if (!source || !targetArg) throw new Error("Usage: npx tsx scripts/backup-decrypt.ts <file.tar.gz.enc> <folder to put it in>");
const name = path.basename(source).replace(/\.tar\.gz\.enc$/, "");
if (!/^wg-\d{8}T\d{6}Z$/.test(name)) throw new Error("That file name does not look like one of our backups (wg-YYYYMMDDTHHMMSSZ.tar.gz.enc).");
const key = parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
const target = path.resolve(targetArg);
await mkdir(target, { recursive: true, mode: 0o700 });
const bundle = path.join(target, `${name}.tar.gz`);
await decryptFile(path.resolve(source), bundle, key);
await new Promise<void>((resolve, reject) => {
  // Only the one backup folder is unpacked; tar refuses paths that climb out of the target by default.
  const p = spawn("tar", ["-xzf", bundle, "-C", target, name], { stdio: ["ignore", "inherit", "inherit"] });
  p.on("error", reject);
  p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`tar stopped with code ${code}.`))));
});
await rm(bundle, { force: true });
const dir = path.join(target, name);
const check = await verifyBackup(dir);
if (!check.ok) throw new Error("Decrypted, but the files do not match their manifest: " + check.problems.join(" "));
console.log(`Decrypted and checked: ${dir}`);
console.log(`Next, prove it restores: npx tsx scripts/restore-check.ts ${dir}`);
