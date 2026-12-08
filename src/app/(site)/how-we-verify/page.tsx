import Link from "next/link";

export const metadata = {
  title: "How we check a property",
  description: "The checks our team records on a property, what each one means, and what none of them promise.",
  alternates: { canonical: "/how-we-verify" },
};

const CHECKS = [
  { name: "Documents received", text: "The owner's documents have reached us and are kept in a private vault. This says nothing about whether they are genuine." },
  { name: "Documents reviewed by our team", text: "A member of our team has read the documents and written down what they looked at. It is a careful read, not a legal opinion." },
  { name: "Inspected by our team", text: "Someone from our team has visited the property, on a date we record, and written down what they found." },
  { name: "Independent legal or title check", text: "A licensed lawyer, a licensed surveyor or an official registry such as the Lands Commission has checked the title or the land and reported to us. We do not do this check ourselves. It is shown only when an outside professional has really done it, and we need it before our team approves any land." },
];

export default function HowWeVerify() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="text-5xl text-forest-800">How we check a property</h1>
      <div className="mt-5 h-px w-20 bg-gold" aria-hidden="true" />
      <p className="mt-6 text-lg text-charcoal-soft">
        Every property page lists the checks we have really done, with dates. We record each check separately. A check that has not happened is not shown, and we never say a property is &ldquo;legally verified&rdquo;.
      </p>

      <h2 className="mt-12 text-3xl text-forest-800">The four checks</h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        {CHECKS.map((c) => (
          <div key={c.name} className="py-4">
            <dt className="text-xl font-medium">{c.name}</dt>
            <dd className="mt-1 text-charcoal-soft">{c.text}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-12 text-3xl text-forest-800">The &ldquo;Checked by our team&rdquo; mark</h2>
      <p className="mt-3">
        A property gets this mark only when the first three checks are on record (and, for land, the independent check too) and a senior member of our team has read the records and approved them. The person who did the checks cannot be the one who approves them. If anything is found later, or a record is taken back, the mark comes off until the property is reviewed again.
      </p>

      <h2 className="mt-12 text-3xl text-forest-800">What none of this promises</h2>
      <ul className="mt-3 list-disc space-y-2 pl-6">
        <li>It is not a legal opinion, and it is not a guarantee that the seller owns the property.</li>
        <li>It does not replace your own lawyer. Before you pay for any property, ask a lawyer to search the title at the Lands Commission and confirm who is allowed to sell it.</li>
        <li>Details such as the type of title on a land listing are what the owner told us, and say so on the page.</li>
      </ul>

      <h2 className="mt-12 text-3xl text-forest-800">Your documents stay private</h2>
      <p className="mt-3">Title deeds, IDs and plans are never shown on this website. Only staff whose job needs them can open them, and every time one is opened it is recorded with the person&rsquo;s name.</p>

      <p className="mt-12 flex flex-wrap gap-6 text-sm">
        <Link className="underline underline-offset-4" href="/list-your-property">List your property</Link>
        <Link className="underline underline-offset-4" href="/properties">Browse properties</Link>
      </p>
    </div>
  );
}
