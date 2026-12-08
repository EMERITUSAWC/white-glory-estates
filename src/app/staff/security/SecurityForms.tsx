"use client";

import { useActionState, useState, useTransition } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { confirmSetupAction, newRecoveryCodesAction, resetAction, startSetupAction, type SetupState } from "./actions";

function Codes({ codes }: { codes: string[] }) {
  return (
    <div className="rounded-md border border-forest-700/30 bg-forest-100 p-4">
      <p className="text-sm font-medium">Your recovery codes</p>
      <p className="mt-1 text-sm text-charcoal-soft">Save these somewhere safe, such as a password manager. Each one works once if you lose your phone. They are shown now and never again.</p>
      <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm sm:grid-cols-2">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
    </div>
  );
}

function CodeInput() {
  return (
    <label className={label}>
      6 digit code
      <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required className={`${field} block max-w-48 tracking-widest`} />
    </label>
  );
}

export function SetupPanel() {
  const [setup, setSetup] = useState<SetupState>();
  const [starting, startTransition] = useTransition();
  const [state, confirm, pending] = useActionState(confirmSetupAction, undefined);

  if (state?.recoveryCodes) return <div className="space-y-3"><p role="status" className="text-sm font-medium">Two-factor sign-in is now on.</p><Codes codes={state.recoveryCodes} /></div>;

  if (!setup?.secret) {
    return (
      <div>
        {setup?.error ? <p role="alert" className="mb-3 text-sm text-danger">{setup.error}</p> : null}
        <button type="button" disabled={starting} className={btn} onClick={() => startTransition(async () => setSetup(await startSetupAction()))}>
          {starting ? "Preparing" : "Set up two-factor sign-in"}
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy, 1Password and similar all work).</li>
        <li>Add a new account and choose to enter a setup key. Use the key below, with the type set to time based.</li>
        <li>Type the 6 digit code the app shows into the box and press Turn on.</li>
      </ol>
      <div className="rounded-md border border-line bg-white p-4">
        <p className="text-sm text-charcoal-soft">Setup key</p>
        <p className="mt-1 select-all break-all font-mono text-lg">{setup.secret}</p>
        <p className="mt-1 text-sm text-charcoal-soft">Type it with no spaces. It uses capital letters and the digits 2 to 7 only.</p>
        <p className="mt-3 text-sm">On the phone you will use? <a className="underline underline-offset-4" href={setup.uri}>Open it in your authenticator app</a>.</p>
      </div>
      <form action={confirm} className="space-y-3" noValidate>
        {state?.error ? <p role="alert" className="text-sm text-danger">{state.error}</p> : null}
        <CodeInput />
        <button disabled={pending} className={btn}>{pending ? "Checking" : "Turn on"}</button>
      </form>
    </div>
  );
}

export function RecoveryPanel() {
  const [state, action, pending] = useActionState(newRecoveryCodesAction, undefined);
  return (
    <form action={action} className="space-y-3" noValidate>
      {state?.error ? <p role="alert" className="text-sm text-danger">{state.error}</p> : null}
      {state?.recoveryCodes ? <Codes codes={state.recoveryCodes} /> : null}
      <CodeInput />
      <button disabled={pending} className={btnQuiet}>{pending ? "Checking" : "Replace my recovery codes"}</button>
    </form>
  );
}

export function ResetButton({ userId, name }: { userId: string; name: string }) {
  const [state, action, pending] = useActionState(resetAction.bind(null, userId), undefined);
  return (
    <form action={action} onSubmit={(e) => { if (!confirm(`Reset two-factor sign-in for ${name}? They will be signed out and must set it up again.`)) e.preventDefault(); }}>
      {state?.error ? <span role="alert" className="mr-2 text-sm text-danger">{state.error}</span> : null}
      <button disabled={pending} className={btnQuiet}>{pending ? "Resetting" : "Reset"}</button>
    </form>
  );
}
