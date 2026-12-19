"use client";

import { useActionState } from "react";
import { stopByTokenAction } from "@/app/(site)/alert-actions";
import { useT } from "@/lib/i18n/client";
import { btn } from "@/components/ui";

export function StopAlertButton({ token }: { token: string }) {
  const tr = useT();
  const [state, run, pending] = useActionState(stopByTokenAction.bind(null, token), undefined);
  if (state?.ok) return <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 p-4 text-sm">{state.ok}</p>;
  return (
    <form action={run}>
      <button disabled={pending} className={btn}>{tr("alerts.stopButton")}</button>
    </form>
  );
}
