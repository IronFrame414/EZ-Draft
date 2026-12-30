// EZD-3141 (2.5D build spec "Rendering pipeline > Flow of one render" step 4: the script "applies materials at true
// scale"; AC-EZD-3141-1..3; vault/build/assumptions/EZD-3141.md): the material plan. The worker turns the bundle's
// materials file (app/src/lib/selections/materials-file.ts, EZD-3133) into one entry per mesh of model.glb and writes
// it into the job folder as material-plan.json; build_scene.py (EZD-3140) only applies each entry to the mesh of the
// same name. All the arithmetic is here, so the Python stays thin:
//
//   - color: the hex value only;
//   - image: the file (images/<stored path>), its real size and the texture scale that makes one image cover its real
//     width and height on the surface (repeated);
//   - tile or plank: the repeating unit of EZD-3128 (packages/geometry tile/pattern.ts), its grout color, and the pixel
//     maps the script paints the unit's image with (each tile, and its copies from the units around, as
//     app/src/editor/materials/tile-texture.ts paints it for the 3D view);
//   - slab: the file, its real size, its placement offset and a quarter-turn for a vertical vein (EZD-3129,
//     packages/geometry materials/slab-placement.ts), drawn once and never repeated;
//   - neutral: nothing to draw (an empty slot, a mesh with no materials entry, or an image missing from the folder).
//
// Sizes in the plan are metres (inches x 0.0254). Every picture entry carries `uv`, the map from a point of the
// surface (metres: u along the surface, v up it, from the surface's corner; build_scene.py makes these coordinates,
// since the glTF carries none) to the image's texture coordinates: s = uv[0] u + uv[1] v + uv[2], t = uv[3] u +
// uv[4] v + uv[5]. Only drawing fields are copied, field by field, so no cost, price, supplier or product name rides
// along even if a file held one.
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tilePatternUnit, type TileUnitPattern } from '../../packages/geometry/src/tile/pattern.ts';
import { slabLayout } from '../../packages/geometry/src/materials/slab-placement.ts';
import { JOB_FILES } from './runner.ts';

export const MATERIAL_PLAN_VERSION = 1;
/** The materials file version this plan reads (materials-file.ts MATERIALS_FILE_VERSION). */
export const MATERIALS_FILE_VERSION = 1;
/** The plan's file in the job folder (build_scene.py PLAN_FILE). */
export const MATERIAL_PLAN_FILE = 'material-plan.json';
export const METRES_PER_INCH = 0.0254;
/** The neutral gray of a surface with nothing to draw (app bundle-gltf.ts BUNDLE_NEUTRAL_HEX). */
export const NEUTRAL_HEX = '#bfbfbf';
/** The longest object, mesh or material name Blender keeps before 5.0 (63 bytes); see `short` on an entry. */
export const BLENDER_NAME_MAX = 63;
// The tile unit's pixels, as the 3D view paints it (tile-texture.ts TILE_TEXTURE_PX_PER_INCH, TILE_TEXTURE_MAX_PX).
export const TILE_PX_PER_INCH = 16;
export const TILE_MAX_PX = 2048;

/** s = a u + b v + c, t = d u + e v + f. */
export type UvMap = [number, number, number, number, number, number];
export type Size = { width: number; height: number };

export type PlanMaterial =
  | { type: 'neutral' }
  | { type: 'color'; hex: string }
  | { type: 'image'; file: string; size: Size; uv: UvMap }
  | {
      type: 'tile';
      file: string;
      groutColor: string;
      unit: {
        pattern: TileUnitPattern;
        /** The unit's real size, metres. */
        width: number;
        height: number;
        /** Degrees counter-clockwise the unit is laid at on the surface (diagonal 45). */
        rotation: number;
        tileLength: number;
        tileWidth: number;
        grout: number;
        /** Each tile's centre in the unit (metres, from its lower-left corner) and its angle on the surface. */
        tiles: { x: number; y: number; rotation: number }[];
      };
      /** The unit image's pixels; row 0 is the bottom (Blender's image order). */
      pixels: { width: number; height: number };
      /**
       * One map per tile drawn into the unit image (wrapped copies included): from a pixel (column i, row j) to the
       * tile image's texture coordinates; the pixel shows the tile where both lie in [0, 1].
       */
      paint: UvMap[];
      uv: UvMap;
    }
  | {
      type: 'slab';
      file: string;
      /** The slab's real size as sold, metres. */
      size: Size;
      /** The image's lower-left corner on the surface after its turn, metres from the surface's corner. */
      offset: { x: number; y: number };
      /** 1 when the vein runs vertical: the image is turned a quarter turn counter-clockwise. */
      quarterTurns: 0 | 1;
      uv: UvMap;
    };

export type PlanEntry = {
  /** The mesh's name in model.glb: the materials file key (object id | slot | part). */
  name: string;
  /** The name cut to BLENDER_NAME_MAX, for a Blender that cuts names; null when the cut name is not unique. */
  short: string | null;
  material: PlanMaterial;
};

export type MaterialPlan = {
  version: typeof MATERIAL_PLAN_VERSION;
  neutralHex: string;
  entries: PlanEntry[];
};

