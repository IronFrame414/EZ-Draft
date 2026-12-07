// EZD-1022 (Q-0776; vault/build/assumptions/EZD-1022.md Settled "Floor-to-floor height storage"): where each floor
// stands in 3D. The lowest-ordered floor is at 0; each floor above stands at the sum of the floor-to-floor heights of
// the floors below it. A floor with no height typed uses its tallest wall's height, or the Defaults wall height when
// it has no walls. Floors go by `order`, then id (as the floor tools list them). Pure; inches.

export type StackFloor = { readonly id: string; readonly order: number; readonly heightToNext: number | null };
export type StackWall = { readonly level: string; readonly height: number };

const key = (id: string) => id.toLowerCase();

// The height from the floor to the next one up: the typed height, else the tallest wall, else the Defaults height.
export function floorToFloorHeight(
  floor: StackFloor,
  walls: readonly StackWall[],
  defaultWallHeight: number,
): number {
  if (floor.heightToNext !== null) return floor.heightToNext;
  const want = key(floor.id);
  let tallest: number | null = null;
  for (const w of walls)
    if (key(w.level) === want && (tallest === null || w.height > tallest)) tallest = w.height;
  return tallest ?? defaultWallHeight;
}

// Each floor's elevation, by its id in lower case.
export function floorElevations(
  floors: readonly StackFloor[],
  walls: readonly StackWall[],
  defaultWallHeight: number,
): Map<string, number> {
  const sorted = [...floors].sort(
    (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const out = new Map<string, number>();
  let at = 0;
  for (const f of sorted) {
    out.set(key(f.id), at);
    at += floorToFloorHeight(f, walls, defaultWallHeight);
  }
  return out;
}
