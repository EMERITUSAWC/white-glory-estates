import { Results, resultsMetadata } from "../properties/Results";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return resultsMetadata(await searchParams, "/for-sale", t("list.saleTitle"), t("list.saleDescription"), "sale");
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  return <Results raw={await searchParams} base="/for-sale" fixed="sale" heading={t("list.saleHeading")} intro={t("list.saleIntro")} />;
}
