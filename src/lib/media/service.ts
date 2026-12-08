import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { properties, propertyMedia } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { requirePermission, type Actor } from "@/lib/rbac/access";
import type { Storage } from "@/lib/storage";
import { ImageProblem, MAX_PHOTOS_PER_PROPERTY, processPhoto, VARIANTS, type VariantName } from "./image";
import { parseVideoUrl } from "./video";

export class MediaError extends Error {}

export const MAX_VIDEOS_PER_PROPERTY = 5;

async function lockProperty(tx: Pick<Db, "select">, id: string) {
  const [p] = await tx.select({ id: properties.id }).from(properties).where(eq(properties.id, id)).for("update");
  if (!p) throw new MediaError("Property not found.");
}

const clean = (s: string | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Adds one photo. The bytes are checked and re-encoded to three web sizes with all camera and GPS details removed.
 * The first photo of a property becomes its cover.
 */
export async function addPhoto(db: Db, storage: Storage, actor: Actor, propertyId: string, input: { body: Buffer; altText?: string }) {
  await requirePermission(db, actor, "media.manage", "property_media");
  const [exists] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, propertyId));
  if (!exists) throw new MediaError("Property not found.");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(propertyMedia).where(and(eq(propertyMedia.propertyId, propertyId), eq(propertyMedia.kind, "photo")));
  if (n >= MAX_PHOTOS_PER_PROPERTY) throw new MediaError(`A property can have at most ${MAX_PHOTOS_PER_PROPERTY} photos.`);

  let processed;
  try {
    processed = await processPhoto(input.body);
  } catch (e) {
    if (e instanceof ImageProblem) throw new MediaError(e.message);
    throw e;
  }

  const id = randomUUID();
  const baseKey = `properties/${propertyId}/${id}`;
  const stored: string[] = [];
  try {
    for (const v of processed.variants) {
      await storage.put("public", `${baseKey}/${v.name}.webp`, v.body, "image/webp");
      stored.push(`${baseKey}/${v.name}.webp`);
    }
    const row = await db.transaction(async (tx) => {
      await lockProperty(tx, propertyId);
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(propertyMedia).where(and(eq(propertyMedia.propertyId, propertyId), eq(propertyMedia.kind, "photo")));
      if (count.n >= MAX_PHOTOS_PER_PROPERTY) throw new MediaError(`A property can have at most ${MAX_PHOTOS_PER_PROPERTY} photos.`);
      const [top] = await tx.select({ m: sql<number>`coalesce(max(${propertyMedia.sortOrder}), -1)::int` }).from(propertyMedia).where(eq(propertyMedia.propertyId, propertyId));
      const [created] = await tx
        .insert(propertyMedia)
        .values({
          id,
          propertyId,
          kind: "photo",
          baseKey,
          width: processed.width,
          height: processed.height,
          bytes: processed.variants.reduce((a, v) => a + v.body.length, 0),
          altText: clean(input.altText, 200),
          sortOrder: top.m + 1,
          isCover: count.n === 0,
          createdBy: actor.userId,
        })
        .returning();
      return created;
    });
    await writeAudit(db, { actorUserId: actor.userId, action: "media.photo_added", entityType: "property", entityId: propertyId, after: { mediaId: id, cover: row.isCover } });
    return row;
  } catch (e) {
    // Never leave files behind that no record points to.
    await Promise.allSettled(stored.map((k) => storage.remove("public", k)));
    throw e;
  }
}

/** Adds a YouTube or Vimeo video by its link. Videos are not uploaded here; the video site hosts and streams them. */
export async function addVideo(db: Db, actor: Actor, propertyId: string, input: { url: string; caption?: string }) {
  await requirePermission(db, actor, "media.manage", "property_media");
  const link = parseVideoUrl(input.url);
  if (!link) throw new MediaError("Please paste a YouTube or Vimeo link.");
  const row = await db.transaction(async (tx) => {
    await lockProperty(tx, propertyId);
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(propertyMedia).where(and(eq(propertyMedia.propertyId, propertyId), eq(propertyMedia.kind, "video")));
    if (count.n >= MAX_VIDEOS_PER_PROPERTY) throw new MediaError(`A property can have at most ${MAX_VIDEOS_PER_PROPERTY} videos.`);
    const dup = await tx.select({ id: propertyMedia.id }).from(propertyMedia).where(and(eq(propertyMedia.propertyId, propertyId), eq(propertyMedia.videoId, link.videoId)));
    if (dup.length) throw new MediaError("That video is already on this property.");
    const [top] = await tx.select({ m: sql<number>`coalesce(max(${propertyMedia.sortOrder}), -1)::int` }).from(propertyMedia).where(eq(propertyMedia.propertyId, propertyId));
    const [created] = await tx
      .insert(propertyMedia)
      .values({ propertyId, kind: "video", externalUrl: link.watchUrl, provider: link.provider, videoId: link.videoId, caption: clean(input.caption, 300), sortOrder: top.m + 1, createdBy: actor.userId })
      .returning();
    return created;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "media.video_added", entityType: "property", entityId: propertyId, after: { mediaId: row.id, provider: link.provider } });
  return row;
}

