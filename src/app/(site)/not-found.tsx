import Link from "next/link";

export const metadata = { title: "Page not found", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-24 text-center sm:px-8">
      <p className="text-sm font-medium text-gold">404</p>
      <h1 className="mt-2 text-5xl text-forest-800">We could not find that page</h1>
      <p className="mt-4 text-charcoal-soft">The property may have been taken down, or the address may be mistyped.</p>
      <div className="mt-8 flex justify-center gap-4">
        <Link href="/properties" className="rounded-md bg-forest-800 px-5 py-3 text-ivory hover:bg-forest-700">Browse properties</Link>
        <Link href="/" className="rounded-md border border-line px-5 py-3 hover:bg-forest-100">Go home</Link>
      </div>
    </div>
  );
}
