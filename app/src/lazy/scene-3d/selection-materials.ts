// EZD-3133 (2.5D build spec "Selections and materials": "The browser 3D view and the Blender render read the same
// material data"; AC-EZD-3133-2, -3; vault/build/assumptions/EZD-3133.md): what the 3D scene draws a materials file
// entry (lib/selections/materials-file.ts) with, while finishes are on (EZD-3072):
//
//   - color: a flat material of its hex value;
//   - product image: its picture repeated by its real size across the surface (imageRepeat, EZD-3127), so a 24" x 24"
//     image on a 120" x 96" zone repeats 5 x 4;
//   - tile or plank: one pattern unit painted from the tile image with grout-colored joints (tile-texture.ts,
//     EZD-3128), repeated by the unit's real size and laid at its turn (diagonal's 45 degrees);
//   - stone or slab: its picture once at real size, turned for a vertical vein, at the slot's placement
//     (slab-placement.ts, EZD-3129), never repeated.
//
// A wall face zone is drawn as a skin over its pieces (face-zones.ts) a hair off the face, with the openings cut out.
// A picture that fails to load answers null: the surface stays neutral and nothing is thrown. Part of the lazy
// scene-3d chunk; the tile painter is loaded by import() only (EZD-3128).
import { slabLayout } from '@ezdraft/geometry/materials';
import { tilePatternUnit, type WallSolid } from '@ezdraft/geometry';
import {
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  Float32BufferAttribute,
  Matrix4,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type MeshLambertMaterial,
} from 'three';
import { sceneSurfaceMaterial } from '../../editor/plan/scene-warmup';
import { imageRepeat, type RealSize } from '../../lib/selections/image-repeat';
import type { MaterialSelection } from '../../lib/selections/kinds';
import type { MaterialsFileMaterial, MaterialsFileZone } from '../../lib/selections/materials-file';
import { COARSE_TEXTURE_MAX_PX, FINISH_COARSE_QUERY, fitWithin } from './texture-fit';

export type PictureMaterial = Extract<MaterialsFileMaterial, { type: 'image' | 'tile' | 'slab' }>;

/** A picture as the scene lays it: the image, the real size one copy covers (inches) and its turn (degrees CCW). */
export type SelectionTexture = { image: unknown; width: number; height: number; rotation: number };

/** Where the scene reads the project's selections and their pictures; a test gives a stub (rule 5). */
export type SelectionSource = {
  /** The project's selection rows, or null when they cannot be read. */
  read(): Promise<readonly MaterialSelection[] | null>;
  /** The picture of `selectionId` laid out for `material`, or null (or a rejection) when it cannot be read. */
  texture(selectionId: string, material: PictureMaterial): Promise<SelectionTexture | null>;
};

// EZD-3133: how far a zone skin stands off its face, in inches. A band takes the place of the side's finish skin
// (scene FINISH_SKIN_IN, 0.05); an area zone (backsplash, shower area) stands in front of the bands behind it. Both stay
// under the tile lines (TILE_LINE_LIFT_IN, 0.1).
export const BAND_SKIN_IN = 0.05;
export const AREA_SKIN_IN = 0.075;

type Sized = { width: number; height: number };
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type ProjectSelectionDeps = {
  fetchImpl?: Fetch;
  loadImage?: (url: string) => Promise<Sized>;
  coarse?: () => boolean;
  scale?: (image: Sized, width: number, height: number) => unknown;
  /** Paints a tile unit; the default loads tile-texture.ts by import() and paints on a canvas. */
  paintTile?: (
    material: Extract<PictureMaterial, { type: 'tile' }>,
    image: unknown,
  ) => Promise<SelectionTexture | null>;
};

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('selection_image'));
    img.src = url;
  });
}

function scaleOnCanvas(image: Sized, width: number, height: number): unknown {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(image as HTMLImageElement, 0, 0, width, height);
  return canvas;
}

async function paintTileOnCanvas(
  m: Extract<PictureMaterial, { type: 'tile' }>,
  image: unknown,
): Promise<SelectionTexture | null> {
  const unit = tilePatternUnit({
    pattern: m.pattern,
    width: m.width,
    length: m.length,
    grout: m.groutWidth,
  });
  if (unit === null) return null;
  const { paintTileUnit } = await import('../../editor/materials/tile-texture');
  const painted = paintTileUnit(unit, image as CanvasImageSource, m.groutColor, (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });
  return painted === null
    ? null
    : {
        image: painted.canvas,
        width: painted.widthInches,
        height: painted.heightInches,
        rotation: painted.rotation,
      };
}

