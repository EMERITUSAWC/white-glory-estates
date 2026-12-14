import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { listAgents } from "@/lib/property/service";
import { PropertyForm } from "../PropertyForm";
import { createPropertyAction } from "../actions";
import { currenciesFor } from "@/lib/locale";

export const metadata = { title: "Add property", robots: { index: false, follow: false } };

export default async function NewProperty() {
  await requireStaff("property.create");
  const agents = await listAgents(db);
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-4xl">Add a property</h1>
      <p className="mt-2 text-charcoal-soft">It is saved as a draft. It goes live only when someone allowed to publish approves it.</p>
      <div className="mt-8">
        <PropertyForm action={createPropertyAction} initial={{}} agents={agents} submitLabel="Save draft" currencies={currenciesFor(undefined)} />
      </div>
    </main>
  );
}
