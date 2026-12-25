import type { Metadata } from "next";
import { BelgeAccountProvider } from "@/components/belge-hesap/account-provider";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";
import {
  SITE_BRAND_NAME,
  buildTourJsonLd,
  buildTourShareBundle,
  resolvePublicSiteOrigin,
} from "@/lib/sanal-tur/share";
import { lookupTourShare } from "@/lib/sanal-tur/share-store";
import { ProjeClient } from "@/app/sanal-tur/proje/[slug]/proje-client";
import styles from "@/app/sanal-tur/sahne.module.css";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const lookup = await lookupTourShare(token);
  if (lookup.status !== "ok") {
    return {
      title: `Paylaşım Kullanılamıyor | ${SITE_BRAND_NAME}`,
      description:
        "Bu 3B sanal tur paylaşım bağlantısı geçersiz, iptal edilmiş veya süresi dolmuş olabilir.",
      robots: { index: false, follow: false },
    };
  }

  const { record } = lookup;
  const project = await getServerTourProjectBySlug(record.projectSlug);
  if (!project) {
    return {
      title: `Proje Bulunamadı | ${SITE_BRAND_NAME}`,
      robots: { index: false, follow: false },
    };
  }

  const origin = resolvePublicSiteOrigin();
  const room =
    record.roomId !== null
      ? (project.rooms.find((r) => r.id === record.roomId) ?? null)
      : null;

  const bundle = buildTourShareBundle({
    project,
    scope: record.scope,
    currentRoom: room,
    lighting: record.lighting,
    origin,
    shareToken: record.token,
    note: record.note,
  });

  return {
    title: bundle.title,
    description: record.note ? `${record.note} — ${bundle.description}` : bundle.description,
    robots: { index: false, follow: false },
    alternates: { canonical: bundle.url },
    openGraph: {
      type: "website",
      locale: "tr_TR",
      siteName: SITE_BRAND_NAME,
      title: bundle.title,
      description: record.note ? `${record.note} — ${bundle.description}` : bundle.description,
      url: bundle.url,
      images: [
        {
          url: bundle.previewImageUrl,
          width: 1200,
          height: 630,
          alt: bundle.metaLine,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: bundle.title,
      description: record.note ? `${record.note} — ${bundle.description}` : bundle.description,
      images: [bundle.previewImageUrl],
    },
  };
}

function ShareUnavailableCard({
  status,
}: {
  status: "not_found" | "revoked" | "expired";
}) {
  const copy =
    status === "revoked"
      ? {
          title: "Paylaşım bağlantısı iptal edildi",
          body: "Bu 3B sanal tur bağlantısı proje sahibi tarafından kapatılmış. Güncel bağlantı için paylaşan kişiyle iletişime geçebilirsiniz.",
        }
      : status === "expired"
        ? {
            title: "Paylaşım süresi doldu",
            body: "Bu 3B sanal tur bağlantısının geçerlilik süresi tamamlandı. Yeni bir bağlantı veya QR kod talep edebilirsiniz.",
          }
        : {
            title: "Paylaşım bağlantısı bulunamadı",
            body: "Açmaya çalıştığınız 3B sanal tur bağlantısı hatalı veya artık geçerli değil.",
          };

  return (
    <main
      className={styles.sahne}
      style={{
        minHeight: "100svh",
        justifyContent: "center",
        alignItems: "center",
        textAlign: "center",
        gap: 16,
        padding: 24,
      }}
      data-testid="tour-share-unavailable"
    >
      <p
        style={{
          margin: 0,
          fontSize: 12,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: "#d9b46e",
          fontWeight: 600,
        }}
      >
        {SITE_BRAND_NAME} · 3B Sanal Tur
      </p>
      <h1 className={styles.modalTitle} style={{ margin: 0 }}>
        {copy.title}
      </h1>
      <p className={styles.modalText} style={{ maxWidth: 440, margin: 0 }}>
        {copy.body}
      </p>
    </main>
  );
}

export default async function PublicTourSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const lookup = await lookupTourShare(token, { recordView: true });
  if (lookup.status !== "ok") {
    return <ShareUnavailableCard status={lookup.status} />;
  }

  const { record } = lookup;
  const project = await getServerTourProjectBySlug(record.projectSlug);
  if (!project) {
    return <ShareUnavailableCard status="not_found" />;
  }

  const room =
    record.roomId !== null
      ? (project.rooms.find((r) => r.id === record.roomId) ?? null)
      : null;

  const jsonLd = buildTourJsonLd({
    project,
    room,
    lighting: record.lighting,
    shareToken: record.token,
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
        modeParam="orijinal"
        roomParam={record.roomId !== null ? String(record.roomId) : undefined}
        lightingParam={record.lighting === "night" ? "gece" : "gunduz"}
        publicShare={{
          token: record.token,
          scope: record.scope,
          lighting: record.lighting,
          note: record.note,
          expiresAt: record.expiresAt,
        }}
      />
    </BelgeAccountProvider>
  );
}
