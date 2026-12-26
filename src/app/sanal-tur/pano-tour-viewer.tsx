"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  Compass,
  Film,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  Share2,
} from "lucide-react";
import type { CatalogRoom, TourProject } from "@/lib/sanal-tur/catalog";
import { formatTourUnitName } from "@/lib/sanal-tur/tour-pack";
import {
  formatAzimuthDegrees,
  orderUnitRoomsForStrip,
  type RenderLookPreset,
} from "@/lib/sanal-tur/pano-walk";
import { PanoWalkOverlay } from "./pano-walk-overlay";
import { SahnePlanSvg } from "./sahne/plan-svg";
import { TourShareModal } from "./share-modal";

type PanoViewerTab = "walk" | "plan" | "exterior" | "video";

export function PanoTourViewer({
  project,
  initialUnit,
  initialRoomId,
  backHref = "/sanal-tur",
}: {
  project: TourProject;
  initialUnit?: number;
  initialRoomId?: number;
  backHref?: string;
}) {
  const defaultRoom = useMemo(() => {
    if (initialRoomId != null) {
      const exact = project.rooms.find((r) => r.id === initialRoomId);
      if (exact) return exact;
    }
    const targetUnit = initialUnit ?? project.defaultUnit;
    const unitRooms = orderUnitRoomsForStrip(project.rooms, targetUnit);
    return unitRooms[0] ?? project.rooms[0];
  }, [project.rooms, project.defaultUnit, initialUnit, initialRoomId]);

  const [activeTab, setActiveTab] = useState<PanoViewerTab>("walk");
  const [currentRoom, setCurrentRoom] = useState<CatalogRoom>(defaultRoom);
  const [renderLook, setRenderLook] = useState<RenderLookPreset>("render");
  const [night, setNight] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Exterior 360° turntable state
  const exteriorFrames = project.exterior?.frames ?? [];
  const [frameIdx, setFrameIdx] = useState(0);
  const [autoSpin, setAutoSpin] = useState(false);
  const dragExtRef = useRef<{ active: boolean; startX: number; startIdx: number }>({
    active: false,
    startX: 0,
    startIdx: 0,
  });

  useEffect(() => {
    if (!autoSpin || activeTab !== "exterior" || exteriorFrames.length <= 1) return;
    const timer = window.setInterval(() => {
      setFrameIdx((idx) => (idx + 1) % exteriorFrames.length);
    }, 110);
    return () => window.clearInterval(timer);
  }, [autoSpin, activeTab, exteriorFrames.length]);

  const handleExtPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (exteriorFrames.length <= 1) return;
      setAutoSpin(false);
      e.currentTarget.setPointerCapture(e.pointerId);
      dragExtRef.current = { active: true, startX: e.clientX, startIdx: frameIdx };
    },
    [exteriorFrames.length, frameIdx],
  );

  const handleExtPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragExtRef.current;
      if (!d.active || exteriorFrames.length <= 1) return;
      const deltaFrames = Math.round((e.clientX - d.startX) / 14);
      const len = exteriorFrames.length;
      const next = (((d.startIdx + deltaFrames) % len) + len) % len;
      setFrameIdx(next);
    },
    [exteriorFrames.length],
  );

  const handleExtPointerUp = useCallback(() => {
    dragExtRef.current.active = false;
  }, []);

  const unitRooms = useMemo(
    () => orderUnitRoomsForStrip(project.rooms, currentRoom.unit),
    [project.rooms, currentRoom.unit],
  );

  const totalUnitArea = useMemo(
    () => unitRooms.reduce((sum, r) => sum + r.area, 0),
    [unitRooms],
  );

  const extAzimuthRad =
    exteriorFrames.length > 0
      ? (frameIdx / exteriorFrames.length) * Math.PI * 2
      : 0;

  return (
    <div className="fixed inset-0 flex flex-col bg-[#141210] text-[#f6f2eb] select-none">
      {/* Unified Architectural Top Header */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#181613] px-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={backHref}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-xs font-medium text-[#f6f2eb] hover:border-[#e2c185]/60 transition-colors"
          >
            <ArrowLeft size={14} />
            <span className="hidden sm:inline">Projeler</span>
          </Link>
          <div className="truncate">
            <div className="truncate font-serif text-base leading-tight text-[#fbf8f2]">
              {project.title}
            </div>
            <div className="truncate text-[11px] text-[#f6f2eb]/60">
              {project.floorLabel} · {formatTourUnitName(currentRoom.unit, project.unitLabels)}
            </div>
          </div>
        </div>

        {/* Center Navigation Tabs */}
        <nav className="flex items-center gap-1 rounded-full border border-white/12 bg-black/35 p-1">
          {project.exterior && (
            <button
              type="button"
              onClick={() => setActiveTab("exterior")}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                activeTab === "exterior"
                  ? "bg-[#f5efe5] text-[#181512]"
                  : "text-[#f6f2eb]/75 hover:text-white"
              }`}
            >
              <Building2 size={13} />
              <span>Dış Cephe</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("walk")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
              activeTab === "walk"
                ? "bg-[#f5efe5] text-[#181512]"
                : "text-[#f6f2eb]/75 hover:text-white"
            }`}
          >
            <Compass size={13} />
            <span>Daireyi Gez</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("plan")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
              activeTab === "plan"
                ? "bg-[#f5efe5] text-[#181512]"
                : "text-[#f6f2eb]/75 hover:text-white"
            }`}
          >
            <MapIcon size={13} />
            <span>Kat Planı</span>
          </button>
          {project.promoVideo && (
            <button
              type="button"
              onClick={() => setActiveTab("video")}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                activeTab === "video"
                  ? "bg-[#f5efe5] text-[#181512]"
                  : "text-[#f6f2eb]/75 hover:text-white"
              }`}
            >
              <Film size={13} />
              <span>Tanıtım Filmi</span>
            </button>
          )}
        </nav>

        <div className="flex items-center gap-2">
          {project.capabilities.shareQr && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-xs font-medium text-[#f6f2eb] hover:border-[#e2c185]/60 transition-colors"
            >
              <Share2 size={13} />
              <span className="hidden sm:inline">Paylaş</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="relative flex-1 min-h-0 overflow-hidden">
        {activeTab === "walk" && (
          <PanoWalkOverlay
            inline
            project={project}
            currentRoom={currentRoom}
            renderLook={renderLook}
            onChangeRenderLook={setRenderLook}
            night={night}
            onToggleNight={
              project.panoramas?.some((p) => p.nightSrc)
                ? () => setNight((v) => !v)
                : undefined
            }
            onSelectRoom={(room) => setCurrentRoom(room)}
            onOpenFullPlan={() => setActiveTab("plan")}
          />
        )}

        {activeTab === "plan" && (
          <div className="grid h-full w-full grid-cols-1 lg:grid-cols-[1fr_340px] bg-[#f6f2eb] text-[#1c1915]">
            <div className="relative flex items-center justify-center p-6 overflow-hidden">
              <div className="w-full max-w-3xl">
                <SahnePlanSvg
                  project={project}
                  unit={currentRoom.unit}
                  room={currentRoom}
                  interactive
                  onSelectUnit={(u) => {
                    const first = orderUnitRoomsForStrip(project.rooms, u)[0];
                    if (first) setCurrentRoom(first);
                  }}
                />
              </div>
            </div>
            <aside className="flex flex-col border-t lg:border-t-0 lg:border-l border-[#1c1915]/10 bg-[#fbf8f2] p-5 overflow-y-auto">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8c6b32]">
                {formatTourUnitName(currentRoom.unit, project.unitLabels)}
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <h2 className="font-serif text-2xl text-[#1c1915]">Oda Alanları</h2>
                <span className="text-sm font-medium tabular-nums text-[#1c1915]/70">
                  {totalUnitArea.toLocaleString("tr-TR", {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}{" "}
                  m²
                </span>
              </div>
              <div className="mt-4 flex flex-col divide-y divide-[#1c1915]/10">
                {unitRooms.map((r) => {
                  const isActive = r.id === currentRoom.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setCurrentRoom(r);
                        setActiveTab("walk");
                      }}
                      className={`flex items-center justify-between py-2.5 px-2 text-left text-sm transition-colors rounded ${
                        isActive
                          ? "bg-[#e2c185]/25 font-semibold text-[#181512]"
                          : "hover:bg-[#1c1915]/5 text-[#1c1915]/85"
                      }`}
                    >
                      <span>{r.label}</span>
                      <span className="tabular-nums text-xs text-[#1c1915]/65">
                        {r.area.toLocaleString("tr-TR", {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}{" "}
                        m²
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>
        )}

        {activeTab === "exterior" && project.exterior && (
          <div
            className="relative flex h-full w-full items-center justify-center bg-[#f6f2eb] text-[#1c1915] cursor-grab active:cursor-grabbing"
            onPointerDown={handleExtPointerDown}
            onPointerMove={handleExtPointerMove}
            onPointerUp={handleExtPointerUp}
            onPointerCancel={handleExtPointerUp}
          >
            {exteriorFrames[frameIdx] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={exteriorFrames[frameIdx]}
                alt={`${project.title} dış cephe`}
                draggable={false}
                className="max-h-full max-w-full object-contain pointer-events-none"
              />
            )}

            <div className="absolute top-4 right-4 flex items-center gap-2 rounded-full border border-[#1c1915]/12 bg-[#fbf8f2]/95 px-3.5 py-1.5 text-xs font-semibold tabular-nums shadow-sm">
              <span>{formatAzimuthDegrees(extAzimuthRad)}</span>
            </div>

            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap items-center gap-2 rounded-full border border-[#1c1915]/12 bg-[#fbf8f2]/95 px-3 py-1.5 shadow-md">
              <button
                type="button"
                onClick={() => setFrameIdx(0)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[#1c1915]/8"
              >
                <RotateCcw size={13} />
                <span>İlk açı</span>
              </button>
              {exteriorFrames.length > 1 && (
                <button
                  type="button"
                  onClick={() => setAutoSpin((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-[#1c1915]/8"
                >
                  {autoSpin ? <Pause size={13} /> : <Play size={13} />}
                  <span>{autoSpin ? "Durdur" : "Döndür"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab("walk")}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#1c1915] px-4 text-xs font-medium text-[#fbf8f2] hover:bg-[#2f2a24]"
              >
                <span>
                  {project.exterior.badgeLabel
                    ? `${project.exterior.badgeLabel} · İçine Gir →`
                    : "Dairenin İçine Gir →"}
                </span>
              </button>
            </div>
          </div>
        )}

        {activeTab === "video" && project.promoVideo && (
          <div className="flex h-full w-full items-center justify-center bg-[#0f0d0b] p-6">
            <video
              src={project.promoVideo.src}
              poster={project.promoVideo.poster}
              controls
              playsInline
              className="max-h-full max-w-5xl rounded-2xl border border-white/10 shadow-2xl"
            />
          </div>
        )}
      </main>

      {shareOpen && (
        <TourShareModal
          project={project}
          currentRoom={currentRoom}
          initialScope="room"
          initialLighting={night ? "night" : "day"}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
