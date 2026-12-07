import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { ConfirmProvider } from "@/components/confirm/ConfirmProvider";
import { StaleVersionGuard } from "@/components/StaleVersionGuard";
import { ServiceWorker } from "@/components/ServiceWorker";
import { DISCLAIMER } from "@/lib/constants";

// Link previews (WhatsApp, LinkedIn, Slack…) need absolute image URLs, so give Next.js the site's address.
const SITE = process.env.NEXT_PUBLIC_SITE_URL
  ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const DESCRIPTION =
  "The independent network for alumni of the Rajiv Gandhi Centre for Biotechnology: lab families, batches, birthdays, opportunities and mentorship.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "RGCB ReConnect", template: "%s · RGCB ReConnect" },
  description: DESCRIPTION,
  applicationName: "RGCB ReConnect",
  openGraph: {
    type: "website",
    siteName: "RGCB ReConnect",
    title: "RGCB ReConnect",
    description: DESCRIPTION,
    url: "/",
    locale: "en_IN",
  },
  twitter: { card: "summary", title: "RGCB ReConnect", description: DESCRIPTION },
};
export const viewport: Viewport = { themeColor: "#1f6f67", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <StaleVersionGuard />
        <ServiceWorker />
        <ConfirmProvider>
        <Nav />
        <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-5 sm:px-4 sm:py-8">{children}</main>
        <footer className="border-t border-stone-200 bg-white pb-20 md:pb-0">
          <div className="mx-auto max-w-6xl px-4 py-6 text-xs text-stone-500">
            <p>{DISCLAIMER}</p>
            <p className="mt-1">Member data is visible only to verified alumni. Contact details stay private unless you choose to share them.</p>
          </div>
        </footer>
        </ConfirmProvider>
      </body>
    </html>
  );
}
