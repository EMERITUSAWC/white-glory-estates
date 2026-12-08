import { describe, expect, it } from "vitest";
import { db, pool } from "@/db/client";
import { writeAudit } from "@/lib/audit";

describe("audit log", () => {
  it("accepts new rows", async () => {
    await writeAudit(db, { action: "test.write", entityType: "test" });
    const { rows } = await pool.query("select count(*)::int as n from audit_log where action = 'test.write'");
    expect(rows[0].n).toBeGreaterThan(0);
  });

  it("refuses UPDATE, DELETE and TRUNCATE at the database", async () => {
    await writeAudit(db, { action: "test.immutable", entityType: "test" });
    await expect(pool.query("update audit_log set action = 'x'")).rejects.toThrow(/append-only/);
    await expect(pool.query("delete from audit_log")).rejects.toThrow(/append-only/);
    await expect(pool.query("truncate audit_log")).rejects.toThrow(/append-only/);
  });
});
