// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room. A wall
// picker and previous and next buttons switch walls"; "UI requirements > Screen layout": "Left panel: ... walls and
// layers in Elevation"; AC-EZD-3043-1 to -5): the Elevation screen as a registry feature. It covers the plan as 3D and
// Sheets do. Its left panel lists the faces (the wall picker); its canvas has Previous and Next over the chosen face's
// drawing. The screen, its geometry and its messages load as the lazy part `elevation-view` when the screen first
// shows (CLAUDE.md rule 11), so this file holds only the switch.
// - `?view=elevation` opens the editor on it (FeatureProps.initialView); `openElevation(ctx, wallId, side)` opens it on
//   one face, for other tickets.
// - The header tab is EZD-3068: until then `available` is false, so the header lists no Elevation tab.
import type { WallFaceSide } from '@ezdraft/geometry/walls';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import { lazyPart } from '../shared/lazy-part';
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

const part = (ctx: EditorFeatureContext, name: 'panel' | 'canvas') =>
  ctx.ready && ctx.page ? <LazyElevation part={name} ctx={ctx} /> : null;

export const feature: EditorFeature = {
  id: 'elevation',
  // Before 3D (the spec's tab order: Plan, Elevation, 3D, Sheets, Render, Takeoff).
  order: 490,
  active: shows,
  screen: { view: 'elevation', available: () => false, shows, hidesPlan: true },
  screenCanvas: (ctx) => part(ctx, 'canvas'),
  screenLeftPanel: (ctx) => part(ctx, 'panel'),
};
