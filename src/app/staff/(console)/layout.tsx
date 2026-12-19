import Link from "next/link";
import { requireStaff } from "@/lib/auth/staff";
import { signOut } from "../login/actions";
import { Logo } from "@/components/Logo";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff();
  const link = "whitespace-nowrap rounded-md px-3 py-2 text-sm hover:bg-forest-100";
  return (
    <div className="min-h-dvh bg-ivory-deep">
      <header className="border-b border-line bg-ivory">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <Link href="/staff/dashboard" aria-label={t("staff.nav.home")}><Logo /></Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-charcoal-soft sm:inline">{me.name}</span>
            <Link href="/staff/security" className="underline underline-offset-4">{t("staff.nav.security")}</Link>
            <form action={signOut}><button className="underline underline-offset-4">{t("staff.nav.signOut")}</button></form>
          </div>
        </div>
        <nav aria-label={t("staff.nav.label")} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          <Link className={link} href="/staff/dashboard">{t("staff.nav.dashboard")}</Link>
          {me.perms.has("property.view") ? <Link className={link} href="/staff/properties">{t("staff.nav.properties")}</Link> : null}
          {me.perms.has("property.view") ? <Link className={link} href="/staff/properties?tab=sold">{t("staff.nav.archives")}</Link> : null}
          {me.perms.has("submission.view") ? <Link className={link} href="/staff/submissions">{t("staff.nav.submissions")}</Link> : null}
          {me.perms.has("enquiry.view") ? <Link className={link} href="/staff/enquiries">{t("staff.nav.enquiries")}</Link> : null}
          {me.perms.has("enquiry.view") ? <Link className={link} href="/staff/appointments">{t("staff.nav.viewings")}</Link> : null}
          {me.perms.has("finance.view") ? <Link className={link} href="/staff/finance">{t("staff.nav.finance")}</Link> : null}
          {me.perms.has("enquiry.view") && !me.perms.has("finance.view") ? <Link className={link} href="/staff/analytics">{t("staff.nav.activity")}</Link> : null}
          {me.perms.has("content.manage") ? <Link className={link} href="/staff/content">{t("staff.nav.pages")}</Link> : null}
          {me.perms.has("employee.manage") ? <Link className={link} href="/staff/team">{t("staff.nav.team")}</Link> : null}
          <Link className={link} href="/staff/my-commissions">{t("staff.nav.myCommissions")}</Link>
          {me.perms.has("property.create") ? <Link className={link} href="/staff/properties/new">{t("staff.nav.addProperty")}</Link> : null}
        </nav>
      </header>
      {children}
    </div>
  );
}
