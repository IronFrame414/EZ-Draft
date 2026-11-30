// EZD-513 (S05 Controls "Height and material tag ... Tag reads from the ceiling data"; AC-EZD-513-2): each ceiling tag.
// The drawing itself is ../ceiling-shapes.ts (EZD-1917 only registers it).
import { ceilingTagItems } from '../ceiling-shapes';
import type { CeilingDrawer } from './types';

export const drawer: CeilingDrawer = {
  id: 'tags',
  order: 800,
  draw: ({ objects, level }) => ceilingTagItems(objects, level),
};
