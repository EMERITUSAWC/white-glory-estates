"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";
import { ACCOUNT_CONSENT_TEXT } from "@/lib/customer/constants";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { changePasswordAction, closeAccountAction, confirmEmailAction, resendConfirmationAction, signInAction, signUpAction, updateProfileAction, type AccState } from "./actions";
import { TurnstileBox } from "@/components/site/TurnstileBox";

const msg = (s: AccState) =>
  s?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p> : null;

export function SignInForm({ next, canReset = false }: { next: string; canReset?: boolean }) {
  const t = useT();
  const [state, run, pending] = useActionState(signInAction, undefined);
  return (
    <form action={run} className="space-y-4" noValidate>
      {msg(state)}
      <input type="hidden" name="next" value={state?.values?.next ?? next} />
      <label className={label}>{t("acc.email")}<input name="email" type="email" defaultValue={state?.values?.email} autoComplete="username" className={field} required /></label>
      <label className={label}>{t("acc.password")}<input name="password" type="password" autoComplete="current-password" className={field} required /></label>
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? t("acc.signingIn") : t("acc.signIn")}</button>
      {canReset ? <p className="text-sm"><Link className="underline underline-offset-4" href="/account/forgot">{t("acc.forgot")}</Link></p> : null}
      <p className="text-sm text-charcoal-soft">{t("acc.newHere")} <Link className="underline underline-offset-4" href={`/account/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`}>{t("acc.create")}</Link></p>
    </form>
  );
}

export function SignUpForm({ next, turnstileSiteKey }: { next: string; turnstileSiteKey?: string | null }) {
  const t = useT();
  const [state, run, pending] = useActionState(signUpAction, undefined);
  const v = state?.values ?? {};
  const openedAt = useRef(0);
  return (
    <form action={run} key={state?.values ? JSON.stringify(state.values).length : 0} className="space-y-4" noValidate>
      {msg(state)}
      <input type="hidden" name="next" value={v.next ?? next} />
      <input type="hidden" name="t" defaultValue="" ref={(el) => { if (el) el.value = String(openedAt.current ||= Date.now()); }} />
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <label className={label}>{t("acc.yourName")}<input name="name" defaultValue={v.name} autoComplete="name" maxLength={100} className={field} required /></label>
      <label className={label}>{t("acc.email")}<input name="email" type="email" defaultValue={v.email} autoComplete="email" className={field} required /></label>
      <label className={label}>{t("acc.phoneOptional")}<input name="phone" defaultValue={v.phone} inputMode="tel" autoComplete="tel" placeholder="024 123 4567" className={field} /></label>
      <label className={label}>{t("acc.password")}
        <input name="password" type="password" autoComplete="new-password" className={field} required />
        <span className="mt-1 block text-xs text-charcoal-soft">{t("acc.passwordHint")}</span>
      </label>
      <label className={label}>{t("acc.passwordAgain")}<input name="password2" type="password" autoComplete="new-password" className={field} required /></label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="consent" value="yes" defaultChecked={v.consent === "yes"} className="mt-1 h-5 w-5" />
        <span>{ACCOUNT_CONSENT_TEXT}</span>
      </label>
      <TurnstileBox siteKey={turnstileSiteKey} action="sign_up" resetKey={state} />
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? t("acc.creating") : t("acc.createMine")}</button>
      <p className="text-sm text-charcoal-soft">{t("acc.haveOne")} <Link className="underline underline-offset-4" href={`/account/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}>{t("acc.signIn")}</Link></p>
    </form>
  );
}

export function ProfileForm({ name, phone }: { name: string; phone: string }) {
  const t = useT();
  const [state, run, pending] = useActionState(updateProfileAction, undefined);
  const v = state?.values ?? { name, phone };
  return (
    <form action={run} key={state?.ok ?? JSON.stringify(state?.values ?? {})} className="space-y-3" noValidate>
      {msg(state)}
      <label className={label}>{t("acc.name")}<input name="name" defaultValue={v.name} maxLength={100} className={field} required /></label>
      <label className={label}>{t("acc.phone")}<input name="phone" defaultValue={v.phone} inputMode="tel" className={field} /></label>
      <button disabled={pending} className={btn}>{pending ? t("acc.saving") : t("acc.save")}</button>
    </form>
  );
}

export function PasswordForm() {
  const t = useT();
  const [state, run, pending] = useActionState(changePasswordAction, undefined);
  return (
    <form action={run} key={state?.ok ?? "p"} className="space-y-3" noValidate>
      {msg(state)}
      <label className={label}>{t("acc.current")}<input name="current" type="password" autoComplete="current-password" className={field} required /></label>
      <label className={label}>{t("acc.newPassword")}<input name="next" type="password" autoComplete="new-password" className={field} required /></label>
      <label className={label}>{t("acc.newAgain")}<input name="next2" type="password" autoComplete="new-password" className={field} required /></label>
      <button disabled={pending} className={btn}>{pending ? t("acc.saving") : t("acc.change")}</button>
    </form>
  );
}

export function CloseForm() {
  const t = useT();
  const [state, run, pending] = useActionState(closeAccountAction, undefined);
  return (
    <form action={run} className="space-y-3" noValidate>
      {msg(state)}
      <label className={label}>{t("acc.yourPassword")}<input name="password" type="password" autoComplete="current-password" className={field} required /></label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="confirm" value="yes" className="mt-1 h-5 w-5" />
        <span>{t("acc.closeConfirm")}</span>
      </label>
      <button disabled={pending} className={`${btnQuiet} border-danger/50 text-danger`}>{pending ? t("acc.closing") : t("acc.close")}</button>
    </form>
  );
}

export function ConfirmEmailNotice({ email }: { email: string }) {
  const t = useT();
  const [state, run, pending] = useActionState(resendConfirmationAction, undefined);
  return (
    <div role="status" className="mt-6 rounded-md border border-gold bg-white px-4 py-3 text-sm">
      <p>{t("acc.confirmAsk", { email })}</p>
      {state ? <div className="mt-2">{msg(state)}</div> : (
        <form action={run} className="mt-2"><button disabled={pending} className="underline underline-offset-4">{pending ? t("acc.sending") : t("acc.sendAgain")}</button></form>
      )}
    </div>
  );
}

export function ConfirmEmailButton({ token }: { token: string }) {
  const t = useT();
  const [state, run, pending] = useActionState(confirmEmailAction.bind(null, token), undefined);
  if (state) {
    return (
      <div className="space-y-4">
        {msg(state)}
        <Link className={`${btn} inline-block`} href="/account">{t("acc.goAccount")}</Link>
      </div>
    );
  }
  return (
    <form action={run}>
      <button disabled={pending} className={`${btn} py-3 text-base`}>{pending ? t("acc.confirming") : t("acc.confirm")}</button>
    </form>
  );
}
