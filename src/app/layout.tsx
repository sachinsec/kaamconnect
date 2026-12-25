import type { Metadata } from "next";
import { FirebaseAnalytics } from "@/components/firebase-analytics";
import "./globals.css";
import "./registration.css";

export const metadata: Metadata = {
  title: "KaamConnect AI — Your Local Solution Starts Here",
  description: "Find trusted local professionals for everyday problems. Describe what you need in Hindi or English and get started with KaamConnect AI.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}<FirebaseAnalytics /></body>
    </html>
  );
}
