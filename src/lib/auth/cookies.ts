import { cookies } from "next/headers";
import { db } from "@/db/client";
import { getSession } from "./session";
import { mustSetUp } from "./twofactor";
import { mustChangePassword } from "@/lib/rbac/team";

export const SESSION_COOKIE = "wg_session";

/** The signed-in employee, whatever their two-factor state. Only the security setup page should use this. */
export async function sessionUserId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return (await getSession(db, token, "employee"))?.userId ?? null;
}

/**
 * The signed-in employee, or null. While someone is still on a temporary password, or has not yet set up a required
 * second factor, this is null too, so no staff action or download works until they have.
 */
export async function currentUserId(): Promise<string | null> {
  const id = await sessionUserId();
  if (!id) return null;
  if (await mustChangePassword(db, id)) return null;
  return (await mustSetUp(db, id)) ? null : id;
}

/** Customers use their own cookie, and a customer session never opens a staff page or the other way round. */
export const ACCOUNT_COOKIE = "wg_account";

export async function currentCustomerId(): Promise<string | null> {
  const token = (await cookies()).get(ACCOUNT_COOKIE)?.value;
  if (!token) return null;
  return (await getSession(db, token, "customer"))?.userId ?? null;
}
