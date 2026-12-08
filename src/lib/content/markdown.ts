/**
 * A small, safe text format for website pages. Nothing here produces HTML. The result is a plain tree that React draws,
 * so a page cannot carry a script or raw markup.
 *   ## Heading        ### Smaller heading
 *   - list item       1. numbered item
 *   **bold**   *italic*   [link text](https://example.com)
 * Links may be https:, mailto:, tel: or a path on this site that starts with a single slash. Anything else is shown as plain text.
 */
export type Inline = { t: "text"; v: string } | { t: "strong"; c: Inline[] } | { t: "em"; c: Inline[] } | { t: "link"; href: string; c: Inline[] };
export type Block =
  | { t: "h2"; c: Inline[] }
  | { t: "h3"; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; items: Inline[][] };

export function safeHref(raw: string): string | null {
  const h = raw.trim();
  if (/^https:\/\/[^\s]+$/i.test(h)) return h;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(h)) return h;
  if (/^tel:\+?[\d\s-]{6,20}$/i.test(h)) return h;
  if (/^\/(?!\/)[^\s]*$/.test(h)) return h;
  return null;
}

export function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  let buf = "";
  const flush = () => { if (buf) { out.push({ t: "text", v: buf }); buf = ""; } };
  while (i < src.length) {
    if (depth < 3 && src.startsWith("**", i)) {
      const end = src.indexOf("**", i + 2);
      if (end > i + 2) { flush(); out.push({ t: "strong", c: parseInline(src.slice(i + 2, end), depth + 1) }); i = end + 2; continue; }
    }
    if (depth < 3 && src[i] === "*" && src[i + 1] !== "*" && src[i + 1] !== " ") {
      const end = src.indexOf("*", i + 1);
      if (end > i + 1 && src[end + 1] !== "*") { flush(); out.push({ t: "em", c: parseInline(src.slice(i + 1, end), depth + 1) }); i = end + 1; continue; }
    }
    if (depth < 3 && src[i] === "[") {
      const m = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m) {
        const href = safeHref(m[2]);
        flush();
        if (href) out.push({ t: "link", href, c: parseInline(m[1], depth + 1) });
        else out.push({ t: "text", v: m[1] });
        i += m[0].length;
        continue;
      }
    }
    buf += src[i];
    i += 1;
  }
  flush();
  return out;
}

export function parseBody(body: string): Block[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;
  const endPara = () => { if (para.length) { blocks.push({ t: "p", c: parseInline(para.join(" ")) }); para = []; } };
  const endList = () => { if (list) { blocks.push({ t: list.kind, items: list.items.map((x) => parseInline(x)) } as Block); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { endPara(); endList(); continue; }
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,3})\s+(.+)$/.exec(line))) {
      endPara(); endList();
      // The page title is the only top-level heading, so a single # is treated as a section heading too.
      blocks.push({ t: m[1].length >= 3 ? "h3" : "h2", c: parseInline(m[2].trim()) } as Block);
    } else if ((m = /^[-*]\s+(.+)$/.exec(line))) {
      endPara();
      if (list?.kind !== "ul") { endList(); list = { kind: "ul", items: [] }; }
      list.items.push(m[1]);
    } else if ((m = /^\d+[.)]\s+(.+)$/.exec(line))) {
      endPara();
      if (list?.kind !== "ol") { endList(); list = { kind: "ol", items: [] }; }
      list.items.push(m[1]);
    } else {
      endList();
      para.push(line.trim());
    }
  }
  endPara(); endList();
  return blocks;
}
