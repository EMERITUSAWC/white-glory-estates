/**
 * Safe production bootstrap. Seeds departments, permissions and roles, then creates ONE Super
 * Administrator from environment variables. It never creates demo accounts or default passwords.
 *   SUPER_ADMIN_EMAIL=... SUPER_ADMIN_NAME="..." SUPER_ADMIN_PASSWORD=... npx tsx scripts/bootstrap.ts
 * Add SUPER_ADMIN_TEMP=1 to force a password change at first sign-in.
 */
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client";
import { employees, roles, users } from "../src/db/schema";
import { hashPassword, passwordProblem } from "../src/lib/auth/password";
import { seedReferenceData } from "../src/lib/rbac/seed";
import { writeAudit } from "../src/lib/audit";

await seedReferenceData(db);
console.log("Departments, permissions and roles are in place.");

const email = process.env.SUPER_ADMIN_EMAIL;
const password = process.env.SUPER_ADMIN_PASSWORD;
const name = process.env.SUPER_ADMIN_NAME ?? "Super Administrator";
// SUPER_ADMIN_TEMP=1 marks the password as temporary: the person must choose their own at first sign-in.
const temporary = process.env.SUPER_ADMIN_TEMP === "1";

if (email && password) {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const [existing] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email})`);
  if (existing) {
    console.log("That Super Administrator already exists. Nothing changed.");
  } else {
    const [role] = await db.select().from(roles).where(eq(roles.code, "super_admin"));
    const [u] = await db
      .insert(users)
      .values({ email, passwordHash: await hashPassword(password), kind: "employee", emailVerifiedAt: new Date(), mustChangePassword: temporary })
      .returning();
    await db.insert(employees).values({ userId: u.id, fullName: name, jobTitle: "Super Administrator", departmentId: role.departmentId!, roleId: role.id });
    await writeAudit(db, { action: "bootstrap.super_admin_created", entityType: "employee", entityId: u.id });
    console.log(`Super Administrator created: ${email}`);
  }
} else {
  console.log("No SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD given, so no account was created.");
}
await pool.end();
