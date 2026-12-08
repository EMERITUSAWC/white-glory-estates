import { mkdtemp, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LocalStorage, R2Storage, assertSafeKey } from "@/lib/storage";
import { presignUrl } from "@/lib/storage/sigv4";

describe("AWS Signature V4 signer", () => {
  it("matches the worked example in the AWS documentation exactly", () => {
    const url = presignUrl({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      expiresSeconds: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("changes the signature when the path, method or an extra query value changes", () => {
    const base = { host: "h.example", accessKeyId: "A", secretAccessKey: "S", region: "auto", expiresSeconds: 60, now: new Date("2026-01-01T00:00:00Z") };
    const sig = (u: string) => new URL(u).searchParams.get("X-Amz-Signature");
    const a = presignUrl({ ...base, method: "GET", path: "/b/k1" });
    expect(sig(presignUrl({ ...base, method: "GET", path: "/b/k2" }))).not.toBe(sig(a));
    expect(sig(presignUrl({ ...base, method: "PUT", path: "/b/k1" }))).not.toBe(sig(a));
    expect(sig(presignUrl({ ...base, method: "GET", path: "/b/k1", query: { "response-content-disposition": "attachment" } }))).not.toBe(sig(a));
  });
});

describe("storage keys", () => {
  it("refuse anything that could leave the storage folder", () => {
    for (const bad of ["../etc/passwd", "/abs/path", "a/../b", "a//b", "UPPER/case", "", "a/", "with space/x", "a\\b"]) {
      expect(() => assertSafeKey(bad), bad).toThrow();
    }
    expect(() => assertSafeKey("properties/abc/def/thumb.webp")).not.toThrow();
  });
});

describe("local storage", () => {
  it("keeps public and private files apart and reads back what was written", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "wg-store-"));
    const s = new LocalStorage(root);
    await s.put("public", "properties/a/b/thumb.webp", Buffer.from("pub"), "image/webp");
    await s.put("private", "properties/a/documents/d.pdf", Buffer.from("priv"), "application/pdf");
    expect((await s.get("public", "properties/a/b/thumb.webp"))?.toString()).toBe("pub");
    expect(await s.get("public", "properties/a/documents/d.pdf")).toBeNull();
    expect(await s.get("private", "properties/a/b/thumb.webp")).toBeNull();
    expect(await readdir(root)).toEqual(expect.arrayContaining(["public", "private"]));
    await s.remove("public", "properties/a/b/thumb.webp");
    expect(await s.get("public", "properties/a/b/thumb.webp")).toBeNull();
    await expect(s.put("public", "../escape", Buffer.from("x"), "text/plain")).rejects.toThrow();
  });

  it("gives private files out as bytes and public files as a site address", async () => {
    const s = new LocalStorage(await mkdtemp(path.join(os.tmpdir(), "wg-store-")));
    await s.put("private", "p/d.pdf", Buffer.from("secret"), "application/pdf");
    const a = await s.privateAccess("p/d.pdf");
    expect(a.kind).toBe("bytes");
    expect(s.publicUrl("p/x/thumb.webp")).toBe("/media/p/x/thumb.webp");
  });
});

describe("R2 storage", () => {
  const calls: { url: string; method: string }[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    return new Response(init?.method === "PUT" || init?.method === "DELETE" ? "" : "bytes", { status: 200 });
  }) as typeof fetch;
  const r2 = new R2Storage({ accountId: "acct", accessKeyId: "AK", secretAccessKey: "SK", publicBucket: "wg-public", privateBucket: "wg-private", publicBaseUrl: "https://media.example.com/", fetchImpl: fake });

  it("sends signed requests to the right bucket for each visibility", async () => {
    await r2.put("public", "properties/p/m/thumb.webp", Buffer.from("x"), "image/webp");
    await r2.put("private", "properties/p/documents/d.pdf", Buffer.from("x"), "application/pdf");
    await r2.remove("public", "properties/p/m/thumb.webp");
    const [put1, put2, del] = calls;
    expect(put1.method).toBe("PUT");
    expect(put1.url).toMatch(/^https:\/\/acct\.r2\.cloudflarestorage\.com\/wg-public\/properties\/p\/m\/thumb\.webp\?/);
    expect(put2.url).toContain("/wg-private/properties/p/documents/d.pdf?");
    expect(del.method).toBe("DELETE");
    expect(put1.url).toContain("X-Amz-Signature=");
  });

  it("builds public addresses on the media domain and short private links that force a download", async () => {
    expect(r2.publicUrl("properties/p/m/large.webp")).toBe("https://media.example.com/properties/p/m/large.webp");
    const a = await r2.privateAccess("properties/p/documents/d.pdf", { ttlSeconds: 60, filename: 'Title "deed" ../x.pdf' });
    expect(a.kind).toBe("url");
    if (a.kind !== "url") return;
    const u = new URL(a.url);
    expect(u.pathname).toBe("/wg-private/properties/p/documents/d.pdf");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("60");
    expect(u.searchParams.get("response-content-disposition")).toMatch(/^attachment; filename="[^"]*"$/);
    const name = u.searchParams.get("response-content-disposition")!.replace(/^attachment; filename="/, "").replace(/"$/, "");
    expect(name).not.toMatch(/["\\/]/);
  });
});
