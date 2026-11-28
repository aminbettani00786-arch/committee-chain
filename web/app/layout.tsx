import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CommitteeChain — Traditional rotating savings, protected on-chain",
  description: "Rotating savings groups with automated collateral protection on Avalanche Fuji testnet.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-cream text-ink">
        {children}
      </body>
    </html>
  );
}
