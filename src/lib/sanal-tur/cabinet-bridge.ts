import type { PlacedCabinet } from "./cabinet-parametric";

export interface CabinetActionOutcome {
  ok: boolean;
  label: string;
  undo?: () => void;
}

/**
 * Shared runtime bridge connecting `CabinetTools` (3D parametric cabinet engine & store)
 * with `EditorBar` / `FpsBuilderEngine` so placed cabinets and appliances behave identically
 * to native apartment furniture in `1 Taşı`, `2 Kopyala`, `3 Sil`, keyboard shortcuts, and mobile tap mode.
 */
export interface CabinetBridge {
  getUnitCabinets: (unit: number) => readonly PlacedCabinet[];
  getCabinetById: (id: string) => PlacedCabinet | null;
  deleteCabinet: (id: string) => CabinetActionOutcome;
  rotateCabinet: (id: string, quarterTurns: number) => CabinetActionOutcome;
  startMoveCabinet: (id: string) => boolean;
  startDuplicateCabinet: (id: string) => boolean;
  openInspectorForCabinet: (id: string) => boolean;
}
