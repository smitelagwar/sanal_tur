import type { Metadata } from "next";
import { BelgeAccountProvider } from "@/components/belge-hesap/account-provider";
import { MUSTAFA_SELVI_PROJECT } from "@/lib/sanal-tur/catalog";
import { buildTourJsonLd } from "@/lib/sanal-tur/share";
import { getServerTourProjects } from "@/lib/sanal-tur/tour-pack-server";
import { SahneCatalog } from "./sahne/sahne-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mustafa Selvi | 3B Sanal Tur",
  description:
    "3B sanal tur projelerini kat planından seçin, orijinali gezin, kendi düzeninizi oluşturun veya canlı tura katılın.",
  alternates: { canonical: "/sanal-tur" },
  openGraph: {
    title: "3B Sanal Tur · Proje Kütüphanesi",
    description:
      "3B sanal tur projelerini kat planından seçin, odalarda serbestçe yürüyün ve sanal turu QR kod ile paylaşın.",
    url: "/sanal-tur",
    type: "website",
    locale: "tr_TR",
    images: [
      {
        url: MUSTAFA_SELVI_PROJECT.coverImage,
        alt: `${MUSTAFA_SELVI_PROJECT.title} · 3B Sanal Tur`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "3B Sanal Tur · Proje Kütüphanesi",
    description:
      "3B sanal tur projelerini kat planından seçin ve odalarda serbestçe gezin.",
    images: [MUSTAFA_SELVI_PROJECT.coverImage],
  },
};

export default async function TourCatalogPage() {
  const projects = await getServerTourProjects();
  const primaryProject = projects[0] ?? MUSTAFA_SELVI_PROJECT;
  const jsonLd = buildTourJsonLd({ project: primaryProject });
  return (
    <BelgeAccountProvider>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <SahneCatalog projects={projects} />
    </BelgeAccountProvider>
  );
}
