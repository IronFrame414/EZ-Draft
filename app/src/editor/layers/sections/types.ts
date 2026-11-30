// EZD-1916 (editor plan 5.3 "layers/sections/ phase.tsx, overlays.tsx, rooms.tsx (LeftPanel maps them)"; S03 "Layers
// tab sections: Phase, Overlays, Rooms"): one section of the left panel's Layers tab. A section is a file
// `layers/sections/<name>.tsx` exporting `section: LeftPanelSection`; `index.generated.ts` lists every such file
// (app/tools/gen-registry.mjs), sorted by `order`. Shared parts live in `parts/`, which the script does not list.
import type { ReactElement } from 'react';
import type { PhaseEyes } from '../../../lib/plan/phase-view';
import type { LayerSetting, LayerState } from '../layer-setting';
import type { RoomRow } from '../rooms';

/** What the left panel reads once and hands every section (its subscriptions stay in LeftPanel). */
export type SectionContext = {
  readonly layers: LayerSetting;
  readonly layerState: LayerState;
  readonly eyes: PhaseEyes;
  readonly rows: readonly RoomRow[];
  readonly selectedId: string | null;
  /** Selects the room and zooms to it (LeftPanel's room-row press). */
  readonly pick: (row: RoomRow) => void;
};

export type LeftPanelSection = {
  /** Unique, the file's name. */
  readonly id: string;
  /** Lower first: Phase 100, Overlays 200, Rooms 300 (S03's order). */
  readonly order: number;
  readonly Section: (ctx: SectionContext) => ReactElement;
};
