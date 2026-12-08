import Link from "next/link";
import { parseBody, type Block, type Inline } from "@/lib/content/markdown";

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        if (n.t === "text") return <span key={i}>{n.v}</span>;
        if (n.t === "strong") return <strong key={i}><Inlines nodes={n.c} /></strong>;
        if (n.t === "em") return <em key={i}><Inlines nodes={n.c} /></em>;
        const cls = "underline underline-offset-4 hover:text-forest-700";
        return n.href.startsWith("/") ? (
          <Link key={i} href={n.href} className={cls}><Inlines nodes={n.c} /></Link>
        ) : (
          <a key={i} href={n.href} className={cls} {...(n.href.startsWith("https") ? { rel: "noopener noreferrer" } : {})}><Inlines nodes={n.c} /></a>
        );
      })}
    </>
  );
}

function BlockView({ b }: { b: Block }) {
  if (b.t === "h2") return <h2 className="mt-10 text-3xl text-forest-800"><Inlines nodes={b.c} /></h2>;
  if (b.t === "h3") return <h3 className="mt-6 text-xl font-medium"><Inlines nodes={b.c} /></h3>;
  if (b.t === "p") return <p className="mt-4"><Inlines nodes={b.c} /></p>;
  const Tag = b.t;
  return (
    <Tag className={`mt-4 space-y-2 pl-6 ${b.t === "ul" ? "list-disc" : "list-decimal"}`}>
      {b.items.map((it, i) => <li key={i}><Inlines nodes={it} /></li>)}
    </Tag>
  );
}

/** Draws page text written in the small safe format. It never outputs raw HTML. */
export function Prose({ body }: { body: string }) {
  return <div>{parseBody(body).map((b, i) => <BlockView key={i} b={b} />)}</div>;
}
