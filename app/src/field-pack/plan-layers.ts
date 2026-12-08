// EZD-1405 (S17 Layers button "Sheet with toggles: Existing, Demo, New, Electrical, Dimensions, Photo pins"; 03 Q-0664
// views rule "View, eyes ... work for view-only users without saving"; vault/build/assumptions/EZD-1405.md Settled
// "Layers sheet"): the Layers sheet's toggles, kept for this visit to the page only (nothing is saved). The plan opens
// as A3.0 Proposed draws (S17 Decision 9): Demo off, the rest on. Photo pins shows EZD-1410's pins.
export const FIELD_LAYERS = ['existing', 'demo', 'new', 'electrical', 'dimensions', 'photo_pins'] as const;
export type FieldLayer = (typeof FIELD_LAYERS)[number];

export const DEFAULT_LAYERS: ReadonlySet<FieldLayer> = new Set<FieldLayer>([
  'existing',
  'new',
  'electrical',
  'dimensions',
  'photo_pins',
]);

/** The toggles with one layer switched. */
export function toggleLayer(on: ReadonlySet<FieldLayer>, layer: FieldLayer): ReadonlySet<FieldLayer> {
  const next = new Set(on);
  if (next.has(layer)) next.delete(layer);
  else next.add(layer);
  return next;
}
