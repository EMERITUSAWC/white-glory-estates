import { toggleSaveAction } from "@/app/(site)/account/actions";

/** Save or remove a property. Signed-out visitors are taken to sign in and then brought back. */
export function SaveButton({ reference, back, saved }: { reference: string; back: string; saved: boolean }) {
  return (
    <form action={toggleSaveAction.bind(null, reference, back, !saved)}>
      <button className="w-full rounded-md border border-forest-800 px-4 py-2.5 text-sm font-medium text-forest-800 hover:bg-forest-100" aria-pressed={saved}>
        {saved ? "Saved. Remove from my list" : "Save property"}
      </button>
    </form>
  );
}
