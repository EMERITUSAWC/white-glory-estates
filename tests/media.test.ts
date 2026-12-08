import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, propertyMedia } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { createProperty } from "@/lib/property/service";
import { LocalStorage } from "@/lib/storage";
import { addPhoto, addVideo, listMedia, MediaError, moveMedia, removeMedia, setCover, updateMedia } from "@/lib/media/service";
import { processPhoto } from "@/lib/media/image";
import { parseVideoUrl } from "@/lib/media/video";
import { makeEmployee } from "./helpers";

const base = {
  title: "Three bedroom townhouse in Cantonments",
  description: "A bright three bedroom townhouse with a small garden and secure parking close to the main road.",
  category: "residential" as const,
  propertyType: "townhouse",
  listingType: "sale" as const,
  priceMinor: 180_000_000,
  region: "Greater Accra" as const,
  city: "Accra",
};

async function jpeg(w = 1200, h = 800, opts: { orientation?: number; gps?: boolean } = {}) {
  let img = sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 160, b: 90 } } });
  if (opts.orientation) img = img.withMetadata({ orientation: opts.orientation });
  if (opts.gps) img = img.withExif({ IFD0: { Copyright: "Secret Photographer" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "5/1 36/1 0/1" } });
  return img.jpeg().toBuffer();
}

let admin: { userId: string };
let marketing: { userId: string };
let sales: { userId: string };
let storage: LocalStorage;

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
  storage = new LocalStorage(await mkdtemp(path.join(os.tmpdir(), "wg-media-")));
});

const newProperty = () => createProperty(db, admin, base);

describe("photo processing", () => {
  it("makes three web sizes, never enlarges, and strips camera and location details", async () => {
    const out = await processPhoto(await jpeg(3000, 2000, { gps: true }));
    expect(out.variants.map((v) => v.name)).toEqual(["thumb", "medium", "large"]);
    expect(out.variants.map((v) => v.width)).toEqual([480, 960, 1920]);
    for (const v of out.variants) {
      const meta = await sharp(v.body).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.exif).toBeUndefined();
    }
    const small = await processPhoto(await jpeg(1000, 700));
    expect(small.variants[2].width).toBe(1000);
  });

  it("turns a sideways phone photo upright", async () => {
    const out = await processPhoto(await jpeg(1200, 800, { orientation: 6 }));
    expect(out.height).toBeGreaterThan(out.width);
  });

  it("refuses things that are not usable photos", async () => {
    await expect(processPhoto(Buffer.from("just some text, not a picture"))).rejects.toThrow(/not a picture/);
    await expect(processPhoto(Buffer.alloc(0))).rejects.toThrow(/empty/);
    await expect(processPhoto(await jpeg(300, 200))).rejects.toThrow(/too small/);
    await expect(processPhoto(Buffer.alloc(13 * 1024 * 1024))).rejects.toThrow(/12 MB/);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><script>alert(1)</script></svg>');
    await expect(processPhoto(svg)).rejects.toThrow(/Only JPEG, PNG and WebP/);
  });
});

