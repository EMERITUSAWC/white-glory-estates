import Link from "next/link";
import { requireStaff } from "@/lib/auth/staff";
import { signOut } from "../login/actions";
import { Logo } from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff();
  const link = "whitespace-nowrap rounded-md px-3 py-2 text-sm hover:bg-forest-100";
  return (
    <div className="min-h-dvh bg-ivory-deep">
      <header className="border-b border-line bg-ivory">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <Link href="/staff/dashboard" aria-label="Staff dashboard"><Logo /></Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-charcoal-soft sm:inline">{me.name}</span>
            <Link href="/staff/security" className="underline underline-offset-4">Security</Link>
            <form action={signOut}><button className="underline underline-offset-4">Sign out</button></form>
          </div>
        </div>
        <nav aria-label="Staff" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          <Link className={link} href="/staff/dashboard">Dashboard</Link>
          {me.perms.has("property.view") ? <Link className={link} href="/staff/properties">Properties</Link> : null}
          {me.perms.has("property.view") ? <Link className={link} href="/staff/properties?tab=sold">Archives</Link> : null}
          {me.perms.has("submission.view") ? <Link className={link} href="/staff/submissions">Owner submissions</Link> : null}
          {me.perms.has("enquiry.view") ? <Link className={link} href="/staff/enquiries">Enquiries</Link> : null}
          {me.perms.has("enquiry.view") ? <Link className={link} href="/staff/appointments">Viewings</Link> : null}
          {me.perms.has("finance.view") ? <Link className={link} href="/staff/finance">Finance</Link> : null}
          {me.perms.has("enquiry.view") && !me.perms.has("finance.view") ? <Link className={link} href="/staff/analytics">Activity</Link> : null}
          {me.perms.has("content.manage") ? <Link className={link} href="/staff/content">Website pages</Link> : null}
          {me.perms.has("employee.manage") ? <Link className={link} href="/staff/team">Team</Link> : null}
          <Link className={link} href="/staff/my-commissions">My commissions</Link>
          {me.perms.has("property.create") ? <Link className={link} href="/staff/properties/new">Add property</Link> : null}
        </nav>
      </header>
      {children}
    </div>
  );
}
