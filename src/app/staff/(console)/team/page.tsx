import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { assignableRoles, listTeam } from "@/lib/rbac/team";
import { AddPersonForm, ResetTwoFactorButton, RoleForm, StatusButton, TemporaryPasswordButton } from "./TeamForms";

export const metadata = { title: "Team", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { active: "Active", suspended: "Suspended", deactivated: "Deactivated" };
const when = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Accra" }).format(d) : "Never");

export default async function TeamPage() {
  const me = await requireStaff("employee.manage");
  const actor = { userId: me.userId };
  const [team, roles] = await Promise.all([listTeam(db, actor), assignableRoles(db, actor)]);
  const choices = roles.map(({ code, name, department }) => ({ code, name, department }));
  const mine = new Set(roles.map((r) => r.code));

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-8">
      <div>
        <h1 className="text-4xl">Team</h1>
        <p className="mt-2 text-charcoal-soft">Add staff, change their role, suspend them, or help someone who is locked out. Every change is written to the audit log. Nobody can be given a role with powers you do not hold yourself.</p>
      </div>

      <section className="rounded-xl border border-line bg-ivory p-6">
        <h2 className="text-xl">Add a person</h2>
        <p className="mb-4 mt-1 text-sm text-charcoal-soft">You will get a temporary password to pass on. They choose their own the first time they sign in.</p>
        <AddPersonForm roles={choices} />
      </section>

      <section>
        <h2 className="text-xl">Everyone ({team.length})</h2>
        <ul className="mt-3 space-y-3">
          {team.map((m) => {
            const self = m.userId === me.userId;
            // You can manage someone only if you hold every power their role has. The server checks again on every action.
            const outranks = !self && mine.has(m.roleCode);
            return (
              <li key={m.userId} className="rounded-lg border border-line bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-lg font-medium">{m.name}{self ? <span className="ml-2 text-sm font-normal text-charcoal-soft">(you)</span> : null}</p>
                    <p className="text-sm text-charcoal-soft">{m.email}</p>
                    <p className="mt-1 text-sm">{m.department === m.roleName ? m.roleName : `${m.department}: ${m.roleName}`}{m.jobTitle ? `, ${m.jobTitle}` : ""}</p>
                  </div>
                  <div className="text-right text-sm">
                    <p className={m.status === "active" ? "font-medium" : "font-medium text-danger"}>{STATUS[m.status]}</p>
                    <p className="text-charcoal-soft">Last sign-in: {when(m.lastLoginAt)}</p>
                    <p className="text-charcoal-soft">Two-factor: {m.twoFactor ? "On" : "Not set up"}{m.mustChangePassword ? " · on a temporary password" : ""}</p>
                  </div>
                </div>
                {outranks ? (
                  <details className="mt-3 border-t border-line pt-3">
                    <summary className="cursor-pointer text-sm font-medium underline underline-offset-4">Manage {m.name}</summary>
                    <div className="mt-4 space-y-4">
                      <RoleForm userId={m.userId} current={m.roleCode} roles={choices} />
                      <div className="flex flex-wrap gap-3">
                        {m.status === "active" ? (
                          <>
                            <StatusButton userId={m.userId} to="suspended">Suspend</StatusButton>
                            <StatusButton userId={m.userId} to="deactivated">Deactivate for good</StatusButton>
                          </>
                        ) : (
                          <StatusButton userId={m.userId} to="active">Reactivate</StatusButton>
                        )}
                      </div>
                      <TemporaryPasswordButton userId={m.userId} name={m.name} />
                      {m.twoFactor ? <ResetTwoFactorButton userId={m.userId} /> : null}
                    </div>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-sm text-charcoal-soft">Suspending someone ends their sessions at once and you can reactivate them later. Deactivating is for people who have left. Their history stays in the audit log either way, because nothing is ever deleted.</p>
      </section>
    </main>
  );
}
