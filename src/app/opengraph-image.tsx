import { ImageResponse } from "next/og";

/** The picture shown when a page with no photo of its own is shared on WhatsApp, Facebook, LinkedIn or X. */
export const alt = "White Glory Estates and Properties: verified homes, land and commercial property across Ghana";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const FOREST = "#1f4430";
const GOLD = "#d8bd8a";
const IVORY = "#faf6ec";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: FOREST, color: IVORY, padding: "72px 80px" }}>
        <svg width="120" height="120" viewBox="0 0 64 64">
          <path d="M10 28 L32 10 L54 28" fill="none" stroke={GOLD} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14 52 L22 35 L32 47 L42 35 L50 52" fill="none" stroke={IVORY} strokeWidth="4.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 68, lineHeight: 1.1 }}>White Glory Estates and Properties</div>
          <div style={{ marginTop: 24, fontSize: 34, color: GOLD }}>Verified homes, land and commercial property across Ghana</div>
        </div>
      </div>
    ),
    size,
  );
}
