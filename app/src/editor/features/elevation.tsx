// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room. A wall
// picker and previous and next buttons switch walls"; "UI requirements > Screen layout": "Left panel: ... walls and
// layers in Elevation"; AC-EZD-3043-1 to -5): the Elevation screen as a registry feature. It covers the plan as 3D and
// Sheets do. Its left panel lists the faces (the wall picker); its canvas has Previous and Next over the chosen face's
// drawing. The screen, its geometry and its messages load as the lazy part `elevation-view` when the screen first
// shows (CLAUDE.md rule 11), so this file holds only the switch.
// - `?view=elevation` opens the editor on it (FeatureProps.initialView); `openElevation(ctx, wallId, side)` opens it on
//   one face, for other tickets.
// - EZD-3068 (AC-EZD-3068-1): the header's Elevation tab, second, listed once the plan canvas is up (as 3D and Render).
// - EZD-3049 (2.5D build spec "Tools by view", Elevation "Select, Electrical"; AC-EZD-3049-4): while the screen shows,
//   the rail is the standard one with the screen's tools (elevationRail): Select, and the Electrical tool, which
//   follows Wall (absent without Edit model, paused without the edit lock), with Check and Help at the bottom as on
//   every tab. The tool's state is the page's (page.elevationTool), which the canvas reads to place; it turns off when
//   the screen goes.
// - EZD-3050 (2.5D build spec "Tools by view", Elevation "Select, Electrical, Wall lights, Plumbing, Cabinet"): Wall
//   lights and Plumbing join the rail after Electrical, one choice with it (page.elevationTool's `tool`).
// - EZD-3052 (Elevation "Cabinet"): the Cabinet tool joins last; it places the standard configuration chosen on its
//   card on the shown wall face (lazy-part elevation-cabinet-tool.ts).
// - EZD-3051 ("Input and editing > Editing": "Clicking selects; the inspector shows editable fields for the
//   selection"; AC-EZD-3051-4): while the screen shows, the inspector place holds the editor's inspector panel (the
//   Plan's, as 3D shows it) on the session's selection: a device clicked in the elevation shows its fields, nothing
//   selected shows what the Plan shows then. It is always there, so a first click does not resize the drawing under
//   the pointer as a drag starts.
import type { WallFaceSide } from '@ezdraft/geometry/walls';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import { lazyPart, useLazy } from '../shared/lazy-part';
import { useStoreValue } from '../shared/use-store-value';
import { LazyInspectorPanel } from '../editor-lazy-parts';
import type { RailScreen } from '../tools/DrawingRail';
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

/** EZD-3049: the tool ids the Elevation rail shows from the standard rail (its placing tools are its own, `extra`). */
export const ELEVATION_RAIL_TOOLS: readonly string[] = ['select', 'check', 'help'];

// EZD-3052: the rail until the screen's module (which holds elevationRail and the placing tools) has loaded: Select,
// Check and Help, so the Plan's tools never show on the Elevation screen.
const LOADING_RAIL: RailScreen = { tools: ELEVATION_RAIL_TOOLS, activeId: 'select', onSelect: () => false };

const part = (ctx: EditorFeatureContext, name: 'panel' | 'canvas') =>
  ctx.ready && ctx.page ? <LazyElevation part={name} ctx={ctx} /> : null;

export const feature: EditorFeature = {
  id: 'elevation',
  // Before 3D (the spec's tab order: Plan, Elevation, 3D, Sheets, Render, Takeoff).
  order: 490,
  active: shows,
  screen: {
    view: 'elevation',
    available: (ctx) => ctx.planUp === true,
    shows,
    hidesPlan: true,
    // EZD-3049: the standard rail, with the screen's tools.
    standardRail: shows,
  },
  // EZD-3049: the editor draws again when the tool turns on or off (the rail's pressed button reads it).
  usePage: (ctx) => {
    useStoreValue(ctx.page?.elevationTool, (v) => v.get(), null);
    // EZD-3052: and once the screen's module arrives, so the rail gets its placing tools.
    useLazy(elevationModule, shows(ctx));
    return undefined;
  },
  // EZD-3051: the selection's inspector while the screen shows: the lazy part draws the editor's inspector panel, given
  // here as 3D gives it (importing it in the lazy part moved bytes into the editor's first download).
  screenInspector: (ctx) =>
    shows(ctx) && <LazyElevation part="inspector" ctx={ctx} Panel={LazyInspectorPanel} />,
  // EZD-3052: elevationRail is the screen module's (lazy/elevation-view/elevation-rail.ts), out of the first load.
  railProps: (ctx) =>
    shows(ctx) && ctx.page
      ? { screen: elevationModule.peek()?.elevationRail(ctx.page, ctx.ready?.bindings) ?? LOADING_RAIL }
      : {},
  leave: (ctx) => {
    const tool = ctx.page?.elevationTool;
    if (tool?.get().on) tool.set({ ...tool.get(), on: false });
  },
  screenCanvas: (ctx) => part(ctx, 'canvas'),
  screenLeftPanel: (ctx) => part(ctx, 'panel'),
};
