"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Box,
  ChevronLeft,
  ChevronRight,
  Moon,
  Pause,
  Play,
  Sun,
} from "lucide-react";
import type { CatalogRoom, TourProject } from "@/lib/sanal-tur/catalog";
import {
  buildPresentationRoute,
  computeRouteTotalDuration,
  evaluateCinematicStopPose,
  formatCinemaTime,
  type CinemaPoseSample,
  type CinemaSpeed,
  type CinemaStop,
  type DollhouseScope,
} from "@/lib/sanal-tur/dollhouse-cinema";
import styles from "./cinema.module.css";

const SPEEDS: readonly CinemaSpeed[] = [0.75, 1, 1.5];

export function CinemaOverlay({
  project,
  initialUnit,
  initialScope = "unit",
  night,
  onToggleNight,
  onGoToStop,
  onApplyPose,
  onOpenDollhouse,
  onClose,
}: {
  project: TourProject;
  initialUnit: number;
  initialScope?: DollhouseScope;
  night: boolean;
  onToggleNight: () => void;
  /** Called once whenever the presentation enters a new room stop */
  onGoToStop: (stop: CinemaStop) => void;
  /**
   * Called each animation frame while playing (or null when paused/exited so
   * the user regains free mouse/touch look inside the current room).
   */
  onApplyPose: (pose: CinemaPoseSample | null, stop: CinemaStop | null) => void;
  onOpenDollhouse: () => void;
  onClose: (finalRoom: CatalogRoom | null) => void;
}) {
  const hasMultipleUnits = project.units.length > 1;
  const [scope, setScope] = useState<DollhouseScope>(
    hasMultipleUnits ? initialScope : "unit",
  );
  const [speed, setSpeed] = useState<CinemaSpeed>(1);
  const [playing, setPlaying] = useState(true);
  const [pausedByUser, setPausedByUser] = useState(false);
  const [stopIndex, setStopIndex] = useState(0);
  const [elapsedDisplay, setElapsedDisplay] = useState(0);

  const stops = useMemo(
    () =>
      buildPresentationRoute({
        rooms: project.rooms,
        activeUnit: initialUnit,
        unitLabels: project.unitLabels,
        scope,
      }),
    [project.rooms, project.unitLabels, initialUnit, scope],
  );

  const totalDuration = useMemo(
    () => computeRouteTotalDuration(stops, speed),
    [stops, speed],
  );

  const safeIndex = stops.length > 0 ? Math.min(stopIndex, stops.length - 1) : 0;
  const currentStop = stops[safeIndex] ?? null;

  // Refs for 0-re-render 60fps animation updates
  const veilRef = useRef<HTMLDivElement | null>(null);
  const activeFillRef = useRef<HTMLDivElement | null>(null);
  const stopElapsedRef = useRef(0);
  const lastDisplaySecRef = useRef(-1);
  const lastLoadedStopIdRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(false);

  const onGoToStopRef = useRef(onGoToStop);
  const onApplyPoseRef = useRef(onApplyPose);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onGoToStopRef.current = onGoToStop;
  }, [onGoToStop]);

  useEffect(() => {
    onApplyPoseRef.current = onApplyPose;
  }, [onApplyPose]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const jumpToStop = useCallback(
    (nextIndex: number) => {
      if (stops.length === 0) return;
      const wrapped = ((nextIndex % stops.length) + stops.length) % stops.length;
      stopElapsedRef.current = 0;
      lastDisplaySecRef.current = -1;
      if (activeFillRef.current) {
        activeFillRef.current.style.transform = "scaleX(0)";
      }
      setStopIndex(wrapped);
    },
    [stops.length],
  );

  // Trigger room load whenever the active stop changes
  useEffect(() => {
    if (!currentStop) return;
    const stopKey = `${scope}:${currentStop.index}:${currentStop.room.id}`;
    if (lastLoadedStopIdRef.current !== stopKey) {
      lastLoadedStopIdRef.current = stopKey;
      stopElapsedRef.current = 0;
      onGoToStopRef.current(currentStop);
    }
  }, [currentStop, scope]);

  // Compute cumulative elapsed seconds up to the start of currentStop
  const elapsedBeforeCurrentStop = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < safeIndex; i++) {
      const s = stops[i];
      if (s) sum += Math.max(1.5, s.dwellSeconds / speed);
    }
    return sum;
  }, [stops, safeIndex, speed]);

  // Release camera override when paused or unmounted so the viewer stays responsive
  useEffect(() => {
    if (!playing) {
      if (veilRef.current) veilRef.current.style.opacity = "0";
      onApplyPoseRef.current(null, currentStop);
    }
  }, [playing, currentStop]);

  useEffect(() => {
    return () => {
      onApplyPoseRef.current(null, null);
    };
  }, []);

  // Main silky presentation loop with adaptive pacing for software WebGL / low-end GPUs
  useEffect(() => {
    if (!playing || !currentStop) return;

    let rafId = 0;
    let timerId = 0;
    let cancelled = false;
    let lastTs = performance.now();
    let slowFrames = 0;
    const stopDuration = Math.max(1.5, currentStop.dwellSeconds / speed);

    const scheduleNext = (frameMs: number) => {
      if (cancelled) return;
      if (frameMs > 52) slowFrames = Math.min(6, slowFrames + 1);
      else if (frameMs < 28 && slowFrames > 0) slowFrames -= 1;

      if (slowFrames >= 2) {
        timerId = window.setTimeout(() => {
          if (!cancelled) rafId = requestAnimationFrame(step);
        }, 90);
      } else {
        rafId = requestAnimationFrame(step);
      }
    };

    const step = (now: number) => {
      if (cancelled) return;
      const frameMs = Math.max(0, now - lastTs);
      // Clamp dt so tab switches or software WebGL frames never skip multiple stops
      const dt = Math.min(0.14, frameMs / 1000);
      lastTs = now;
      stopElapsedRef.current += dt;

      if (stopElapsedRef.current >= stopDuration) {
        stopElapsedRef.current = 0;
        const nextIdx = (safeIndex + 1) % stops.length;
        setStopIndex(nextIdx);
        return;
      }

      const pose = evaluateCinematicStopPose({
        stop: currentStop,
        elapsedSeconds: stopElapsedRef.current,
        speed,
        reducedMotion: reducedMotionRef.current,
      });

      onApplyPoseRef.current(pose, currentStop);

      if (veilRef.current) {
        veilRef.current.style.opacity = String(
          Math.round(pose.veilAlpha * 0.56 * 1000) / 1000,
        );
      }
      if (activeFillRef.current) {
        activeFillRef.current.style.transform = `scaleX(${pose.progress.toFixed(4)})`;
      }

      const wholeSec = Math.floor(
        elapsedBeforeCurrentStop + stopElapsedRef.current,
      );
      if (wholeSec !== lastDisplaySecRef.current) {
        lastDisplaySecRef.current = wholeSec;
        setElapsedDisplay(wholeSec);
      }

      scheduleNext(frameMs);
    };

    // Emit initial frame immediately so there's no 1-frame jump
    const initialPose = evaluateCinematicStopPose({
      stop: currentStop,
      elapsedSeconds: stopElapsedRef.current,
      speed,
      reducedMotion: reducedMotionRef.current,
    });
    onApplyPoseRef.current(initialPose, currentStop);
    rafId = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
    };
  }, [playing, currentStop, speed, safeIndex, stops.length, elapsedBeforeCurrentStop]);

  // Politely pause if user starts dragging directly on the underlying 3D canvas
  useEffect(() => {
    if (!playing) return;
    let downX = 0;
    let downY = 0;
    let tracking = false;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-cinema-ui="true"]')) return;
      downX = e.clientX;
      downY = e.clientY;
      tracking = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!tracking) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) {
        tracking = false;
        setPlaying(false);
        setPausedByUser(true);
      }
    };

    const onPointerUp = () => {
      tracking = false;
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
    };
  }, [playing]);

  // Keyboard shortcuts while cinema is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Escape") {
        e.preventDefault();
        onCloseRef.current(currentStop?.room ?? null);
      } else if (e.code === "Space") {
        e.preventDefault();
        setPausedByUser(false);
        setPlaying((p) => !p);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        jumpToStop(safeIndex + 1);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        jumpToStop(safeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentStop, jumpToStop, safeIndex]);

  const portalTarget = typeof document !== "undefined" ? document.body : null;
  if (!portalTarget || !currentStop) return null;

  const areaText = `${currentStop.room.area.toLocaleString("tr-TR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} m²`;

  return createPortal(
    <>
      <div ref={veilRef} className={styles.veil} aria-hidden="true" />
      <div
        className={styles.hud}
        role="region"
        aria-label="Sinematik Otomatik Sunum"
        data-testid="cinema-overlay"
        data-playing={playing ? "true" : "false"}
        data-stop-index={safeIndex}
        data-scope={scope}
      >
        {/* Minimal Top Bar */}
        <div className={styles.topBar}>
          <div className={styles.topLeft} data-cinema-ui="true">
            <button
              type="button"
              className={styles.barBtn}
              data-testid="cinema-close-btn"
              onClick={() => onClose(currentStop.room)}
            >
              <ArrowLeft size={15} />
              <span>Gezmeye Dön</span>
            </button>
          </div>

          <div className={styles.topRight} data-cinema-ui="true">
            {pausedByUser && !playing && (
              <span className={styles.pausedNote} role="status">
                Gezinmek için duraklatıldı
              </span>
            )}
            <button
              type="button"
              className={styles.barBtn}
              data-testid="cinema-open-dollhouse-btn"
              onClick={onOpenDollhouse}
            >
              <Box size={15} />
              <span>3B Maket</span>
            </button>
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

        {/* Bottom Editorial Caption + Unified Control Dock */}
        <div className={styles.bottomRegion}>
          <div className={styles.bottomInner}>
            <div className={styles.captionBlock}>
              <span className={styles.eyebrow} data-testid="cinema-stop-meta">
                {currentStop.unitLabel} · {safeIndex + 1} / {stops.length}
              </span>
              <div className={styles.headlineRow}>
                <h2 className={styles.roomTitle} data-testid="cinema-room-title">
                  {currentStop.title}
                </h2>
                <span className={styles.roomArea}>{areaText}</span>
              </div>
              <p className={styles.roomDesc}>{currentStop.caption}</p>
            </div>

            <div className={styles.dock} data-cinema-ui="true">
              {/* Clickable Segmented Progress Track */}
              <div
                className={styles.timeline}
                role="tablist"
                aria-label="Sunum durakları"
              >
                {stops.map((stop, idx) => {
                  const isDone = idx < safeIndex;
                  const isCurrent = idx === safeIndex;
                  return (
                    <button
                      key={`${scope}-${stop.room.id}-${idx}`}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      aria-label={`${idx + 1}. durak: ${stop.unitLabel} — ${stop.title}`}
                      title={`${stop.unitLabel} · ${stop.title}`}
                      className={styles.segmentBtn}
                      data-testid={`cinema-stop-seg-${idx}`}
                      onClick={() => jumpToStop(idx)}
                    >
                      <span className={styles.segmentTrack}>
                        {isDone && <span className={styles.segmentFillDone} />}
                        {isCurrent && (
                          <span
                            ref={activeFillRef}
                            className={styles.segmentFillActive}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Unified Control Row */}
              <div className={styles.controlsRow}>
                <div className={styles.controlsLeft}>
                  <button
                    type="button"
                    className={styles.navBtn}
                    data-testid="cinema-prev-btn"
                    aria-label="Önceki oda"
                    title="Önceki oda (←)"
                    onClick={() => jumpToStop(safeIndex - 1)}
                  >
                    <ChevronLeft size={18} />
                  </button>

                  <button
                    type="button"
                    className={styles.playBtn}
                    data-testid="cinema-play-toggle"
                    aria-label={playing ? "Sunumu duraklat" : "Sunumu devam ettir"}
                    onClick={() => {
                      setPausedByUser(false);
                      setPlaying((p) => !p);
                    }}
                  >
                    {playing ? <Pause size={15} /> : <Play size={15} />}
                    <span>{playing ? "Duraklat" : "Oynat"}</span>
                  </button>

                  <button
                    type="button"
                    className={styles.navBtn}
                    data-testid="cinema-next-btn"
                    aria-label="Sonraki oda"
                    title="Sonraki oda (→)"
                    onClick={() => jumpToStop(safeIndex + 1)}
                  >
                    <ChevronRight size={18} />
                  </button>

                  <span className={styles.timeText} data-testid="cinema-time">
                    {formatCinemaTime(elapsedDisplay)} /{" "}
                    {formatCinemaTime(totalDuration)}
                  </span>
                </div>

                <div className={styles.controlsRight}>
                  <div className={styles.segGroup} role="group" aria-label="Sunum hızı">
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        data-testid={`cinema-speed-${s}`}
                        className={`${styles.segBtn} ${
                          speed === s ? styles.segBtnActive : ""
                        }`}
                        onClick={() => setSpeed(s)}
                      >
                        {s === 0.75 ? "0.75×" : s === 1 ? "1×" : "1.5×"}
                      </button>
                    ))}
                  </div>

                  {hasMultipleUnits && (
                    <>
                      <span className={styles.divider} aria-hidden="true" />
                      <div
                        className={styles.segGroup}
                        role="group"
                        aria-label="Sunum kapsamı"
                      >
                        <button
                          type="button"
                          data-testid="cinema-scope-unit"
                          className={`${styles.segBtn} ${
                            scope === "unit" ? styles.segBtnActive : ""
                          }`}
                          onClick={() => {
                            if (scope === "unit") return;
                            setScope("unit");
                            setStopIndex(0);
                            stopElapsedRef.current = 0;
                            lastLoadedStopIdRef.current = null;
                          }}
                        >
                          Bu Daire
                        </button>
                        <button
                          type="button"
                          data-testid="cinema-scope-floor"
                          className={`${styles.segBtn} ${
                            scope === "floor" ? styles.segBtnActive : ""
                          }`}
                          onClick={() => {
                            if (scope === "floor") return;
                            setScope("floor");
                            setStopIndex(0);
                            stopElapsedRef.current = 0;
                            lastLoadedStopIdRef.current = null;
                          }}
                        >
                          Tüm Kat
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>,
    portalTarget,
  );
}
