import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BelgeAccountProvider } from "@/components/belge-hesap/account-provider";
import {
  getServerTourProjectBySlug,
  getServerTourProjects,
} from "@/lib/sanal-tur/tour-pack-server";
import {
  buildTourJsonLd,
  buildTourShareBundle,
  parseLightingParam,
} from "@/lib/sanal-tur/share";
import { ProjeClient } from "./proje-client";
import styles from "../../sahne.module.css";

export const dynamic = "force-dynamic";

type PageSearchParams = Record<string, string | string[] | undefined>;

function pickQuery(query: PageSearchParams, key: string): string | undefined {
  const val = query[key];
  return typeof val === "string"
    ? val
    : Array.isArray(val)
      ? val[0]
      : undefined;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<PageSearchParams>;
}): Promise<Metadata> {
  const { slug } = await params;
  const query = await searchParams;
  const project = await getServerTourProjectBySlug(slug);
  if (!project) {
    return {
      title: "Proje bulunamadı | 3B Sanal Tur",
      description: "Aradığınız 3B sanal tur projesi katalogda bulunamadı.",
    };
  }

  const roomRaw = pickQuery(query, "oda");
  const roomNum = roomRaw ? Number(roomRaw) : NaN;
  const matchedRoom = Number.isInteger(roomNum)
    ? (project.rooms.find((r) => r.id === roomNum) ?? null)
    : null;
  const lighting = parseLightingParam(pickQuery(query, "isik")) ?? "day";

  const share = buildTourShareBundle({
    project,
    scope: matchedRoom ? "room" : "project",
    currentRoom: matchedRoom,
    lighting,
  });

  return {
    title: share.title,
    description: share.description,
    alternates: { canonical: share.relativePath },
    openGraph: {
      title: share.title,
      description: share.description,
      url: share.relativePath,
      type: "website",
      locale: "tr_TR",
      images: [
        {
          url: share.previewImage,
          alt: share.metaLine,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: share.title,
      description: share.description,
      images: [share.previewImage],
    },
  };
}

export default async function ProjePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<PageSearchParams>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const [project, projects] = await Promise.all([
    getServerTourProjectBySlug(slug),
    getServerTourProjects(),
  ]);

  if (!project) {
    return (
      <main
        className={styles.sahne}
        style={{
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          gap: 18,
        }}
      >
        <h1 className={styles.modalTitle}>Proje bulunamadı</h1>
        <p className={styles.modalText} style={{ maxWidth: 440, margin: 0 }}>
          Aradığınız proje adresi (“{slug}”) katalogda yer almıyor veya
          kaldırılmış olabilir.
        </p>
        <Link
          prefetch={false}
          href="/sanal-tur"
          className={styles.primary}
          style={{ height: 50, gap: 12 }}
        >
          <ArrowLeft size={18} strokeWidth={1.8} />
          Kataloğa dön
        </Link>
      </main>
    );
  }

  const roomParam = pickQuery(query, "oda");
  const lightingParam = pickQuery(query, "isik");
  const roomNum = roomParam ? Number(roomParam) : NaN;
  const matchedRoom = Number.isInteger(roomNum)
    ? (project.rooms.find((r) => r.id === roomNum) ?? null)
    : null;
  const jsonLd = buildTourJsonLd({
    project,
    room: matchedRoom,
    lighting: parseLightingParam(lightingParam),
  });

  return (
    <BelgeAccountProvider>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <ProjeClient
        project={project}
        projects={projects}
        modeParam={pickQuery(query, "mod")}
        roomParam={roomParam}
        versionParam={pickQuery(query, "surum")}
        compareParam={pickQuery(query, "karsilastir")}
        lightingParam={lightingParam}
        viewParam={pickQuery(query, "gorunum")}
        cinemaParam={pickQuery(query, "sunum")}
      />
    </BelgeAccountProvider>
  );
}
