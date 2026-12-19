import { Results, resultsMetadata } from "../properties/Results";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return resultsMetadata(await searchParams, "/for-rent", t("list.rentTitle"), t("list.rentDescription"), "rent");
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  return <Results raw={await searchParams} base="/for-rent" fixed="rent" heading={t("list.rentHeading")} intro={t("list.rentIntro")} />;
}
