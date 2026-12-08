import { createHash } from "node:crypto";
import { and, count, eq, gte, lt } from "drizzle-orm";
import { rateLimitEvents } from "@/db/schema";
import type { Db } from "@/db/client";

/** A salted hash of an address. Used to limit abuse without keeping the address itself. */
export function hashAddress(ip: string | null | undefined, env: NodeJS.ProcessEnv = process.env): string {
  const salt = env.APP_SECRET || "development-only-salt";
  return createHash("sha256").update(`${salt}|${ip ?? "unknown"}`).digest("hex").slice(0, 32);
}

/**
 * Allows an action at most `max` times per `windowSeconds` for a key. Returns false when the limit is reached,
 * and records nothing in that case. Expired rows are swept away now and then.
 */
export async function takeRateLimit(db: Db, key: string, max: number, windowSeconds: number): Promise<boolean> {
  const since = new Date(Date.now() - windowSeconds * 1000);
  const [{ n }] = await db.select({ n: count() }).from(rateLimitEvents).where(and(eq(rateLimitEvents.key, key), gte(rateLimitEvents.at, since)));
  if (n >= max) return false;
  await db.insert(rateLimitEvents).values({ key });
  if (Math.random() < 0.02) await db.delete(rateLimitEvents).where(lt(rateLimitEvents.at, new Date(Date.now() - 2 * 24 * 3600 * 1000)));
  return true;
}

/** True when `key` has already been recorded `max` or more times inside the window. Records nothing. */
export async function isRateLimited(db: Db, key: string, max: number, windowSeconds: number): Promise<boolean> {
  const since = new Date(Date.now() - windowSeconds * 1000);
  const [{ n }] = await db.select({ n: count() }).from(rateLimitEvents).where(and(eq(rateLimitEvents.key, key), gte(rateLimitEvents.at, since)));
  return n >= max;
}

/** Records one event against `key`. Used to count only failures. */
export async function recordRateEvent(db: Db, key: string): Promise<void> {
  await db.insert(rateLimitEvents).values({ key });
}
