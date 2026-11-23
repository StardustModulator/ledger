import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies, headers } from "next/headers";
import { StyleNonce } from "@/components/app/style-nonce";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Ledger",
  description: "Private ledger",
  robots: { index: false, follow: false, nocache: true, noarchive: true },
  referrer: "no-referrer",
  appleWebApp: { capable: true, title: "Ledger", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png", icon: "/icons/icon-192.png" },
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0d10" },
    { media: "(prefers-color-scheme: light)", color: "#f7f8fa" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const theme = jar.get("theme")?.value === "light" ? "light" : "dark";
  const privacy = jar.get("privacy")?.value === "on" ? "on" : "off";
  return (
    <html lang="en" data-theme={theme} data-privacy={privacy} className={inter.variable}>
      <head>
        {/* use-credentials: the manifest is only served with the pre-auth or session cookie. */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
      </head>
      <body>
        <StyleNonce nonce={(await headers()).get("x-nonce") ?? ""} />
        {children}
      </body>
    </html>
  );
}
