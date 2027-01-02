// EZD-649 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-649 "Plan and RCP symbol: dashed rectangle (above)
// with both diagonals, in the drawing list"; AC-EZD-649-1; vault/build/assumptions/EZD-649.md Settled "Where skylights
// are placed and how they look", "RCP sheet optional"): the plan drawing of one skylight or tubular skylight. It sits
// above the cut, so each side and both diagonals are dashed (the hidden role, as a loft's outline is). The RCP keeps the
// same items from the floor list (app editor/ceiling/rcp-list.ts). Pure.
import type { DrawingItem } from './types';
import { fixtureOutline } from '../fixtures/fixtures';
import type { ModelObject } from '../schema';

export type SkylightObject = Extract<ModelObject, { type: 'skylight' }>;

/**
 * The plan items of one skylight, on its status layer: its four sides, then its two diagonals, all dashed. Its
 * corners are a fixture's outline (centre, axis, width, depth), so the editor's first download gains no new geometry
 * (11 Budgets).
 */
export function skylightItems(o: SkylightObject): DrawingItem[] {
  const c = fixtureOutline(o.data);
  return [0, 1, 2, 3, 4, 5].map((i) => ({
    layer: o.data.status,
    objectId: o.id,
    kind: 'line',
    role: 'hidden',
    from: c[i % 4]!,
    to: c[i < 4 ? (i + 1) % 4 : i - 2]!,
  }));
}
