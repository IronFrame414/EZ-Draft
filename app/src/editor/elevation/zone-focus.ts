// EZD-3132 (ticket spec_ref: "Selecting a zone opens the Material section of EZD-3125 for that zone's slot"): the zone
// the Elevation drawing last picked, shared by its canvas and its inspector part (two lazy parts on one page). The
// canvas selects the wall and sets the focus; the inspector hands it to the Material section, which opens and marks
// that slot. `seq` counts picks, so picking the same zone again opens the section again. One store per page.
import { createValueStore, type ValueStore } from '../shared/value-store';

export type ZoneFocus = { readonly wallId: string; readonly key: string; readonly seq: number };

const stores = new WeakMap<object, ValueStore<ZoneFocus | null>>();

/** The zone focus of `page` (the Elevation's FeaturePage, or any object the two parts share). */
export function zoneFocusOf(page: object): ValueStore<ZoneFocus | null> {
  let store = stores.get(page);
  if (store === undefined) {
    store = createValueStore<ZoneFocus | null>(null);
    stores.set(page, store);
  }
  return store;
}

/** Marks the slot `key` of wall `wallId` as the one to open. */
export function focusZone(store: ValueStore<ZoneFocus | null>, wallId: string, key: string): void {
  store.set({ wallId, key, seq: (store.get()?.seq ?? 0) + 1 });
}
