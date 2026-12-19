import Link from "next/link";
import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { employees } from "@/db/schema";
import { requireStaff } from "@/lib/auth/staff";
import { getProperty, listAgents, publishProblems } from "@/lib/property/service";
import { PROPERTY_STATUSES, STATUS_LABELS, canTransition, isClosedDeal, requiredPermission, type PropertyStatus } from "@/lib/property/lifecycle";
import { formatPrice } from "@/lib/property/constants";
import { propertyToValues } from "@/lib/property/values";
import { btnQuiet } from "@/components/ui";
import { t } from "@/lib/i18n";
import { getStorage } from "@/lib/storage";
import { listMedia } from "@/lib/media/service";
import { listDocuments } from "@/lib/documents/service";
import { PropertyForm } from "../PropertyForm";
import { MediaManager } from "./MediaManager";
import { DocumentsPanel, type DocRow } from "./DocumentsPanel";
import { VerificationPanel, type DecisionView, type HistoryView, type StepView } from "./VerificationPanel";
import { getVerification, approvalGaps } from "@/lib/verification/service";
import { CHECKER_LABELS, FACT_STEPS, STEP_LABELS, type CheckerType } from "@/lib/verification/constants";
import { StatusForm } from "../StatusForm";
import { changeStatusAction, featureAction, updatePropertyAction } from "../actions";
import { currenciesFor, formatCalendarDate, formatDate } from "@/lib/locale";

export const metadata = { title: "Property", robots: { index: false, follow: false } };

