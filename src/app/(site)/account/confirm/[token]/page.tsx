import { ConfirmEmailButton } from "../../AccountForms";
import { t } from "@/lib/i18n";

export const metadata = { title: "Confirm your email", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Confirm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">{t("confirm.title")}</h1>
      <p className="mt-2 mb-6 text-charcoal-soft">{t("confirm.lead")}</p>
      <ConfirmEmailButton token={token} />
    </div>
  );
}
