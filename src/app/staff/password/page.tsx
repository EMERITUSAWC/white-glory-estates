import Link from "next/link";
import { db } from "@/db/client";
import { Logo } from "@/components/Logo";
import { requireStaff } from "@/lib/auth/staff";
import { mustChangePassword } from "@/lib/rbac/team";
import { signOut } from "../login/actions";
import { PasswordForm } from "./PasswordForm";

export const metadata = { title: "Change your password", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PasswordPage() {
  // Open to someone on a temporary password and to someone who has not set up two-factor yet, or neither could ever finish.
  const me = await requireStaff(undefined, { allowTemporaryPassword: true, allowWithoutTwoFactor: true });
  const forced = await mustChangePassword(db, me.userId);
  return (
    <div className="min-h-dvh bg-ivory-deep">
      <header className="border-b border-line bg-ivory">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-3">
          {forced ? <Logo /> : <Link href="/staff/dashboard" aria-label="Staff dashboard"><Logo /></Link>}
          <form action={signOut}><button className="text-sm underline underline-offset-4">Sign out</button></form>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-6 py-10">
        <h1 className="text-3xl">Change your password</h1>
        {forced ? (
          <p role="alert" className="mt-4 rounded-md border border-danger/40 bg-white px-4 py-3 text-sm">You are using a temporary password that someone else gave you. Choose your own now to carry on. Nobody else will know it.</p>
        ) : (
          <p className="mt-3 text-sm text-charcoal-soft">You will be signed out everywhere else, and signed back in here.</p>
        )}
        <PasswordForm />
      </main>
    </div>
  );
}
