import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { currentCustomerId } from "@/lib/auth/cookies";
import { getProfile } from "@/lib/customer/service";
import { CloseForm, PasswordForm, ProfileForm } from "../AccountForms";
import { channelLive } from "@/lib/notify/providers";

export const metadata = { title: "Account settings", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Settings() {
  const id = await currentCustomerId();
  if (!id) redirect("/account/login?next=/account/settings");
  const me = await getProfile(db, id);
  if (!me) redirect("/account/login");
  return (
    <div className="mx-auto max-w-xl px-5 py-10">
      <p className="text-sm"><Link href="/account" className="underline underline-offset-4">Back to my account</Link></p>
      <h1 className="mt-3 text-4xl">Settings</h1>
      <p className="mt-1 text-charcoal-soft">{me.email}</p>

      <section className="mt-8" aria-labelledby="p-h"><h2 id="p-h" className="text-2xl">Your details</h2><div className="mt-3"><ProfileForm name={me.name} phone={me.phone ?? ""} /></div></section>
      <section className="mt-10" aria-labelledby="pw-h">
        <h2 id="pw-h" className="text-2xl">Password</h2>
        <p className="mt-1 text-sm text-charcoal-soft">Changing it signs you out on any other device.{channelLive("email") ? " If you forget it, use \"Forgot your password?\" on the sign-in page." : " We cannot email a reset link yet, so keep this password safe."}</p>
        <div className="mt-3"><PasswordForm /></div>
      </section>
      <section className="mt-10" aria-labelledby="x-h">
        <h2 id="x-h" className="text-2xl">Your data</h2>
        <p className="mt-1 text-sm">Download a copy of what we hold about you.</p>
        <p className="mt-3"><a href="/account/export" className="underline underline-offset-4">Download my data</a></p>
      </section>
      <section className="mt-10" aria-labelledby="c-h">
        <h2 id="c-h" className="text-2xl">Close my account</h2>
        <p className="mt-1 text-sm text-charcoal-soft">We remove your name, phone and email from the account and your saved properties. Enquiries you already sent stay in our records as business records.</p>
        <div className="mt-3"><CloseForm /></div>
      </section>
    </div>
  );
}
