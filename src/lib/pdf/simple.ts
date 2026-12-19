/**
 * A small PDF writer for plain business documents (invoices, receipts). It needs no extra package.
 * It uses the two fonts every PDF reader has built in (Helvetica and Helvetica-Bold), so nothing is embedded.
 * Coordinates are in points (1/72 inch) from the top-left corner of an A4 page, which is easier to lay out than PDF's bottom-left.
 */

export const A4 = { width: 595.28, height: 841.89 };

type Rgb = [number, number, number];
type TextOpts = { size?: number; bold?: boolean; color?: Rgb; align?: "left" | "right" | "center" };

// Helvetica glyph widths (thousandths of the font size) for ASCII 32 to 126, from the standard font metrics.
const W_REGULAR = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// Characters in the 0x80 to 0x9F block of WinAnsi (Windows-1252), which differs from Latin-1.
const WIN_ANSI_EXTRA: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};
// Letters used in Ghanaian names and words that the built-in fonts cannot draw, with the nearest plain letter.
const NEAREST: Record<string, string> = { "ɛ": "e", "Ɛ": "E", "ɔ": "o", "Ɔ": "O", "ŋ": "n", "Ŋ": "N", "ƒ": "f", "₵": "C" };

/** Turns text into WinAnsi bytes. Anything the built-in fonts cannot draw becomes its nearest plain letter, or "?". */
export function toWinAnsi(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    if (code === 0x09 || code === 0x0a || code === 0x0d) out.push(0x20);
    else if (code >= 0x20 && code <= 0x7e) out.push(code);
    else if (code >= 0xa0 && code <= 0xff) out.push(code);
    else if (ch in WIN_ANSI_EXTRA) out.push(WIN_ANSI_EXTRA[ch]);
    else if (ch in NEAREST) out.push(...toWinAnsi(NEAREST[ch]));
    else {
      const plain = ch.normalize("NFKD").replace(/\p{M}/gu, "");
      if (plain && plain !== ch && [...plain].every((c) => c.codePointAt(0)! < 0x7f)) out.push(...toWinAnsi(plain));
      else if (code >= 0x20) out.push(0x3f);
    }
  }
  return out;
}

function escapeBytes(bytes: number[]): string {
  let s = "";
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += "\\" + String.fromCharCode(b);
    else if (b < 0x20 || b > 0x7e) s += "\\" + b.toString(8).padStart(3, "0");
    else s += String.fromCharCode(b);
  }
  return s;
}

/** Width of text in points, so text can be right-aligned or wrapped. */
export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? W_BOLD : W_REGULAR;
  let units = 0;
  for (const b of toWinAnsi(text)) units += b >= 32 && b <= 126 ? table[b - 32] : 556;
  return (units * size) / 1000;
}

/** Splits text into lines that fit a width. Long words are kept whole. */
export function wrap(text: string, width: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size, bold) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (c: Rgb) => c.map((x) => n(x / 255)).join(" ");

export class PdfDocument {
  private pages: string[][] = [];
  private current: string[] = [];
  private images: { name: string; jpeg: Uint8Array; width: number; height: number }[] = [];
  private info: { title: string; author: string };

  constructor(info: { title: string; author: string }) {
    this.info = info;
    this.pages.push(this.current);
  }

  addPage(): void {
    this.current = [];
    this.pages.push(this.current);
  }

  text(x: number, y: number, value: string, opts: TextOpts = {}): void {
    const size = opts.size ?? 10;
    const bold = !!opts.bold;
    const w = textWidth(value, size, bold);
    const left = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    const baseline = A4.height - y - size;
    this.current.push(`BT ${rgb(opts.color ?? [33, 33, 33])} rg /${bold ? "F2" : "F1"} ${n(size)} Tf ${n(left)} ${n(baseline)} Td (${escapeBytes(toWinAnsi(value))}) Tj ET`);
  }

  /** Draws wrapped text and returns the y position just below it. */
  paragraph(x: number, y: number, width: number, value: string, opts: TextOpts & { lineGap?: number } = {}): number {
    const size = opts.size ?? 10;
    const step = size * (opts.lineGap ?? 1.35);
    let at = y;
    for (const line of wrap(value, width, size, opts.bold)) {
      this.text(x, at, line, opts);
      at += step;
    }
    return at;
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = [200, 200, 200], width = 0.75): void {
    this.current.push(`${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(A4.height - y1)} m ${n(x2)} ${n(A4.height - y2)} l S`);
  }

  rect(x: number, y: number, w: number, h: number, fill: Rgb): void {
    this.current.push(`${rgb(fill)} rg ${n(x)} ${n(A4.height - y - h)} ${n(w)} ${n(h)} re f`);
  }

  /**
   * Draws a JPEG picture (baseline or progressive, RGB) in the box given. The JPEG is stored as it is (DCTDecode),
   * so convert other formats to JPEG before calling this. The picture is scaled to cover the box and clipped to it.
   */
  image(jpeg: Uint8Array, size: { width: number; height: number }, x: number, y: number, w: number, h: number): void {
    const name = `Im${this.images.length + 1}`;
    this.images.push({ name, jpeg, width: size.width, height: size.height });
    const scale = Math.max(w / size.width, h / size.height);
    const dw = size.width * scale;
    const dh = size.height * scale;
    const dx = x - (dw - w) / 2;
    const dyTop = y - (dh - h) / 2;
    const clip = `${n(x)} ${n(A4.height - y - h)} ${n(w)} ${n(h)} re W n`;
    this.current.push(`q ${clip} ${n(dw)} 0 0 ${n(dh)} ${n(dx)} ${n(A4.height - dyTop - dh)} cm /${name} Do Q`);
  }

  /** The finished file. Content is left uncompressed: these documents are small, and plain text keeps them easy to check. */
  toBytes(): Uint8Array {
    const objects: string[] = [];
    const add = (body: string) => objects.push(body); // the new length is the object number, starting at 1
    const catalog = add("");
    const pagesObj = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const imageRefs = this.images.map((im) => {
      const bin = Array.from(im.jpeg, (b) => String.fromCharCode(b)).join("");
      return `/${im.name} ${add(`<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n${bin}\nendstream`)} 0 R`;
    });
    const xobjects = imageRefs.length ? ` /XObject << ${imageRefs.join(" ")} >>` : "";
    const kids: number[] = [];
    for (const ops of this.pages) {
      const stream = ops.join("\n");
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${n(A4.width)} ${n(A4.height)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobjects} >> /Contents ${content} 0 R >>`));
    }
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    const infoObj = add(`<< /Title (${escapeBytes(toWinAnsi(this.info.title))}) /Author (${escapeBytes(toWinAnsi(this.info.author))}) /Producer (White Glory Estates) >>`);

    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${infoObj} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    // Every character above is one byte (text was turned into escaped WinAnsi, pictures into one character per byte), so string length equals byte length.
    return Uint8Array.from(out, (c) => c.charCodeAt(0));
  }
}
