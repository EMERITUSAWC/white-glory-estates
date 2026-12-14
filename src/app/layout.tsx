import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "../styles/globals.css";
import { localeSettings } from "@/lib/locale";

export const metadata: Metadata = {
  title: { default: "White Glory Estates and Properties", template: "%s | White Glory Estates and Properties" },
  description: "Verified homes, land and commercial property across Ghana, handled by a professionally managed agency.",
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
};

export const viewport: Viewport = { themeColor: "#1f4430", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request headers makes every page render per request, so each one can carry its own Content-Security-Policy code.
  await headers();
  return (
    <html lang={localeSettings().locale}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
