import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** Encrypts small secrets (authenticator keys) with AES-256-GCM. The key is derived from APP_SECRET. */

export function appKey(purpose: string, env: NodeJS.ProcessEnv = process.env): Buffer {
  const secret = env.APP_SECRET;
  if (!secret) {
    if (env.NODE_ENV === "production") throw new Error("APP_SECRET must be set in production.");
    return Buffer.from(hkdfSync("sha256", "development-only-secret", "white-glory", purpose, 32));
  }
  return Buffer.from(hkdfSync("sha256", secret, "white-glory", purpose, 32));
}

export function encryptSecret(plain: Buffer, env: NodeJS.ProcessEnv = process.env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", appKey("secretbox", env), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decryptSecret(boxed: string, env: NodeJS.ProcessEnv = process.env): Buffer {
  const [version, iv, tag, body] = boxed.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined) throw new Error("Unreadable secret.");
  const decipher = createDecipheriv("aes-256-gcm", appKey("secretbox", env), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]);
}
