// EZD-3128 (2.5D build spec "Selection types", row Tile or plank: "Pattern built from the single image at true scale";
// ticket "A lazy browser helper paints that unit from the one image with grout-colored joints into a texture for
// EZD-3133"; vault/build/assumptions/EZD-3128.md): paints one repeating unit of a tile or plank pattern
// (packages/geometry/src/tile/pattern.ts) from the selection's one tile image. The unit is filled with the grout color,
// then the image is drawn once per tile, stretched to the tile's length and width and turned to its angle inside the
// unit; a tile that runs past the unit's edge is drawn again from the units around it, so the texture repeats with no
// seam. The caller lays the texture `widthInches` x `heightInches` on the surface, turned by `rotation` degrees
// (diagonal's 45), so the pattern keeps its true scale.
// Browser only and lazy: nothing imports it statically; EZD-3133 loads it with import(). It imports no three and no
// zod, and takes its canvas from the caller.
import type { TileUnit } from '@ezdraft/geometry';

/** The 2D drawing calls the painter uses (CanvasRenderingContext2D and its offscreen twin both have them). */
export type TilePaintContext = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
};

export type TilePaintCanvas = { width: number; height: number; getContext(kind: '2d'): unknown };

export type TileTexture<C extends TilePaintCanvas> = {
  canvas: C;
  /** The unit's real size: the texture covers this much of the surface. */
  widthInches: number;
  heightInches: number;
  /** Degrees counter-clockwise the texture is laid at on the surface. */
  rotation: number;
};

// Pixels per inch, and the longest side a texture may have (a common GPU texture limit kept small for phones).
export const TILE_TEXTURE_PX_PER_INCH = 16;
export const TILE_TEXTURE_MAX_PX = 2048;

/**
 * The unit painted into a canvas made by `makeCanvas` (document.createElement('canvas') or new OffscreenCanvas),
 * or null when the canvas has no 2D context.
 */
export function paintTileUnit<C extends TilePaintCanvas>(
  unit: TileUnit,
  image: CanvasImageSource,
  groutColor: string,
  makeCanvas: (width: number, height: number) => C,
  pxPerInch: number = TILE_TEXTURE_PX_PER_INCH,
): TileTexture<C> | null {
  const scale = Math.min(pxPerInch, TILE_TEXTURE_MAX_PX / Math.max(unit.width, unit.height));
  const pw = Math.max(1, Math.round(unit.width * scale));
  const ph = Math.max(1, Math.round(unit.height * scale));
  const canvas = makeCanvas(pw, ph);
  const ctx = canvas.getContext('2d') as TilePaintContext | null;
  if (ctx === null) return null;
  // The canvas's own pixels per inch on each side, so the unit fills it exactly after the rounding to whole pixels.
  const sx = pw / unit.width;
  const sy = ph / unit.height;
  ctx.fillStyle = groutColor;
  ctx.fillRect(0, 0, pw, ph);
  const reach = Math.hypot(unit.tileLength, unit.tileWidth) / 2;
  for (const tile of unit.tiles) {
    const angle = ((tile.rotation - unit.rotation) * Math.PI) / 180;
    const i0 = Math.floor((-reach - tile.x) / unit.width);
    const i1 = Math.ceil((unit.width + reach - tile.x) / unit.width);
    const j0 = Math.floor((-reach - tile.y) / unit.height);
    const j1 = Math.ceil((unit.height + reach - tile.y) / unit.height);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const cx = tile.x + i * unit.width;
        const cy = tile.y + j * unit.height;
        if (
          cx + reach <= 0 ||
          cx - reach >= unit.width ||
          cy + reach <= 0 ||
          cy - reach >= unit.height
        )
          continue;
        ctx.save();
        // The unit's y runs up; the canvas's runs down, so the turn is mirrored.
        ctx.translate(cx * sx, (unit.height - cy) * sy);
        ctx.rotate(-angle);
        const w = unit.tileLength * sx;
        const h = unit.tileWidth * sy;
        ctx.drawImage(image, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
  }
  return { canvas, widthInches: unit.width, heightInches: unit.height, rotation: unit.rotation };
}
