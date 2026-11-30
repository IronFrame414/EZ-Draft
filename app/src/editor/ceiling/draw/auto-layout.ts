// EZD-509 (S05 Controls "Auto-layout cans"): the cans auto-layout is showing, a dashed circle at each, not yet placed,
// over everything else. Moved from rcp-list.ts (EZD-1917).
import type { DrawingItem, Point } from '@ezdraft/geometry';
import { ZONE_LAYER } from './parts/shared';
import type { CeilingDrawer } from './types';

/** EZD-509: the auto-layout preview's object id (a ghost, never a model object, so a click never selects it). */
export const AUTO_LAYOUT_DRAFT_ID = 'auto-layout-draft';
/** EZD-509: a ghost can's radius in model inches (a 6" can). */
export const AUTO_LAYOUT_GHOST_RADIUS_IN = 3;

/** EZD-509: the cans auto-layout is showing: a dashed circle at each, not yet placed. */
export function autoLayoutDraftItems(points: readonly Point[]): DrawingItem[] {
  return points.map((center) => ({
    kind: 'arc' as const,
    role: 'hidden' as const,
    layer: ZONE_LAYER,
    objectId: AUTO_LAYOUT_DRAFT_ID,
    center,
    radius: AUTO_LAYOUT_GHOST_RADIUS_IN,
    startAngle: 0,
    endAngle: 360,
  }));
}

export const drawer: CeilingDrawer = {
  id: 'auto-layout',
  order: 900,
  draw: ({ cansDraft }) => autoLayoutDraftItems(cansDraft),
};