/** The project's selections (EZD-3124 route) and their stored pictures (EZD-3127 signed link), for the editor's 3D. */
export function projectSelections(
  projectId: string,
  deps: ProjectSelectionDeps = {},
): SelectionSource {
  const fetchImpl: Fetch = deps.fetchImpl ?? ((...a) => fetch(...a));
  const loadImage = deps.loadImage ?? loadImageElement;
  const coarse = deps.coarse ?? (() => window.matchMedia(FINISH_COARSE_QUERY).matches);
  const scale = deps.scale ?? scaleOnCanvas;
  const paintTile = deps.paintTile ?? paintTileOnCanvas;
  const base = `/api/projects/${encodeURIComponent(projectId)}/material-selections`;
  return {
    async read() {
      try {
        const res = await fetchImpl(base, { cache: 'no-store' });
        if (!res.ok) return null;
        const json = (await res.json()) as { selections?: MaterialSelection[] };
        return Array.isArray(json.selections) ? json.selections : null;
      } catch {
        return null;
      }
    },
    async texture(selectionId, material) {
      try {
        const res = await fetchImpl(`${base}/${encodeURIComponent(selectionId)}/image`, {
          cache: 'no-store',
        });
        if (!res.ok) return null;
        const url = ((await res.json()) as { url?: unknown }).url;
        if (typeof url !== 'string') return null;
        const loaded = await loadImage(url);
        const fit = coarse() ? fitWithin(loaded, COARSE_TEXTURE_MAX_PX) : loaded;
        const image =
          fit.width === loaded.width && fit.height === loaded.height
            ? loaded
            : scale(loaded, fit.width, fit.height);
        if (material.type === 'tile') return await paintTile(material, image);
        return { image, width: material.width, height: material.height, rotation: 0 };
      } catch {
        return null;
      }
    },
  };
}

/** A flat material of the selection's hex value. */
export function colorMaterial(hex: string): MeshLambertMaterial {
  return sceneSurfaceMaterial(new Color(hex));
}

/**
 * The material that lays `t` on a surface whose texture coordinates run 0 to 1 across `surface` inches (a surface of
 * 1 x 1 has its coordinates in inches); null when a size is not above zero.
 */
export function pictureMaterial(
  material: PictureMaterial,
  t: SelectionTexture,
  surface: RealSize,
): MeshLambertMaterial | null {
  const texture = new CanvasTexture(t.image as HTMLCanvasElement);
  texture.colorSpace = SRGBColorSpace;
  if (material.type === 'slab') {
    const lay = slabLayout(
      {
        kind: 'stone_slab',
        data: { width: material.width, height: material.height, vein: material.vein },
      },
      material.placement,
      surface,
    );
    if (lay === null || !(surface.width > 0 && surface.height > 0)) return null;
    // Once, never repeated: the texture coordinate (s, t) of a surface point (u W, v H) in the slab's own image.
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.matrixAutoUpdate = false;
    const { width: W, height: H } = surface;
    const { x: ox, y: oy } = lay.offset;
    const w = material.width;
    const h = material.height;
    if (lay.quarterTurns === 0) texture.matrix.set(W / w, 0, -ox / w, 0, H / h, -oy / h, 0, 0, 1);
    // A quarter turn counter-clockwise: the image's width runs up the surface and its height along it, from the right.
    else texture.matrix.set(0, H / w, -oy / w, -W / h, 0, 1 + ox / h, 0, 0, 1);
  } else {
    const r = imageRepeat(surface, { width: t.width, height: t.height });
    if (r === null) return null;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    if (t.rotation === 0) texture.repeat.set(r.across, r.up);
    else {
      // A turned unit (diagonal's 45 degrees): three's own rotation turns the 0-to-1 coordinates before the repeat
      // scales them, which shears the pattern on a surface that is not square. So the surface point (u W, v H) is
      // taken to inches first, then turned back by the unit's turn and divided by the unit's real size.
      texture.matrixAutoUpdate = false;
      const { width: W, height: H } = surface;
      const a = (t.rotation * Math.PI) / 180;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      texture.matrix.set(
        (c * W) / t.width,
        (sn * H) / t.width,
        0,
        (-sn * W) / t.height,
        (c * H) / t.height,
        0,
        0,
        0,
        1,
      );
    }
  }
  const m = sceneSurfaceMaterial(new Color(0xffffff));
  m.map = texture;
  return m;
}

/** An opening's rectangle on a wall face: `lo` to `hi` along the wall, `bottom` to `top` above the floor. */
export type FaceHole = { lo: number; hi: number; bottom: number; top: number };

