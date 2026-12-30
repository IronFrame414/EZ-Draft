// EZD-1008 (S07 Layout "Tool rail: standard rail plus the code Check button. Drawing tools switch to the Plan tab with
// that tool active"; S07 Controls "Rail drawing tools"; 04 Tool rail "Shown on"; AC-EZD-1008-1; vault/build/
// assumptions/EZD-1008.md Settled "Rail on 3D"): the 3D screen's use of the standard rail (editor/tools/DrawingRail.tsx
// `screen`), made here with the scene so the editor entry carries none of it (11 Budgets). The rail shows the tools 04
// shows on 3D, in the user's order and with Plan's hidden and paused states. Select and Measure act on 3D (Measure
// shows pressed while the 3D Measure is on); Catalog, Check, Help and the Assistant do what they do on Plan, over the
// 3D canvas; any other tool opens Plan and the rail then turns it on there.
// EZD-3071 (2.5D build spec "Tools by view", 3D "Select, and place on a face"; AC-EZD-3071-4): with the session's
// place on a face tool, the rail adds its button (shown where Wall is, paused where Wall is); Select, Measure and it
// are one choice, so turning one on turns the others off.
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
import type { RailTool } from '../../components/shell/rail-types';
import type { MeasureTool3d } from './measure';
import { PLACE_ON_FACE_KEY, PLACE_ON_FACE_TOOL_ID, type PlaceTool3d } from './place-tool-3d';

// 04 Tool rail "Shown on": Text and Revision cloud are Plan and Sheets, Sketch is Plan, EZD-3057's Cabinet is Plan (2.5D build spec "Tools by view"); Detail and Reference (Plan)
// are left out by the rail itself on a screen.
// EZD-3060: the Room line tool is Plan only (2.5D build spec "Tools by view").
const NOT_ON_3D = new Set([
  'text',
  'sketch',
  'revision-cloud',
  'cabinet',
  'devices',
  'room-line',
  // EZD-3061: the Ceiling light and Floor and ceiling items tools are Plan only (2.5D build spec "Tools by view").
  'ceiling-light',
  'floor-ceiling-items',
]);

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

// EZD-3071 (AC-EZD-3071-4; vault/build/assumptions/EZD-3071.md): the place on a face button. Kept here, not in
// editor/tools/tool-defs.ts, so its label stays in the 3D screen's lazy messages, which come with this rail. Its key
// is Shift+E (Place3d.tsx usePlaceKey), shown in its tooltip as every rail tool's key is (EZD-1708).
export const PLACE_ON_FACE_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: PLACE_ON_FACE_TOOL_ID,
  icon: 'ads_click',
  label: 'office.scene3d_layers.place.tool',
  shortcut: PLACE_ON_FACE_KEY,
};
const PLACE = PLACE_ON_FACE_TOOL_ID;

export function rail3d(
  measure: Pick<MeasureTool3d, 'on' | 'set'>,
  page: Pick<FeaturePage, 'view' | 'viewPressed'> | undefined,
  place?: Pick<PlaceTool3d, 'on' | 'set'>,
): RailScreen {
  return {
    tools: RAIL_3D_TOOLS,
    activeId: measure.on() ? MEASURE : place?.on() ? PLACE : SELECT,
    ...(place === undefined ? {} : { extra: [{ tool: PLACE_ON_FACE_RAIL_TOOL, like: 'wall' }] }),
    onSelect(id) {
      if (id === MEASURE || id === SELECT || (id === PLACE && place !== undefined)) {
        const measureOn = id === MEASURE && !measure.on();
        const placeOn = id === PLACE && !(place?.on() ?? false);
        // Off first, so the two are never on together.
        if (!measureOn) measure.set(false);
        if (!placeOn) place?.set(false);
        if (measureOn) measure.set(true);
        if (placeOn) place?.set(true);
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
