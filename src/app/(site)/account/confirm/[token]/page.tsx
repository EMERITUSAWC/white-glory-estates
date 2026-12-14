import { ConfirmEmailButton } from "../../AccountForms";

export const metadata = { title: "Confirm your email", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Confirm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">Confirm your email</h1>
      <p className="mt-2 mb-6 text-charcoal-soft">Press the button to confirm this is your email address.</p>
      <ConfirmEmailButton token={token} />
    </div>
  );
}
