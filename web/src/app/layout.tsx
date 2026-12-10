import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cash-Flow Credit Assistant",
  description:
    "Explainable cash-flow credit scoring, safe loan sizing and fraud flags for African SMEs using sales and mobile-money data.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
