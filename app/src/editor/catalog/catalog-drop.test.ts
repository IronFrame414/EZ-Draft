// EZD-1602 (AC-EZD-1602-1; S09 Controls "Product card drag | Drag onto plan places the item. | New object takes the
// phase from the status-bar toggle."). A card's drag text dropped on the plan region: one edit (one undo step), the
// placed object selected, on the open floor. The region maps to the model at 2 px an inch from (0,0), so region point
// (100, 10) is model point (50, 5), inside the board run's SB36 (x 42 to 78, 24" deep), whose centre is (60, 12).
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../model/model-store';
import { boardModel, CAB_FLOOR } from '../cabinets/test-utils/board-run';
import { dropCatalogItem } from './catalog-drop';
import { catalogDragText } from './catalog-place';
import type { CatalogDropTarget } from './drop-target';

const ITEM = 'a0000000-0000-4000-8000-000000000001';
const NEW = 'b0000000-0000-4000-8000-000000000001';

function target(status: 'new' | 'existing' = 'new') {
  const store = createModelStore({ objects: boardModel() });
  const select = vi.fn();
  const onMessage = vi.fn();
  const t: CatalogDropTarget = {
    store,
    handle: { screenToModel: (p) => ({ x: p.x / 2, y: p.y / 2 }), getPixelsPerInch: () => 2 },
    chosenFloor: () => CAB_FLOOR,
    newStatus: () => status,
    newId: () => NEW,
    select,
    onMessage,
  };
  return { t, store, select, onMessage };
}

const sink = catalogDragText({
  id: ITEM,
  category: 'plumbing_fixtures',
  subcategory: 'sink',
  width: 33,
  depth: 22,
  height: 9,
})!;

describe('EZD-1602 a card dropped on the plan', () => {
  it('AC-EZD-1602-1: the sink lands centred on the sink base, selected, as one undo step', () => {
    const { t, store, select } = target('existing');
    expect(dropCatalogItem(t, sink, { x: 100, y: 10 })).toBe(NEW);
    const placed = store.getState().objects.get(NEW);
    expect(placed?.type).toBe('fixture');
    const data = placed?.data as {
      geometry: { center: { x: number; y: number } };
      status: string;
      level: string;
      attributes: { catalogItemId: string };
    };
    expect(data.geometry.center).toEqual({ x: 60, y: 12 });
    expect(data.status).toBe('existing');
    expect(data.level).toBe(CAB_FLOOR);
    expect(data.attributes.catalogItemId).toBe(ITEM);
    expect(select).toHaveBeenCalledWith([NEW]);
    store.undo();
    expect(store.getState().objects.has(NEW)).toBe(false);
  });

  it('a door dropped off every wall places nothing and says where it goes', () => {
    const { t, store, onMessage } = target();
    const door = catalogDragText({
      id: ITEM,
      category: 'windows_doors',
      subcategory: 'door',
      width: 36,
      depth: null,
      height: 80,
    })!;
    const before = store.getState().objects;
    expect(dropCatalogItem(t, door, { x: 120, y: 600 })).toBeNull();
    expect(store.getState().objects).toBe(before);
    expect(onMessage).toHaveBeenCalledWith('office.catalog_drawer.place_none');
  });

  it('text that is not a card drag is ignored', () => {
    const { t, onMessage } = target();
    expect(dropCatalogItem(t, 'hello', { x: 100, y: 10 })).toBeNull();
    expect(onMessage).not.toHaveBeenCalled();
  });
});
