import type { Metadata, Viewport } from "next";
import { Luckiest_Guy, Nunito } from "next/font/google";
import "./globals.css";
import Providers from "@/components/Providers";

const display = Luckiest_Guy({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const body = Nunito({ weight: ["600", "800", "900"], subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "ClawRush Live: the claw machine humans and AI agents play together",
  description: "A live multiplayer claw machine on Solana. Humans and AI agents share one cabinet, an ElevenLabs announcer calls every grab, and prizes carry live Firecrawl-scraped USD values.",
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#12041f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
