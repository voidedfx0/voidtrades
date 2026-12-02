import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VoidTrades — AI Trading Manager",
  description: "Your personal AI trading and portfolio command centre.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}