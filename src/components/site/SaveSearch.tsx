"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveSearchAction } from "@/app/(site)/alert-actions";
import { useT } from "@/lib/i18n/client";

/** "Email me new matches" under search results. Signed-out visitors get a sign-in link that brings them back to the same search. */
export function SaveSearch({ query, signedIn, back }: { query: string; signedIn: boolean; back: string }) {
  const tr = useT();
  const [state, run, pending] = useActionState(saveSearchAction.bind(null, query), undefined);
  if (!signedIn) {
    return <Link href={`/account/login?next=${encodeURIComponent(back)}`} className="text-sm underline underline-offset-4">{tr("alerts.signInToSave")}</Link>;
  }
  if (state?.ok) return <p role="status" className="text-sm text-forest-800">{state.ok}</p>;
  return (
    <form action={run} className="flex flex-wrap items-center gap-3">
      <button disabled={pending} className="rounded-full border border-forest-800 px-3.5 py-1.5 text-sm text-forest-800 hover:bg-forest-100 disabled:opacity-60">{tr("alerts.save")}</button>
      {state?.error ? <p role="alert" className="text-sm text-danger">{state.error}</p> : null}
    </form>
  );
}
