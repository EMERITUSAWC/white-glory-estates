import net from "node:net";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, propertyDocuments } from "@/db/schema";
import { scanBuffer, scanSettings, type ScanSettings } from "@/lib/security/scan";
import { createProperty } from "@/lib/property/service";
import { LocalStorage } from "@/lib/storage";
import { DocumentError, uploadDocument } from "@/lib/documents/service";
import { makeEmployee } from "./helpers";

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

/** A pretend clamd. It speaks the real INSTREAM protocol and calls anything containing the EICAR test string a virus. */
function fakeClamd(mode: "normal" | "error" | "hang" = "normal") {
  const received: number[] = [];
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let started = false;
    const body: Buffer[] = [];
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d as Buffer]);
      if (!started) {
        const nul = buf.indexOf(0);
        if (nul < 0) return;
        if (buf.subarray(0, nul).toString() !== "zINSTREAM") return void sock.end("UNKNOWN COMMAND\0");
        started = true;
        buf = buf.subarray(nul + 1);
      }
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (len === 0) {
          const all = Buffer.concat(body);
          received.push(all.length);
          if (mode === "hang") return;
          if (mode === "error") return void sock.end("INSTREAM size limit exceeded. ERROR\0");
          return void sock.end(all.includes(EICAR) ? "stream: Eicar-Signature FOUND\0" : "stream: OK\0");
        }
        if (buf.length < 4 + len) return;
        body.push(buf.subarray(4, 4 + len));
        buf = buf.subarray(4 + len);
      }
    });
  });
  return { server, received };
}

const listen = (s: net.Server) => new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as net.AddressInfo).port)));

