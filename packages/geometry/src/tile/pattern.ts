// EZD-3128 (2.5D build spec "Selection types", row Tile or plank: "One tile or plank image, size, layout pattern
// (stack, offset, herringbone, diagonal), grout width and color"; "Pattern built from the single image at true scale";
// AC-EZD-3128-1..3; vault/build/assumptions/EZD-3128.md): the repeating unit of a tile or plank pattern. Pure; the
// same inputs always give the same unit. Lengths are inches and are never rounded.
//
// Frame: the unit is a rectangle `width` x `height` from its lower-left corner, x to the right, y up. Laid edge to edge
// it covers the surface. A tile's length runs along its own x, its width along its own y; each tile is given by its
// center and its `rotation` (degrees, counter-clockwise) on the surface. The unit itself is laid on the surface turned
// by the unit's `rotation`, so a tile's angle inside the unit is `tile.rotation - unit.rotation`. A tile may run past
// the unit's edge; the part outside shows in the next unit over (a painter draws it wrapped).
// - stack: a plain grid, one tile in a unit (length + grout) x (width + grout).
// - offset: the stack grid with every other row shifted by half of (tile length + grout); a unit two rows high.
// - diagonal: the stack unit, laid turned 45 degrees; every tile is turned 45 degrees on the surface.
// - herringbone: layout.ts's herringbone (pairs of tiles at right angles, the zig-zag along x): its two cell steps
//   turn into (sqrt 2 (short + grout), 0) and (0, sqrt 2 (long + grout)), so the unit is that rectangle with one
//   tile at -45 degrees and one at +45 degrees.

export const TILE_UNIT_PATTERNS = ['stack', 'offset', 'herringbone', 'diagonal'] as const;
export type TileUnitPattern = (typeof TILE_UNIT_PATTERNS)[number];

export type TileUnitInput = {
  pattern: TileUnitPattern;
  /** The tile's short side as sold (inches); runs along the tile's own y. */
  width: number;
  /** The tile's long side as sold (inches); runs along the tile's own x. */
  length: number;
  /** The joint between tiles (inches); 0 is butted. */
  grout: number;
};

export type UnitTile = { x: number; y: number; rotation: number };

export type TileUnit = {
  pattern: TileUnitPattern;
  width: number;
  height: number;
  /** The angle the unit is laid at on the surface, degrees counter-clockwise. */
  rotation: number;
  tileLength: number;
  tileWidth: number;
  grout: number;
  tiles: UnitTile[];
};

const ROOT_HALF = Math.SQRT1_2;

// v in [0, m); a value within float noise of m reads as 0.
function wrap(v: number, m: number): number {
  const r = ((v % m) + m) % m;
  return m - r < 1e-9 * m ? 0 : r;
}

/** The repeating unit of a pattern, or null when a size is not above zero or the grout is negative. */
export function tilePatternUnit(input: TileUnitInput): TileUnit | null {
  const { pattern, width: w, length: l, grout: g } = input;
  if (!(Number.isFinite(w) && w > 0 && Number.isFinite(l) && l > 0 && Number.isFinite(g) && g >= 0))
    return null;
  const base = { pattern, tileLength: l, tileWidth: w, grout: g };
  const pw = l + g;
  const ph = w + g;
  if (pattern === 'stack' || pattern === 'diagonal') {
    const turn = pattern === 'diagonal' ? 45 : 0;
    return {
      ...base,
      width: pw,
      height: ph,
      rotation: turn,
      tiles: [{ x: l / 2, y: w / 2, rotation: turn }],
    };
  }
  if (pattern === 'offset')
    return {
      ...base,
      width: pw,
      height: 2 * ph,
      rotation: 0,
      tiles: [
        { x: l / 2, y: w / 2, rotation: 0 },
        { x: pw / 2 + l / 2, y: ph + w / 2, rotation: 0 },
      ],
    };
  // Herringbone. Before the turn (layout.ts frameTiles): the long side L, the short side S, Lc = L + g, Sc = S + g;
  // the horizontal tile is [0, L] x [0, S] and the vertical one [-Sc, -Sc + S] x [0, L]. The turn is -45 degrees:
  // (x, y) -> ((x + y) / sqrt 2, (y - x) / sqrt 2).
  const L = Math.max(w, l);
  const S = Math.min(w, l);
  const Lc = L + g;
  const Sc = S + g;
  const uw = Math.SQRT2 * Sc;
  const uh = Math.SQRT2 * Lc;
  const turn = (x: number, y: number, rotation: number): UnitTile => ({
    x: wrap((x + y) * ROOT_HALF, uw),
    y: wrap((y - x) * ROOT_HALF, uh),
    rotation: rotation - 45,
  });
  return {
    ...base,
    tileLength: L,
    tileWidth: S,
    width: uw,
    height: uh,
    rotation: 0,
    tiles: [turn(L / 2, S / 2, 0), turn(-Sc + S / 2, L / 2, 90)],
  };
}

/** A tile's four corners on the surface frame of its unit (the unit's own rotation not applied), counter-clockwise. */
export function unitTileCorners(
  unit: TileUnit,
  tile: UnitTile,
  dx = 0,
  dy = 0,
): { x: number; y: number }[] {
  const a = ((tile.rotation - unit.rotation) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const hl = unit.tileLength / 2;
  const hw = unit.tileWidth / 2;
  return [
    [-hl, -hw],
    [hl, -hw],
    [hl, hw],
    [-hl, hw],
  ].map(([u, v]) => ({ x: tile.x + dx + u! * c - v! * s, y: tile.y + dy + u! * s + v! * c }));
}
