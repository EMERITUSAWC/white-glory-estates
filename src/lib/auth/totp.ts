import { createHmac } from "node:crypto";

/** Time based one time passwords (RFC 6238, built on RFC 4226), SHA-1, which every authenticator app supports. */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("Not a valid base32 string.");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1] & 15;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const STEP_SECONDS = 30;

export function totpStep(nowMs: number, period = STEP_SECONDS): number {
  return Math.floor(nowMs / 1000 / period);
}

export function totpCode(secret: Buffer, nowMs: number, opts: { digits?: number; period?: number } = {}): string {
  return hotp(secret, totpStep(nowMs, opts.period), opts.digits ?? 6);
}

/**
 * Checks a code against the current step and one step either side (clock drift).
 * A step at or below `lastUsedStep` is refused, so a code that was seen once cannot be used again.
 */
export function verifyTotp(
  secret: Buffer,
  input: string,
  nowMs: number,
  opts: { lastUsedStep?: number | null } = {},
): { ok: true; step: number } | { ok: false } {
  const code = input.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { ok: false };
  const current = totpStep(nowMs);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    // Compare every candidate so the time taken does not show which step matched.
    if (hotp(secret, step) === code && (opts.lastUsedStep == null || step > opts.lastUsedStep)) matched = step;
  }
  return matched === null ? { ok: false } : { ok: true, step: matched };
}

export function otpauthUri(input: { secret: Buffer; account: string; issuer: string }): string {
  const issuer = encodeURIComponent(input.issuer);
  const label = `${issuer}:${encodeURIComponent(input.account)}`;
  return `otpauth://totp/${label}?secret=${base32Encode(input.secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}
