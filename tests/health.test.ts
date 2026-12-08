import { describe, expect, it } from "vitest";
import { GET } from "@/app/healthz/route";

describe("health check", () => {
  it("answers 200 and ok when the database responds, and shows nothing else", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
