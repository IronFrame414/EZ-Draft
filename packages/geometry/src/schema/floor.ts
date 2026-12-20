// EZD-202 Build step 3 (vault/plans/EZD-202.md section 3 `floorDataSchema`): a floor's data is flat. A unique
// `order` is left to the floor tools (Q-0509).
// EZD-1022 (Q-0776; vault/build/assumptions/EZD-1022.md Settled "Floor-to-floor height storage"): `heightToNext` is
// the floor-to-floor height in inches, the distance from this floor to the floor above; null when none is typed (the
// floor's tallest wall stands in). The v7 to v8 step gives every stored floor null; absent reads as null (assumptions
// EZD-1022 Open), so a floor written before the step still parses.
import * as z from 'zod/mini';

export const floorDataSchema = z.strictObject({
  name: z.string().check(z.minLength(1)),
  order: z.int().check(z.gte(1)),
  heightToNext: z.optional(z.nullable(z.number().check(z.positive()))),
});
export type FloorData = z.infer<typeof floorDataSchema>;

// EZD-3003 (2.5D build spec "Project and levels": level.elevation, finished floor height relative to level 1): a
// floor's elevation in inches, read from the floors' heightToNext: 0 for the first floor, else the sum of heightToNext
// of the floors below it. Floors go by `order`, then id, as the floor tools and the 3D stack list them. A floor below
// with no height typed counts `fallbackHeight` (the project's wall height; vault/build/assumptions/EZD-3003.md).
// null when `floorId` is not one of `floors`.
export function floorElevation(
  floors: readonly { readonly id: string; readonly data: Pick<FloorData, 'order' | 'heightToNext'> }[],
  floorId: string,
  fallbackHeight: number,
): number | null {
  const want = floorId.toLowerCase();
  const sorted = [...floors].sort(
    (a, b) => a.data.order - b.data.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  let at = 0;
  for (const f of sorted) {
    if (f.id.toLowerCase() === want) return at;
    at += f.data.heightToNext ?? fallbackHeight;
  }
  return null;
}
