"use client";

import Link from "next/link";
import { useActionState } from "react";
import { TurnstileBox } from "@/components/site/TurnstileBox";
import { btn, field, label } from "@/components/ui";
import type { ResetState } from "@/app/reset-actions";
import { useT } from "@/lib/i18n/client";

type Action = (state: ResetState, f: FormData) => Promise<ResetState>;

const notice = (s: ResetState) =>
  s?.error ? (
    <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p>
  ) : s?.ok ? (
    <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p>
  ) : null;

export function RequestResetForm({ action, signInHref, turnstileSiteKey }: { action: Action; signInHref: string; turnstileSiteKey?: string | null }) {
  const t = useT();
  const [state, run, pending] = useActionState(action, undefined);
  if (state?.ok) {
    return (
      <div className="space-y-4">
        {notice(state)}
        <p className="text-sm text-charcoal-soft">{t("reset.noEmail")}</p>
        <Link className="text-sm underline underline-offset-4" href={signInHref}>{t("reset.backToSignIn")}</Link>
      </div>
    );
  }
  return (
    <form action={run} className="space-y-4" noValidate>
      {notice(state)}
      <label className={label}>{t("acc.email")}<input name="email" type="email" defaultValue={state?.email} autoComplete="username" className={field} required /></label>
      <TurnstileBox siteKey={turnstileSiteKey} action="password_reset" resetKey={state} />
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? t("acc.sending") : t("reset.sendLink")}</button>
      <p className="text-sm text-charcoal-soft"><Link className="underline underline-offset-4" href={signInHref}>{t("reset.backToSignIn")}</Link></p>
    </form>
  );
}

export function NewPasswordForm({ action, signInHref }: { action: Action; signInHref: string }) {
  const t = useT();
  const [state, run, pending] = useActionState(action, undefined);
  if (state?.done) {
    return (
      <div className="space-y-4">
        {notice(state)}
        <Link className={`${btn} inline-block`} href={signInHref}>{t("acc.signIn")}</Link>
      </div>
    );
  }
  return (
    <form action={run} className="space-y-4" noValidate>
      {notice(state)}
      <label className={label}>{t("acc.newPassword")}
        <input name="password" type="password" autoComplete="new-password" className={field} required />
        <span className="mt-1 block text-xs text-charcoal-soft">{t("acc.passwordHint")}</span>
      </label>
      <label className={label}>{t("reset.typeAgain")}<input name="password2" type="password" autoComplete="new-password" className={field} required /></label>
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? t("acc.saving") : t("reset.setIt")}</button>
    </form>
  );
}
