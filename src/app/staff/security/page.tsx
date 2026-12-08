import Link from "next/link";
import { db } from "@/db/client";
import { Logo } from "@/components/Logo";
import { requireStaff } from "@/lib/auth/staff";
import { isEnabled, recoveryCodesLeft, staffTwoFactorOverview, twoFactorPolicy } from "@/lib/auth/twofactor";
import { signOut } from "../login/actions";
import { RecoveryPanel, ResetButton, SetupPanel } from "./SecurityForms";

export const metadata = { title: "Your sign-in security", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  recovery_used: "You signed in with a recovery code. Replace your recovery codes below so you have a fresh set.",
  reset: "Two-factor sign-in was reset. That person was signed out and will set it up again at their next sign-in.",
};

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  // This page must stay open to someone who has not set up two-factor yet, or they could never do it.
  const me = await requireStaff(undefined, { allowWithoutTwoFactor: true });
  const policy = twoFactorPolicy();
  const enabled = await isEnabled(db, me.userId);
  const left = enabled ? await recoveryCodesLeft(db, me.userId) : 0;
  const overview = me.perms.has("employee.manage") ? await staffTwoFactorOverview(db, { userId: me.userId }) : null;
  const { notice } = await searchParams;
  const mustFinish = policy === "required" && !enabled;

  return (
    <div className="min-h-dvh bg-ivory-deep">
      <header className="border-b border-line bg-ivory">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-3">
          <Link href="/staff/dashboard" aria-label="Staff dashboard"><Logo /></Link>
          <form action={signOut}><button className="text-sm underline underline-offset-4">Sign out</button></form>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-6 py-10">
        <div>
          <h1 className="text-3xl">Your sign-in security</h1>
          {notice && NOTICES[notice] ? <p role="status" className="mt-4 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{NOTICES[notice]}</p> : null}
        </div>

        {mustFinish ? (
          <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm">White Glory staff must use two-factor sign-in. Set it up below to carry on to your work.</p>
        ) : null}

        <section className="rounded-xl border border-line bg-ivory p-6">
          <h2 className="text-xl">Password</h2>
          <p className="mt-2 text-sm"><Link href="/staff/password" className="underline underline-offset-4">Change your password</Link></p>
        </section>

        <section className="rounded-xl border border-line bg-ivory p-6">
          <h2 className="text-xl">Two-factor sign-in</h2>
          {enabled ? (
            <div className="mt-3 space-y-5">
              <p className="text-sm">It is on. When you sign in you will be asked for a code from your authenticator app after your password. You have {left} unused recovery {left === 1 ? "code" : "codes"}.</p>
              <RecoveryPanel />
              <p className="text-sm text-charcoal-soft">Lost your phone and your recovery codes? Ask a colleague who manages staff to reset it for you.</p>
            </div>
          ) : policy === "off" ? (
            <p className="mt-3 text-sm text-charcoal-soft">Two-factor sign-in is switched off for this site.</p>
          ) : (
            <div className="mt-3"><SetupPanel /></div>
          )}
        </section>

        {overview ? (
          <section className="rounded-xl border border-line bg-ivory p-6">
            <h2 className="text-xl">Staff two-factor status</h2>
            <p className="mt-1 text-sm text-charcoal-soft">Reset it for someone who has lost their phone and recovery codes. They are signed out and set it up again.</p>
            <table className="mt-4 w-full text-left text-sm">
              <thead><tr className="border-b border-line"><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium">Two-factor</th><th className="py-2"></th></tr></thead>
              <tbody>
                {overview.map((r) => (
                  <tr key={r.userId} className="border-b border-line/60">
                    <td className="py-2 pr-3">{r.name}<span className="block text-charcoal-soft">{r.email}{r.status !== "active" ? ` (${r.status})` : ""}</span></td>
                    <td className="py-2 pr-3">{r.enabled ? "On" : "Not set up"}</td>
                    <td className="py-2 text-right">{r.enabled && r.userId !== me.userId ? <ResetButton userId={r.userId} name={r.name} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </main>
    </div>
  );
}