export type MaterialPlanResult = { plan: MaterialPlan; warnings: string[] };

const m = (inches: number) => inches * METRES_PER_INCH;
const lower = (s: string) => s.toLowerCase();
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pos = (v: unknown): v is number => num(v) && v > 0;
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** A mesh's name for a materials file entry, as app materials-file.ts materialsFileKey writes it. */
export function meshNameOf(e: { objectId: string; slot: string; partId: string | null }): string {
  return `${lower(e.objectId)}|${e.slot}|${e.partId === null ? '' : lower(e.partId)}`;
}

/** How many times an image of real size `image` repeats across and up a surface of `surface` (same units). */
export function repeatsOn(surface: Size, image: Size): { across: number; up: number } {
  return { across: surface.width / image.width, up: surface.height / image.height };
}

/** The file of a selection image in the job folder, relative to it (loop.ts imageFileIn puts it there). */
export const imageFileOf = (path: string) => `${JOB_FILES.images}/${path}`;

// One materials file entry's drawing; `image` names the stored image when there is one.
function planOf(material: unknown): { material: PlanMaterial; image: string | null } {
  const neutral = { material: { type: 'neutral' as const }, image: null };
  if (!isObj(material)) return neutral;
  switch (material.type) {
    case 'color':
      return str(material.hex) && HEX.test(material.hex)
        ? { material: { type: 'color', hex: material.hex }, image: null }
        : neutral;
    case 'image': {
      const { imagePath, width, height } = material;
      if (!str(imagePath) || !pos(width) || !pos(height)) return neutral;
      const w = m(width);
      const h = m(height);
      return {
        material: {
          type: 'image',
          file: imageFileOf(imagePath),
          size: { width: w, height: h },
          uv: [1 / w, 0, 0, 0, 1 / h, 0],
        },
        image: imagePath,
      };
    }
    case 'tile': {
      const { imagePath, width, length, pattern, groutWidth, groutColor } = material;
      if (!str(imagePath) || !str(groutColor) || !HEX.test(groutColor)) return neutral;
      if (
        pattern !== 'stack' &&
        pattern !== 'offset' &&
        pattern !== 'herringbone' &&
        pattern !== 'diagonal'
      )
        return neutral;
      if (!num(width) || !num(length) || !num(groutWidth)) return neutral;
      const unit = tilePatternUnit({ pattern, width, length, grout: groutWidth });
      if (unit === null) return neutral;
      const a = (unit.rotation * Math.PI) / 180;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const uw = m(unit.width);
      const uh = m(unit.height);
      return {
        material: {
          type: 'tile',
          file: imageFileOf(imagePath),
          groutColor,
          unit: {
            pattern,
            width: uw,
            height: uh,
            rotation: unit.rotation,
            tileLength: m(unit.tileLength),
            tileWidth: m(unit.tileWidth),
            grout: m(unit.grout),
            tiles: unit.tiles.map((t) => ({ x: m(t.x), y: m(t.y), rotation: t.rotation })),
          },
          ...tilePaint(unit),
          // The surface point turned back by the unit's turn, then divided by the unit's real size.
          uv: [c / uw, sn / uw, 0, -sn / uh, c / uh, 0],
        },
        image: imagePath,
      };
    }
    case 'slab': {
      const { imagePath, width, height, vein, placement } = material;
      if (
        !str(imagePath) ||
        !pos(width) ||
        !pos(height) ||
        (vein !== 'horizontal' && vein !== 'vertical')
      )
        return neutral;
      const at = isObj(placement) ? placement : null;
      const lay = slabLayout({ kind: 'stone_slab', data: { width, height, vein } }, at, {
        width: 1,
        height: 1,
      });
      if (lay === null) return neutral;
      const w = m(width);
      const h = m(height);
      const ox = m(lay.offset.x);
      const oy = m(lay.offset.y);
      // Unturned: s runs with u over the slab's width, t with v over its height. A quarter turn counter-clockwise
      // (selection-materials.ts): the image's width runs up the surface, its height along it from the right.
      const uv: UvMap =
        lay.quarterTurns === 0
          ? [1 / w, 0, -ox / w, 0, 1 / h, -oy / h]
          : [0, 1 / w, -oy / w, -1 / h, 0, 1 + ox / h];
      return {
        material: {
          type: 'slab',
          file: imageFileOf(imagePath),
          size: { width: w, height: h },
          offset: { x: ox, y: oy },
          quarterTurns: lay.quarterTurns,
          uv,
        },
        image: imagePath,
      };
    }
    default:
      return neutral;
  }
}

