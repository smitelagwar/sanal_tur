"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Copy, Download, X } from "lucide-react";
import type { Room } from "./tour";
import { binary } from "./surface";
import { items as rawPieces } from "./layout-data";
import {
  computeUnitRawMetraj,
  decodeBinaryToMeshData,
  DEFAULT_METRAJ_OPTIONS,
  evaluateMetrajScope,
  formatMetrajCsv,
  formatMetrajPlainText,
  formatTrNumber,
  type ArchitecturalMeshData,
  type EvaluatedRoomMetraj,
  type MetrajOptions,
  type PieceExclusionRecord,
  type UnitRawMetraj,
} from "@/lib/sanal-tur/metraj-engine";
import { tourExportFilename } from "@/lib/sanal-tur/tour-pack";
import styles from "./metraj-panel.module.css";

const UNITS = [10, 11, 12, 13, 14, 15, 0] as const;

const PIECE_EXCLUSIONS: PieceExclusionRecord[] = rawPieces.map((p) => ({
  id: p.id,
  unit: p.unit,
  label: p.label,
  center: [p.center[0] ?? 0, p.center[1] ?? 0, p.center[2] ?? 0],
  size: [p.size[0] ?? 0, p.size[1] ?? 0, p.size[2] ?? 0],
  ranges: p.ranges.map((r): [number, number, number] => [r[0] ?? 0, r[1] ?? 0, r[2] ?? 0]),
}));

function unitLabel(u: number): string {
  return u > 0 ? `Daire ${u}` : "Ortak Alan";
}

function formatFloorShort(r: EvaluatedRoomMetraj): string {
  if (r.parquetM2 > 0.1 && r.ceramicFloorM2 > 0.1) {
    return `${formatTrNumber(r.parquetM2)} P · ${formatTrNumber(r.ceramicFloorM2)} S`;
  }
  if (r.parquetM2 > 0.1) {
    return `${formatTrNumber(r.parquetM2)} m² Parke`;
  }
  if (r.ceramicFloorM2 > 0.1) {
    return `${formatTrNumber(r.ceramicFloorM2)} m² Seramik`;
  }
  return "—";
}

function formatSkirtingShort(r: EvaluatedRoomMetraj): string {
  const total = r.parquetSkirtingM + r.ceramicSkirtingM;
  if (total <= 0.1) return "—";
  if (r.parquetSkirtingM > 0.1 && r.ceramicSkirtingM <= 0.1) {
    return `${formatTrNumber(r.parquetSkirtingM)} m P`;
  }
  if (r.ceramicSkirtingM > 0.1 && r.parquetSkirtingM <= 0.1) {
    return `${formatTrNumber(r.ceramicSkirtingM)} m S`;
  }
  return `${formatTrNumber(total)} m`;
}

const UNIT_METRAJ_CACHE = new Map<number, UnitRawMetraj>();
let cachedShellMesh: ArchitecturalMeshData | null = null;

