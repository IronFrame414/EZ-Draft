// EZD-3049, EZD-3050, EZD-3052 (2.5D build spec "Tools by view", Elevation "Select, Electrical, Wall lights,
// Plumbing, Cabinet"; vault/build/assumptions/EZD-3049.md, EZD-3050.md, EZD-3052.md): the Elevation screen's rail
// tools and its use of the standard rail. EZD-3052 moved them here from editor/tools/tool-defs.ts and
// editor/features/elevation.tsx, so they load with the screen and not in the editor's first load (CLAUDE.md rule 11):
// the feature's railProps reads elevationRail from this module once it has loaded.
// - Electrical: its own id (`electrical` is Electrical mode, Shift+J); its key is the key map's Devices key (E).
// - Wall lights: the key map's light key (the recessed light row, L). Plumbing: the Fixtures key (F).
// - Cabinet: its own id (`cabinet` is the Plan's tool), the Plan tool's icon and name, the Cabinet key (C).
import { keyLabel, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import type { ElevationTool, FeaturePage } from '../../editor/shared/feature-page';
import type { RailScreen } from '../../editor/tools/DrawingRail';
import type { RailTool } from '../../components/shell/rail-types';
import { CABINET_RAIL_TOOL, type ElevationToolName } from '../../editor/tools/tool-defs';

export const ELEVATION_ELECTRICAL_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-electrical',
  icon: 'bolt',
  label: 'office.tool.electrical',
  shortcut: 'E',
};
/** The key map command whose key turns the Elevation's Electrical tool on. */
export const ELEVATION_ELECTRICAL_COMMAND = 'devices';

export const ELEVATION_WALL_LIGHTS_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-wall-lights',
  icon: 'light',
  label: 'office.tool.wall_lights',
  shortcut: 'L',
};
/** The key map command whose key turns the Elevation's Wall lights tool on. */
export const ELEVATION_WALL_LIGHTS_COMMAND = 'recessed-light';
export const ELEVATION_PLUMBING_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-plumbing',
  icon: 'faucet',
  label: 'office.tool.plumbing',
  shortcut: 'F',
};
/** The key map command whose key turns the Elevation's Plumbing tool on. */
export const ELEVATION_PLUMBING_COMMAND = 'fixtures';

export const ELEVATION_CABINET_RAIL_TOOL: RailTool = { ...CABINET_RAIL_TOOL, id: 'elevation-cabinet' };
/** The key map command whose key turns the Elevation's Cabinet tool on. */
export const ELEVATION_CABINET_COMMAND = 'cabinet';

/**
 * EZD-3132 (ticket spec_ref "Add a Zones tool to the elevation view"): the Zones tool, after Cabinet. No key: every free
 * letter is a Plan tool's in the key map, and its card's buttons and the arrow and Delete keys are its keyboard path.
 */
export const ELEVATION_ZONES_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-zones',
  icon: 'format_paint',
  label: 'office.tool.zones',
};

/**
 * The tool ids the Elevation rail shows from the standard rail (its placing tools are its own, `extra`). Its own copy of
 * the feature's list: importing editor/features/elevation.tsx from here moved about 1,300 bytes into the first load.
 */
const ELEVATION_RAIL_TOOLS: readonly string[] = ['select', 'check', 'help'];

/** EZD-3050: the placing tool that is on, or null (Select). */
export const elevationToolOn = (t: ElevationTool): ElevationToolName | null =>
  t.on ? (t.tool ?? 'electrical') : null;

/**
 * EZD-3049: the Elevation screen's use of the standard rail. Select and the placing tools are one choice; Electrical
 * carries the key map's Devices key (E). Check and Help do what they do on Plan.
 * EZD-3050: Wall lights (the light key, L) and Plumbing (the Fixtures key, F) follow Electrical, in the spec's order.
 * A press on the tool that is on turns it off; a press on another placing tool switches to it.
 * EZD-3052: Cabinet (the Cabinet key, C) follows Plumbing, last as the spec lists it.
 * EZD-3132: Zones follows Cabinet; like the placing tools it shows only where the rail shows Wall (Edit model).
 */
export function elevationRail(
  page: Pick<FeaturePage, 'elevationTool'>,
  bindings?: ShortcutBindings,
): RailScreen {
  const tool = page.elevationTool;
  // EZD-3052: each tool's rail id is `elevation-` and its name (tool-defs.ts), so the name is read from the id.
  const placing = (
    [
      [ELEVATION_ELECTRICAL_RAIL_TOOL, ELEVATION_ELECTRICAL_COMMAND],
      [ELEVATION_WALL_LIGHTS_RAIL_TOOL, ELEVATION_WALL_LIGHTS_COMMAND],
      [ELEVATION_PLUMBING_RAIL_TOOL, ELEVATION_PLUMBING_COMMAND],
      [ELEVATION_CABINET_RAIL_TOOL, ELEVATION_CABINET_COMMAND],
    ] as const
  ).map(([t, command]): RailTool => {
    const key = bindings?.[command];
    return bindings ? { ...t, shortcut: key ? keyLabel(key) : undefined } : t;
  });
  // EZD-3132: Zones follows Cabinet, with no key.
  placing.push(ELEVATION_ZONES_RAIL_TOOL);
  const on = elevationToolOn(tool.get());
  return {
    tools: ELEVATION_RAIL_TOOLS,
    activeId: on ? `elevation-${on}` : 'select',
    extra: placing.map((t) => ({ tool: t, like: 'wall' })),
    onSelect(id) {
      const now = tool.get();
      const hit = placing.some((t) => t.id === id);
      if (id !== 'select' && !hit) return false;
      const name = id.slice(10) as ElevationToolName;
      tool.set(
        !hit || elevationToolOn(now) === name ? { ...now, on: false } : { ...now, on: true, tool: name },
      );
      return true;
    },
  };
}

