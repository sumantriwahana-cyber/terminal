import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "QUANTUM AI Broker Trading Terminal",
  description: "One Terminal. Multiple Brokers. Intelligent Trading. Live data only from a connected MT5 broker gateway.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-qnavy antialiased">{children}</body>
    </html>
  );
}
