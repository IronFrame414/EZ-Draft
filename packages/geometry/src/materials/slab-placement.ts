// EZD-3129 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein direction"; "Image at
// true size; the user can place where it falls"; AC-EZD-3129-1..3; vault/build/assumptions/EZD-3129.md): where a slab
// image falls on one surface, for the 3D materials (EZD-3133) and the render materials file. Pure.
//
// The surface's own frame: its origin is the surface's own corner, x runs along the surface and y up it (for a
// counter, from its front edge toward the wall), in inches. The slab is drawn once at its real size and never
// repeated; where it does not reach, the surface shows past the slab's edge.
//
//   - Vein horizontal: the image lies unturned, its real width along x and its real height along y.
//   - Vein vertical: the image is turned a quarter turn counter-clockwise, so its real width runs up the surface (y)
//     and its real height along it (x).
//   - The offset is the slot's placement: the lower-left corner (smallest x and y) of the image as it lies on the
//     surface, after any turn, from the surface's origin. A slot with no placement reads as 0, 0.
//
// The selection is read by shape only (kind and data), so the app's selection rows pass straight in.

export type SlabPoint = { x: number; y: number };

/** A selection as the app stores it; only a stone_slab's width, height and vein are read. */
export type SlabSelectionLike = {
  kind: string;
  data: unknown;
};

export type SlabSurfaceSize = { width: number; height: number };

export type SlabLayout = {
  /** The image's lower-left corner on the surface, from the surface's origin, in inches. */
  offset: SlabPoint;
  /** The image's footprint on the surface after its turn: width along x, height up y, in inches. */
  size: { width: number; height: number };
  /** Quarter turns counter-clockwise: 0 for a horizontal vein, 1 for a vertical one. */
  quarterTurns: 0 | 1;
  /** Always false: a slab is drawn once at true size, never repeated across the surface. */
  repeats: false;
  /** The part of the surface the image spans, as fractions of the image (texture repeat with no wrap). */
  span: { across: number; up: number };
  /** True when the image reaches every point of the surface. */
  covers: boolean;
};

const ORIGIN: SlabPoint = { x: 0, y: 0 };

const isSize = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const isCoord = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** True when the selection is a stone or slab with a real size and a vein direction. */
export function isSlabSelection(selection: SlabSelectionLike | null | undefined): boolean {
  if (selection == null || selection.kind !== 'stone_slab') return false;
  if (typeof selection.data !== 'object' || selection.data === null) return false;
  const d = selection.data as { width?: unknown; height?: unknown; vein?: unknown };
  return isSize(d.width) && isSize(d.height) && (d.vein === 'horizontal' || d.vein === 'vertical');
}

/**
 * The placement a slot's image is offset by: the stored placement when the slot's selection is a stone or slab,
 * else 0, 0 (a placement on any other selection is ignored).
 */
export function slabOffsetOf(
  selection: SlabSelectionLike | null | undefined,
  placement: { x?: unknown; y?: unknown } | null | undefined,
): SlabPoint {
  if (!isSlabSelection(selection) || placement == null) return { ...ORIGIN };
  return { x: isCoord(placement.x) ? placement.x : 0, y: isCoord(placement.y) ? placement.y : 0 };
}

/**
 * The slab image's offset, size and quarter turn on a surface of `surface` size, from the slot's selection and its
 * placement; null when the selection is not a stone or slab (other kinds lay out their own way).
 */
export function slabLayout(
  selection: SlabSelectionLike | null | undefined,
  placement: { x?: unknown; y?: unknown } | null | undefined,
  surface: SlabSurfaceSize,
): SlabLayout | null {
  if (!isSlabSelection(selection)) return null;
  const d = selection!.data as { width: number; height: number; vein: 'horizontal' | 'vertical' };
  const vertical = d.vein === 'vertical';
  const size = vertical ? { width: d.height, height: d.width } : { width: d.width, height: d.height };
  const offset = slabOffsetOf(selection, placement);
  const covers =
    offset.x <= 0 &&
    offset.y <= 0 &&
    offset.x + size.width >= surface.width &&
    offset.y + size.height >= surface.height;
  return {
    offset,
    size,
    quarterTurns: vertical ? 1 : 0,
    repeats: false,
    span: { across: surface.width / size.width, up: surface.height / size.height },
    covers,
  };
}
