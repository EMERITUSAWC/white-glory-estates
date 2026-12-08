import { Results, resultsMetadata } from "../properties/Results";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return resultsMetadata(await searchParams, "/for-sale", "Property for sale in Ghana", "Houses, apartments, land and commercial property for sale in Ghana, from White Glory Estates and Properties.", "sale");
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  return <Results raw={await searchParams} base="/for-sale" fixed="sale" heading="Property for sale" intro="Homes, land and commercial property to buy across Ghana." />;
}