describe("video links", () => {
  it("accepts YouTube and Vimeo links in their usual forms and gives clean addresses", () => {
    expect(parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")?.watchUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(parseVideoUrl("https://youtu.be/dQw4w9WgXcQ?si=abc")?.videoId).toBe("dQw4w9WgXcQ");
    expect(parseVideoUrl("https://m.youtube.com/shorts/dQw4w9WgXcQ")?.provider).toBe("youtube");
    expect(parseVideoUrl("https://vimeo.com/123456789")?.embedUrl).toBe("https://player.vimeo.com/video/123456789?dnt=1");
    expect(parseVideoUrl("https://youtu.be/dQw4w9WgXcQ")?.embedUrl).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  it("refuses other sites, look-alike hosts, scripts and malformed ids", () => {
    for (const bad of ["https://evil.example/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", "javascript:alert(1)", "data:text/html,hi", "https://www.youtube.com/watch?v=short", "not a url", "https://vimeo.com/abc", "ftp://youtu.be/dQw4w9WgXcQ"]) {
      expect(parseVideoUrl(bad), bad).toBeNull();
    }
  });
});

describe("property media", () => {
  it("lets marketing add photos, makes the first one the cover, and records it", async () => {
    const p = await newProperty();
    const a = await addPhoto(db, storage, marketing, p.id, { body: await jpeg(), altText: "  Front of the house  " });
    const b = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    expect(a.isCover).toBe(true);
    expect(b.isCover).toBe(false);
    expect(a.altText).toBe("Front of the house");
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    for (const v of ["thumb", "medium", "large"]) expect(await storage.get("public", `${a.baseKey}/${v}.webp`)).not.toBeNull();
    const [log] = await db.select().from(auditLog).where(and(eq(auditLog.action, "media.photo_added"), eq(auditLog.entityId, p.id)));
    expect(log.actorUserId).toBe(marketing.userId);
  });

  it("refuses roles without media.manage and logs the refusal", async () => {
    const p = await newProperty();
    await expect(addPhoto(db, storage, sales, p.id, { body: await jpeg() })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(addVideo(db, sales, p.id, { url: "https://youtu.be/dQw4w9WgXcQ" })).rejects.toBeInstanceOf(PermissionDenied);
    const denied = await db.select().from(auditLog).where(and(eq(auditLog.actorUserId, sales.userId), eq(auditLog.action, "denied:media.manage")));
    expect(denied.length).toBeGreaterThanOrEqual(2);
  });

  it("turns away a bad file without leaving anything behind", async () => {
    const p = await newProperty();
    await expect(addPhoto(db, storage, marketing, p.id, { body: Buffer.from("MZ not an image") })).rejects.toBeInstanceOf(MediaError);
    expect(await db.select().from(propertyMedia).where(eq(propertyMedia.propertyId, p.id))).toHaveLength(0);
  });

  it("moves the cover, keeps exactly one, and reorders", async () => {
    const p = await newProperty();
    const a = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    const b = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    const c = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    await setCover(db, marketing, c.id);
    let items = await listMedia(db, storage, p.id);
    expect(items.filter((i) => i.isCover).map((i) => i.id)).toEqual([c.id]);
    await moveMedia(db, marketing, c.id, "up");
    items = await listMedia(db, storage, p.id);
    expect(items.map((i) => i.id)).toEqual([a.id, c.id, b.id]);
    await moveMedia(db, marketing, a.id, "up"); // already first: nothing changes
    expect((await listMedia(db, storage, p.id)).map((i) => i.id)).toEqual([a.id, c.id, b.id]);
  });

  it("promotes the next photo when the cover is removed, and deletes its files", async () => {
    const p = await newProperty();
    const a = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    const b = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    await removeMedia(db, storage, marketing, a.id);
    expect(await storage.get("public", `${a.baseKey}/thumb.webp`)).toBeNull();
    const items = await listMedia(db, storage, p.id);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(b.id);
    expect(items[0].isCover).toBe(true);
  });

  it("edits alt text and captions", async () => {
    const p = await newProperty();
    const a = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    const u = await updateMedia(db, marketing, a.id, { altText: "Living room with sea view", caption: "Open plan" });
    expect(u.altText).toBe("Living room with sea view");
    const [row] = await db.select().from(propertyMedia).where(eq(propertyMedia.id, a.id));
    expect(row.caption).toBe("Open plan");
  });

  it("enforces the photo limit", async () => {
    const p = await newProperty();
    const rows = Array.from({ length: 40 }, (_, i) => ({ propertyId: p.id, kind: "photo" as const, baseKey: `properties/${p.id}/fake${i}`, sortOrder: i, isCover: i === 0, createdBy: admin.userId }));
    await db.insert(propertyMedia).values(rows);
    await expect(addPhoto(db, storage, marketing, p.id, { body: await jpeg() })).rejects.toThrow(/at most 40 photos/);
  });

  it("adds video links, refuses duplicates and bad links, and never lets a video be the cover", async () => {
    const p = await newProperty();
    const v = await addVideo(db, marketing, p.id, { url: "https://youtu.be/dQw4w9WgXcQ", caption: "Walk through" });
    expect(v.externalUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(v.isCover).toBe(false);
    await expect(addVideo(db, marketing, p.id, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" })).rejects.toThrow(/already/);
    await expect(addVideo(db, marketing, p.id, { url: "https://evil.example/x" })).rejects.toThrow(/YouTube or Vimeo/);
    await expect(setCover(db, marketing, v.id)).rejects.toThrow(/Only a photo/);
    const first = await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    expect(first.isCover).toBe(true); // the first photo is the cover even when a video came first
    const items = await listMedia(db, storage, p.id);
    expect(items.find((i) => i.kind === "video")?.video?.provider).toBe("youtube");
    expect(items.find((i) => i.kind === "photo")?.urls?.thumb).toMatch(/^\/media\/properties\/.+\/thumb\.webp$/);
  });

  it("the database refuses a second cover on the same property", async () => {
    const p = await newProperty();
    await addPhoto(db, storage, marketing, p.id, { body: await jpeg() });
    await expect(
      db.insert(propertyMedia).values({ propertyId: p.id, kind: "photo", baseKey: `properties/${p.id}/other`, isCover: true, sortOrder: 9, createdBy: admin.userId }),
    ).rejects.toThrow();
  });
});
