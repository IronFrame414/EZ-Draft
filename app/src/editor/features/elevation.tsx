// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room. A wall
// picker and previous and next buttons switch walls"; "UI requirements > Screen layout": "Left panel: ... walls and
// layers in Elevation"; AC-EZD-3043-1 to -5): the Elevation screen as a registry feature. It covers the plan as 3D and
// Sheets do. Its left panel lists the faces (the wall picker); its canvas has Previous and Next over the chosen face's
// drawing. The screen, its geometry and its messages load as the lazy part `elevation-view` when the screen first
// shows (CLAUDE.md rule 11), so this file holds only the switch.
// - `?view=elevation` opens the editor on it (FeatureProps.initialView); `openElevation(ctx, wallId, side)` opens it on
//   one face, for other tickets.
// - The header tab is EZD-3068: until then `available` is false, so the header lists no Elevation tab.
// - EZD-3049 (2.5D build spec "Tools by view", Elevation "Select, Electrical"; AC-EZD-3049-4): while the screen shows,
//   the rail is the standard one with the screen's tools (elevationRail): Select, and the Electrical tool, which
//   follows Wall (absent without Edit model, paused without the edit lock), with Check and Help at the bottom as on
//   every tab. The tool's state is the page's (page.elevationTool), which the canvas reads to place; it turns off when
//   the screen goes.
import type { WallFaceSide } from '@ezdraft/geometry/walls';
import { keyLabel, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { FeaturePage } from '../shared/feature-page';
import { lazyPart } from '../shared/lazy-part';
import { useStoreValue } from '../shared/use-store-value';
import type { RailScreen } from '../tools/DrawingRail';
import { ELEVATION_ELECTRICAL_COMMAND, ELEVATION_ELECTRICAL_RAIL_TOOL } from '../tools/tool-defs';
import type { EditorFeature, EditorFeatureContext } from './types';

const elevationModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/elevation-view.messages'),
    import('../../lazy/elevation-view'),
  ),
);

// One part for the left panel and the canvas (the entry's size).
const LazyElevation = lazyPart(elevationModule, 'ElevationPart');

const shows = (ctx: EditorFeatureContext): boolean =>
  ctx.ready !== undefined && ctx.chosenView === 'elevation';

/** Opens the Elevation screen on one wall face (the face the room on `side` sees). */
export function openElevation(
  ctx: Pick<EditorFeatureContext, 'page'>,
  wallId: string,
  side: WallFaceSide,
): void {
  const page = ctx.page;
  if (page === undefined) return;
  page.elevationFace.set({ wallId, side });
  page.viewPressed.notify('elevation');
  page.view.set('elevation');
}

/** EZD-3049: the tool ids the Elevation rail shows from the standard rail (the Electrical tool is its own, `extra`). */
export const ELEVATION_RAIL_TOOLS: readonly string[] = ['select', 'check', 'help'];

/**
 * EZD-3049: the Elevation screen's use of the standard rail. Select and Electrical are one choice; Electrical carries
 * the key map's Devices key (E). Check and Help do what they do on Plan.
 */
export function elevationRail(
  page: Pick<FeaturePage, 'elevationTool'>,
  bindings?: ShortcutBindings,
): RailScreen {
  const tool = page.elevationTool;
  const key = bindings?.[ELEVATION_ELECTRICAL_COMMAND];
  const electrical =
    bindings === undefined
      ? ELEVATION_ELECTRICAL_RAIL_TOOL
      : { ...ELEVATION_ELECTRICAL_RAIL_TOOL, shortcut: key ? keyLabel(key) : undefined };
  return {
    tools: ELEVATION_RAIL_TOOLS,
    activeId: tool.get().on ? electrical.id : 'select',
    extra: [{ tool: electrical, like: 'wall' }],
    onSelect(id) {
      if (id === 'select') {
        tool.set({ ...tool.get(), on: false });
        return true;
      }
      if (id === electrical.id) {
        tool.set({ ...tool.get(), on: !tool.get().on });
        return true;
      }
      return false;
    },
  };
}

const part = (ctx: EditorFeatureContext, name: 'panel' | 'canvas') =>
  ctx.ready && ctx.page ? <LazyElevation part={name} ctx={ctx} /> : null;

export const feature: EditorFeature = {
  id: 'elevation',
  // Before 3D (the spec's tab order: Plan, Elevation, 3D, Sheets, Render, Takeoff).
  order: 490,
  active: shows,
  screen: {
    view: 'elevation',
    available: () => false,
    shows,
    hidesPlan: true,
    // EZD-3049: the standard rail, with the screen's tools.
    standardRail: shows,
  },
  // EZD-3049: the editor draws again when the tool turns on or off (the rail's pressed button reads it).
  usePage: (ctx) => {
    useStoreValue(ctx.page?.elevationTool, (v) => v.get(), null);
    return undefined;
  },
  railProps: (ctx) =>
    shows(ctx) && ctx.page ? { screen: elevationRail(ctx.page, ctx.ready?.bindings) } : {},
  leave: (ctx) => {
    const tool = ctx.page?.elevationTool;
    if (tool?.get().on) tool.set({ ...tool.get(), on: false });
  },
  screenCanvas: (ctx) => part(ctx, 'canvas'),
  screenLeftPanel: (ctx) => part(ctx, 'panel'),
};
