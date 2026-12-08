"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { addPersonAction, changeRoleAction, resetTwoFactorAction, statusAction, temporaryPasswordAction, type RowState } from "./actions";

export type RoleChoice = { code: string; name: string; department: string };

const note = (s: RowState) =>
  s?.error ? <p role="alert" className="text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="text-sm">{s.ok}</p> : null;

function PasswordBox({ who, password }: { who: string; password: string }) {
  return (
    <div role="status" className="rounded-md border border-forest-700/30 bg-forest-100 p-4">
      <p className="text-sm font-medium">Temporary password for {who}</p>
      <p className="mt-2 select-all font-mono text-lg tracking-wide">{password}</p>
      <p className="mt-2 text-sm text-charcoal-soft">Give it to them in person or by phone. It is shown now and never again. They must choose their own password the first time they sign in.</p>
    </div>
  );
}

export function AddPersonForm({ roles }: { roles: RoleChoice[] }) {
  const [state, run, pending] = useActionState(addPersonAction, undefined);
  const v = state?.values ?? { fullName: "", email: "", roleCode: "", jobTitle: "", phone: "" };
  return (
    <div className="space-y-4">
      {state?.created ? <PasswordBox who={`${state.created.name} (${state.created.email})`} password={state.created.temporaryPassword} /> : null}
      <form action={run} key={state?.error ? `e-${v.email}-${v.fullName}` : state?.created ? `ok-${state.created.email}` : "0"} className="grid gap-4 sm:grid-cols-2" noValidate>
        <label className={label}>Full name<input name="fullName" defaultValue={v.fullName} maxLength={120} required className={field} /></label>
        <label className={label}>Email<input name="email" type="email" defaultValue={v.email} maxLength={200} required autoComplete="off" className={field} /></label>
        <label className={label}>Role
          <select name="roleCode" defaultValue={v.roleCode} required className={field}>
            <option value="" disabled>Choose a role</option>
            {roles.map((r) => <option key={r.code} value={r.code}>{r.department}: {r.name}</option>)}
          </select>
        </label>
        <label className={label}>Job title (optional)<input name="jobTitle" defaultValue={v.jobTitle} maxLength={120} className={field} /></label>
        <label className={label}>Phone (optional)<input name="phone" defaultValue={v.phone} maxLength={40} className={field} /></label>
        <div className="flex items-end"><button disabled={pending} className={btn}>{pending ? "Adding" : "Add person"}</button></div>
        {state?.error ? <p role="alert" className="text-sm text-danger sm:col-span-2">{state.error}</p> : null}
      </form>
    </div>
  );
}

export function RoleForm({ userId, current, roles }: { userId: string; current: string; roles: RoleChoice[] }) {
  const [state, run, pending] = useActionState(changeRoleAction.bind(null, userId), undefined);
  return (
    <form action={run} className="flex flex-wrap items-end gap-2">
      <label className={`${label} min-w-56 flex-1`}>Role
        <select name="roleCode" defaultValue={current} className={field}>
          {roles.map((r) => <option key={r.code} value={r.code}>{r.department}: {r.name}</option>)}
        </select>
      </label>
      <button disabled={pending} className={btnQuiet}>{pending ? "Saving" : "Save role"}</button>
      {note(state)}
    </form>
  );
}

export function StatusButton({ userId, to, children }: { userId: string; to: "active" | "suspended" | "deactivated"; children: React.ReactNode }) {
  const [state, run, pending] = useActionState(statusAction.bind(null, userId, to), undefined);
  return (
    <form action={run} className="flex flex-wrap items-center gap-2">
      <button disabled={pending} className={btnQuiet}>{pending ? "Working" : children}</button>
      {note(state)}
    </form>
  );
}

export function TemporaryPasswordButton({ userId, name }: { userId: string; name: string }) {
  const [state, run, pending] = useActionState(temporaryPasswordAction.bind(null, userId), undefined);
  return (
    <div className="space-y-2">
      <form action={run}><button disabled={pending} className={btnQuiet}>{pending ? "Working" : "Give a new temporary password"}</button></form>
      {state?.temporaryPassword ? <PasswordBox who={name} password={state.temporaryPassword} /> : null}
      {note(state)}
    </div>
  );
}

export function ResetTwoFactorButton({ userId }: { userId: string }) {
  const [state, run, pending] = useActionState(resetTwoFactorAction.bind(null, userId), undefined);
  return (
    <form action={run} className="flex flex-wrap items-center gap-2">
      <button disabled={pending} className={btnQuiet}>{pending ? "Working" : "Reset two-factor sign-in"}</button>
      {note(state)}
    </form>
  );
}
