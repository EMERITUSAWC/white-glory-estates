import { Results, resultsMetadata } from "../properties/Results";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return resultsMetadata(await searchParams, "/for-rent", "Property to rent in Ghana", "Apartments, houses, offices and shops to rent in Ghana, from White Glory Estates and Properties.", "rent");
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  return <Results raw={await searchParams} base="/for-rent" fixed="rent" heading="Property to rent" intro="Apartments, houses, offices and shops to rent across Ghana." />;
}