async function loadMedia(db: Db, mediaId: string) {
  const [m] = await db.select().from(propertyMedia).where(eq(propertyMedia.id, mediaId));
  if (!m) throw new MediaError("That item no longer exists.");
  return m;
}

export async function updateMedia(db: Db, actor: Actor, mediaId: string, patch: { altText?: string; caption?: string }) {
  await requirePermission(db, actor, "media.manage", "property_media");
  const m = await loadMedia(db, mediaId);
  const set: { altText?: string; caption?: string } = {};
  if (patch.altText !== undefined) set.altText = clean(patch.altText, 200);
  if (patch.caption !== undefined) set.caption = clean(patch.caption, 300);
  if (!Object.keys(set).length) return m;
  await db.update(propertyMedia).set(set).where(eq(propertyMedia.id, mediaId));
  await writeAudit(db, { actorUserId: actor.userId, action: "media.updated", entityType: "property", entityId: m.propertyId, before: { altText: m.altText, caption: m.caption }, after: set });
  return { ...m, ...set };
}

export async function setCover(db: Db, actor: Actor, mediaId: string) {
  await requirePermission(db, actor, "media.manage", "property_media");
  const m = await loadMedia(db, mediaId);
  if (m.kind !== "photo") throw new MediaError("Only a photo can be the cover.");
  await db.transaction(async (tx) => {
    await lockProperty(tx, m.propertyId);
    await tx.update(propertyMedia).set({ isCover: false }).where(and(eq(propertyMedia.propertyId, m.propertyId), eq(propertyMedia.isCover, true)));
    await tx.update(propertyMedia).set({ isCover: true }).where(eq(propertyMedia.id, mediaId));
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "media.cover_set", entityType: "property", entityId: m.propertyId, after: { mediaId } });
}

/** Moves an item one place earlier or later in the gallery order. */
export async function moveMedia(db: Db, actor: Actor, mediaId: string, direction: "up" | "down") {
  await requirePermission(db, actor, "media.manage", "property_media");
  const m = await loadMedia(db, mediaId);
  await db.transaction(async (tx) => {
    await lockProperty(tx, m.propertyId);
    const items = await tx.select({ id: propertyMedia.id }).from(propertyMedia).where(eq(propertyMedia.propertyId, m.propertyId)).orderBy(asc(propertyMedia.sortOrder), asc(propertyMedia.createdAt));
    const i = items.findIndex((x) => x.id === mediaId);
    const j = direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    for (let k = 0; k < items.length; k++) await tx.update(propertyMedia).set({ sortOrder: k }).where(eq(propertyMedia.id, items[k].id));
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "media.moved", entityType: "property", entityId: m.propertyId, after: { mediaId, direction } });
}

/** Deletes a photo or video link. If it was the cover, the next photo becomes the cover. */
export async function removeMedia(db: Db, storage: Storage, actor: Actor, mediaId: string) {
  await requirePermission(db, actor, "media.manage", "property_media");
  const m = await loadMedia(db, mediaId);
  await db.transaction(async (tx) => {
    await lockProperty(tx, m.propertyId);
    await tx.delete(propertyMedia).where(eq(propertyMedia.id, mediaId));
    if (m.isCover) {
      const [next] = await tx
        .select({ id: propertyMedia.id })
        .from(propertyMedia)
        .where(and(eq(propertyMedia.propertyId, m.propertyId), eq(propertyMedia.kind, "photo")))
        .orderBy(asc(propertyMedia.sortOrder))
        .limit(1);
      if (next) await tx.update(propertyMedia).set({ isCover: true }).where(eq(propertyMedia.id, next.id));
    }
  });
  if (m.baseKey) await Promise.allSettled(VARIANTS.map((v) => storage.remove("public", `${m.baseKey}/${v.name}.webp`)));
  await writeAudit(db, { actorUserId: actor.userId, action: "media.removed", entityType: "property", entityId: m.propertyId, before: { mediaId, kind: m.kind } });
}

export type MediaItem = {
  id: string;
  kind: "photo" | "video";
  isCover: boolean;
  altText: string;
  caption: string;
  width: number | null;
  height: number | null;
  urls: Record<VariantName, string> | null;
  video: { provider: string; watchUrl: string; videoId: string } | null;
};

/** Everything a page needs to show a property's gallery, in display order. Public information only. */
export async function listMedia(db: Db, storage: Storage, propertyId: string): Promise<MediaItem[]> {
  const rows = await db.select().from(propertyMedia).where(eq(propertyMedia.propertyId, propertyId)).orderBy(asc(propertyMedia.sortOrder), asc(propertyMedia.createdAt));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    isCover: r.isCover,
    altText: r.altText,
    caption: r.caption,
    width: r.width,
    height: r.height,
    urls: r.baseKey ? (Object.fromEntries(VARIANTS.map((v) => [v.name, storage.publicUrl(`${r.baseKey}/${v.name}.webp`)])) as Record<VariantName, string>) : null,
    video: r.kind === "video" ? { provider: r.provider!, watchUrl: r.externalUrl!, videoId: r.videoId! } : null,
  }));
}
