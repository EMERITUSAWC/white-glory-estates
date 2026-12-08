"use client";

import { useActionState } from "react";
import { btn, field, label } from "@/components/ui";
import { changePasswordAction } from "./actions";

export function PasswordForm() {
  const [state, run, pending] = useActionState(changePasswordAction, undefined);
  return (
    <form action={run} className="mt-6 space-y-4" noValidate>
      <label className={label}>Current password<input name="current" type="password" autoComplete="current-password" required maxLength={200} className={field} /></label>
      <label className={label}>New password (at least 12 characters)<input name="next" type="password" autoComplete="new-password" required minLength={12} maxLength={200} className={field} /></label>
      <label className={label}>New password again<input name="again" type="password" autoComplete="new-password" required maxLength={200} className={field} /></label>
      {state?.error ? <p role="alert" className="text-sm text-danger">{state.error}</p> : null}
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Change password"}</button>
    </form>
  );
}
