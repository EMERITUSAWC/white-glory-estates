import { createHmac, timingSafeEqual } from "node:crypto";
import { appKey } from "./secretbox";

export const CHALLENGE_COOKIE = "wg_2fa";
export const CHALLENGE_SECONDS = 300;

/**
 * A short lived, signed note saying "this person gave the right password and still owes a code".
 * It is not a session and opens nothing by itself.
 */
export function signChallenge(userId: string, nowMs: number = Date.now(), env: NodeJS.ProcessEnv = process.env): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: nowMs + CHALLENGE_SECONDS * 1000 })).toString("base64url");
  return `${body}.${sign(body, env)}`;
}

export function readChallenge(token: string, nowMs: number = Date.now(), env: NodeJS.ProcessEnv = process.env): { userId: string } | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body, env));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString()) as { u?: unknown; e?: unknown };
    if (typeof parsed.u !== "string" || typeof parsed.e !== "number" || parsed.e < nowMs) return null;
    return { userId: parsed.u };
  } catch {
    return null;
  }
}

function sign(body: string, env: NodeJS.ProcessEnv): string {
  return createHmac("sha256", appKey("challenge", env)).update(body).digest("base64url");
}
