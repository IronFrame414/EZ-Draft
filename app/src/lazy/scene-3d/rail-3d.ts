// EZD-1008 (S07 Layout "Tool rail: standard rail plus the code Check button. Drawing tools switch to the Plan tab with
// that tool active"; S07 Controls "Rail drawing tools"; 04 Tool rail "Shown on"; AC-EZD-1008-1; vault/build/
// assumptions/EZD-1008.md Settled "Rail on 3D"): the 3D screen's use of the standard rail (editor/tools/DrawingRail.tsx
// `screen`), made here with the scene so the editor entry carries none of it (11 Budgets). The rail shows the tools 04
// shows on 3D, in the user's order and with Plan's hidden and paused states. Select and Measure act on 3D (Measure
// shows pressed while the 3D Measure is on); Catalog, Check, Help and the Assistant do what they do on Plan, over the
// 3D canvas; any other tool opens Plan and the rail then turns it on there.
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
import type { MeasureTool3d } from './measure';

// 04 Tool rail "Shown on": Text and Revision cloud are Plan and Sheets, Sketch is Plan; Detail and Reference (Plan)
// are left out by the rail itself on a screen.
const NOT_ON_3D = new Set(['text', 'sketch', 'revision-cloud']);

/** 04 Tool rail "Shown on": the tools shown on Plan and 3D, or on every editor tab. */
export const RAIL_3D_TOOLS: readonly string[] = [
  SELECT_RAIL_TOOL,
  ...DRAWING_RAIL_TOOLS.filter((t) => !NOT_ON_3D.has(t.id)),
  CABINETS_RAIL_TOOL,
  COUNTERTOPS_RAIL_TOOL,
  ELECTRICAL_RAIL_TOOL,
]
  .map((t) => t.id)
  // Ceiling, Catalog, Measure, the Assistant, Check and Help (editor/ceiling/surface.ts, tools/DrawingRail.tsx).
  .concat(['ceiling', 'catalog', MEASURE_RAIL_TOOL.id, 'assistant', 'check', 'help']);

const SELECT = SELECT_RAIL_TOOL.id;
const MEASURE = MEASURE_RAIL_TOOL.id;

// The presses that stay on 3D and do what they do on Plan.
const STAYS_ON_3D = new Set(['catalog', 'assistant', 'check', 'help']);

export function rail3d(
  measure: Pick<MeasureTool3d, 'on' | 'set'>,
  page: Pick<FeaturePage, 'view' | 'viewPressed'> | undefined,
): RailScreen {
  return {
    tools: RAIL_3D_TOOLS,
    activeId: measure.on() ? MEASURE : SELECT,
    onSelect(id) {
      if (id === MEASURE || id === SELECT) {
        measure.set(id === MEASURE && !measure.on());
        return true;
      }
      if (STAYS_ON_3D.has(id)) return false;
      // Plan, then the rail turns the tool on there (false: the press goes on).
      page?.viewPressed.notify('plan');
      page?.view.set('plan');
      return false;
    },
  };
}
