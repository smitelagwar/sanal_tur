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
import {
  buildWalkthroughTimeline,
  evaluateWalkthroughAtTime,
  type EntrancePortal,
  type WalkNavGrid,
} from "@/lib/sanal-tur/walkthrough-path";
import styles from "./cinema.module.css";

const SPEEDS: readonly CinemaSpeed[] = [0.75, 1, 1.5];

export type CinemaStyle = "walkthrough" | "stops";

export function CinemaOverlay({
  project,
  initialUnit,
  initialScope = "unit",
  initialStyle = "walkthrough",
  navGrid = null,
  entrancePortals,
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
  /** Default "walkthrough" = continuous handheld steadicam tour from entrance door room-to-room */
  initialStyle?: CinemaStyle;
  /** Optional 2D walkability grid for collision-free doorway pathfinding */
  navGrid?: WalkNavGrid | null;
  /** Optional entrance door coordinates so walkthrough opens outside in the hallway */
  entrancePortals?: readonly EntrancePortal[];
  night: boolean;
  onToggleNight: () => void;
  /** Called whenever a stop (or new apartment unit in walkthrough mode) needs to be ensured/loaded */
  onGoToStop: (stop: CinemaStop, meta?: { isWalkthrough?: boolean }) => void;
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
  const [tourStyle, setTourStyle] = useState<CinemaStyle>(initialStyle);
  const [speed, setSpeed] = useState<CinemaSpeed>(1);
  const [playing, setPlaying] = useState(true);
  const [pausedByUser, setPausedByUser] = useState(false);
  const [stopIndex, setStopIndex] = useState(0);
  const [walkPhase, setWalkPhase] = useState<"walk" | "showcase">("walk");
  const [elapsedDisplay, setElapsedDisplay] = useState(0);

  const walkthroughTimeline = useMemo(
    () =>
      buildWalkthroughTimeline({
        rooms: project.rooms,
        activeUnit: initialUnit,
        unitLabels: project.unitLabels,
        scope,
        grid: navGrid,
        portals: entrancePortals,
      }),
    [project.rooms, project.unitLabels, initialUnit, scope, navGrid, entrancePortals],
  );

  const slideshowStops = useMemo(
    () =>
      buildPresentationRoute({
        rooms: project.rooms,
        activeUnit: initialUnit,
        unitLabels: project.unitLabels,
        scope,
      }),
    [project.rooms, project.unitLabels, initialUnit, scope],
  );

  const stops =
    tourStyle === "walkthrough" ? walkthroughTimeline.stops : slideshowStops;

  const totalDuration = useMemo(() => {
    if (tourStyle === "walkthrough") {
      return walkthroughTimeline.totalDuration / speed;
    }
    return computeRouteTotalDuration(slideshowStops, speed);
  }, [tourStyle, walkthroughTimeline.totalDuration, slideshowStops, speed]);

  const safeIndex = stops.length > 0 ? Math.min(stopIndex, stops.length - 1) : 0;
  const currentStop = stops[safeIndex] ?? null;

  // Refs for zero-rerender 60fps animation updates
  const veilRef = useRef<HTMLDivElement | null>(null);
  const activeFillRef = useRef<HTMLDivElement | null>(null);
  const stopElapsedRef = useRef(0);
  const timelineSecondsRef = useRef(0);
  const lastDisplaySecRef = useRef(-1);
  const lastLoadedStopKeyRef = useRef<string | null>(null);
  const lastEnsuredUnitRef = useRef<number | null>(null);
  const lastStopIndexRef = useRef(0);
  const lastPhaseRef = useRef<"walk" | "showcase">("walk");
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

  const resetPlaybackTrack = useCallback((nextStyle: CinemaStyle, nextScope: DollhouseScope) => {
    stopElapsedRef.current = 0;
    timelineSecondsRef.current = 0;
    lastDisplaySecRef.current = -1;
    lastLoadedStopKeyRef.current = null;
    lastEnsuredUnitRef.current = null;
    lastStopIndexRef.current = 0;
    lastPhaseRef.current = nextStyle === "walkthrough" ? "walk" : "showcase";
    setStopIndex(0);
    setWalkPhase(nextStyle === "walkthrough" ? "walk" : "showcase");
    setElapsedDisplay(0);
    setTourStyle(nextStyle);
    setScope(nextScope);
    if (activeFillRef.current) {
      activeFillRef.current.style.transform = "scaleX(0)";
    }
  }, []);

  const jumpToStop = useCallback(
    (nextIndex: number) => {
      if (stops.length === 0) return;
      const wrapped = ((nextIndex % stops.length) + stops.length) % stops.length;
      stopElapsedRef.current = 0;
      lastDisplaySecRef.current = -1;
      lastStopIndexRef.current = wrapped;
      if (tourStyle === "walkthrough") {
        const targetStart = walkthroughTimeline.stopStartTimes[wrapped] ?? 0;
        timelineSecondsRef.current = targetStart;
        const targetStop = walkthroughTimeline.stops[wrapped];
        if (targetStop && lastEnsuredUnitRef.current !== targetStop.room.unit) {
          lastEnsuredUnitRef.current = targetStop.room.unit;
          onGoToStopRef.current(targetStop, { isWalkthrough: true });
        }
      }
      if (activeFillRef.current) {
        activeFillRef.current.style.transform = "scaleX(0)";
      }
      setStopIndex(wrapped);
    },
    [stops.length, tourStyle, walkthroughTimeline],
  );

  // Trigger room/unit loading cleanly without mid-apartment jumps in walkthrough mode
  useEffect(() => {
    if (!currentStop) return;
    if (tourStyle === "walkthrough") {
      if (lastEnsuredUnitRef.current !== currentStop.room.unit) {
        lastEnsuredUnitRef.current = currentStop.room.unit;
        onGoToStopRef.current(currentStop, { isWalkthrough: true });
      }
      return;
    }
    const stopKey = `stops:${scope}:${currentStop.index}:${currentStop.room.id}`;
    if (lastLoadedStopKeyRef.current !== stopKey) {
      lastLoadedStopKeyRef.current = stopKey;
      stopElapsedRef.current = 0;
      onGoToStopRef.current(currentStop, { isWalkthrough: false });
    }
  }, [currentStop, scope, tourStyle]);

  // Compute cumulative elapsed seconds up to the start of currentStop (used in "stops" mode)
  const elapsedBeforeCurrentStop = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < safeIndex; i++) {
      const s = stops[i];
      if (s) sum += Math.max(1.5, s.dwellSeconds / speed);
    }
    return sum;
  }, [stops, safeIndex, speed]);

  // Release camera override when user drags to look freely or unmounts; freeze exact frame on button/Space pause
  useEffect(() => {
    if (!playing) {
      if (veilRef.current) veilRef.current.style.opacity = "0";
      if (pausedByUser) {
        onApplyPoseRef.current(null, currentStop);
      }
    }
  }, [playing, pausedByUser, currentStop]);

  useEffect(() => {
    return () => {
      onApplyPoseRef.current(null, null);
    };
  }, []);

  // Main silky presentation loop (adaptive pacing via real frame timing, ZERO probe WebGL contexts)
  useEffect(() => {
    if (!playing || !currentStop) return;

    let rafId = 0;
    let timerId = 0;
    let cancelled = false;
    let lastTs = performance.now();
    let slowFrames = 0;

    const isHeadlessSoftware =
      typeof navigator !== "undefined" &&
      (navigator.webdriver === true ||
        /HeadlessChrome|SwiftShader/i.test(navigator.userAgent));

    const scheduleNext = (frameMs: number, nextTick: (now: number) => void) => {
      if (cancelled) return;
      if (isHeadlessSoftware) {
        timerId = window.setTimeout(() => {
          if (!cancelled) rafId = requestAnimationFrame(nextTick);
        }, 1000);
        return;
      }
      if (frameMs > 55) slowFrames = Math.min(6, slowFrames + 1);
      else if (frameMs < 30 && slowFrames > 0) slowFrames -= 1;

      if (slowFrames >= 2) {
        timerId = window.setTimeout(() => {
          if (!cancelled) rafId = requestAnimationFrame(nextTick);
        }, 140);
      } else {
        rafId = requestAnimationFrame(nextTick);
      }
    };

    const emitWalkthroughPose = (timelineSec: number) => {
      const sample = evaluateWalkthroughAtTime({
        timeline: walkthroughTimeline,
        timelineSeconds: timelineSec,
        speed,
        reducedMotion: reducedMotionRef.current,
      });
      if (!sample) return;

      onApplyPoseRef.current(sample, sample.stop);

      if (veilRef.current) {
        veilRef.current.style.opacity = String(
          Math.round(sample.veilAlpha * 0.56 * 1000) / 1000,
        );
      }
      if (activeFillRef.current) {
        activeFillRef.current.style.transform = `scaleX(${sample.stopProgress.toFixed(4)})`;
      }

      if (sample.stopIndex !== lastStopIndexRef.current) {
        lastStopIndexRef.current = sample.stopIndex;
        setStopIndex(sample.stopIndex);
      }
      if (sample.phase !== lastPhaseRef.current) {
        lastPhaseRef.current = sample.phase;
        setWalkPhase(sample.phase);
      }

      const wholeSec = Math.floor(timelineSec / speed);
      if (wholeSec !== lastDisplaySecRef.current) {
        lastDisplaySecRef.current = wholeSec;
        setElapsedDisplay(wholeSec);
      }
    };

    if (tourStyle === "walkthrough") {
      const totalTimelineDur = Math.max(0.5, walkthroughTimeline.totalDuration);

      const stepWalkthrough = (now: number) => {
        if (cancelled) return;
        const frameMs = Math.max(0, now - lastTs);
        const maxDt = isHeadlessSoftware ? 1.15 : 0.14;
        const dt = Math.min(maxDt, frameMs / 1000);
        lastTs = now;

        timelineSecondsRef.current += dt * speed;
        if (timelineSecondsRef.current >= totalTimelineDur) {
          timelineSecondsRef.current = 0;
          lastStopIndexRef.current = 0;
          setStopIndex(0);
        }

        emitWalkthroughPose(timelineSecondsRef.current);
        scheduleNext(frameMs, stepWalkthrough);
      };

      // Emit opening pose immediately so camera starts smoothly outside the door with zero 1-frame snap
      emitWalkthroughPose(timelineSecondsRef.current);
      scheduleNext(0, stepWalkthrough);

      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
        if (timerId) window.clearTimeout(timerId);
      };
    }

    // Classic room-by-room presentation mode ("Oda Oda")
    const stopDuration = Math.max(1.5, currentStop.dwellSeconds / speed);

    const stepSlideshow = (now: number) => {
      if (cancelled) return;
      const frameMs = Math.max(0, now - lastTs);
      const maxDt = isHeadlessSoftware ? 1.15 : 0.14;
      const dt = Math.min(maxDt, frameMs / 1000);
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

      scheduleNext(frameMs, stepSlideshow);
    };

    const initialPose = evaluateCinematicStopPose({
      stop: currentStop,
      elapsedSeconds: stopElapsedRef.current,
      speed,
      reducedMotion: reducedMotionRef.current,
    });
    onApplyPoseRef.current(initialPose, currentStop);
    scheduleNext(0, stepSlideshow);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
    };
  }, [
    playing,
    tourStyle,
    walkthroughTimeline,
    currentStop,
    speed,
    safeIndex,
    stops.length,
    elapsedBeforeCurrentStop,
  ]);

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

  const isDoorIntro =
    tourStyle === "walkthrough" &&
    safeIndex === 0 &&
    walkPhase === "walk" &&
    walkthroughTimeline.startsOutsideDoor;

  const isCorridorWalk =
    tourStyle === "walkthrough" && walkPhase === "walk" && !isDoorIntro;

  const activeCaption = isDoorIntro
    ? "Kapı açılıyor — kesintisiz kamera ile daireye giriş yapılıyor"
    : isCorridorWalk
      ? `${currentStop.title} bölümüne geçiliyor`
      : currentStop.caption;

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
        data-style={tourStyle}
        data-phase={tourStyle === "walkthrough" ? walkPhase : "showcase"}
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
                {isDoorIntro && (
                  <span className={styles.eyebrowAccent}> · Kapıdan Giriş</span>
                )}
                {isCorridorWalk && (
                  <span className={styles.eyebrowAccent}> · Yürüyüş</span>
                )}
              </span>
              <div className={styles.headlineRow}>
                <h2 className={styles.roomTitle} data-testid="cinema-room-title">
                  {isDoorIntro ? `${currentStop.unitLabel} Girişi` : currentStop.title}
                </h2>
                <span className={styles.roomArea}>{areaText}</span>
              </div>
              <p className={styles.roomDesc}>{activeCaption}</p>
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
                      key={`${tourStyle}-${scope}-${stop.room.id}-${idx}`}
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
                  {/* Walkthrough vs Room-by-Room toggle */}
                  <div
                    className={styles.segGroup}
                    role="group"
                    aria-label="Çekim modu"
                  >
                    <button
                      type="button"
                      data-testid="cinema-style-walkthrough"
                      className={`${styles.segBtn} ${
                        tourStyle === "walkthrough" ? styles.segBtnActive : ""
                      }`}
                      onClick={() => {
                        if (tourStyle === "walkthrough") return;
                        resetPlaybackTrack("walkthrough", scope);
                      }}
                    >
                      Kesintisiz
                    </button>
                    <button
                      type="button"
                      data-testid="cinema-style-stops"
                      className={`${styles.segBtn} ${
                        tourStyle === "stops" ? styles.segBtnActive : ""
                      }`}
                      onClick={() => {
                        if (tourStyle === "stops") return;
                        resetPlaybackTrack("stops", scope);
                      }}
                    >
                      Oda Oda
                    </button>
                  </div>

                  <span className={styles.divider} aria-hidden="true" />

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
                            resetPlaybackTrack(tourStyle, "unit");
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
                            resetPlaybackTrack(tourStyle, "floor");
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
