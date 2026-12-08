import { Results, resultsMetadata } from "./Results";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return resultsMetadata(await searchParams, "/properties", "Properties for sale and rent in Ghana", "Browse homes, land and commercial property in Ghana, listed and handled by White Glory Estates and Properties.");
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  return <Results raw={await searchParams} base="/properties" heading="Properties in Ghana" intro="Homes, land and commercial property to buy, rent or lease." />;
}
