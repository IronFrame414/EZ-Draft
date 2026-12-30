// EZD-1106 (S08 Layout "Tool rail: standard rail plus the code Check button"; 04 Tool rail "Shown on"; vault/build/
// assumptions/EZD-1106.md Settled "Render tab rail": "Standard rail as EZD-1008 does on 3D: drawing tools switch to
// Plan, plus Check and Catalog P"): the Render screen's use of the standard rail (editor/tools/DrawingRail.tsx
// `screen`). It shows the tools the 3D tab shows (rail-3d.ts); Catalog, Check, Help and the Assistant do what they do on
// Plan, over the Render screen; Select stays on (nothing on the Render screen is picked); any other tool, Measure
// included, opens Plan and the rail then turns it on there (Open "Measure on the Render tab").
import { SELECT_RAIL_TOOL } from '../../editor/selection/selection-controller';
import type { FeaturePage } from '../../editor/shared/feature-page';
import type { RailScreen } from '../../editor/tools/DrawingRail';
import {
  CABINETS_RAIL_TOOL,
  COUNTERTOPS_RAIL_TOOL,
  DRAWING_RAIL_TOOLS,
  ELECTRICAL_RAIL_TOOL,
  MEASURE_RAIL_TOOL,
} from '../../editor/tools/tool-defs';

// 04 Tool rail "Shown on": the 3D tab's list (lazy/scene-3d/rail-3d.ts RAIL_3D_TOOLS; a test holds them equal): Text
// and Revision cloud are Plan and Sheets, Sketch is Plan, EZD-3057's Cabinet is Plan (2.5D build spec "Tools by view"); Detail and Reference are left out by the rail on a screen.
// EZD-3060: the Room line tool is Plan only, as on 3D.
const NOT_ON_SCREEN = new Set(['text', 'sketch', 'revision-cloud', 'cabinet', 'devices', 'room-line',
  // EZD-3061: the Ceiling light and Floor and ceiling items tools are Plan only (2.5D build spec "Tools by view").
  'ceiling-light', 'floor-ceiling-items']);

export const RAIL_RENDER_TOOLS: readonly string[] = [
  SELECT_RAIL_TOOL,
  ...DRAWING_RAIL_TOOLS.filter((t) => !NOT_ON_SCREEN.has(t.id)),
  CABINETS_RAIL_TOOL,
  COUNTERTOPS_RAIL_TOOL,
  ELECTRICAL_RAIL_TOOL,
]
  .map((t) => t.id)
  .concat(['ceiling', 'catalog', MEASURE_RAIL_TOOL.id, 'assistant', 'check', 'help']);

const SELECT = SELECT_RAIL_TOOL.id;
const STAYS = new Set(['catalog', 'assistant', 'check', 'help']);

export function railRender(
  page: Pick<FeaturePage, 'view' | 'viewPressed'> | undefined,
): RailScreen {
  return {
    tools: RAIL_RENDER_TOOLS,
    activeId: SELECT,
    onSelect(id) {
      if (id === SELECT) return true;
      if (STAYS.has(id)) return false;
      page?.viewPressed.notify('plan');
      page?.view.set('plan');
      return false;
    },
  };
}
