// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item. | Requires Edit model and
// edit lock. New object takes the phase from the status-bar toggle."): where a dropped card places its item, read from
// the editor feature context by the lazy catalog drawer, so none of it is in the editor's first load.
import type { CatalogDropTarget } from './drop-target';
import type { EditorFeatureContext } from '../features/types';
import { chosenFloor } from '../floors/floors';
import { newObjectId } from '../tools/model-changes';

/**
 * EZD-1602: where a dropped card places its item; null (cards do not drag) unless the editor is ready, the member may
 * edit (Edit model, the lock, the working copy) and the Plan tab shows its floor view (not Ceiling or Both).
 */
export function catalogDropTarget(ctx: EditorFeatureContext): CatalogDropTarget | null {
  const ready = ctx.ready;
  if (
    ready === undefined ||
    !ctx.mayEdit ||
    (ctx.shownView ?? 'plan') !== 'plan' ||
    ctx.page?.surface.get().surface !== 'floor'
  )
    return null;
  // The controllers are read at the drop, not while drawing.
  const c = () => ready.controllers;
  const floors = ctx.floors;
  return {
    store: {
      getState: () => c().routed.getState(),
      applyEdit: (changes) => c().routed.applyEdit(changes),
    },
    handle: {
      screenToModel: (p) => c().plan.handle.screenToModel(p),
      getPixelsPerInch: () => c().plan.handle.getPixelsPerInch(),
    },
    chosenFloor: () => chosenFloor(floors),
    // EZD-3038b: the Original layout step sets the status of a placed item.
    newStatus: () => c().originalLayout.newObjectStatus(),
    newId: newObjectId,
    select: (ids) => c().selection.select(ids),
    onMessage: ready.onMessage,
    // EZD-3034: the Defaults the device tools read (DeviceTools `mounting`).
    defaults: () => ctx.defaults?.get() ?? null,
  };
}
