"use client";

import { useMemo } from "react";
import type { DoorStyle, FinishId } from "@/lib/sanal-tur/cabinet-catalog";
import { buildCabinetPreview } from "@/lib/sanal-tur/cabinet-preview";

export function CabinetThumb({
  presetId,
  widthCm,
  depthCm,
  heightCm,
  finish,
  doorStyle,
  width = 148,
  height = 104,
  className,
}: {
  presetId: string;
  widthCm?: number;
  depthCm?: number;
  heightCm?: number;
  finish?: FinishId;
  doorStyle?: DoorStyle;
  width?: number;
  height?: number;
  className?: string;
}) {
  const render = useMemo(
    () =>
      buildCabinetPreview(
        { presetId, widthCm, depthCm, heightCm, finish, doorStyle },
        width,
        height,
      ),
    [presetId, widthCm, depthCm, heightCm, finish, doorStyle, width, height],
  );

  return (
    <svg
      viewBox={render.viewBox}
      width={width}
      height={height}
      className={className}
      aria-hidden="true"
      data-cabinet-thumb={presetId}
    >
      {render.shadow && (
        <ellipse
          cx={render.shadow.cx}
          cy={render.shadow.cy}
          rx={render.shadow.rx}
          ry={render.shadow.ry}
          fill="rgba(0, 0, 0, 0.34)"
        />
      )}
      {render.polygons.map((poly, idx) => (
        <polygon
          key={idx}
          points={poly.points}
          fill={poly.fill}
          stroke={poly.stroke}
          strokeWidth={poly.strokeWidth}
          strokeLinejoin="round"
          opacity={poly.opacity}
        />
      ))}
    </svg>
  );
}
