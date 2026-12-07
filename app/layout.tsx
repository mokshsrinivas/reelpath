import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Reelpath: explore what to watch next",
  description: "An explorable network of movie and TV recommendations that learns your taste as you click.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex h-dvh flex-col overflow-hidden font-sans">
        {children}
        <footer className="shrink-0 px-4 py-1.5 text-center text-[10px] text-muted/80 sm:py-2 sm:text-[11px]">
          This product uses the TMDB API but is not endorsed or certified by TMDB. Song data and previews from Deezer.
        </footer>
      </body>
    </html>
  );
}
