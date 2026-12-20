import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const plexSans = localFont({
  src: [
    { path: "./fonts/IBM-Plex-Sans-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBM-Plex-Sans-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/IBM-Plex-Sans-SemiBold.woff2", weight: "600", style: "normal" },
    { path: "./fonts/IBM-Plex-Sans-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
});

const plexMono = localFont({
  src: [
    { path: "./fonts/IBM-Plex-Mono-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBM-Plex-Mono-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/IBM-Plex-Mono-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mustafa Selvi | 3B Sanal Tur",
  description:
    "Mustafa Selvi projesinin ikinci katındaki altı daireyi kat planından seçin, odalarda serbestçe yürüyün, eşyaları düzenleyin ve Canlı Tur ile paylaşın.",
  openGraph: {
    title: "Mustafa Selvi | 3B Sanal Tur",
    description:
      "Mustafa Selvi projesinin ikinci katındaki altı daireyi kat planından seçin, odalarda serbestçe yürüyün, eşyaları düzenleyin ve Canlı Tur ile paylaşın.",
    type: "website",
    locale: "tr_TR",
    images: ["/selvi/Salon.webp"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Mustafa Selvi | 3B Sanal Tur",
    description:
      "Mustafa Selvi projesinin ikinci katındaki altı daireyi kat planından seçin ve odalarda serbestçe yürüyün.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f2ec" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="tr"
      className={`dark ${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="antialiased bg-background font-sans text-foreground"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
