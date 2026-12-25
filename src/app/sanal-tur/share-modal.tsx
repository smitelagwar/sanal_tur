"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Eye,
  FileText,
  ImageDown,
  Link2,
  Mail,
  Moon,
  Share2,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import {
  roomDisplayLocation,
  unitDisplayName,
  type CatalogRoom,
  type TourProject,
} from "@/lib/sanal-tur/catalog";
import {
  SITE_BRAND_NAME,
  buildTourShareBundle,
  resolveShareTargetRoom,
  type PublicShareContext,
  type ShareLighting,
  type ShareScope,
  type SocialChannelId,
} from "@/lib/sanal-tur/share";
import {
  generateQrSvg,
  renderArchitecturalQrCardPng,
} from "@/lib/sanal-tur/qr-render";
import styles from "./share-modal.module.css";

type ShareRecordDto = {
  token: string;
  projectSlug: string;
  scope: ShareScope;
  roomId: number | null;
  lighting: ShareLighting;
  note: string;
  expiresAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
};

type ExpiryPreset = "never" | "7" | "30" | "90";

function ChannelIcon({ id }: { id: SocialChannelId }) {
  switch (id) {
    case "whatsapp":
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M12 3a9 9 0 0 0-7.79 13.5L3 21l4.66-1.2A9 9 0 1 0 12 3Z"
            stroke="#59d38c"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M9.4 8.9c-.2-.45-.43-.46-.65-.47h-.55c-.2 0-.5.07-.77.36-.26.3-1 .98-1 2.38 0 1.4 1.02 2.76 1.16 2.95.15.2 1.98 3.16 4.88 4.3 2.41.95 2.9.76 3.42.71.52-.05 1.69-.69 1.93-1.36.24-.67.24-1.24.17-1.36-.07-.12-.26-.2-.55-.34-.29-.14-1.69-.83-1.95-.93-.26-.1-.45-.14-.64.14-.19.29-.74.93-.9 1.12-.17.2-.33.22-.62.07-.29-.14-1.21-.45-2.3-1.42-.85-.76-1.43-1.7-1.6-1.98-.16-.29-.02-.44.13-.59.13-.13.29-.33.43-.5.14-.17.19-.29.29-.48.1-.2.05-.36-.02-.5-.07-.15-.63-1.56-.88-2.12Z"
            fill="#59d38c"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" stroke="#6aa9f0" strokeWidth="1.8" />
          <path
            d="M8 10.5V16.5M8 7.6V7.7M11.6 16.5V10.5M11.6 13.1c0-1.45.95-2.45 2.25-2.45 1.3 0 2.15.9 2.15 2.45v3.4"
            stroke="#6aa9f0"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "x":
      return (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
          <path
            d="M4.5 4.5 19.5 19.5M19.5 4.5 4.5 19.5"
            stroke="#e8e3da"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "telegram":
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M20.5 4.8 3.6 11.4c-.9.35-.86 1.64.06 1.93l4.18 1.32 1.62 4.74c.28.82 1.34 1 1.88.33l2.36-2.9 4.35 3.14c.74.54 1.79.13 1.98-.77l2.53-12.16c.22-1.05-.83-1.92-1.83-1.53Z"
            stroke="#5dc1f0"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M8.1 14.5 17.4 8.2" stroke="#5dc1f0" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "email":
      return <Mail size={16} strokeWidth={1.8} color="#d9b46e" aria-hidden="true" />;
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
          <path
            d="M14.5 21v-7.5h2.6l.4-3h-3V8.6c0-.87.25-1.46 1.5-1.46h1.6V4.45c-.28-.04-1.23-.12-2.34-.12-2.32 0-3.9 1.42-3.9 4.02v2.15H8.8v3h2.56V21h3.14Z"
            stroke="#7ca6f7"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

async function copyTextSafely(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below for iframe clipboard restrictions
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.pointerEvents = "none";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

function formatExpiryLabel(expiresAt: string | null): string {
  if (!expiresAt) return "Süresiz";
  const d = new Date(expiresAt);
  if (Number.isNaN(d.getTime())) return "Süreli";
  return `${d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} tarihine kadar`;
}

function describeRecordTarget(
  project: TourProject,
  record: ShareRecordDto,
): string {
  if (record.scope === "project") return "Proje vitrini";
  const room =
    record.roomId !== null
      ? project.rooms.find((r) => r.id === record.roomId) ?? null
      : null;
  if (!room) return project.title;
  if (record.scope === "unit")
    return unitDisplayName(room.unit, project.unitLabels);
  return roomDisplayLocation(room, project.unitLabels);
}

export function TourShareModal({
  project,
  currentRoom,
  initialScope = "room",
  initialLighting = "day",
  lockedPublicShare,
  onClose,
}: {
  project: TourProject;
  currentRoom?: CatalogRoom | null;
  initialScope?: ShareScope;
  initialLighting?: ShareLighting;
  lockedPublicShare?: PublicShareContext;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"share" | "links">("share");
  const [scope, setScope] = useState<ShareScope>(
    lockedPublicShare
      ? lockedPublicShare.scope
      : currentRoom
        ? initialScope
        : "project",
  );
  const [lighting, setLighting] = useState<ShareLighting>(
    lockedPublicShare ? lockedPublicShare.lighting : initialLighting,
  );
  const [activeShare, setActiveShare] = useState<ShareRecordDto | null>(
    lockedPublicShare
      ? {
          token: lockedPublicShare.token,
          projectSlug: project.slug,
          scope: lockedPublicShare.scope,
          roomId: currentRoom?.id ?? null,
          lighting: lockedPublicShare.lighting,
          note: lockedPublicShare.note ?? "",
          expiresAt: lockedPublicShare.expiresAt ?? null,
          viewCount: 0,
          lastViewedAt: null,
          createdAt: new Date().toISOString(),
        }
      : null,
  );
  const [minting, setMinting] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("never");
  const [noteDraft, setNoteDraft] = useState(lockedPublicShare?.note ?? "");
  const [savedLinks, setSavedLinks] = useState<ShareRecordDto[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [revokingToken, setRevokingToken] = useState<string | null>(null);

  const [copiedKind, setCopiedKind] = useState<"url" | "text" | string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [exportingCard, setExportingCard] = useState(false);
  const [origin] = useState(() =>
    typeof window !== "undefined" ? window.location.origin : undefined,
  );
  const [canNativeShare] = useState(
    () =>
      typeof navigator !== "undefined" && typeof navigator.share === "function",
  );
  const urlInputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const tokenCacheRef = useRef<Map<string, ShareRecordDto>>(new Map());

  const targetRoom = useMemo(
    () => resolveShareTargetRoom(project, scope, currentRoom),
    [project, scope, currentRoom],
  );

  const activeNote = lockedPublicShare
    ? (lockedPublicShare.note ?? "")
    : (activeShare?.note ?? "");

  const bundle = useMemo(
    () =>
      buildTourShareBundle({
        project,
        scope,
        currentRoom,
        lighting,
        origin,
        shareToken: activeShare?.token ?? null,
        note: activeNote,
      }),
    [project, scope, currentRoom, lighting, origin, activeShare?.token, activeNote],
  );

  const qrSvg = useMemo(
    () =>
      generateQrSvg(bundle.url, {
        title: `${bundle.metaLine} QR kodu`,
      }),
    [bundle.url, bundle.metaLine],
  );

  const loadSavedLinks = useCallback(async () => {
    if (lockedPublicShare) return;
    try {
      const res = await fetch(
        `/api/sanal-tur/paylasim?project=${encodeURIComponent(project.slug)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { items?: ShareRecordDto[] };
      if (Array.isArray(data.items)) {
        setSavedLinks(data.items);
        setLinksLoaded(true);
      }
    } catch {
      // Non-fatal
    }
  }, [lockedPublicShare, project.slug]);

  // Automatically mint/reuse a short login-free /t/[token] link for the active view
  useEffect(() => {
    if (lockedPublicShare) return;
    const cacheKey = `${project.slug}:${scope}:${targetRoom?.id ?? "none"}:${lighting}`;
    let cancelled = false;

    const run = async () => {
      const cached = tokenCacheRef.current.get(cacheKey);
      if (cached) {
        if (!cancelled) setActiveShare(cached);
        return;
      }
      setMinting(true);
      try {
        const res = await fetch("/api/sanal-tur/paylasim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectSlug: project.slug,
            scope,
            roomId: targetRoom?.id ?? null,
            lighting,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { share?: ShareRecordDto };
        const share = data.share ?? null;
        if (!cancelled && share) {
          tokenCacheRef.current.set(cacheKey, share);
          setActiveShare(share);
          setSavedLinks((prev) =>
            prev.some((x) => x.token === share.token) ? prev : [share, ...prev],
          );
        }
      } catch {
        // Fallback smoothly to direct URL
      } finally {
        if (!cancelled) setMinting(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [lockedPublicShare, project.slug, scope, targetRoom?.id, lighting]);

  useEffect(() => {
    if (lockedPublicShare) return;
    let cancelled = false;
    fetch(`/api/sanal-tur/paylasim?project=${encodeURIComponent(project.slug)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { items?: ShareRecordDto[] };
      })
      .then((data) => {
        if (!cancelled && Array.isArray(data?.items)) {
          setSavedLinks(data.items);
          setLinksLoaded(true);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      cancelled = true;
    };
  }, [lockedPublicShare, project.slug]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [onClose]);

  function flashStatus(message: string, kind: string | null = null) {
    setCopiedKind(kind);
    setStatusMessage(message);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setCopiedKind(null);
      setStatusMessage("");
    }, 2600);
  }

  async function handleMintCustomLink() {
    if (lockedPublicShare || minting) return;
    setMinting(true);
    try {
      const expiresInDays =
        expiryPreset === "never" ? null : Number(expiryPreset);
      const res = await fetch("/api/sanal-tur/paylasim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectSlug: project.slug,
          scope,
          roomId: targetRoom?.id ?? null,
          lighting,
          note: noteDraft.trim(),
          expiresInDays,
          forceNew: true,
        }),
      });
      if (!res.ok) {
        flashStatus("Özel bağlantı oluşturulamadı.");
        return;
      }
      const data = (await res.json()) as { share?: ShareRecordDto };
      if (data.share) {
        setActiveShare(data.share);
        setSavedLinks((prev) => [
          data.share!,
          ...prev.filter((x) => x.token !== data.share!.token),
        ]);
        setOptionsOpen(false);
        flashStatus("Yeni misafir paylaşım bağlantısı hazırlandı.");
      }
    } catch {
      flashStatus("Bağlantı oluşturulurken hata oluştu.");
    } finally {
      setMinting(false);
    }
  }

  async function handleRevokeLink(token: string) {
    if (revokingToken) return;
    setRevokingToken(token);
    try {
      const res = await fetch(
        `/api/sanal-tur/paylasim/${encodeURIComponent(token)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        flashStatus("Bağlantı iptal edilemedi.");
        return;
      }
      setSavedLinks((prev) => prev.filter((item) => item.token !== token));
      for (const [k, v] of tokenCacheRef.current.entries()) {
        if (v.token === token) tokenCacheRef.current.delete(k);
      }
      if (activeShare?.token === token) {
        setActiveShare(null);
      }
      flashStatus("Paylaşım bağlantısı iptal edildi.");
    } catch {
      flashStatus("İptal işlemi tamamlanamadı.");
    } finally {
      setRevokingToken(null);
    }
  }

  async function handleCopyUrl() {
    const ok = await copyTextSafely(bundle.url);
    if (ok) {
      flashStatus("Kısa paylaşım bağlantısı panoya kopyalandı.", "url");
    } else {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
      flashStatus("Bağlantı seçildi — Ctrl+C ile kopyalayabilirsiniz.");
    }
  }

  async function handleCopyText() {
    const ok = await copyTextSafely(bundle.shareText);
    if (ok) {
      flashStatus("Paylaşım metni ve bağlantı panoya kopyalandı.", "text");
    } else {
      flashStatus("Metin kopyalanamadı, lütfen bağlantıyı kopyalayın.");
    }
  }

  function handleDownloadQrSvg() {
    const blob = new Blob([qrSvg], { type: "image/svg+xml;charset=utf-8" });
    triggerBlobDownload(blob, `${bundle.fileStem}-qr.svg`);
    flashStatus("Vektör QR kodu (SVG) indirildi.");
  }

  async function handleDownloadPresentationCard() {
    if (exportingCard) return;
    setExportingCard(true);
    try {
      const pngBlob = await renderArchitecturalQrCardPng({
        url: bundle.url,
        projectTitle: project.title,
        subtitle: bundle.subtitle,
        shortUrl: bundle.shortUrl,
        previewImageSrc: bundle.previewImage,
        brandLabel: `${SITE_BRAND_NAME} · 3B Sanal Tur`,
        note: activeNote,
      });
      triggerBlobDownload(pngBlob, `${bundle.fileStem}-sunum-karti.png`);
      flashStatus("Baskıya hazır QR sunum kartı (PNG) indirildi.");
    } catch {
      flashStatus("Sunum kartı oluşturulamadı, SVG QR indirebilirsiniz.");
    } finally {
      setExportingCard(false);
    }
  }

  async function handleNativeShare() {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: bundle.title,
        text: activeNote || `${bundle.metaLine} — 3B Sanal Tur`,
        url: bundle.url,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      void handleCopyUrl();
    }
  }

  const content = (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-share-modal-title"
        data-testid="tour-share-modal"
      >
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <h2 id="tour-share-modal-title" className={styles.title}>
              Paylaş ve QR Kod
            </h2>
            <p className={styles.meta}>
              <span>{project.title}</span>
              <span className={styles.metaDot} aria-hidden="true">
                ·
              </span>
              <span>{bundle.subtitle}</span>
              <span className={styles.metaDot} aria-hidden="true">
                ·
              </span>
              <span>Giriş gerektirmez</span>
            </p>
          </div>
          <div className={styles.headerActions}>
            {!lockedPublicShare && (
              <div
                className={`${styles.segmented} ${styles.segmentedCompact}`}
                role="tablist"
                aria-label="Paylaşım sekmeleri"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "share"}
                  className={`${styles.segmentBtn} ${tab === "share" ? styles.segmentBtnActive : ""}`}
                  onClick={() => setTab("share")}
                >
                  Paylaş
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "links"}
                  className={`${styles.segmentBtn} ${tab === "links" ? styles.segmentBtnActive : ""}`}
                  onClick={() => {
                    setTab("links");
                    void loadSavedLinks();
                  }}
                >
                  Bağlantılar{savedLinks.length > 0 ? ` (${savedLinks.length})` : ""}
                </button>
              </div>
            )}
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              aria-label="Paylaşım penceresini kapat"
            >
              <X size={19} strokeWidth={1.8} />
            </button>
          </div>
        </div>

        {tab === "share" ? (
          <div className={styles.grid}>
            {/* Left: Scannable Vector QR & Architectural Exports */}
            <div className={styles.qrColumn}>
              <div className={styles.qrCard}>
                <div
                  className={styles.qrSvgWrap}
                  data-testid="share-qr-svg"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
                <p className={styles.qrCaption}>
                  Telefon kamerasıyla okutup giriş yapmadan açın
                </p>
              </div>

              <div className={styles.exportRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={handleDownloadQrSvg}
                  title="Pafta ve baskı için vektör SVG QR kodu indir"
                >
                  <Download size={15} strokeWidth={1.8} />
                  QR (SVG)
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => void handleDownloadPresentationCard()}
                  disabled={exportingCard}
                  title="Fotoğraflı ve QR kodlu sunum kartı (PNG) indir"
                >
                  <ImageDown size={15} strokeWidth={1.8} />
                  {exportingCard ? "Hazırlanıyor…" : "Sunum Kartı"}
                </button>
              </div>

              <div className={styles.previewStrip}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={bundle.previewImage}
                  alt={bundle.metaLine}
                  className={styles.previewThumb}
                  referrerPolicy="no-referrer"
                />
                <div className={styles.previewInfo}>
                  <span className={styles.previewTitle}>{bundle.subtitle}</span>
                  <span className={styles.previewHint}>
                    {activeShare?.expiresAt
                      ? formatExpiryLabel(activeShare.expiresAt)
                      : "Sosyal medya kartı önizlemesi"}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Scope, Lighting, Copy Link & Social Channels */}
            <div className={styles.controlsColumn}>
              {currentRoom && !lockedPublicShare && (
                <div className={styles.section}>
                  <div className={styles.sectionRow}>
                    <span className={styles.label}>Paylaşım kapsamı</span>
                    {scope !== "project" && (
                      <div
                        className={`${styles.segmented} ${styles.segmentedCompact}`}
                        role="group"
                        aria-label="Açılış ışığı"
                      >
                        <button
                          type="button"
                          className={`${styles.segmentBtn} ${lighting === "day" ? styles.segmentBtnActive : ""}`}
                          aria-pressed={lighting === "day"}
                          onClick={() => setLighting("day")}
                        >
                          <Sun
                            size={13}
                            strokeWidth={1.9}
                            style={{ display: "inline", marginRight: 5, verticalAlign: "-2px" }}
                          />
                          Gündüz
                        </button>
                        <button
                          type="button"
                          className={`${styles.segmentBtn} ${lighting === "night" ? styles.segmentBtnActive : ""}`}
                          aria-pressed={lighting === "night"}
                          onClick={() => setLighting("night")}
                        >
                          <Moon
                            size={13}
                            strokeWidth={1.9}
                            style={{ display: "inline", marginRight: 5, verticalAlign: "-2px" }}
                          />
                          Akşam
                        </button>
                      </div>
                    )}
                  </div>

                  <div
                    className={styles.segmented}
                    role="group"
                    aria-label="Paylaşım kapsamı"
                  >
                    <button
                      type="button"
                      className={`${styles.segmentBtn} ${scope === "room" ? styles.segmentBtnActive : ""}`}
                      aria-pressed={scope === "room"}
                      onClick={() => setScope("room")}
                    >
                      Bu oda
                    </button>
                    <button
                      type="button"
                      className={`${styles.segmentBtn} ${scope === "unit" ? styles.segmentBtnActive : ""}`}
                      aria-pressed={scope === "unit"}
                      onClick={() => setScope("unit")}
                    >
                      Bu daire
                    </button>
                    <button
                      type="button"
                      className={`${styles.segmentBtn} ${scope === "project" ? styles.segmentBtnActive : ""}`}
                      aria-pressed={scope === "project"}
                      onClick={() => setScope("project")}
                    >
                      Proje vitrini
                    </button>
                  </div>
                </div>
              )}

              <div className={styles.section}>
                <div className={styles.sectionRow}>
                  <label htmlFor="tour-share-url-input" className={styles.label}>
                    {activeShare ? "Kısa misafir bağlantısı" : "Doğrudan bağlantı"}
                  </label>
                  {minting && (
                    <span className={styles.subtleTag}>Hazırlanıyor…</span>
                  )}
                </div>
                <div className={styles.urlBox}>
                  <input
                    id="tour-share-url-input"
                    ref={urlInputRef}
                    type="text"
                    readOnly
                    value={bundle.url}
                    data-testid="share-url-input"
                    className={styles.urlInput}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => void handleCopyUrl()}
                  >
                    {copiedKind === "url" ? (
                      <>
                        <Check size={16} strokeWidth={2.2} />
                        Kopyalandı
                      </>
                    ) : (
                      <>
                        <Copy size={15} strokeWidth={1.9} />
                        Kopyala
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.section}>
                <span className={styles.label}>Sosyal medya ve mesajlaşma</span>
                <div className={styles.channelsGrid}>
                  {bundle.channels.map((ch) => (
                    <a
                      key={ch.id}
                      href={ch.href}
                      target={ch.external ? "_blank" : undefined}
                      rel={ch.external ? "noopener noreferrer" : undefined}
                      className={styles.channelLink}
                      data-testid={`share-channel-${ch.id}`}
                    >
                      <span className={styles.channelIcon}>
                        <ChannelIcon id={ch.id} />
                      </span>
                      <span>{ch.label}</span>
                    </a>
                  ))}
                </div>
              </div>

              <div className={styles.utilityRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => void handleCopyText()}
                >
                  {copiedKind === "text" ? (
                    <Check size={14} strokeWidth={2.2} />
                  ) : (
                    <FileText size={14} strokeWidth={1.8} />
                  )}
                  {copiedKind === "text" ? "Metin kopyalandı" : "Hazır metni kopyala"}
                </button>

                {canNativeShare && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => void handleNativeShare()}
                  >
                    <Share2 size={14} strokeWidth={1.8} />
                    Cihazla paylaş
                  </button>
                )}

                {!lockedPublicShare && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    aria-expanded={optionsOpen}
                    onClick={() => setOptionsOpen((v) => !v)}
                  >
                    <SlidersHorizontal size={14} strokeWidth={1.8} />
                    Süre ve not
                    <ChevronDown
                      size={14}
                      strokeWidth={1.8}
                      style={{
                        transform: optionsOpen ? "rotate(180deg)" : "none",
                        transition: "transform 150ms ease",
                      }}
                    />
                  </button>
                )}
              </div>

              {optionsOpen && !lockedPublicShare && (
                <div className={styles.customBox} data-testid="share-custom-options">
                  <div className={styles.section}>
                    <span className={styles.label}>Geçerlilik süresi</span>
                    <div
                      className={styles.segmented}
                      role="group"
                      aria-label="Geçerlilik süresi"
                    >
                      {(
                        [
                          ["never", "Süresiz"],
                          ["7", "7 gün"],
                          ["30", "30 gün"],
                          ["90", "90 gün"],
                        ] as const
                      ).map(([val, text]) => (
                        <button
                          key={val}
                          type="button"
                          className={`${styles.segmentBtn} ${expiryPreset === val ? styles.segmentBtnActive : ""}`}
                          aria-pressed={expiryPreset === val}
                          onClick={() => setExpiryPreset(val)}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={styles.section}>
                    <label htmlFor="share-note-input" className={styles.label}>
                      Sunum notu (isteğe bağlı — QR kartında ve turda görünür)
                    </label>
                    <input
                      id="share-note-input"
                      type="text"
                      maxLength={120}
                      placeholder="Örn. Sayın Ahmet Bey için Daire 10 sunumu"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      className={styles.urlInput}
                      style={{ fontFamily: "inherit" }}
                    />
                  </div>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={minting}
                    onClick={() => void handleMintCustomLink()}
                  >
                    <Link2 size={15} strokeWidth={2} />
                    Özel bağlantı oluştur
                  </button>
                </div>
              )}

              <p className={styles.statusMessage} role="status" aria-live="polite">
                {statusMessage}
              </p>
            </div>
          </div>
        ) : (
          <div className={styles.linksPanel} data-testid="share-links-panel">
            {savedLinks.length === 0 ? (
              <p className={styles.emptyLinks}>
                {linksLoaded
                  ? "Bu proje için henüz aktif paylaşım bağlantısı bulunmuyor."
                  : "Paylaşım bağlantıları yükleniyor…"}
              </p>
            ) : (
              <div className={styles.linksList}>
                {savedLinks.map((item) => {
                  const itemUrl = `${origin ?? "https://muhendislik-site.vercel.app"}/t/${item.token}`;
                  return (
                    <div key={item.token} className={styles.linkRow}>
                      <div className={styles.linkRowInfo}>
                        <div className={styles.linkRowTitle}>
                          <span>{describeRecordTarget(project, item)}</span>
                          <span className={styles.metaDot} aria-hidden="true">
                            ·
                          </span>
                          <span>{item.lighting === "night" ? "Akşam" : "Gündüz"}</span>
                          <span className={styles.metaDot} aria-hidden="true">
                            ·
                          </span>
                          <span>{formatExpiryLabel(item.expiresAt)}</span>
                        </div>
                        {item.note && (
                          <p className={styles.linkRowNote}>{item.note}</p>
                        )}
                        <div className={styles.linkRowMeta}>
                          <code>/t/{item.token}</code>
                          <span className={styles.viewCount}>
                            <Eye size={13} strokeWidth={1.8} />
                            {item.viewCount} görüntülenme
                          </span>
                        </div>
                      </div>
                      <div className={styles.linkRowActions}>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={async () => {
                            const ok = await copyTextSafely(itemUrl);
                            if (ok) flashStatus("Bağlantı kopyalandı.", item.token);
                          }}
                        >
                          {copiedKind === item.token ? (
                            <Check size={14} strokeWidth={2.2} />
                          ) : (
                            <Copy size={14} strokeWidth={1.8} />
                          )}
                          Kopyala
                        </button>
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          disabled={revokingToken === item.token}
                          aria-label={`${item.token} bağlantısını iptal et`}
                          onClick={() => void handleRevokeLink(item.token)}
                        >
                          <Trash2 size={14} strokeWidth={1.8} />
                          İptal et
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className={styles.statusMessage} role="status" aria-live="polite">
              {statusMessage}
            </p>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}
