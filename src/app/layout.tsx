import type { Metadata } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { Suspense } from "react";
import { RouteSplashProvider } from "@/components/RouteSplashProvider";
import { SiteComingSoon } from "@/components/SiteComingSoon";
import { isSiteLive } from "@/lib/siteConfig";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Smudge",
  description: "Smudge Model Context Protocol on Ink. Connect to Claude & ChatGPT.",
  icons: {
    icon: [{ url: "/brand/smudge-x-logo.png", type: "image/png" }],
    shortcut: "/brand/smudge-x-logo.png",
    apple: "/brand/smudge-x-logo.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${geistMono.variable} h-full bg-black antialiased`}
    >
      <body className="min-h-full bg-black font-sans text-white">
        {isSiteLive() ? (
          <Suspense fallback={null}>
            <RouteSplashProvider>{children}</RouteSplashProvider>
          </Suspense>
        ) : (
          <SiteComingSoon />
        )}
      </body>
    </html>
  );
}
