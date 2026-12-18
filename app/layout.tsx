import "./globals.css";
import "@fontsource-variable/inter";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PathoShield AI · Research workspace",
  description:
    "Explore historical COVID-19 evidence, inspect FASTA file structure and visualize illustrative response curves. A Team Gandiv research prototype.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