/** The size (inches) a zone's texture coordinates span: its start to end along the wall, bottom to top. */
export function zoneSize(zone: MaterialsFileZone): RealSize {
  return { width: zone.end - zone.start, height: zone.top - zone.bottom };
}

/**
 * A wall face zone's skin: its pieces less the openings, `lift` inches off the `zone.face` face of `solid`, facing out,
 * with texture coordinates 0 to 1 across the zone's start to end and bottom to top; null when nothing is left.
 */
export function zoneSkinGeometry(
  solid: WallSolid,
  zone: MaterialsFileZone,
  holes: readonly FaceHole[],
  lift: number,
): BufferGeometry | null {
  const { width: zw, height: zh } = zoneSize(zone);
  if (!(zw > 0 && zh > 0)) return null;
  const z = zone.face === 'left' ? -lift : solid.thickness + lift;
  const positions: number[] = [];
  const uv: number[] = [];
  const corner = (x: number, y: number) => {
    positions.push(x, y, z);
    uv.push((x - zone.start) / zw, (y - zone.bottom) / zh);
  };
  for (const p of zone.pieces) {
    const lo = Math.max(0, p.lo);
    const hi = Math.min(solid.length, p.hi);
    const bottom = Math.max(0, p.bottom);
    const top = Math.min(solid.height, p.top);
    if (hi <= lo || top <= bottom) continue;
    // The piece cut into cells at every opening edge inside it; a cell inside an opening is left out.
    const xs = [
      ...new Set([lo, hi, ...holes.flatMap((h) => [h.lo, h.hi]).filter((v) => v > lo && v < hi)]),
    ].sort((a, b) => a - b);
    const ys = [
      ...new Set([
        bottom,
        top,
        ...holes.flatMap((h) => [h.bottom, h.top]).filter((v) => v > bottom && v < top),
      ]),
    ].sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i++)
      for (let j = 0; j + 1 < ys.length; j++) {
        const x0 = xs[i]!;
        const x1 = xs[i + 1]!;
        const y0 = ys[j]!;
        const y1 = ys[j + 1]!;
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        if (holes.some((h) => cx > h.lo && cx < h.hi && cy > h.bottom && cy < h.top)) continue;
        // Two triangles, wound to face out of the wall on their side.
        const quad: [number, number][] =
          zone.face === 'left'
            ? [
                [x0, y0],
                [x1, y1],
                [x1, y0],
                [x0, y0],
                [x0, y1],
                [x1, y1],
              ]
            : [
                [x0, y0],
                [x1, y0],
                [x1, y1],
                [x0, y0],
                [x1, y1],
                [x0, y1],
              ];
        for (const [x, y] of quad) corner(x, y);
      }
  }
  if (positions.length === 0) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  const m = new Matrix4().makeBasis(
    new Vector3(solid.along.x, solid.along.y, 0),
    new Vector3(0, 0, 1),
    new Vector3(solid.through.x, solid.through.y, 0),
  );
  m.setPosition(solid.origin.x, solid.origin.y, 0);
  g.applyMatrix4(m);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * Texture coordinates in inches: each triangle seen along the axis its face points most along, its other two
 * coordinates from the mesh's lowest corner. A picture on it is laid with a surface of 1 x 1 (pictureMaterial), so it
 * keeps its real size on every face of an object.
 */
export function inchUv(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position').array as ArrayLike<number>;
  if (g.boundingBox === null) g.computeBoundingBox();
  const b = g.boundingBox!;
  const min = [b.min.x, b.min.y, b.min.z];
  const uv: number[] = [];
  for (let i = 0; i + 8 < p.length; i += 9) {
    const e1 = [p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!, p[i + 5]! - p[i + 2]!];
    const e2 = [p[i + 6]! - p[i]!, p[i + 7]! - p[i + 1]!, p[i + 8]! - p[i + 2]!];
    const n = [
      Math.abs(e1[1]! * e2[2]! - e1[2]! * e2[1]!),
      Math.abs(e1[2]! * e2[0]! - e1[0]! * e2[2]!),
      Math.abs(e1[0]! * e2[1]! - e1[1]! * e2[0]!),
    ];
    const [u, v] = n[0]! >= n[1]! && n[0]! >= n[2]! ? [1, 2] : n[1]! >= n[2]! ? [0, 2] : [0, 1];
    for (let k = 0; k < 9; k += 3) uv.push(p[i + k + u]! - min[u]!, p[i + k + v]! - min[v]!);
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}
