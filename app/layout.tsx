import type { Metadata } from "next";
import { Inter, Manrope } from "next/font/google";
import "./globals.css";
import { SupabaseProvider } from "@/components/providers/SupabaseProvider";
import { NavBar } from "@/components/layout/NavBar";
import { Footer } from "@/components/layout/Footer";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["500", "600", "700"] });
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  // The live domain, not the Vercel preview host. Open Graph images and
  // canonical links resolve against this, so a stale value sends every shared
  // link and social preview to the wrong hostname.
  metadataBase: new URL("https://thriamvos.app"),
  title: "Thríamvos",
  description:
    "Training readiness and recovery, computed from your Strava history and your own daily readings.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${manrope.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <SupabaseProvider>
          <NavBar />
          {children}
          <Footer />
        </SupabaseProvider>
      </body>
    </html>
  );
}
