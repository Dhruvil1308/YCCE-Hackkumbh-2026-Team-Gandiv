import "./globals.css";
import "./appearance.css";
import "./library.css";
import "./reports.css";
import "./verification.css";
import "./study.css";
import "./studio.css";
import "@fontsource-variable/inter";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PathoShield AI · Research workspace",
  description:
    "Explore influenza and hepatitis B public health history, view 3D anatomy and check FASTA file structure locally. An educational workspace from Team Gandiv.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("pathoshield.appearance")==="light")document.documentElement.dataset.theme="light"}catch{}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