export default async function PropertyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const me = await requireStaff("property.view");
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await getProperty(db, me, id);
  if (!p) notFound();
  const agents = await listAgents(db);
  const status = p.status as PropertyStatus;

  const options = PROPERTY_STATUSES.filter((s) => canTransition(status, s, p.listingType) && me.perms.has(requiredPermission(status, s))).map((s) => ({
    value: s,
    label: s === "available" && status !== "draft" && status !== "pending_approval" && !["reserved", "under_negotiation"].includes(status) ? "Available (restore or publish)" : STATUS_LABELS[s],
    closedDeal: isClosedDeal(s),
    needsReason: s === "withdrawn",
  }));
  // "Available" first: it is what people most often want when restoring or publishing.
  options.sort((a, b) => Number(b.value === "available") - Number(a.value === "available"));
  const canEdit = me.perms.has("property.edit");
  const media = await listMedia(db, getStorage(), p.id);
  const missing = publishProblems(p, media.filter((m) => m.kind === "photo").length);
  const canSeeDocs = me.perms.has("document.view");
  let docRows: DocRow[] = [];
  if (canSeeDocs) {
    const rows = await listDocuments(db, me, p.id);
    const who = rows.length ? await db.select({ id: employees.userId, name: employees.fullName }).from(employees).where(inArray(employees.userId, [...new Set(rows.map((r) => r.uploadedBy))])) : [];
    const names = new Map(who.map((w) => [w.id, w.name]));
    docRows = rows.map((r) => ({
      id: r.id,
      docType: r.docType,
      originalName: r.originalName,
      bytes: r.bytes,
      note: r.note,
      uploadedAt: formatDate(r.uploadedAt, "long"),
      uploader: names.get(r.uploadedBy) ?? "a former employee",
    }));
  }

  let ver: { steps: StepView[]; decision: DecisionView; gaps: string[]; history: HistoryView } | null = null;
  if (me.perms.has("verification.view")) {
    const v = await getVerification(db, me, p.id);
    const ids = [...new Set(v.records.map((r) => r.performedBy))];
    const who = ids.length ? await db.select({ id: employees.userId, name: employees.fullName }).from(employees).where(inArray(employees.userId, ids)) : [];
    const nm = new Map(who.map((w) => [w.id, w.name]));
    const by = (id: string) => nm.get(id) ?? "a former employee";
    const day = (d: Date) => formatDate(d, "long");
    const steps: StepView[] = FACT_STEPS.map((step) => {
      const r = v.state.facts[step];
      if (!r) return { step, status: "none" };
      return {
        step,
        status: r.result === "completed" ? "done" : r.result === "issue_found" ? "issue" : "reset",
        when: day(r.performedAt),
        by: by(r.performedBy),
        note: r.note || undefined,
        detail: [r.eventDate ? `dated ${formatCalendarDate(r.eventDate)}` : "", r.checkerType ? `${CHECKER_LABELS[r.checkerType as CheckerType]}: ${r.checkerName ?? ""}${r.checkerRef ? ` (${r.checkerRef})` : ""}` : ""].filter(Boolean).join(" · ") || undefined,
      };
    });
    const d = v.state.decision;
    ver = {
      steps,
      decision: d ? { result: d.result as "approved" | "rejected" | "more_work", when: day(d.performedAt), by: by(d.performedBy), note: d.note, selfApproved: d.selfApproved, stands: v.state.approvalStands } : null,
      gaps: approvalGaps(v.state, p.category),
      history: v.records.map((r) => ({
        id: r.id,
        text: r.step === "decision" ? `Decision: ${r.result.replace("_", " ")}` : `${STEP_LABELS[r.step]}: ${r.result === "completed" ? "done" : r.result.replace("_", " ")}`,
        when: formatDate(r.performedAt, "shortTime"),
        by: by(r.performedBy),
        note: r.note,
      })),
    };
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-6 py-8 lg:grid-cols-[1fr_20rem]">
      <div>
        <Link href="/staff/properties" className="text-sm underline underline-offset-4">All properties</Link>
        {created ? <p role="status" className="mt-4 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">Saved as a draft. Reference {p.reference}.</p> : null}
        <p className="mt-4 font-mono text-xs text-charcoal-soft">{p.reference}</p>
        <h1 className="text-4xl">{p.title}</h1>
        <p className="mt-2 text-charcoal-soft">
          {STATUS_LABELS[status]} · for {p.listingType} · {p.priceMinor ? formatPrice(p.priceMinor, p.currency) : "no price yet"}
          {p.transactionDate ? ` · deal date ${p.transactionDate}` : ""}
        </p>
        {me.perms.has("enquiry.view") ? (
          <p className="mt-2 text-sm"><a className="underline underline-offset-4" href={`/staff/properties/${p.id}/owner-report`}>Listing report for the owner (PDF)</a> <span className="text-charcoal-soft">· days on the market, enquiries and viewings</span></p>
        ) : null}
        {["available", "reserved", "under_negotiation"].includes(p.status) ? (
          <p className="mt-2 text-sm"><a className="underline underline-offset-4" href={`/staff/properties/${p.id}/flyer`}>{t("flyer.download")}</a> <span className="text-charcoal-soft">· for WhatsApp and printing</span></p>
        ) : null}
        {p.status === "sold" || p.status === "rented" || p.status === "leased" ? (
          <p className="mt-2 text-sm">In the {STATUS_LABELS[status]} archive. The record, photos and history are kept.</p>
        ) : null}

        <div className="mt-8">
          <MediaManager propertyId={p.id} items={media} canManage={me.perms.has("media.manage")} />
        </div>

        <div className="mt-8">
          {canEdit ? (
            <PropertyForm action={updatePropertyAction.bind(null, p.id)} initial={propertyToValues(p)} agents={agents} submitLabel="Save changes" currencies={currenciesFor(p.currency)} />
          ) : (
            <p className="text-sm text-charcoal-soft">Your role can view this property but not edit it.</p>
          )}
        </div>

        {canSeeDocs ? (
          <div className="mt-8">
            <DocumentsPanel propertyId={p.id} docs={docRows} canUpload={me.perms.has("document.upload")} />
          </div>
        ) : null}
      </div>

      <aside className="space-y-8">
        <section className="rounded-lg border border-line bg-ivory p-5">
          <h2 className="text-2xl">Status</h2>
          {missing.length && (status === "draft" || status === "pending_approval") ? <p className="mt-2 text-sm text-charcoal-soft">To publish, add {missing.join(", ")}.</p> : null}
          <div className="mt-4">
            <StatusForm action={changeStatusAction.bind(null, p.id)} options={options} agents={agents} currentAgent={p.agentUserId ?? ""} />
          </div>
          {me.perms.has("property.publish") && status === "available" ? (
            <form action={featureAction.bind(null, p.id, !p.featured)} className="mt-4">
              <button className={btnQuiet}>{p.featured ? "Remove from featured" : "Feature this property"}</button>
            </form>
          ) : null}
        </section>

        {ver ? (
          <VerificationPanel
            propertyId={p.id}
            steps={ver.steps}
            decision={ver.decision}
            gaps={ver.gaps}
            history={ver.history}
            canReview={me.perms.has("verification.review")}
            canDecide={me.perms.has("verification.approve")}
          />
        ) : null}

        <section className="rounded-lg border border-line bg-ivory p-5">
          <h2 className="text-2xl">History</h2>
          <ol className="mt-3 space-y-3 text-sm">
            {p.history.map((h) => (
              <li key={h.id} className="border-l-2 border-gold pl-3">
                <div className="font-medium">{h.fromStatus ? `${STATUS_LABELS[h.fromStatus as PropertyStatus]} to ` : ""}{STATUS_LABELS[h.toStatus as PropertyStatus]}</div>
                <div className="text-xs text-charcoal-soft">{h.changedAt.toISOString().slice(0, 16).replace("T", " ")} UTC · {h.changedByName ?? "Staff"}</div>
                {h.reason ? <div className="mt-1">{h.reason}</div> : null}
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </main>
  );
}
