"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn } from "./actions";
import { useT } from "@/lib/i18n/client";

export function LoginForm({ canReset = false }: { canReset?: boolean }) {
  const [state, action, pending] = useActionState(signIn, undefined);
  const t = useT();
  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <label className="block text-sm font-medium">
        {t("staff.login.email")}
        <input name="email" type="email" defaultValue={state?.email ?? ""} autoComplete="username" required className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base" />
      </label>
      <label className="block text-sm font-medium">
        {t("staff.login.password")}
        <input name="password" type="password" autoComplete="current-password" required className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base" />
      </label>
      {state?.error ? (
        <p role="alert" className="text-sm text-danger">{state.error}</p>
      ) : null}
      <button disabled={pending} className="w-full rounded-md bg-forest-800 px-4 py-3 font-medium text-ivory hover:bg-forest-700 disabled:opacity-60">
        {pending ? t("staff.login.signingIn") : t("staff.login.signIn")}
      </button>
      {canReset ? <p className="text-sm"><Link className="underline underline-offset-4" href="/staff/forgot">{t("staff.login.forgot")}</Link></p> : null}
    </form>
  );
}