export function MetrajPanel({
  projectSlug = "mustafa-selvi",
  grid,
  rooms,
  currentRoom,
  onClose,
  onGoToRoom,
}: {
  projectSlug?: string;
  grid: Uint8Array;
  rooms: Room[];
  currentRoom: Room;
  onClose: () => void;
  onGoToRoom: (room: Room) => void;
}) {
  const [selectedUnit, setSelectedUnit] = useState<number>(currentRoom.unit);
  const [scopeRoomId, setScopeRoomId] = useState<number | null>(null);
  const [options, setOptions] = useState<MetrajOptions>(DEFAULT_METRAJ_OPTIONS);
  const [loaded, setLoaded] = useState<{
    unit: number;
    data: UnitRawMetraj | null;
    error: string | null;
  }>(() => ({
    unit: currentRoom.unit,
    data: UNIT_METRAJ_CACHE.get(currentRoom.unit) ?? null,
    error: null,
  }));
  const [copied, setCopied] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  // Escape key closes sheet cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const cachedData = UNIT_METRAJ_CACHE.get(selectedUnit) ?? null;
  const rawMetraj = cachedData ?? (loaded.unit === selectedUnit ? loaded.data : null);
  const error = cachedData ? null : loaded.unit === selectedUnit ? loaded.error : null;
  const loading = !rawMetraj && !error;

  // Load & compute raw 3D measurements for selectedUnit when not yet cached
  useEffect(() => {
    if (UNIT_METRAJ_CACHE.has(selectedUnit)) return;

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      try {
        const [shellBuf, unitBuf] = await Promise.all([
          cachedShellMesh ? Promise.resolve(null) : binary("kat-0", controller.signal),
          selectedUnit !== 0 ? binary(`kat-${selectedUnit}`, controller.signal) : Promise.resolve(null),
        ]);
        if (cancelled) return;

        if (!cachedShellMesh && shellBuf) {
          cachedShellMesh = decodeBinaryToMeshData(new Uint8Array(shellBuf), 0, PIECE_EXCLUSIONS);
        }
        const shellMesh = cachedShellMesh;
        if (!shellMesh) {
          throw new Error("Mimari model verisi alınamadı.");
        }

        const unitMesh =
          selectedUnit !== 0 && unitBuf
            ? decodeBinaryToMeshData(new Uint8Array(unitBuf), selectedUnit, PIECE_EXCLUSIONS)
            : null;

        const computed = computeUnitRawMetraj({
          unit: selectedUnit,
          rooms,
          grid,
          shellMesh,
          unitMesh,
          pieces: PIECE_EXCLUSIONS,
        });
        if (cancelled) return;

        UNIT_METRAJ_CACHE.set(selectedUnit, computed);
        setLoaded({ unit: selectedUnit, data: computed, error: null });
      } catch (err) {
        if (!cancelled && !controller.signal.aborted) {
          setLoaded({
            unit: selectedUnit,
            data: null,
            error:
              err instanceof Error ? err.message : "Metraj hesaplanamadı. Lütfen tekrar deneyin.",
          });
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedUnit, rooms, grid]);

  // Full-unit summary (always available for the room table and option availability)
  const fullUnitSummary = useMemo(() => {
    if (!rawMetraj) return null;
    return evaluateMetrajScope(rawMetraj, null, options);
  }, [rawMetraj, options]);

  // Active scope summary (either whole unit or single selected room)
  const activeSummary = useMemo(() => {
    if (!rawMetraj) return null;
    return evaluateMetrajScope(rawMetraj, scopeRoomId, options);
  }, [rawMetraj, scopeRoomId, options]);

  const scopeRawRooms = useMemo(() => {
    if (!rawMetraj) return [];
    if (scopeRoomId === null) return rawMetraj.rooms;
    const single = rawMetraj.rooms.filter((r) => r.roomId === scopeRoomId);
    return single.length > 0 ? single : rawMetraj.rooms;
  }, [rawMetraj, scopeRoomId]);

  const scopeHasBeams = useMemo(
    () => scopeRawRooms.some((r) => r.beamSidesM2 > 0.2 && r.clipInCeilingM2 <= 0.5),
    [scopeRawRooms],
  );
  const scopeHasBalcony = useMemo(
    () => scopeRawRooms.some((r) => r.isBalcony),
    [scopeRawRooms],
  );
  const scopeHasKitchenWall = useMemo(
    () => scopeRawRooms.some((r) => r.kitchenCabinetWallM2 > 0.2),
    [scopeRawRooms],
  );

  // Quick-toggle room button in toolbar: current 3D room if inside same unit, otherwise selected room
  const toolbarRoom = useMemo(() => {
    if (!rawMetraj || rawMetraj.rooms.length <= 1) return null;
    if (scopeRoomId !== null) {
      return rawMetraj.rooms.find((r) => r.roomId === scopeRoomId) ?? null;
    }
    if (currentRoom.unit === selectedUnit) {
      return rawMetraj.rooms.find((r) => r.roomId === currentRoom.id) ?? null;
    }
    return null;
  }, [rawMetraj, scopeRoomId, currentRoom.unit, currentRoom.id, selectedUnit]);

  const activeSingleRoom =
    activeSummary && activeSummary.roomId !== null ? activeSummary.rooms[0] : null;

  async function handleCopy() {
    if (!activeSummary) return;
    const text = formatMetrajPlainText(activeSummary);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  }

  function handleDownloadCsv() {
    if (!activeSummary) return;
    const csv = formatMetrajCsv(activeSummary);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const unitSlug = activeSummary.unit > 0 ? `daire-${activeSummary.unit}` : "ortak-alan";
    const roomSlug = activeSingleRoom
      ? `-${activeSingleRoom.label
          .toLocaleLowerCase("tr-TR")
          .replace(/[^a-z0-9ğüşöçı]+/gi, "-")
          .replace(/^-|-$/g, "")}`
      : "";
    const a = document.createElement("a");
    a.href = url;
    a.download = tourExportFilename(
      projectSlug,
      `${unitSlug}${roomSlug}-metraj`,
      "csv",
    );
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleJumpToRoom(roomId: number) {
    const target = rooms.find((r) => r.id === roomId);
    if (!target) return;
    onClose();
    onGoToRoom(target);
  }

  return (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="metraj-sheet-title"
      >
        <header className={styles.header}>
          <div className={styles.titleGroup}>
            <span className={styles.eyebrow}>Mustafa Selvi · 02. Kat</span>
            <h2 id="metraj-sheet-title" className={styles.title}>
              Metraj Özeti
            </h2>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={`${styles.actionBtn} ${copied ? styles.actionBtnDone : ""}`}
              disabled={!activeSummary}
              onClick={() => void handleCopy()}
              title="Ustaya gönderilecek metraj özetini kopyala"
              aria-label="Metraj özetini kopyala"
            >
              {copied ? <Check /> : <Copy />}
              <span>{copied ? "Kopyalandı" : "Kopyala"}</span>
            </button>
            <button
              type="button"
              className={styles.actionBtn}
              disabled={!activeSummary}
              onClick={handleDownloadCsv}
              title="Excel uyumlu CSV indir"
              aria-label="Excel uyumlu CSV indir"
            >
              <Download />
              <span>CSV</span>
            </button>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              aria-label="Kapat"
              title="Kapat"
            >
              <X />
            </button>
          </div>
        </header>

        <div className={styles.toolbar}>
          <div className={styles.toolbarLeft}>
            <select
              aria-label="Daire seçimi"
              className={styles.unitSelect}
              value={selectedUnit}
              onChange={(e) => {
                setSelectedUnit(Number(e.target.value));
                setScopeRoomId(null);
              }}
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>

            {toolbarRoom && (
              <div className={styles.scopeSwitch} role="group" aria-label="Metraj kapsamı">
                <button
                  type="button"
                  className={`${styles.scopeBtn} ${scopeRoomId === null ? styles.scopeBtnActive : ""}`}
                  aria-pressed={scopeRoomId === null}
                  onClick={() => setScopeRoomId(null)}
                >
                  Tüm Daire
                </button>
                <button
                  type="button"
                  className={`${styles.scopeBtn} ${scopeRoomId === toolbarRoom.roomId ? styles.scopeBtnActive : ""}`}
                  aria-pressed={scopeRoomId === toolbarRoom.roomId}
                  onClick={() => setScopeRoomId(toolbarRoom.roomId)}
                >
                  Sadece {toolbarRoom.label}
                </button>
              </div>
            )}
          </div>

          {activeSummary && (
            <div className={styles.scopeMeta}>
              <strong>{formatTrNumber(activeSummary.planAreaM2)} m²</strong> net alan
              {activeSummary.roomId === null && activeSummary.rooms.length > 1
                ? ` · ${activeSummary.rooms.length} oda`
                : ""}
            </div>
          )}
        </div>

        <div className={styles.body}>
          {loading && <div className={styles.stateBox}>3B mimari yüzeyler hesaplanıyor…</div>}
          {!loading && error && <div className={styles.stateBox}>{error}</div>}

          {!loading && !error && activeSummary && fullUnitSummary && (
            <>
              <div>
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionTitle}>
                    {activeSingleRoom ? `${activeSingleRoom.label} · İş Kalemleri` : "İş Kalemleri"}
                  </h3>
                  {activeSingleRoom && (
                    <button
                      type="button"
                      className={styles.textLink}
                      onClick={() => setScopeRoomId(null)}
                    >
                      Tüm daireye dön
                    </button>
                  )}
                </div>

                <table className={styles.scheduleTable}>
                  <thead>
                    <tr>
                      <th>Kalem</th>
                      <th className={styles.numCol}>Net</th>
                      <th>Sipariş / Not</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeSummary.items.map((item) => (
                      <tr key={item.id}>
                        <td className={styles.itemName}>{item.title}</td>
                        <td className={`${styles.numCol} ${styles.itemNet}`}>
                          {formatTrNumber(item.netAmount)}
                          <span className={styles.itemUnit}>{item.unit}</span>
                        </td>
                        <td className={styles.itemNote}>{item.orderNote}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {activeSingleRoom?.note && (
                  <p className={styles.roomContextNote}>{activeSingleRoom.note}</p>
                )}

                {(scopeHasBeams || scopeHasKitchenWall || scopeHasBalcony) && (
                  <div className={styles.optionsBar}>
                    {scopeHasBeams && (
                      <label className={styles.optionLabel}>
                        <input
                          type="checkbox"
                          checked={options.includeBeams}
                          onChange={(e) =>
                            setOptions((prev) => ({ ...prev, includeBeams: e.target.checked }))
                          }
                        />
                        <span>Kiriş yanları dahil</span>
                      </label>
                    )}

                    {scopeHasKitchenWall && (
                      <label className={styles.optionLabel}>
                        <input
                          type="checkbox"
                          checked={options.deductKitchenCabinetWall}
                          onChange={(e) =>
                            setOptions((prev) => ({
                              ...prev,
                              deductKitchenCabinetWall: e.target.checked,
                            }))
                          }
                        />
                        <span>Mutfak dolap arkası boyadan düş</span>
                      </label>
                    )}

                    {scopeHasBalcony && (
                      <label className={styles.optionLabel}>
                        <input
                          type="checkbox"
                          checked={options.includeBalconyPaint}
                          onChange={(e) =>
                            setOptions((prev) => ({
                              ...prev,
                              includeBalconyPaint: e.target.checked,
                            }))
                          }
                        />
                        <span>Balkon duvarını boyaya ekle</span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              {fullUnitSummary.rooms.length > 1 && (
                <div>
                  <div className={styles.sectionHeader}>
                    <h3 className={styles.sectionTitle}>Oda Bazlı Dağılım</h3>
                  </div>

                  <table className={styles.roomTable}>
                    <thead>
                      <tr>
                        <th>Oda</th>
                        <th className={styles.numCol}>Zemin</th>
                        <th className={styles.numCol}>Duvar Boya</th>
                        <th className={styles.numCol}>
                          {options.includeBeams ? "Tavan & Kiriş" : "Tavan"}
                        </th>
                        <th className={styles.numCol}>Duvar Ser.</th>
                        <th className={styles.numCol}>Süpürgelik</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {fullUnitSummary.rooms.map((r) => {
                        const isSelected = scopeRoomId === r.roomId;
                        return (
                          <tr
                            key={r.roomId}
                            className={isSelected ? styles.roomRowActive : undefined}
                          >
                            <td>
                              <button
                                type="button"
                                className={styles.roomNameBtn}
                                onClick={() =>
                                  setScopeRoomId((prev) => (prev === r.roomId ? null : r.roomId))
                                }
                              >
                                <span>
                                  {r.label}
                                  {r.note ? <span className={styles.roomSub}>{r.note}</span> : null}
                                </span>
                              </button>
                            </td>
                            <td className={styles.numCol}>{formatFloorShort(r)}</td>
                            <td className={styles.numCol}>
                              {r.wallPaintM2 > 0.1 ? (
                                `${formatTrNumber(r.wallPaintM2)} m²`
                              ) : (
                                <span className={styles.mutedDash}>—</span>
                              )}
                            </td>
                            <td className={styles.numCol}>
                              {r.ceilingPaintM2 > 0.1 ? (
                                `${formatTrNumber(r.ceilingPaintM2)} m²`
                              ) : r.clipInCeilingM2 > 0.1 ? (
                                `${formatTrNumber(r.clipInCeilingM2)} m² Clip-in`
                              ) : (
                                <span className={styles.mutedDash}>—</span>
                              )}
                            </td>
                            <td className={styles.numCol}>
                              {r.ceramicWallM2 > 0.1 ? (
                                `${formatTrNumber(r.ceramicWallM2)} m²`
                              ) : (
                                <span className={styles.mutedDash}>—</span>
                              )}
                            </td>
                            <td className={styles.numCol}>{formatSkirtingShort(r)}</td>
                            <td className={styles.numCol}>
                              <button
                                type="button"
                                className={styles.goBtn}
                                onClick={() => handleJumpToRoom(r.roomId)}
                                title={`${r.label} odasına git`}
                              >
                                <span>Git</span>
                                <ArrowUpRight />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div className={styles.roomCardsMobile}>
                    {fullUnitSummary.rooms.map((r) => (
                      <div key={r.roomId} className={styles.mobileRoomRow}>
                        <div className={styles.mobileRoomTop}>
                          <button
                            type="button"
                            className={styles.roomNameBtn}
                            onClick={() =>
                              setScopeRoomId((prev) => (prev === r.roomId ? null : r.roomId))
                            }
                          >
                            {r.label}
                          </button>
                          <button
                            type="button"
                            className={styles.goBtn}
                            onClick={() => handleJumpToRoom(r.roomId)}
                          >
                            <span>Odaya git</span>
                            <ArrowUpRight />
                          </button>
                        </div>
                        <div className={styles.mobileRoomMetrics}>
                          <span>
                            Zemin <strong>{formatFloorShort(r)}</strong>
                          </span>
                          {r.wallPaintM2 > 0.1 && (
                            <span>
                              Duvar boya <strong>{formatTrNumber(r.wallPaintM2)} m²</strong>
                            </span>
                          )}
                          {r.ceilingPaintM2 > 0.1 && (
                            <span>
                              Tavan <strong>{formatTrNumber(r.ceilingPaintM2)} m²</strong>
                            </span>
                          )}
                          {r.clipInCeilingM2 > 0.1 && (
                            <span>
                              Clip-in <strong>{formatTrNumber(r.clipInCeilingM2)} m²</strong>
                            </span>
                          )}
                          {r.ceramicWallM2 > 0.1 && (
                            <span>
                              Duvar ser. <strong>{formatTrNumber(r.ceramicWallM2)} m²</strong>
                            </span>
                          )}
                          {r.parquetSkirtingM + r.ceramicSkirtingM > 0.1 && (
                            <span>
                              Süpürgelik <strong>{formatSkirtingShort(r)}</strong>
                            </span>
                          )}
                        </div>
                        {r.note && <span className={styles.roomSub}>{r.note}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <details className={styles.rulesDisclosure}>
                <summary>
                  <ChevronDown />
                  <span>Hesaplama nasıl yapılır?</span>
                </summary>
                <ul className={styles.rulesList}>
                  <li>
                    Tüm ölçüler Mustafa Selvi 3B mimari modelinin gerçek yüzeylerinden çıkarılır;
                    kapı, pencere boşlukları ve hareketli mobilyalar hesaba katılmaz.
                  </li>
                  <li>
                    Banyo, ebeveyn duşu, lavabo ve WC&apos;deki duvar seramikleri ile clip-in asma
                    tavan alanları boya ve alçı toplamından otomatik düşülür.
                  </li>
                  <li>
                    Balkon duvar ve tavanı dış cephe sayıldığından varsayılan olarak iç boyaya
                    katılmaz; balkon zemin seramiği ve süpürgeliği seramik toplamına dahildir.
                  </li>
                  <li>
                    Fire oranları (parke %8, parke süpürgelik %7, seramik %10) saha uygulaması için
                    pratik referanstır; kesin sipariş öncesi şantiye rölevesi teyit edilmelidir.
                  </li>
                </ul>
              </details>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
