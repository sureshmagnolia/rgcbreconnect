import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { DISCLAIMER } from "@/lib/constants";

export const metadata: Metadata = {
  title: { default: "RGCB ReConnect", template: "%s · RGCB ReConnect" },
  description:
    "An independent research-first network for alumni of the Rajiv Gandhi Centre for Biotechnology: lab lineage, referrals, mentorship.",
};
export const viewport: Viewport = { themeColor: "#1f6f67", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <Nav />
        <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-5 sm:px-4 sm:py-8">{children}</main>
        <footer className="border-t border-stone-200 bg-white pb-20 md:pb-0">
          <div className="mx-auto max-w-6xl px-4 py-6 text-xs text-stone-500">
            <p>{DISCLAIMER}</p>
            <p className="mt-1">Member data is visible only to verified alumni. Contact details stay private unless you choose to share them.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
