/**
 * Last resort when every super administrator is locked out: removes one person's two-factor sign-in,
 * signs them out everywhere, and records it in the audit log. Needs shell access to the server, which is the proof of authority.
 *   RESET_EMAIL=someone@example.com npx tsx scripts/reset-2fa.ts
 */
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/client";
import { userRecoveryCodes, userTotp, users } from "../src/db/schema";
import { revokeAllSessions } from "../src/lib/auth/session";
import { writeAudit } from "../src/lib/audit";

const email = process.env.RESET_EMAIL;
if (!email) {
  console.error("Set RESET_EMAIL to the person's sign-in email.");
  process.exit(1);
}
const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email})`);
if (!user) {
  console.error("No account has that email. Nothing changed.");
  await pool.end();
  process.exit(1);
}
await db.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, user.id));
await db.delete(userTotp).where(eq(userTotp.userId, user.id));
await revokeAllSessions(db, user.id);
await writeAudit(db, { action: "auth.second_factor_reset", entityType: "user", entityId: user.id, after: { by: "command line script" } });
console.log(`Two-factor sign-in reset for ${user.email}. They are signed out and will set it up again.`);
await pool.end();
