// EZD-513 (S05 Controls "Soffit, tray, coffer ... edges get dimensions"; AC-EZD-513-1): each soffit, tray, coffer and
// crown on a shown room, then the outline being drawn. Added after the floor list's dimensions are left out, so the
// edge dimensions stay. The drawing itself is ../ceiling-shapes.ts (EZD-1917 only registers it).
import { ceilingShapeItems, shapeDraftItems } from '../ceiling-shapes';
import type { CeilingDrawer } from './types';

export const drawer: CeilingDrawer = {
  id: 'shapes',
  order: 700,
  draw: ({ objects, level, rooms, shapeDraft }) => [
    ...ceilingShapeItems(objects, level, rooms),
    ...shapeDraftItems(shapeDraft),
  ],
};
