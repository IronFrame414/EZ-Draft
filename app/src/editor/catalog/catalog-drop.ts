// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item."): a card's drag text
// dropped at a point of the plan region, placed on the open floor as one edit (one undo step) and selected; a drop
// that places nothing says where the item goes (vault/build/assumptions/EZD-1602.md). Pure apart from the target.
import type { Point } from '@ezdraft/geometry';
import { modelObjects } from '../cabinets/cabinet-view';
import { openFloorId } from '../plan/batches';
import { placeCatalogItem, readCatalogDrag } from './catalog-place';
import type { CatalogDropTarget } from './drop-target';

/** The id of the object placed, or null when the drop places nothing. */
export function dropCatalogItem(
  target: CatalogDropTarget,
  text: string,
  region: Point,
): string | null {
  const drag = readCatalogDrag(text);
  if (drag === null) return null;
  const state = target.store.getState();
  const level = openFloorId(state.objects, target.chosenFloor());
  if (level === null) return null;
  const placed = placeCatalogItem(drag, target.handle.screenToModel(region), {
    objects: modelObjects(state.objects),
    level,
    status: target.newStatus(),
    newId: target.newId,
    pixelsPerInch: target.handle.getPixelsPerInch(),
    highs: state.numberHighs,
    // EZD-3034: the mounting heights of the devices an appliance creates.
    defaults: target.defaults?.() ?? null,
  });
  if (placed === null) {
    target.onMessage('office.catalog_drawer.place_none');
    return null;
  }
  target.store.applyEdit(placed.changes);
  target.select([placed.id]);
  return placed.id;
}
