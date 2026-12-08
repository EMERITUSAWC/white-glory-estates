"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, undefined);
  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <label className="block text-sm font-medium">
        Email
        <input name="email" type="email" defaultValue={state?.email ?? ""} autoComplete="username" required className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base" />
      </label>
      <label className="block text-sm font-medium">
        Password
        <input name="password" type="password" autoComplete="current-password" required className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base" />
      </label>
      {state?.error ? (
        <p role="alert" className="text-sm text-danger">{state.error}</p>
      ) : null}
      <button disabled={pending} className="w-full rounded-md bg-forest-800 px-4 py-3 font-medium text-ivory hover:bg-forest-700 disabled:opacity-60">
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
