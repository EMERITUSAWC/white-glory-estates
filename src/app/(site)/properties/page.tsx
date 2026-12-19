import { Results, resultsMetadata } from "./Results";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return resultsMetadata(await searchParams, "/properties", t("list.allTitle"), t("list.allDescription"));
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  return <Results raw={await searchParams} base="/properties" heading={t("list.allHeading")} intro={t("list.allIntro")} />;
}