// The unit image's size and one pixel map per tile drawn, wrapped copies included (tile-texture.ts paintTileUnit).
function tilePaint(unit: NonNullable<ReturnType<typeof tilePatternUnit>>): {
  pixels: { width: number; height: number };
  paint: UvMap[];
} {
  const scale = Math.min(TILE_PX_PER_INCH, TILE_MAX_PX / Math.max(unit.width, unit.height));
  const pw = Math.max(1, Math.round(unit.width * scale));
  const ph = Math.max(1, Math.round(unit.height * scale));
  const sx = pw / unit.width;
  const sy = ph / unit.height;
  const reach = Math.hypot(unit.tileLength, unit.tileWidth) / 2;
  const paint: UvMap[] = [];
  for (const tile of unit.tiles) {
    const a = ((tile.rotation - unit.rotation) * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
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
        // A pixel's centre in the unit (inches): x = (col + 1/2) / sx, y = (row + 1/2) / sy. Turned back by the
        // tile's angle about its centre and divided by its length and width, it is the tile image's (s, t) - 1/2.
        const L = unit.tileLength;
        const W = unit.tileWidth;
        const dx = 0.5 / sx - cx;
        const dy = 0.5 / sy - cy;
        paint.push([
          c / (sx * L),
          sn / (sy * L),
          (c * dx + sn * dy) / L + 0.5,
          -sn / (sx * W),
          c / (sy * W),
          (-sn * dx + c * dy) / W + 0.5,
        ]);
      }
  }
  return { pixels: { width: pw, height: ph }, paint };
}

/**
 * The plan for the meshes named `meshNames` (model.glb's, in its order) from the materials file `file`; `hasImage`
 * says whether a stored image path is in the job folder. One entry per distinct mesh name: a mesh with no materials
 * entry, or whose image is missing, is neutral; a missing image also gives a warning.
 */
export function materialPlan(
  file: unknown,
  meshNames: readonly string[],
  hasImage: (path: string) => boolean,
): MaterialPlanResult {
  if (!isObj(file) || file.version !== MATERIALS_FILE_VERSION || !Array.isArray(file.entries))
    throw new Error('material_plan.materials_invalid');
  // The first entry of a key wins, as the bundle's glTF keeps only the first mesh of a key (bundle-gltf.ts).
  const byName = new Map<string, unknown>();
  for (const e of file.entries as unknown[]) {
    if (!isObj(e) || !str(e.objectId) || !str(e.slot)) continue;
    const partId = str(e.partId) ? e.partId : null;
    const name = meshNameOf({ objectId: e.objectId, slot: e.slot, partId });
    if (!byName.has(name)) byName.set(name, e.material);
  }
  const warnings: string[] = [];
  const names = [...new Set(meshNames)];
  const shortCount = new Map<string, number>();
  for (const n of names) shortCount.set(cut(n), (shortCount.get(cut(n)) ?? 0) + 1);
  const entries = names.map((name): PlanEntry => {
    const planned = planOf(byName.get(name));
    let material = planned.material;
    const image = planned.image;
    if (image !== null && !hasImage(image)) {
      warnings.push(
        `The image ${image} for surface ${name} is not in the job folder; it is drawn neutral.`,
      );
      material = { type: 'neutral' };
    }
    const s = cut(name);
    return { name, short: shortCount.get(s) === 1 ? s : null, material };
  });
  return { plan: { version: MATERIAL_PLAN_VERSION, neutralHex: NEUTRAL_HEX, entries }, warnings };
}

// The names are ASCII (ids, slot keys), so a character is a byte.
const cut = (name: string) => name.slice(0, BLENDER_NAME_MAX);

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'

/** The mesh names of a binary glTF, in its order; throws when the bytes are not one. */
export function glbMeshNames(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC)
    throw new Error('material_plan.glb_invalid');
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON || 20 + length > bytes.byteLength)
    throw new Error('material_plan.glb_invalid');
  const json: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
  const meshes = isObj(json) && Array.isArray(json.meshes) ? (json.meshes as unknown[]) : [];
  return meshes.flatMap((x) => (isObj(x) && str(x.name) ? [x.name] : []));
}

/**
 * Writes the job folder's material plan from its model.glb and materials.json; `imagePath` places a stored image path
 * in the folder (loop.ts imageFileIn). Returns the warnings, or null and writes nothing when the folder has no
 * materials.json (a job that is not a bundle render). Throws on an unreadable materials file or glTF.
 */
export async function writeMaterialPlan(
  folder: string,
  imagePath: (folder: string, path: string) => string | null,
): Promise<string[] | null> {
  let text: string;
  try {
    text = await readFile(join(folder, JOB_FILES.materials), 'utf8');
  } catch {
    return null;
  }
  const file: unknown = JSON.parse(text);
  const names = glbMeshNames(new Uint8Array(await readFile(join(folder, JOB_FILES.gltf))));
  const present = new Map<string, boolean>();
  if (isObj(file) && Array.isArray(file.entries))
    for (const e of file.entries as unknown[]) {
      const p = isObj(e) && isObj(e.material) ? e.material.imagePath : undefined;
      if (!str(p) || present.has(p)) continue;
      const at = imagePath(folder, p);
      present.set(
        p,
        at !== null &&
          (await access(at).then(
            () => true,
            () => false,
          )),
      );
    }
  const { plan, warnings } = materialPlan(file, names, (p) => present.get(p) === true);
  await writeFile(join(folder, MATERIAL_PLAN_FILE), JSON.stringify(plan));
  return warnings;
}
