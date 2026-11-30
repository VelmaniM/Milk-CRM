import type { Metadata, Viewport } from "next";
import { ContextGuard } from "@/components/crm/ContextGuard";
import { CrmProvider } from "@/components/crm/CrmProvider";
import { PwaProvider } from "@/components/crm/PwaManager";
import "./globals.css";

export const metadata: Metadata = {
  title: "MILKFLOW",
  description: "MILKFLOW Dairy CRM & ERP",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "MILKFLOW",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#059669",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <ContextGuard />
        <PwaProvider />
        <CrmProvider>{children}</CrmProvider>
      </body>
    </html>
  );
}