describe("scanSettings", () => {
  it("is off unless asked for, and reads host and port", () => {
    expect(scanSettings({} as NodeJS.ProcessEnv).mode).toBe("none");
    expect(scanSettings({ UPLOAD_SCAN: "nonsense" } as unknown as NodeJS.ProcessEnv).mode).toBe("none");
    expect(scanSettings({ UPLOAD_SCAN: "required", CLAMD_HOST: "clam.internal", CLAMD_PORT: "3311" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ mode: "required", host: "clam.internal", port: 3311 });
    expect(scanSettings({ UPLOAD_SCAN: "clamav" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ host: "127.0.0.1", port: 3310 });
  });
});

describe("scanBuffer against a clamd speaking INSTREAM", () => {
  const clean = fakeClamd();
  const bad = fakeClamd("error");
  const slow = fakeClamd("hang");
  let settings: (s: ReturnType<typeof fakeClamd>, port: number) => ScanSettings;
  let ports: Record<string, number>;

  beforeAll(async () => {
    ports = { clean: await listen(clean.server), bad: await listen(bad.server), slow: await listen(slow.server) };
    settings = (_s, port) => ({ mode: "required", host: "127.0.0.1", port, timeoutMs: 800 });
  });
  afterAll(() => { clean.server.close(); bad.server.close(); slow.server.close(); });

  it("says clean for a harmless file", async () => {
    expect(await scanBuffer(Buffer.from("%PDF-1.7 hello"), settings(clean, ports.clean))).toEqual({ status: "clean" });
  });
  it("names the signature of an infected file", async () => {
    expect(await scanBuffer(Buffer.from(`%PDF-1.7 ${EICAR}`), settings(clean, ports.clean))).toEqual({ status: "infected", signature: "Eicar-Signature" });
  });
  it("sends a large file in pieces and the scanner sees every byte", async () => {
    const before = clean.received.length;
    const big = Buffer.alloc(300_000, 7);
    expect((await scanBuffer(big, settings(clean, ports.clean))).status).toBe("clean");
    expect(clean.received[before]).toBe(300_000);
  });
  it("reports an error when the scanner answers with ERROR", async () => {
    expect((await scanBuffer(Buffer.from("x"), settings(bad, ports.bad))).status).toBe("error");
  });
  it("gives up when the scanner never answers", async () => {
    const t = Date.now();
    expect((await scanBuffer(Buffer.from("x"), settings(slow, ports.slow))).status).toBe("error");
    expect(Date.now() - t).toBeLessThan(3000);
  });
  it("reports an error when nothing is listening", async () => {
    expect((await scanBuffer(Buffer.from("x"), { mode: "required", host: "127.0.0.1", port: 1, timeoutMs: 500 })).status).toBe("error");
  });
  it("does not even connect when scanning is off", async () => {
    expect(await scanBuffer(Buffer.from(EICAR), { mode: "none", host: "127.0.0.1", port: 1, timeoutMs: 500 })).toEqual({ status: "skipped" });
  });
});

describe("document upload with scanning", () => {
  const fake = fakeClamd();
  let port = 0;
  let propertyId: string;
  let actor: { userId: string };
  let storage: LocalStorage;
  const pdf = (t: string) => Buffer.from(`%PDF-1.7\n${t}\n%%EOF`);

  beforeAll(async () => {
    port = await listen(fake.server);
    actor = { userId: (await makeEmployee("super_admin")).id };
    storage = new LocalStorage(await mkdtemp(path.join(os.tmpdir(), "wg-scan-")));
    const p = await createProperty(db, actor, {
      title: "Plot of land at Kasoa", description: "A fully fenced residential plot close to the Kasoa main road with a site plan and a registered indenture.",
      category: "land", propertyType: "residential_plot", listingType: "sale", priceMinor: 90_000_000, region: "Central", city: "Kasoa",
    });
    propertyId = p.id;
  });
  afterAll(() => fake.server.close());

  it("blocks an infected file: nothing is stored, no record is made, and the attempt is audited", async () => {
    const body = pdf(EICAR);
    await expect(
      uploadDocument(db, storage, actor, propertyId, { docType: "title_deed", originalName: "deed.pdf", body, scan: { mode: "clamav", host: "127.0.0.1", port, timeoutMs: 800 } }),
    ).rejects.toThrow(/virus|malware|infected/i);
    expect(await db.select().from(propertyDocuments).where(eq(propertyDocuments.propertyId, propertyId))).toHaveLength(0);
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorUserId, actor.userId));
    const blocked = rows.find((r) => r.action === "document.blocked");
    expect(blocked?.outcome).toBe("refused");
    expect(JSON.stringify(blocked?.after)).toContain("Eicar-Signature");
  });

  it("accepts a clean file and notes that it was scanned", async () => {
    const row = await uploadDocument(db, storage, actor, propertyId, { docType: "title_deed", originalName: "deed.pdf", body: pdf("clean"), scan: { mode: "clamav", host: "127.0.0.1", port, timeoutMs: 800 } });
    expect(row.id).toBeTruthy();
    const rows = await db.select().from(auditLog).where(eq(auditLog.entityId, propertyId));
    expect(JSON.stringify(rows.find((r) => r.action === "document.uploaded")?.after)).toContain('"scan":"clean"');
  });

  it("in required mode refuses to store a file it could not check", async () => {
    await expect(
      uploadDocument(db, storage, actor, propertyId, { docType: "title_deed", originalName: "a.pdf", body: pdf("unchecked 1"), scan: { mode: "required", host: "127.0.0.1", port: 1, timeoutMs: 300 } }),
    ).rejects.toBeInstanceOf(DocumentError);
  });

  it("in clamav mode keeps working when the scanner is down, and records that it was not checked", async () => {
    const row = await uploadDocument(db, storage, actor, propertyId, { docType: "title_deed", originalName: "b.pdf", body: pdf("unchecked 2"), scan: { mode: "clamav", host: "127.0.0.1", port: 1, timeoutMs: 300 } });
    expect(row.id).toBeTruthy();
    const rows = await db.select().from(auditLog).where(eq(auditLog.entityId, propertyId));
    expect(rows.some((r) => JSON.stringify(r.after).includes('"scan":"unavailable"'))).toBe(true);
  });
});
