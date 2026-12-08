"use client";

import { useActionState } from "react";
import { submitCode } from "../actions";
import { btn, field, label } from "@/components/ui";

export function CodeForm() {
  const [state, action, pending] = useActionState(submitCode, undefined);
  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <label className={label}>
        Code
        <input name="code" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={40} className={`${field} tracking-widest`} />
      </label>
      {state?.error ? <p role="alert" className="text-sm text-danger">{state.error}</p> : null}
      <button disabled={pending} className={`${btn} w-full py-3`}>{pending ? "Checking" : "Continue"}</button>
    </form>
  );
}
