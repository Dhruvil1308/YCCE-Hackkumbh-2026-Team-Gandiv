import "./globals.css";
import "@fontsource-variable/inter";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PathoShield AI · Research workspace",
  description:
    "Explore historical COVID-19 evidence in an interactive human atlas. A Team Gandiv research prototype.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
