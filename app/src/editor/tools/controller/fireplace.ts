// EZD-653 (Q-0789; AC-EZD-653-1; phase-57 EZD-653 "placed against a wall like a fixture with the View's status"): with
// a fireplace chosen in the Fixtures panel, a click (a mouse press, or a touch lift) on or near a wall places it with
// its back on that wall's face, on the side clicked (fireplace-tool.ts). The raw point is used, as a wall fixture's
// is, so the side of the wall clicked is kept. A click off every wall says so and places nothing.
import type { FireplaceConstruction } from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { placeFireplace } from '../fireplace-tool';
import { NO_CONTEXT, captureIn, freeSnap, newStatus, type DrawingCore } from './core';

export function onFireplacePointer(
  c: DrawingCore,
  event: PlanPointerEvent,
  construction: FireplaceConstruction,
): void {
  const level = c.level;
  if (level === null) return;
  c.lastSnap = freeSnap(c, event.model);
  c.lastContext = NO_CONTEXT;
  const click = event.pointerType === 'touch' ? event.kind === 'up' : event.kind === 'down';
  if (click) {
    const change = placeFireplace(construction, event.model, {
      level,
      objects: c.walls,
      newId: c.newId,
      captureIn: captureIn(c),
      status: newStatus(c),
    });
    if (change === null) c.deps.onMessage('office.fixtures.fireplace_invalid');
    else c.store.applyEdit([change]);
  }
  c.emitFrame();
}
