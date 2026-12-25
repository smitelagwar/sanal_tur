"use client";

import { useMemo } from "react";
import type { CatalogRoom, TourProject } from "@/lib/sanal-tur/catalog";
import { buildAutoRoomPlan } from "@/lib/sanal-tur/plan-auto";
import {
  SELVI_PLAN_HEIGHT,
  SELVI_PLAN_SCALE,
  SELVI_PLAN_VIEWBOX,
  SELVI_UNIT_PATHS,
  SELVI_WALL_PATHS,
} from "@/lib/sanal-tur/plan-svg";
import styles from "../sahne.module.css";

const FALLBACK_PLAN_UNITS = [0, 10, 11, 12, 13, 14, 15] as const;

export function SahnePlanSvg({
  project,
  unit,
  room,
  interactive = false,
  onSelectUnit,
  className,
}: {
  project?: TourProject;
  unit: number;
  room: Pick<CatalogRoom, "x" | "y">;
  interactive?: boolean;
  onSelectUnit?: (unit: number) => void;
  className?: string;
}) {
  const autoPlan = useMemo(() => {
    if (!project || project.plan.kind !== "auto-rooms") return null;
    return buildAutoRoomPlan(project.rooms, project.plan.padding);
  }, [project]);

  const svgClass = className ? `${styles.draw} ${className}` : styles.draw;
  const ariaLabel = interactive
    ? `${project ? `${project.title} · ` : ""}Mimari kat planı`
    : undefined;

  if (project && project.plan.kind === "image") {
    const [minX, minY, maxX, maxY] = project.plan.bounds;
    const width = project.plan.width;
    const height = project.plan.height;
    const normX = (room.x - minX) / Math.max(0.001, maxX - minX);
    const normY = (room.y - minY) / Math.max(0.001, maxY - minY);
    const cx = Math.max(0, Math.min(width, normX * width));
    const cy = Math.max(0, Math.min(height, (1 - normY) * height));
    const unitCentroids = project.units
      .map((u) => {
        const rs = project.rooms.filter((r) => r.unit === u);
        if (rs.length === 0) return null;
        const avgX = rs.reduce((s, r) => s + r.x, 0) / rs.length;
        const avgY = rs.reduce((s, r) => s + r.y, 0) / rs.length;
        const ux = ((avgX - minX) / Math.max(0.001, maxX - minX)) * width;
        const uy = (1 - (avgY - minY) / Math.max(0.001, maxY - minY)) * height;
        return { unit: u, x: ux, y: uy };
      })
      .filter((v): v is { unit: number; x: number; y: number } => v !== null);

    return (
      <svg
        className={svgClass}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden={!interactive}
        role={interactive ? "img" : undefined}
        aria-label={ariaLabel}
      >
        <image
          href={project.plan.src}
          x={0}
          y={0}
          width={width}
          height={height}
          preserveAspectRatio="xMidYMid meet"
        />
        {interactive &&
          unitCentroids.map((c) => {
            const selected = c.unit === unit;
            return (
              <circle
                key={c.unit}
                data-unit={c.unit}
                cx={c.x}
                cy={c.y}
                r={Math.max(14, Math.min(width, height) * 0.032)}
                className={[
                  styles.drawUnit,
                  styles.drawUnitInteractive,
                  selected ? styles.drawUnitSelected : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={onSelectUnit ? () => onSelectUnit(c.unit) : undefined}
              />
            );
          })}
        <circle
          className={styles.drawPos}
          cx={cx}
          cy={cy}
          r={Math.max(10, Math.min(width, height) * 0.018)}
        />
      </svg>
    );
  }

  if (project && project.plan.kind === "auto-rooms" && autoPlan) {
    const [cx, cy] = autoPlan.projectPoint(room.x, room.y);
    return (
      <svg
        className={svgClass}
        viewBox={autoPlan.viewBox}
        aria-hidden={!interactive}
        role={interactive ? "img" : undefined}
        aria-label={ariaLabel}
      >
        {autoPlan.units.map((u) => {
          const selected = u.unit === unit;
          return (
            <path
              key={u.unit}
              data-unit={u.unit}
              d={u.path}
              className={[
                styles.drawUnit,
                interactive ? styles.drawUnitInteractive : "",
                selected ? styles.drawUnitSelected : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={
                interactive && onSelectUnit
                  ? () => onSelectUnit(u.unit)
                  : undefined
              }
            />
          );
        })}
        {autoPlan.rooms.map((r) => (
          <path
            key={r.id}
            d={r.path}
            fill="none"
            stroke="currentColor"
            strokeWidth={6}
            strokeOpacity={0.78}
            pointerEvents="none"
          />
        ))}
        <circle className={styles.drawPos} cx={cx} cy={cy} r={18} />
      </svg>
    );
  }

  const svgSpec =
    project && project.plan.kind === "svg-paths" ? project.plan : null;
  const viewBox = svgSpec ? svgSpec.viewBox : SELVI_PLAN_VIEWBOX;
  const height = svgSpec ? svgSpec.height : SELVI_PLAN_HEIGHT;
  const scale = svgSpec ? svgSpec.scale : SELVI_PLAN_SCALE;
  const invertY = svgSpec ? svgSpec.invertY : true;
  const unitPaths: Record<string, string> = svgSpec
    ? svgSpec.unitPaths
    : Object.fromEntries(
        Object.entries(SELVI_UNIT_PATHS).map(([k, v]) => [String(k), v]),
      );
  const wallPaths = svgSpec ? svgSpec.wallPaths : SELVI_WALL_PATHS;
  const planUnits = project ? project.units : FALLBACK_PLAN_UNITS;

  return (
    <svg
      className={svgClass}
      viewBox={viewBox}
      aria-hidden={!interactive}
      role={interactive ? "img" : undefined}
      aria-label={ariaLabel}
    >
      <g transform={invertY ? `translate(0 ${height}) scale(1 -1)` : undefined}>
        {planUnits.map((u) => {
          const d = unitPaths[String(u)];
          if (!d) return null;
          const selected = u === unit;
          return (
            <path
              key={u}
              data-unit={u}
              d={d}
              className={[
                styles.drawUnit,
                interactive ? styles.drawUnitInteractive : "",
                selected ? styles.drawUnitSelected : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={
                interactive && onSelectUnit
                  ? () => onSelectUnit(u)
                  : undefined
              }
            />
          );
        })}
        {wallPaths.map((d, idx) => (
          <path key={idx} d={d} fill="currentColor" />
        ))}
        <circle
          className={styles.drawPos}
          cx={room.x * scale}
          cy={room.y * scale}
          r={20}
        />
      </g>
    </svg>
  );
}
