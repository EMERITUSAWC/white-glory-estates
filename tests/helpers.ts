import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { seedReferenceData } from "@/lib/rbac/seed";
import { hashPassword } from "@/lib/auth/password";
import { employees, propertyMedia, roles, users } from "@/db/schema";
import { eq } from "drizzle-orm";

export const PASSWORD = "correct horse battery staple";

export async function ensureSeed() {
  await seedReferenceData(db);
}

export async function makeEmployee(roleCode: string, opts: { password?: string } = {}) {
  await ensureSeed();
  const [role] = await db.select().from(roles).where(eq(roles.code, roleCode));
  const [u] = await db
    .insert(users)
    .values({
      email: `${randomUUID()}@test.local`,
      passwordHash: await hashPassword(opts.password ?? PASSWORD),
      kind: "employee",
    })
    .returning();
  await db.insert(employees).values({ userId: u.id, fullName: "Test Person", departmentId: role.departmentId!, roleId: role.id });
  return u;
}

/** A photo record without real files, for tests of rules that only need a photo to exist. */
export async function addFakePhoto(propertyId: string, userId: string, isCover = true) {
  const id = randomUUID();
  await db.insert(propertyMedia).values({ id, propertyId, kind: "photo", baseKey: `properties/${propertyId}/${id}`, width: 1920, height: 1280, sortOrder: 0, isCover, createdBy: userId });
  return id;
}
