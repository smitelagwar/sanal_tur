"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Contrast,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Sun,
} from "lucide-react";
import {
  unitDisplayName,
  type CatalogRoom,
  type TourProject,
} from "@/lib/sanal-tur/catalog";
import {
  buildDollhouseUnitPins,
  DOLLHOUSE_DEFAULT_CUT_HEIGHT,
  DOLLHOUSE_MAX_CUT_HEIGHT,
  DOLLHOUSE_MIN_CUT_HEIGHT,
  type DollhousePreset,
  type DollhouseScope,
} from "@/lib/sanal-tur/dollhouse-cinema";
import { orderUnitRoomsForStrip } from "@/lib/sanal-tur/pano-walk";
import {
  createDollhouseEngine,
  type DollhouseEngineHandle,
  type DollhousePinProjection,
  type DollhouseStudioTheme,
} from "./dollhouse-engine";
import styles from "./dollhouse.module.css";

export function DollhouseOverlay({
  project,
  currentRoom,
  night,
  onToggleNight,
  onEnterRoom,
  onStartCinema,
  onClose,
}: {
  project: TourProject;
  currentRoom: CatalogRoom;
  night: boolean;
  onToggleNight: () => void;
  onEnterRoom: (room: CatalogRoom) => void;
  onStartCinema: (scope: DollhouseScope, unit: number) => void;
  onClose: () => void;
}) {
  const hasMultipleUnits = project.units.length > 1;
  const [scope, setScope] = useState<DollhouseScope>("unit");
  const [focusedUnit, setFocusedUnit] = useState<number>(currentRoom.unit);
  const [focusedRoomId, setFocusedRoomId] = useState<number | null>(null);
  const [preset, setPreset] = useState<DollhousePreset>("isometric");
  const [studioTheme, setStudioTheme] = useState<DollhouseStudioTheme>("dark");
  const [autoRotate, setAutoRotate] = useState(false);
  const [cutHeight, setCutHeight] = useState<number>(
    DOLLHOUSE_DEFAULT_CUT_HEIGHT,
  );
  const [loadingZones, setLoadingZones] = useState(false);
  const [loadedZoneCount, setLoadedZoneCount] = useState(0);
  const [showWhisper, setShowWhisper] = useState(true);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DollhouseEngineHandle | null>(null);
  const pinElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const azimuthRef = useRef<HTMLSpanElement | null>(null);
  const onEnterRoomRef = useRef(onEnterRoom);

  useEffect(() => {
    onEnterRoomRef.current = onEnterRoom;
  }, [onEnterRoom]);

  const unitPins = useMemo(
    () => buildDollhouseUnitPins(project.rooms, project.unitLabels),
    [project.rooms, project.unitLabels],
  );

  const visibleRooms = useMemo(() => {
    if (scope === "floor") return [];
    return orderUnitRoomsForStrip(project.rooms, focusedUnit);
  }, [project.rooms, scope, focusedUnit]);

  const focusedRoom = useMemo(() => {
    if (focusedRoomId == null) return null;
    return visibleRooms.find((r) => r.id === focusedRoomId) ?? null;
  }, [visibleRooms, focusedRoomId]);

  const handleSelectRoom = (room: CatalogRoom) => {
    const engine = engineRef.current;
    if (!engine) {
      onEnterRoomRef.current(room);
      return;
    }
    engine.diveToRoom(room, () => {
      onEnterRoomRef.current(room);
    });
  };

  const handleFocusRoom = (room: CatalogRoom | null) => {
    setShowWhisper(false);
    setFocusedRoomId(room ? room.id : null);
    engineRef.current?.focusRoom(room);
  };

  const handleSelectUnit = (unit: number) => {
    setFocusedUnit(unit);
    setFocusedRoomId(null);
    setScope("unit");
    engineRef.current?.setScope("unit", unit);
  };

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const canvas = document.createElement("canvas");
    canvas.className = styles.canvas;
    canvas.setAttribute("aria-label", "3B Kuşbakışı Maket sahnesi");
    host.replaceChildren(canvas);

    const handlePins = (projections: DollhousePinProjection[]) => {
      for (const p of projections) {
        const el = pinElsRef.current.get(p.key);
        if (!el) continue;
        if (!p.visible) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
        } else {
          el.style.opacity = "1";
          el.style.pointerEvents = "auto";
          el.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y)}px, 0) translate(-50%, -50%)`;
        }
      }
    };

    const engine = createDollhouseEngine({
      canvas,
      rooms: project.rooms,
      units: project.units,
      unitLabels: project.unitLabels,
      initialUnit: currentRoom.unit,
      currentRoomId: currentRoom.id,
      initialScope: "unit",
      initialStudioTheme: "dark",
      night,
      onPinPositions: handlePins,
      onFloorClickRoom: (room) => {
        engine.diveToRoom(room, () => onEnterRoomRef.current(room));
      },
      onFloorClickUnit: (unit) => {
        setFocusedUnit(unit);
        setFocusedRoomId(null);
        setScope("unit");
        engine.setScope("unit", unit);
      },
      onInteract: () => setShowWhisper(false),
      onAzimuthChange: (degStr) => {
        if (azimuthRef.current) {
          azimuthRef.current.textContent = degStr;
        }
      },
      onAutoRotateChange: setAutoRotate,
      onLoadUnitsState: setLoadingZones,
      onZoneCount: setLoadedZoneCount,
    });

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
      canvas.remove();
    };
    // Mount once per dollhouse open; dynamic props update via methods below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.slug]);

  useEffect(() => {
    engineRef.current?.setNight(night);
  }, [night]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const portalTarget = typeof document !== "undefined" ? document.body : null;
  if (!portalTarget) return null;

  const scopeLabel =
    scope === "floor"
      ? `${project.floorLabel} · Tüm Kat`
      : unitDisplayName(focusedUnit, project.unitLabels);

  const effectiveStudio = night ? "dark" : studioTheme;

  return createPortal(
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="3B Kuşbakışı Maket"
      data-testid="dollhouse-overlay"
      data-scope={scope}
      data-preset={preset}
      data-studio={effectiveStudio}
      data-zones={loadedZoneCount}
    >
      <div ref={canvasHostRef} className={styles.canvas} />

      {/* Interactive 3D-projected room / unit labels */}
      <div className={styles.pinLayer}>
        {scope === "floor" && hasMultipleUnits
          ? unitPins.map((u) => (
              <button
                key={`unit-${u.unit}`}
                type="button"
                data-testid={`dollhouse-unit-pin-${u.unit}`}
                ref={(el) => {
                  const k = `unit-${u.unit}`;
                  if (el) pinElsRef.current.set(k, el);
                  else pinElsRef.current.delete(k);
                }}
                className={`${styles.pinBtn} ${styles.pinUnit} ${
                  u.unit === focusedUnit ? styles.pinCurrent : ""
                }`}
                style={{ opacity: 0 }}
                onClick={() => handleSelectUnit(u.unit)}
              >
                <span>{u.label}</span>
                <span className={styles.pinArea}>
                  {u.totalArea.toLocaleString("tr-TR", {
                    maximumFractionDigits: 0,
                  })}{" "}
                  m²
                </span>
              </button>
            ))
          : visibleRooms.map((r) => (
              <button
                key={`room-${r.id}`}
                type="button"
                data-testid={`dollhouse-room-pin-${r.id}`}
                ref={(el) => {
                  const k = `room-${r.id}`;
                  if (el) pinElsRef.current.set(k, el);
                  else pinElsRef.current.delete(k);
                }}
                className={`${styles.pinBtn} ${
                  r.id === (focusedRoomId ?? currentRoom.id)
                    ? styles.pinCurrent
                    : ""
                }`}
                style={{ opacity: 0 }}
                onClick={() => handleSelectRoom(r)}
                title={`${r.label} içine gir`}
              >
                <span>{r.label}</span>
                <span className={styles.pinArea}>
                  {r.area.toLocaleString("tr-TR", {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}{" "}
                  m²
                </span>
              </button>
            ))}
      </div>

      {/* Minimal Top Bar */}
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
          <button
            type="button"
            className={styles.backBtn}
            data-testid="dollhouse-close-btn"
            onClick={onClose}
          >
            <ArrowLeft size={16} />
            <span>İçe Dön</span>
          </button>
          <div className={styles.titleBlock}>
            <span className={styles.titleMain}>{project.title}</span>
            <span className={styles.titleMeta}>
              · {scopeLabel} · 3B Maket
            </span>
          </div>
        </div>

        <div className={styles.topRight}>
          {loadingZones && (
            <span className={styles.loadingNote} role="status">
              Kat yükleniyor…
            </span>
          )}
          <span
            ref={azimuthRef}
            className={styles.azimuthBadge}
            data-testid="dollhouse-azimuth"
            title="Maket bakış açısı"
          >
            321°
          </span>
          <button
            type="button"
            className={`${styles.studioBtn} ${autoRotate ? styles.studioBtnActive : ""}`}
            data-testid="dollhouse-autorotate-btn"
            onClick={() => engineRef.current?.setAutoRotate(!autoRotate)}
            title={autoRotate ? "Döndürmeyi durdur" : "360° yavaş döndür"}
          >
            {autoRotate ? <Pause size={14} /> : <RotateCw size={14} />}
            <span>{autoRotate ? "Durdur" : "Döndür"}</span>
          </button>
          {!night && (
            <button
              type="button"
              className={`${styles.studioBtn} ${studioTheme === "light" ? styles.studioBtnActive : ""}`}
              data-testid="dollhouse-studio-toggle"
              onClick={() => {
                const next = studioTheme === "dark" ? "light" : "dark";
                setStudioTheme(next);
                engineRef.current?.setStudioTheme(next);
              }}
              title="Açık mimari stüdyo / Koyu stüdyo"
            >
              <Contrast size={14} />
              <span>{studioTheme === "light" ? "Koyu Zemin" : "Açık Stüdyo"}</span>
            </button>
          )}
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={night ? "Gündüz ışığına geç" : "Akşam ışığına geç"}
            title={night ? "Gündüz" : "Akşam"}
            onClick={onToggleNight}
          >
            {night ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </div>

      {showWhisper && (
        <div className={styles.whisper} aria-hidden="true">
          {scope === "floor"
            ? "Döndürmek için sürükleyin · Yakınlaşmak için bir daire seçin"
            : "Döndürmek için sürükleyin · Aşağıdan bir odaya odaklanın veya içine girin"}
        </div>
      )}

      {/* Unified Compact Bottom Dock + Per-Room Focus Strip */}
      <div className={styles.dockWrap}>
        {scope === "unit" && visibleRooms.length > 1 && (
          <div className={styles.roomFocusRow} data-testid="dollhouse-room-strip">
            <div className={styles.roomFocusStrip} role="tablist" aria-label="Oda oda odaklan">
              <button
                type="button"
                role="tab"
                aria-selected={focusedRoomId === null}
                className={`${styles.roomFocusChip} ${
                  focusedRoomId === null ? styles.roomFocusChipActive : ""
                }`}
                data-testid="dollhouse-focus-all"
                onClick={() => handleFocusRoom(null)}
              >
                Daire
              </button>
              {visibleRooms.map((r) => {
                const isFocused = focusedRoomId === r.id;
                return (
                  <button
                    key={`focus-${r.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isFocused}
                    className={`${styles.roomFocusChip} ${
                      isFocused ? styles.roomFocusChipActive : ""
                    }`}
                    data-testid={`dollhouse-focus-room-${r.id}`}
                    onClick={() => handleFocusRoom(r)}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>

            {focusedRoom && (
              <button
                type="button"
                className={styles.enterRoomCta}
                data-testid="dollhouse-enter-focused-btn"
                onClick={() => handleSelectRoom(focusedRoom)}
              >
                <span>{focusedRoom.label} İçine Gir</span>
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        )}

        <div className={styles.dock}>
          {hasMultipleUnits && (
            <>
              <div className={styles.segGroup} role="group" aria-label="Maket kapsamı">
                <button
                  type="button"
                  data-testid="dollhouse-scope-unit"
                  className={`${styles.segBtn} ${
                    scope === "unit" ? styles.segBtnActive : ""
                  }`}
                  onClick={() => {
                    setScope("unit");
                    setFocusedRoomId(null);
                    engineRef.current?.setScope("unit", focusedUnit);
                  }}
                >
                  Bu Daire
                </button>
                <button
                  type="button"
                  data-testid="dollhouse-scope-floor"
                  className={`${styles.segBtn} ${
                    scope === "floor" ? styles.segBtnActive : ""
                  }`}
                  onClick={() => {
                    setScope("floor");
                    setFocusedRoomId(null);
                    engineRef.current?.setScope("floor", focusedUnit);
                  }}
                >
                  Tüm Kat
                </button>
              </div>
              <span className={styles.divider} aria-hidden="true" />
            </>
          )}

          <div className={styles.segGroup} role="group" aria-label="Kamera açısı">
            <button
              type="button"
              data-testid="dollhouse-preset-isometric"
              className={`${styles.segBtn} ${
                preset === "isometric" ? styles.segBtnActive : ""
              }`}
              onClick={() => {
                setPreset("isometric");
                setFocusedRoomId(null);
                engineRef.current?.setPreset("isometric");
              }}
            >
              3B Maket
            </button>
            <button
              type="button"
              data-testid="dollhouse-preset-top"
              className={`${styles.segBtn} ${
                preset === "top" ? styles.segBtnActive : ""
              }`}
              onClick={() => {
                setPreset("top");
                setFocusedRoomId(null);
                engineRef.current?.setPreset("top");
              }}
            >
              Üstten
            </button>
            <button
              type="button"
              data-testid="dollhouse-preset-showcase"
              className={`${styles.segBtn} ${
                preset === "showcase" ? styles.segBtnActive : ""
              }`}
              onClick={() => {
                setPreset("showcase");
                setFocusedRoomId(null);
                engineRef.current?.setPreset("showcase");
              }}
            >
              Çapraz
            </button>
          </div>

          <span className={styles.divider} aria-hidden="true" />

          <label className={styles.cutControl} title="Duvar kesit yüksekliği">
            <span>Kesit</span>
            <input
              type="range"
              className={styles.cutSlider}
              min={DOLLHOUSE_MIN_CUT_HEIGHT}
              max={DOLLHOUSE_MAX_CUT_HEIGHT}
              step={0.05}
              value={cutHeight}
              aria-label="Duvar kesit yüksekliği"
              onChange={(e) => {
                const v = Number(e.target.value);
                setCutHeight(v);
                engineRef.current?.setCutHeight(v);
              }}
            />
            <span className={styles.cutValue}>
              {cutHeight.toLocaleString("tr-TR", {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
              m
            </span>
          </label>

          <div className={styles.iconGroup}>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label="Uzaklaş"
              title="Uzaklaş"
              onClick={() => engineRef.current?.zoomBy(1.18)}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label="Yakınlaş"
              title="Yakınlaş"
              onClick={() => engineRef.current?.zoomBy(0.84)}
            >
              <Plus size={15} />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label="Açıyı sıfırla"
              title="Açıyı sıfırla"
              onClick={() => {
                setFocusedRoomId(null);
                engineRef.current?.resetView();
              }}
            >
              <RotateCcw size={15} />
            </button>
          </div>

          <span className={styles.divider} aria-hidden="true" />

          <button
            type="button"
            className={styles.primaryBtn}
            data-testid="dollhouse-start-cinema-btn"
            onClick={() => onStartCinema(scope, focusedUnit)}
          >
            <Play size={14} />
            <span>Otomatik Tur</span>
          </button>
        </div>
      </div>
    </div>,
    portalTarget,
  );
}

