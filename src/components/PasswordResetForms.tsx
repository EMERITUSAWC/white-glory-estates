"use client";

import Link from "next/link";
import { useActionState } from "react";
import { btn, field, label } from "@/components/ui";
import type { ResetState } from "@/app/reset-actions";

type Action = (state: ResetState, f: FormData) => Promise<ResetState>;

const notice = (s: ResetState) =>
  s?.error ? (
    <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p>
  ) : s?.ok ? (
    <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p>
  ) : null;

export function RequestResetForm({ action, signInHref }: { action: Action; signInHref: string }) {
  const [state, run, pending] = useActionState(action, undefined);
  if (state?.ok) {
    return (
      <div className="space-y-4">
        {notice(state)}
        <p className="text-sm text-charcoal-soft">No email after a few minutes? Check your spam folder, or ask again.</p>
        <Link className="text-sm underline underline-offset-4" href={signInHref}>Back to sign in</Link>
      </div>
    );
  }
  return (
    <form action={run} className="space-y-4" noValidate>
      {notice(state)}
      <label className={label}>Email<input name="email" type="email" defaultValue={state?.email} autoComplete="username" className={field} required /></label>
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? "Sending" : "Send me a link"}</button>
      <p className="text-sm text-charcoal-soft"><Link className="underline underline-offset-4" href={signInHref}>Back to sign in</Link></p>
    </form>
  );
}

export function NewPasswordForm({ action, signInHref }: { action: Action; signInHref: string }) {
  const [state, run, pending] = useActionState(action, undefined);
  if (state?.done) {
    return (
      <div className="space-y-4">
        {notice(state)}
        <Link className={`${btn} inline-block`} href={signInHref}>Sign in</Link>
      </div>
    );
  }
  return (
    <form action={run} className="space-y-4" noValidate>
      {notice(state)}
      <label className={label}>New password
        <input name="password" type="password" autoComplete="new-password" className={field} required />
        <span className="mt-1 block text-xs text-charcoal-soft">At least 12 characters. A few words in a row work well.</span>
      </label>
      <label className={label}>Type it again<input name="password2" type="password" autoComplete="new-password" className={field} required /></label>
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? "Saving" : "Set my new password"}</button>
    </form>
  );
}
