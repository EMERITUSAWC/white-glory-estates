import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { pageOverview } from "@/lib/content/service";

export const metadata = { title: "Website pages", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ContentList() {
  await requireStaff("content.manage");
  const rows = await pageOverview(db);
  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-4xl">Website pages</h1>
      <p className="mt-2 text-charcoal-soft">Every save is kept as a version. Saving does not change the website. A page only appears once someone puts a version live.</p>
      <ul className="mt-6 divide-y divide-line rounded-lg border border-line bg-white">
        {rows.map((r) => {
          const pending = !r.live || r.live.versionNo !== r.latest.versionNo;
          return (
            <li key={r.slug} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-lg font-medium">{r.name}{r.kind === "legal" && <span className="ml-2 rounded-full bg-gold/20 px-2 py-0.5 text-xs font-normal">Legal, needs a reviewer</span>}</p>
                <p className="text-sm text-charcoal-soft">
                  {r.live ? <>Live: version {r.live.versionNo} at <Link className="underline underline-offset-4" href={r.path}>{r.path}</Link>.</> : "Not live. Visitors cannot see it."}
                  {" "}Latest saved: version {r.latest.versionNo}.
                  {r.live && pending ? " A newer version is waiting." : ""}
                  {r.placeholders > 0 ? ` ${r.placeholders} part${r.placeholders === 1 ? "" : "s"} still to fill in.` : ""}
                </p>
              </div>
              <Link href={`/staff/content/${r.slug}`} className="rounded-md border border-line bg-ivory px-4 py-2 text-sm font-medium hover:bg-forest-100">Edit</Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
