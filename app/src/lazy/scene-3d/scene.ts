// EZD-1001a (phase-10.md EZD-1001a; S07 Data shown, States; 11 rules 4, 6, 7; vault/spikes/EZD-030.md): the
// perspective 3D scene. Built from the editor's in-memory model store (the same routed store the plan draws, never
// a saved version) on the first open of the 3D tab, then kept current per changed object: each wall's mesh is
// cached by its id with the values it was built from (the wall and its hosted openings), and a store change
// rebuilds only the meshes whose inputs changed. Walls are their face extruded through the thickness
// (`wallSolid`, no CSG); room floors are flat at their floor level. The open floor only (Q-0776; EZD-1022 stacks
// floors). No frame loop: a change asks the shared renderer for one frame.
// EZD-504 (S05 States "walls under a slope get their top edge cut to match ... in 3D"): a wall under a single slope
// or vaulted room takes the ceiling's profile as its top (wallTopProfile). The profile is part of the wall's cache
// inputs, so a ceiling change (a room edit) rebuilds the walls under it.
// EZD-1001b (phase-10.md EZD-1001b "Meshes for flat, sloped, vaulted, tray and coffered ceilings, soffits and beams";
// S07 Data shown "ceiling slope, beams"; AC-EZD-1001b-1, -2): each room's ceiling (flat, or sloped and split at the
// ridge, with holes for its trays and coffers), each soffit, tray and coffer, and each beam set, worked out in
// geometry/scene3d/ceiling-mesh.ts. Each is cached by its own id with the derived values it was built from, so a
// change to one beam set rebuilds only that set. The ceiling parts and the beams have their own materials (the 3D
// Layers rows Ceiling and Faux beams, EZD-1005).
// EZD-1972: every material and the lights come from editor/plan/scene-warmup.ts, which also draws them once with the
// plan's first frame, so the shader is built before the first open of 3D. A material or light made any other way
// here would be a shader built on the first open again.
// EZD-1001c (phase-10.md EZD-1001c; S07 Data shown "finishes as textures"; States "Loading: progressive load;
// geometry first, textures after"; AC-EZD-1001c-1, -2, -3; vault/build/assumptions/EZD-1001c.md Settled rows): each
// cabinet run member, countertop, fixture, device and tile shower is one Group named by its object id, built from
// the solids of geometry/scene3d/object-solids.ts and cached by those derived values, so a moved wall rebuilds its
// own mesh only. An object with a catalog item is drawn first in its kind's generic material; its finish (the
// catalog item's texture, else its thumbnail) is asked for through `finishes` and, when it arrives, only the
// objects that use it are rebuilt with a textured material. A catalog item with no image keeps the generic material.
// EZD-1002 (S07 Controls; AC-EZD-1002-1, -2, -3): the camera is navigation.ts's (orbit, pan, zoom, view cube snaps,
// Home and Fit). The first model with geometry gets the Home camera. `camera` is whichever camera is drawn now (the
// orthographic one while a cube view is snapped), read by the shared renderer each frame. `bounds` is the box of the
// visible model and `pick` the model point under a viewport point (a double-click sets the orbit target there).
// EZD-1004 (S07 Controls "Section", "Shaded / Lines / X-ray"; AC-EZD-1004-1; vault/build/assumptions/EZD-1004.md
// Settled rows): `section` is the section plane (section.ts). While it is on, every surface and edge material clips
// against its one plane (the renderer has local clipping on, render-root.ts), a cobalt frame shows where the plane
// is, and `pick` skips what is cut away. `display` is the display mode, one of three: Shaded (surfaces, as before),
// Lines (edge lines only: the surface materials are not drawn) and X-ray (every surface at 30% opacity, with the
// edge lines). Edge lines are made per mesh the first time a mode needs them (edges.ts) and go with their mesh.
// Neither is saved. The frame probe keeps a drawn material in Lines, so frames are still counted.
// EZD-1005 (S07 Layers; AC-EZD-1005-1; vault/build/assumptions/EZD-1005.md): `layers` are the left panel's rows
// (layers.ts). Each mesh is drawn under one row: its eye shows or hides the mesh, and its opacity is put on the row's
// materials (times the display mode's), so Ceiling at 50% draws the ceiling material at 0.5 and leaves the beams
// opaque. A material is first owned by the row that uses it; another row that draws the same material (a demo wall,
// a finish worn by a cabinet and a beam) gets its own copy, made from the same warm-up material, so a row's opacity
// never reaches another row. Floors are under no row. The scan mesh (EZD-303's underlay, never picked and not part
// of Home or Fit) is read the first time its row is turned on, through `scan`.
// EZD-1015 (S07 States "Error: ... out of memory (iPad Safari limits); show message and a lighter display mode";
// Validation "warn and offer lighter mode when memory is low"; vault/build/assumptions/EZD-1015.md Settled "What
// 'lighter mode' is"): `lighter` is the lighter mode: every object and beam set back in its generic material and the
// catalog textures released (their heights are kept), the scan mesh released and its row off, and a pixel ratio of 1.
// Lines and X-ray, the section and the layers stay. Its state is the session's memory guard when the editor gives one
// (`memory`, memory.ts), so a context loss on Plan reaches a scene made later; turning it off asks the catalog for
// the textures again. The pixel ratio is put on the shared renderer here (`capRatio`), with no code in the editor's
// first download (11 Budgets): while the scene is shown and lighter the renderer that drew it is at 1, and it gets
// its own ratio back when the scene stops being shown or the lighter mode ends. The renderer sets its own ratio
// again on each resize just before `setSize`, so the cap is put back there.
// EZD-1012 (S07 Controls "Measure"; vault/build/assumptions/EZD-1012.md Settled rows): `measure` is the 3D Measure
// tool (measure.ts). `pickSnap` is `pick` snapped to the hit mesh's corners and edges (its edges.ts lines, in world
// inches) within the plan's snap radius on screen; `toScreen` is where a model point is drawn on the canvas, in px
// (null behind the camera), for the measure overlay (Measure3d.tsx), which draws the line as HTML so the scene gains
// no material (EZD-1972).
// EZD-1007 (S07 Controls "Click object", "Right-click object", "Apply finish"; vault/build/assumptions/EZD-1007.md
// Settled rows): a wall face, a room's floor or ceiling with a catalog finish (wall `finishItemId.left/right`, room
// `floorFinishItemId`, `ceilingFinishItemId`) is drawn in that item's texture once it is in: the floor and ceiling
// take the textured material, and a wall face gets a skin (its face outline a hair off the face) in it, so the wall's
// own mesh, edges and layer stay as they were. `pickObjects` lists the objects under a viewport point, the smallest
// first, among those in front of and including the nearest wall, floor or ceiling (repeated clicks cycle outward);
// `hidden` hides objects for the session (Right-click Hide; "Show hidden" in Layers).
import {
  beamBoxes,
  boxTriangles,
  ceilingHeightAt,
  ceilingShape3d,
  liftTriangles,
  pointInRing,
  ringSides,
  roomCeiling3d,
  soffit3d,
  wallSolid,
  wallTopProfile,
  type CeilingPrism3d,
  type CeilingSurface,
  type ModelObject,
  type OpeningData,
  type Point,
  type RoomCeiling3d,
  type Triangle2,
  type WallData,
  type WallFaceFinish,
  type WallSolid,
} from '@ezdraft/geometry';
import {
  objectSolids,
  type ObjectSolid,
  type SolidKind,
  type SolidSource,
} from '@ezdraft/geometry/scene3d';
import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  Raycaster,
  ShapeUtils,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Camera,
  type MeshLambertMaterial,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import type { Objects } from '../../editor/model/patches';
import { objectShownBy, type PhaseFilter } from '../../lib/plan/phase-view';
import { resolveOpenFloor } from '../../editor/floors/floors';
import { tokenRgb } from '../../editor/plan/color';
import { createFrameCapture } from '../../editor/plan/frame-capture';
import { sceneLights, sceneSurfaceMaterial } from '../../editor/plan/scene-warmup';
import { CAPTURE_TIMEOUT_MS } from '../../lib/thumbnail/thumbnail';
import { edgePositions } from './edges';
import { boxCorners, createNavigation, type Navigation } from './navigation';
import { createSection, type Section } from './section';
import { createMeasureTool3d, snapMeasurePoint, type MeasureTool3d, type Snap3d, type Xyz } from './measure';
import {
  LAYER_IDS,
  LAYER_OF_KIND,
  OPACITY_STEPS,
  layerDefault,
  layerOf,
  nextOpacity,
  type LayerId,
  type LayerState,
} from './layers';

type Source = { getState(): { objects: Objects }; subscribe(listener: () => void): () => void };
type Watched = { subscribe(listener: () => void): () => void };

// EZD-1001c: a catalog item's finish as the scene reads it: its image (a texture, else a thumbnail; null when the
// item has neither) and its height in inches (null when not on record).
export type Finish3d = { image: unknown; height: number | null };
// Answers null, or rejects, for an item it cannot read: the object keeps the generic material.
export type FinishSource = (catalogItemId: string) => Promise<Finish3d | null>;

export type Scene3dStats = {
  // Meshes now in the scene, by kind.
  walls: number;
  floors: number;
  // EZD-1001c: object groups by kind (one per object id), and how many of them are drawn with a catalog texture.
  cabinets: number;
  tops: number;
  fixtures: number;
  devices: number;
  showers: number;
  textured: number;
  // EZD-1001b: room ceilings, soffits with trays and coffers, and beam sets.
  ceilings: number;
  ceilingParts: number;
  beams: number;
  // Meshes built since the scene was made, and the object ids rebuilt by the last change.
  built: number;
  lastRebuilt: string[];
  // Frames the renderer has drawn of this scene.
  frames: number;
  // EZD-1015: whether the lighter mode is on, and whether the scan mesh is in memory.
  lighter: boolean;
  scanLoaded: boolean;
};

// EZD-1004: the display mode. One is active.
export type DisplayMode = 'shaded' | 'lines' | 'xray';
export const DISPLAY_MODES: readonly DisplayMode[] = ['shaded', 'lines', 'xray'];
// X-ray draws every surface at this opacity (assumptions Settled "Lines and X-ray").
export const XRAY_OPACITY = 0.3;
// The section frame reaches this far past the model on the plane, in inches.
const SECTION_FRAME_MARGIN_IN = 12;

// EZD-1007: a wall's face finishes; absent reads as none on both faces (here, not in the schema, which the editor's
// first download holds: 11 Budgets).
export const NO_WALL_FINISH: WallFaceFinish = Object.freeze({ left: null, right: null });
export function wallFaceFinish(attributes: { finishItemId?: WallFaceFinish | null }): WallFaceFinish {
  return attributes.finishItemId ?? NO_WALL_FINISH;
}

// EZD-1007: the surface of an object a pick or a finish names: a wall's face, a room's floor or ceiling, or the
// object as a whole.
export type PickSurface = 'left' | 'right' | 'floor' | 'ceiling' | null;
export type Picked3d = {
  id: string;
  type: string;
  surface: PickSurface;
  point: Vector3;
};

export type Scene3dDevHook = {
  camera(): ReturnType<Navigation['state']> & {
    view: number[];
    projectionMatrix: number[];
    bounds: { min: [number, number, number]; max: [number, number, number] } | null;
  };
  section(): ReturnType<Section['state']>;
  displayMode(): DisplayMode;
  layers(): (LayerState & { materials: number[] })[];
  // EZD-1015: the context-loss path (the session guard's; without one, the lighter mode alone), and the lighter mode,
  // the pixel ratio of the last frame drawn of this scene and whether the shared canvas's context is lost.
  lowMemory(): void;
  memory(): { lighter: boolean; pixelRatio: number; contextLost: boolean };
  // EZD-1007: whether a surface wears its catalog texture now, and a model point's viewport point.
  finishShown(id: string, surface: Exclude<PickSurface, null>): boolean;
  ndcOf(point: [number, number, number]): [number, number];
};

export type Scene3d = {
  object: Group;
  readonly camera: Camera;
  // EZD-1002: the camera's moves, and the canvas size the renderer gives it.
  navigation: Navigation;
  setSize(size: { width: number; height: number }): void;
  bounds(): Box3;
  pick(ndc: { x: number; y: number }): Vector3 | null;
  // EZD-1012: the Measure tool, the snapped pick and a model point on the canvas (px).
  measure: MeasureTool3d;
  pickSnap(ndc: { x: number; y: number }): Snap3d | null;
  toScreen(p: Xyz): { x: number; y: number } | null;
  // EZD-1007: every object under a viewport point, the smallest first (see the header).
  pickObjects(ndc: { x: number; y: number }): Picked3d[];
  // EZD-1007: whether that surface is drawn in a catalog texture now.
  finishShown(id: string, surface: Exclude<PickSurface, null>): boolean;
  // EZD-1007: objects hidden for the session (Right-click Hide).
  hidden: {
    hide(id: string): void;
    showAll(): void;
    count(): number;
    has(id: string): boolean;
    subscribe(listener: () => void): () => void;
  };
  // EZD-1004: the section plane, and the display mode.
  section: Section;
  display: {
    mode(): DisplayMode;
    set(mode: DisplayMode): void;
    subscribe(listener: () => void): () => void;
  };
  // EZD-1005: the layer rows and what each draws.
  layers: {
    list(): readonly LayerState[];
    set(id: LayerId, patch: { visible?: boolean; opacity?: number }): void;
    cycleOpacity(id: LayerId): void;
    // The opacity of each material drawn under the row now (the scan mesh's once it is read).
    materialOpacities(id: LayerId): number[];
    // True while the scan mesh is being read.
    scanLoading(): boolean;
    // True after a scan read failed (a refused or expired link, an unreadable file), until the next read starts.
    scanFailed(): boolean;
    subscribe(listener: () => void): () => void;
  };
  // The shared renderer gives the scene its one-frame request while the scene is shown (render-root.ts).
  setInvalidate(fn: (() => void) | null): void;
  // EZD-1006: asks for a frame and runs `read` with the renderer once it is drawn, while its drawing buffer still
  // holds it (EZD-224b's frame capture). Rejects when no frame comes within CAPTURE_TIMEOUT_MS (the scene is not
  // shown) or the scene is disposed. One read at a time: a second request while one waits gets the first's result.
  afterFrame(read: (gl: WebGLRenderer) => ImageData): Promise<ImageData>;
  isEmpty(): boolean;
  subscribe(listener: () => void): () => void;
  stats(): Scene3dStats;
  /** EZD-1008: the frames drawn of this scene so far (stats().frames, read on each camera move for the frame rate). */
  framesDrawn(): number;
  // The 3D dev hook's readers that need nothing from the editor (kept here for the editor entry's size, EZD-423):
  // EZD-1002 the camera's state with its view and projection matrices (column major) and the visible model's box;
  // EZD-1004 the section plane and the display mode; EZD-1005 each Layers row with its materials' opacities.
  devHook(): Scene3dDevHook;
  meshOf(id: string): Object3D | undefined;
  // EZD-1001b: a room's ceiling mesh (meshOf gives its floor).
  ceilingOf(roomId: string): Object3D | undefined;
  // EZD-1015: the lighter mode.
  lighter: {
    on(): boolean;
    set(on: boolean): void;
    subscribe(listener: () => void): () => void;
  };
  dispose(): void;
};

// EZD-1015: where the lighter mode's state lives (the editor's memory guard, memory.ts).
export type LighterSource = {
  lighter(): boolean;
  setLighter(on: boolean): void;
  subscribe(listener: () => void): () => void;
  lost?(): boolean;
  contextLost?(): void;
};

// `mesh` is null for an object that makes no mesh (a zero-length wall, an unreadable object).
// EZD-1005: `layer` is the row it is drawn under (null for a floor: always shown).
type Entry = { inputs: readonly unknown[]; mesh: Mesh | null; layer: LayerId | null };
// EZD-1001c: one object's group, with the kind it counts under and whether it wears a catalog texture.
type Thing = {
  inputs: readonly unknown[];
  group: Group;
  kind: SolidKind;
  textured: boolean;
  layer: LayerId;
};
// EZD-1015: `dropped` is true for a finish whose texture the lighter mode released (asked for again when it ends).
type LoadedFinish = { material: MeshLambertMaterial | null; height: number | null; dropped?: boolean };
const STAT_OF_KIND = {
  cabinet: 'cabinets',
  top: 'tops',
  fixture: 'fixtures',
  device: 'devices',
  shower: 'showers',
} as const;
// The model object types that make a solid, and the run that places the cabinet members.
const SOLID_TYPES = new Set([
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'countertop_piece',
  'fixture',
  'device',
  'tile_shower',
]);

const v2 = ([x, y]: readonly [number, number]) => new Vector2(x, y);

function rgb(name: `--ez-${string}`): Color {
  const { r, g, b } = tokenRgb(name);
  return new Color().setRGB(r, g, b, SRGBColorSpace);
}

// 11 Budgets (editor before its lazy parts 500 KB): three is one module shared with the plan, so every three class
// this chunk names is also bundled into the editor's first download. The extrusion is therefore built here from
// classes the plan already ships (BufferGeometry, ShapeUtils' triangulation), not three's ExtrudeGeometry and Shape.
// One face loop set (an outer loop and its holes) extruded along +z by `depth`: both caps and a quad per edge.
function extrudeLoops(
  out: number[],
  outer: readonly (readonly [number, number])[],
  holes: readonly (readonly (readonly [number, number])[])[],
  depth: number,
): void {
  // The triangulation may drop a repeated closing point from these copies; its indices are into them as left.
  const contour = outer.map(v2);
  const holePoints = holes.map((h) => h.map(v2));
  const triangles = ShapeUtils.triangulateShape(contour, holePoints);
  const all = [...contour, ...holePoints.flat()];
  for (const [i, j, k] of triangles) {
    const a = all[i]!;
    const b = all[j]!;
    const c = all[k]!;
    out.push(a.x, a.y, 0, b.x, b.y, 0, c.x, c.y, 0);
    out.push(a.x, a.y, depth, c.x, c.y, depth, b.x, b.y, depth);
  }
  for (const loop of [outer, ...holes]) {
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i]!;
      const q = loop[(i + 1) % loop.length]!;
      out.push(p[0], p[1], 0, q[0], q[1], 0, q[0], q[1], depth);
      out.push(p[0], p[1], 0, q[0], q[1], depth, p[0], p[1], depth);
    }
  }
}

function finish(positions: number[], m: Matrix4 | null): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (m !== null) g.applyMatrix4(m);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// EZD-1004: line ends (x, y, z per end) as a geometry for LineSegments.
function finishLines(positions: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return g;
}

// EZD-1001c: texture coordinates for a mesh that can take a catalog texture. Each triangle is seen along the axis
// its face points most along, and the image spans the mesh's box once in the other two.
function addUv(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position').array as ArrayLike<number>;
  const b = g.boundingBox!;
  const min = [b.min.x, b.min.y, b.min.z];
  const size = [b.max.x - b.min.x || 1, b.max.y - b.min.y || 1, b.max.z - b.min.z || 1];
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
    for (let k = 0; k < 9; k += 3)
      uv.push((p[i + k + u]! - min[u]!) / size[u]!, (p[i + k + v]! - min[v]!) / size[v]!);
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}

// EZD-1001c: a countertop slab, its outline and cutouts extruded from its underside to its top.
function slabGeometry(slab: NonNullable<ObjectSolid['slab']>): BufferGeometry {
  const positions: number[] = [];
  const loop = (ring: readonly Point[]) => ring.map((p) => [p.x, p.y] as const);
  extrudeLoops(positions, loop(slab.outer), slab.holes.map(loop), slab.top - slab.bottom);
  return finish(positions, new Matrix4().makeTranslation(0, 0, slab.bottom));
}

// The face in the face frame (x along, y up) extruded along +z by the thickness, then placed: face x to `along`,
// face y to model up, face z to `through`, from the left face's start.
type Loop2 = readonly (readonly [number, number])[];

// The wall's face as loop sets (an outer loop and its holes) in the face frame.
function faceLoops(solid: WallSolid): { outer: Loop2; holes: Loop2[] }[] {
  const f = solid.face;
  if (f.kind === 'outline') return [{ outer: f.outer, holes: f.holes }];
  if (f.kind === 'pieces') return f.pieces.map((piece) => ({ outer: piece, holes: [] }));
  return f.rects.map((r) => ({
    outer: [
      [r.x0, r.y0],
      [r.x1, r.y0],
      [r.x1, r.y1],
      [r.x0, r.y1],
    ],
    holes: [],
  }));
}

function faceMatrix(solid: WallSolid): Matrix4 {
  const m = new Matrix4().makeBasis(
    new Vector3(solid.along.x, solid.along.y, 0),
    new Vector3(0, 0, 1),
    new Vector3(solid.through.x, solid.through.y, 0),
  );
  m.setPosition(solid.origin.x, solid.origin.y, 0);
  return m;
}

export function wallGeometry(solid: WallSolid): BufferGeometry {
  const positions: number[] = [];
  for (const l of faceLoops(solid)) extrudeLoops(positions, l.outer, l.holes, solid.thickness);
  return finish(positions, faceMatrix(solid));
}

// EZD-1007: how far a face's finish skin stands off the face, in inches (clear of the face in the depth buffer).
export const FINISH_SKIN_IN = 0.05;

// EZD-1007: one face of the wall (left at the face frame's z 0, right at the thickness), a skin's width off it,
// facing out, with texture coordinates.
export function wallFaceGeometry(solid: WallSolid, face: 'left' | 'right'): BufferGeometry {
  const positions: number[] = [];
  const z = face === 'left' ? -FINISH_SKIN_IN : solid.thickness + FINISH_SKIN_IN;
  for (const l of faceLoops(solid)) {
    const contour = l.outer.map(v2);
    const holePoints = l.holes.map((h) => h.map(v2));
    const all = [...contour, ...holePoints.flat()];
    for (const [i, j, k] of ShapeUtils.triangulateShape(contour, holePoints)) {
      const [a, b, c] = face === 'left' ? [all[i]!, all[j]!, all[k]!] : [all[i]!, all[k]!, all[j]!];
      positions.push(a.x, a.y, z, b.x, b.y, z, c.x, c.y, z);
    }
  }
  return addUv(finish(positions, faceMatrix(solid)));
}

function floorGeometry(
  boundary: readonly { x: number; y: number }[],
  level: number,
): BufferGeometry {
  const positions: number[] = [];
  const contour = boundary.map((p) => new Vector2(p.x, p.y));
  for (const [i, j, k] of ShapeUtils.triangulateShape(contour, [])) {
    for (const p of [contour[i]!, contour[j]!, contour[k]!]) positions.push(p.x, p.y, level);
  }
  return finish(positions, null);
}

// EZD-1001b: outline loops (an outer loop and its holes) triangulated in plan, as the triangles ceiling-mesh.ts lifts.
function planTriangles(outer: readonly Point[], holes: readonly (readonly Point[])[]): Triangle2[] {
  const contour = outer.map((p) => new Vector2(p.x, p.y));
  const holePoints = holes.map((h) => h.map((p) => new Vector2(p.x, p.y)));
  const all = [...contour, ...holePoints.flat()];
  return ShapeUtils.triangulateShape(contour, holePoints).map(([i, j, k]) => {
    const pt = (n: number) => ({ x: all[n]!.x, y: all[n]!.y });
    return [pt(i), pt(j), pt(k)] as const;
  });
}

const SURFACE = { kind: 'surface', offset: 0 } as const;

function ceilingGeometry(
  surface: CeilingSurface,
  outer: readonly Point[],
  holes: readonly Point[][],
): BufferGeometry {
  return finish(liftTriangles(surface, planTriangles(outer, holes), SURFACE), null);
}

// A soffit, tray or coffer: its sides, its top, and its bottom when it is closed below.
function prismGeometry(p: CeilingPrism3d): BufferGeometry {
  const positions = ringSides(p.surface, p.ring, p.bottom, p.top);
  const tris = planTriangles(p.ring, []);
  if (p.capTop) positions.push(...liftTriangles(p.surface, tris, p.top));
  if (p.capBottom) positions.push(...liftTriangles(p.surface, tris, p.bottom));
  return finish(positions, null);
}

const meshCount = (map: ReadonlyMap<string, Entry>) => {
  let n = 0;
  for (const e of map.values()) if (e.mesh !== null) n += 1;
  return n;
};

const sameInputs = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function createScene3d(o: {
  store: Source;
  phase?: (PhaseFilter & Watched) | null;
  floors?: { getState(): { chosenId: string | null } } & Watched;
  // EZD-1001c: where catalog finishes come from (index.ts gives the catalog's; a test gives a stub). Without it
  // every object keeps the generic material.
  finishes?: FinishSource;
  // EZD-1005: reads the project's scan mesh (scan-mesh.ts); without it there is no Scan mesh row.
  scan?: (() => Promise<Object3D>) | null;
  // EZD-1015: the session's lighter mode; without it the scene keeps its own.
  memory?: LighterSource | null;
}): Scene3d {
  const object = new Group();
  object.name = 'scene-3d';
  const wallMaterial = sceneSurfaceMaterial(rgb('--ez-surface'));
  const floorMaterial = sceneSurfaceMaterial(rgb('--ez-border'));
  // EZD-1001b: ceilings, soffits, trays and coffers share one material; beams have their own (vault/build/assumptions.md
  // EZD-1001b, colours).
  const ceilingMaterial = sceneSurfaceMaterial(rgb('--ez-surface-sunken'));
  const beamMaterial = sceneSurfaceMaterial(rgb('--ez-amber-strong'));
  // EZD-1001c: the generic material of each kind of object (vault/build/assumptions/EZD-1001c.md, colours), and the
  // shower glass.
  const kindMaterial: Record<SolidKind, MeshLambertMaterial> = {
    cabinet: sceneSurfaceMaterial(rgb('--ez-amber-tint')),
    top: sceneSurfaceMaterial(rgb('--ez-slate-300')),
    fixture: sceneSurfaceMaterial(rgb('--ez-canvas-grid')),
    device: sceneSurfaceMaterial(rgb('--ez-slate-500')),
    shower: sceneSurfaceMaterial(rgb('--ez-hover')),
  };
  const glassMaterial = sceneSurfaceMaterial(rgb('--ez-cobalt-tint'));
  glassMaterial.transparent = true;
  glassMaterial.opacity = 0.35;
  object.add(...sceneLights());

  // EZD-1004: every surface material with the opacity it has in Shaded; the display mode and the section plane are
  // put on all of them (`applyLook`). A finish material joins when its texture arrives.
  const surfaces = new Map<MeshLambertMaterial, { opacity: number; transparent: boolean }>();
  const addSurface = (m: MeshLambertMaterial) =>
    surfaces.set(m, { opacity: m.opacity, transparent: m.transparent });
  for (const m of [
    wallMaterial,
    floorMaterial,
    ceilingMaterial,
    beamMaterial,
    ...Object.values(kindMaterial),
    glassMaterial,
  ])
    addSurface(m);
  const edgeMaterial = new LineBasicMaterial({ color: rgb('--ez-slate-700'), toneMapped: false });
  const edgesOf = new Map<Mesh, LineSegments>();
  const dropEdges = (mesh: Mesh) => {
    const lines = edgesOf.get(mesh);
    if (lines === undefined) return;
    mesh.remove(lines);
    lines.geometry.dispose();
    edgesOf.delete(mesh);
  };
  // EZD-1005: each row's eye and opacity; the row that owns each material; each row's copies of other rows' materials.
  const layerState = new Map<LayerId, LayerState>(LAYER_IDS.map((id) => [id, layerDefault(id)]));
  const layerListeners = new Set<() => void>();
  const layerOfMaterial = new Map<MeshLambertMaterial, LayerId>();
  const copies = new Map<MeshLambertMaterial, Map<LayerId, MeshLambertMaterial>>();
  const hasScan = o.scan != null;
  let layerList: readonly LayerState[] = [];
  const listLayers = () => {
    layerList = LAYER_IDS.filter((id) => id !== 'scan' || hasScan).map((id) => layerState.get(id)!);
  };
  listLayers();
  let scanObject: Mesh | null = null;
  let scanBaseOpacity = 1;
  let scanLoading = false;
  let scanFailed = false;
  const shownLayer = (layer: LayerId | null) => layer === null || layerState.get(layer)!.visible;
  let mode: DisplayMode = 'shaded';
  const modeListeners = new Set<() => void>();
  // The frame probe's material while the surface materials are not drawn (Lines); made the first time.
  let probeLinesMaterial: MeshLambertMaterial | null = null;
  // The section frame: the plane's outline around the model.
  const frameMaterial = new LineBasicMaterial({ color: rgb('--ez-cobalt'), toneMapped: false });
  const sectionFrame = new LineSegments(finishLines(new Array<number>(24).fill(0)), frameMaterial);
  sectionFrame.name = 'scene-3d-section';
  sectionFrame.frustumCulled = false;
  sectionFrame.raycast = () => {};
  sectionFrame.visible = false;
  object.add(sectionFrame);

  // Counts the frames drawn of this scene: an empty mesh is never drawn but is still visited each frame.
  let frames = 0;
  // EZD-1972: its geometry has the attributes of every other mesh, with no vertices. A mesh without normals is drawn
  // flat shaded, which is a second shader for the renderer to build on the first open (about half of its time).
  const probe = new Mesh(finish([], null), wallMaterial);
  probe.frustumCulled = false;
  // EZD-1006: the read waiting for the next frame (a saved view's thumbnail), through EZD-224b's frame capture. It runs
  // in a microtask of the frame's own task, after the whole scene is drawn and before the canvas is shown, so the
  // drawing buffer still holds the frame.
  const capture = createFrameCapture<ImageData>({
    invalidate: () => invalidate?.(),
    timeoutMs: CAPTURE_TIMEOUT_MS,
  });
  let drawnBy: WebGLRenderer | null = null;
  // EZD-1015: the renderer's own pixel ratio while this scene holds it at 1 (lighter mode); null while it does not.
  let fullRatio: number | null = null;
  const capRatio = () => {
    const r = drawnBy;
    if (r === null) return;
    if (lighter && invalidate !== null) {
      if (r.getPixelRatio() > 1) {
        fullRatio = r.getPixelRatio();
        r.setPixelRatio(1);
      }
    } else if (fullRatio !== null) {
      r.setPixelRatio(fullRatio);
      fullRatio = null;
    }
  };
  probe.onAfterRender = (renderer) => {
    frames += 1;
    // A new renderer (Plan's Retry) has its own ratio.
    if (renderer !== drawnBy) fullRatio = null;
    drawnBy = renderer;
    queueMicrotask(() => {
      capture.onFrame();
      // EZD-1015: the first frame of a lighter scene tells it its renderer; the next one is at ratio 1.
      if (lighter && invalidate !== null && renderer.getPixelRatio() > 1) {
        capRatio();
        invalidate();
      }
    });
  };
  object.add(probe);

  const walls = new Map<string, Entry>();
  const floors = new Map<string, Entry>();
  const ceilings = new Map<string, Entry>();
  const ceilingParts = new Map<string, Entry>();
  const beams = new Map<string, Entry>();
  const things = new Map<string, Thing>();
  // EZD-1007: objects hidden for the session.
  const hiddenIds = new Set<string>();
  const hiddenListeners = new Set<() => void>();
  // EZD-1001c: each catalog item asked for once; 'loading' until its answer is in.
  const finishes = new Map<string, LoadedFinish | 'loading'>();
  let disposed = false;
  let built = 0;
  let lastRebuilt: string[] = [];
  let fitted = false;
  let empty = true;
  let invalidate: (() => void) | null = null;
  const listeners = new Set<() => void>();
  // EZD-1015: the lighter mode (the session's when `memory` is given).
  let lighter = o.memory?.lighter() ?? false;
  const lighterListeners = new Set<() => void>();

  const drop = (map: Map<string, Entry>, id: string) => {
    const e = map.get(id);
    if (e === undefined) return;
    if (e.mesh !== null) {
      dropEdges(e.mesh);
      object.remove(e.mesh);
      e.mesh.geometry.dispose();
      // EZD-1007: a wall's face skins.
      for (const c of e.mesh.children) if (c instanceof Mesh) c.geometry.dispose();
    }
    map.delete(id);
  };

  const put = (
    map: Map<string, Entry>,
    id: string,
    inputs: readonly unknown[],
    make: () => BufferGeometry | null,
    material: MeshLambertMaterial,
    rebuilt: string[],
    layer: LayerId | null,
    // EZD-1007: adds the mesh's own parts once it is made (a wall's face skins).
    dressMesh?: (mesh: Mesh) => void,
  ) => {
    const e = map.get(id);
    if (e !== undefined && sameInputs(e.inputs, inputs)) return;
    drop(map, id);
    let geometry: BufferGeometry | null;
    try {
      geometry = make();
    } catch {
      // An object the mesh code cannot read is left out; the rest of the scene still draws.
      geometry = null;
    }
    // A room's floor and ceiling are both rebuilt under its one id.
    if (!rebuilt.includes(id)) rebuilt.push(id);
    if (geometry === null) {
      map.set(id, { inputs, mesh: null, layer });
      return;
    }
    const mesh = new Mesh(geometry, material);
    mesh.name = id;
    mesh.visible = shownLayer(layer) && !hiddenIds.has(id);
    dressMesh?.(mesh);
    object.add(mesh);
    map.set(id, { inputs, mesh, layer });
    built += 1;
  };

  const dropThing = (id: string) => {
    const t = things.get(id);
    if (t === undefined) return;
    object.remove(t.group);
    for (const m of t.group.children) {
      dropEdges(m as Mesh);
      (m as Mesh).geometry.dispose();
    }
    things.delete(id);
  };

  // EZD-1001c: the finish of a catalog item once it is in; asks for it the first time it is named.
  // EZD-1015: while lighter, an answer keeps its height and no texture is made.
  const askFinish = (itemId: string) => {
    const settle = (f: Finish3d | null) => {
      if (disposed) return;
      let material: MeshLambertMaterial | null = null;
      const hasImage = f !== null && f.image != null;
      if (hasImage && !lighter) {
        const texture = new CanvasTexture(f.image as HTMLCanvasElement);
        texture.colorSpace = SRGBColorSpace;
        material = sceneSurfaceMaterial(new Color(0xffffff));
        material.map = texture;
        addSurface(material);
        dress(material);
      }
      const before = finishes.get(itemId);
      const height = f?.height ?? null;
      finishes.set(itemId, { material, height, dropped: hasImage && lighter });
      // Only the objects that use the item have new inputs.
      const known = before !== undefined && before !== 'loading' ? before.height : null;
      if (material !== null || height !== known) sync();
    };
    o.finishes!(itemId).then(settle, () => settle(null));
  };
  const finishOf = (itemId: string | null): LoadedFinish | null => {
    if (itemId === null || o.finishes === undefined) return null;
    const known = finishes.get(itemId);
    if (known !== undefined) return known === 'loading' ? null : known;
    finishes.set(itemId, 'loading');
    askFinish(itemId);
    return null;
  };

  // EZD-1005: the material as drawn under a row: the material itself for the row that first draws it, else that
  // row's own copy of it (same colour and texture, from the warm-up material).
  const materialFor = (layer: LayerId, base: MeshLambertMaterial): MeshLambertMaterial => {
    const owner = layerOfMaterial.get(base);
    if (owner === undefined) {
      layerOfMaterial.set(base, layer);
      dress(base);
      return base;
    }
    if (owner === layer) return base;
    let mine = copies.get(base);
    if (mine === undefined) copies.set(base, (mine = new Map()));
    let copy = mine.get(layer);
    if (copy === undefined) {
      copy = sceneSurfaceMaterial(base.color.clone());
      copy.map = base.map;
      surfaces.set(copy, { ...surfaces.get(base)! });
      layerOfMaterial.set(copy, layer);
      dress(copy);
      mine.set(layer, copy);
    }
    return copy;
  };

  // EZD-1007: the floors' copy of a finish material (same texture), under no row, so no row's opacity reaches it.
  const floorCopies = new Map<MeshLambertMaterial, MeshLambertMaterial>();
  const floorFinishMaterial = (base: MeshLambertMaterial): MeshLambertMaterial => {
    let copy = floorCopies.get(base);
    if (copy === undefined) {
      copy = sceneSurfaceMaterial(base.color.clone());
      copy.map = base.map;
      surfaces.set(copy, { ...surfaces.get(base)! });
      dress(copy);
      floorCopies.set(base, copy);
    }
    return copy;
  };

  const putThing = (id: string, solid: ObjectSolid, layer: LayerId, rebuilt: string[]) => {
    const worn = finishOf(solid.finish)?.material ?? null;
    const material = materialFor(layer, worn ?? kindMaterial[solid.kind]);
    // Only an object with glass draws the glass, so only its row owns or copies it.
    const glass = solid.glass.length > 0 ? materialFor(layer, glassMaterial) : null;
    const inputs = [JSON.stringify(solid), material, glass];
    const t = things.get(id);
    if (t !== undefined && sameInputs(t.inputs, inputs)) return;
    dropThing(id);
    const group = new Group();
    group.name = id;
    const add = (geometry: BufferGeometry, m: MeshLambertMaterial) => {
      group.add(new Mesh(addUv(geometry), m));
      built += 1;
    };
    if (solid.boxes.length > 0) add(finish(boxTriangles(solid.boxes), null), material);
    if (solid.slab !== null) add(slabGeometry(solid.slab), material);
    if (glass !== null) add(finish(boxTriangles(solid.glass), null), glass);
    group.visible = shownLayer(layer) && !hiddenIds.has(id);
    object.add(group);
    things.set(id, { inputs, group, kind: solid.kind, textured: worn !== null, layer });
    rebuilt.push(id);
  };

  // EZD-1002: the box of every visible mesh (walls, floors, ceilings, beams and objects), not the empty probe.
  const bounds = (): Box3 => {
    const box = new Box3();
    object.updateMatrixWorld(true);
    const walk = (node: Object3D) => {
      if (!node.visible || node === probe || node === scanObject) return;
      if (node instanceof Mesh) {
        const g = node.geometry as BufferGeometry;
        if (g.boundingBox === null) g.computeBoundingBox();
        if (g.boundingBox !== null && !g.boundingBox.isEmpty())
          box.union(g.boundingBox.clone().applyMatrix4(node.matrixWorld));
      }
      for (const c of node.children) walk(c);
    };
    walk(object);
    return box;
  };
  const nav = createNavigation({ bounds, onChange: () => invalidate?.() });

  // EZD-1004: the section plane and the display mode, put on the materials and the edge lines.
  let size = { width: 0, height: 0 };
  const clip = [] as Section['plane'][];
  // Every mesh of the model: not the frame probe, not the lines.
  const eachMesh = (fn: (mesh: Mesh) => void) => {
    for (const map of [walls, floors, ceilings, ceilingParts, beams])
      for (const e of map.values()) if (e.mesh !== null) fn(e.mesh);
    for (const t of things.values()) for (const m of t.group.children) fn(m as Mesh);
  };
  function dress(m: MeshLambertMaterial) {
    const base = surfaces.get(m)!;
    const xray = mode === 'xray';
    // EZD-1005: the row's opacity, times the display mode's.
    const owner = layerOfMaterial.get(m);
    const factor = owner === undefined ? 1 : layerState.get(owner)!.opacity;
    const transparent = xray || base.transparent || factor < 1;
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      // The shader is built for an opaque or a see-through material.
      m.needsUpdate = true;
    }
    m.opacity = (xray ? XRAY_OPACITY : base.opacity) * factor;
    m.depthWrite = !xray && factor === 1;
    m.visible = mode !== 'lines';
    m.clippingPlanes = section.on() ? clip : null;
  }
  // The edge lines of every mesh while a mode draws them; made once per mesh.
  const syncEdges = () => {
    const show = mode !== 'shaded';
    if (show)
      eachMesh((mesh) => {
        if (edgesOf.has(mesh)) return;
        const lines = new LineSegments(
          finishLines(edgePositions(mesh.geometry.getAttribute('position').array)),
          edgeMaterial,
        );
        lines.raycast = () => {};
        mesh.add(lines);
        edgesOf.set(mesh, lines);
      });
    for (const lines of edgesOf.values()) lines.visible = show;
  };
  // The plane's outline: the model's box seen along the plane's normal, a margin larger, on the plane.
  const syncFrame = () => {
    sectionFrame.visible = section.on();
    if (!section.on()) return;
    const plane = section.plane;
    const n = plane.normal;
    const u =
      Math.abs(n.z) > 0.999
        ? new Vector3(1, 0, 0)
        : new Vector3(0, 0, 1).cross(n).normalize();
    const v = n.clone().cross(u).normalize();
    const origin = n.clone().multiplyScalar(-plane.constant);
    const box = bounds();
    let [u0, u1, v0, v1] = [-1, 1, -1, 1];
    if (!box.isEmpty()) {
      [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const c of boxCorners(box)) {
        const rel = c.sub(origin);
        u0 = Math.min(u0, rel.dot(u));
        u1 = Math.max(u1, rel.dot(u));
        v0 = Math.min(v0, rel.dot(v));
        v1 = Math.max(v1, rel.dot(v));
      }
    }
    const m = SECTION_FRAME_MARGIN_IN;
    const corner = (a: number, b: number) =>
      origin.clone().addScaledVector(u, a).addScaledVector(v, b);
    const ring = [
      corner(u0 - m, v0 - m),
      corner(u1 + m, v0 - m),
      corner(u1 + m, v1 + m),
      corner(u0 - m, v1 + m),
    ];
    const at = sectionFrame.geometry.getAttribute('position');
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % 4]!;
      at.setXYZ(i * 2, p.x, p.y, p.z);
      at.setXYZ(i * 2 + 1, q.x, q.y, q.z);
    });
    at.needsUpdate = true;
  };
  // EZD-1005: the scan mesh with its row's eye and opacity and the section plane.
  const dressScan = () => {
    if (scanObject === null) return;
    const st = layerState.get('scan')!;
    scanObject.visible = st.visible;
    const m = scanObject.material as MeshLambertMaterial;
    m.opacity = scanBaseOpacity * st.opacity;
    m.clippingPlanes = section.on() ? clip : null;
  };
  const applyLook = () => {
    for (const m of surfaces.keys()) dress(m);
    dressScan();
    edgeMaterial.clippingPlanes = section.on() ? clip : null;
    if (mode === 'lines') {
      probeLinesMaterial ??= sceneSurfaceMaterial(rgb('--ez-surface'));
      probe.material = probeLinesMaterial;
    } else probe.material = wallMaterial;
    syncEdges();
    syncFrame();
    invalidate?.();
  };
  const section = createSection({ navigation: nav, size: () => size, onChange: applyLook });
  clip.push(section.plane);
  // The Home view for the first model with geometry (EZD-1001a's default camera).
  const fit = () => {
    if (bounds().isEmpty()) return;
    nav.home();
    fitted = true;
  };

  const sync = () => {
    const objects = o.store.getState().objects;
    const level = resolveOpenFloor(objects, o.floors?.getState().chosenId ?? null);
    const phase = o.phase ?? null;
    const shown = (type: string, d: Record<string, unknown>) =>
      level !== null &&
      typeof d.level === 'string' &&
      d.level.toLowerCase() === level.toLowerCase() &&
      objectShownBy(phase, type, d.status, (d.attributes as { kind?: unknown } | undefined)?.kind);

    const wallIds = new Set<string>();
    const roomIds = new Set<string>();
    // EZD-1001b: soffits, trays and coffers (crown is trim: ceiling-mesh.ts gives it no mesh), and beam sets.
    const partIds = new Set<string>();
    const beamIds = new Set<string>();
    const hosted = new Map<string, { id: string; value: unknown }[]>();
    for (const [id, v] of objects) {
      if (v.type === 'wall' && shown('wall', v.data)) wallIds.add(id);
      else if (v.type === 'room' && shown('room', v.data)) roomIds.add(id);
      else if ((v.type === 'soffit' || v.type === 'ceiling_shape') && shown(v.type, v.data))
        partIds.add(id);
      else if (v.type === 'beam' && shown('beam', v.data)) beamIds.add(id);
      else if (v.type === 'opening' && shown('opening', v.data)) {
        const host = (v.data.geometry as { hostWallId?: unknown } | undefined)?.hostWallId;
        if (typeof host !== 'string') continue;
        const list = hosted.get(host) ?? [];
        list.push({ id, value: v });
        hosted.set(host, list);
      }
    }

    const rebuilt: string[] = [];
    for (const id of [...walls.keys()]) if (!wallIds.has(id)) drop(walls, id);
    for (const id of [...floors.keys()]) if (!roomIds.has(id)) drop(floors, id);
    for (const id of [...ceilings.keys()]) if (!roomIds.has(id)) drop(ceilings, id);
    for (const id of [...ceilingParts.keys()]) if (!partIds.has(id)) drop(ceilingParts, id);
    for (const id of [...beams.keys()]) if (!beamIds.has(id)) drop(beams, id);
    // EZD-504: the open floor's walls and rooms, read for the wall tops only when a room's ceiling is sloped.
    const sloped = [...roomIds].some((id) => {
      const a = objects.get(id)!.data.attributes as
        { ceilingType?: unknown; ceiling?: { ridge?: unknown } | null } | undefined;
      return (
        (a?.ceilingType === 'single_slope' || a?.ceilingType === 'vaulted') &&
        a.ceiling?.ridge != null
      );
    });
    // EZD-1001b: read for the ceilings too (the plate height and the tray holes) whenever there is a room.
    const levelObjects: ModelObject[] =
      roomIds.size > 0
        ? [...wallIds, ...roomIds, ...partIds].map(
            (id) =>
              ({
                id,
                type: objects.get(id)!.type,
                data: objects.get(id)!.data,
              }) as unknown as ModelObject,
          )
        : [];
    for (const id of wallIds) {
      const wall = objects.get(id)!;
      const wallLayer = layerOf('walls', wall.data.status);
      // EZD-1007: each face's finish, drawn under the wall's row.
      const faces = wallFaceFinish(
        (wall.data.attributes ?? {}) as Parameters<typeof wallFaceFinish>[0],
      );
      const faceWorn = (itemId: string | null) => {
        const m = finishOf(itemId)?.material ?? null;
        return m === null ? null : materialFor(wallLayer, m);
      };
      const leftWorn = faceWorn(faces.left);
      const rightWorn = faceWorn(faces.right);
      let built3d: WallSolid | null = null;
      const openings = (hosted.get(id) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1));
      let top: ReturnType<typeof wallTopProfile> = null;
      if (sloped) {
        try {
          top = wallTopProfile({ id, data: wall.data as unknown as WallData }, levelObjects);
        } catch {
          // A room or wall the ceiling code cannot read leaves this wall flat.
          top = null;
        }
      }
      put(
        walls,
        id,
        [wall, ...openings.map((x) => x.value), JSON.stringify(top), leftWorn, rightWorn],
        () => {
          const solid = wallSolid(
            { data: wall.data as unknown as WallData },
            openings.map((x) => ({ data: (x.value as { data: unknown }).data as OpeningData })),
            top,
          );
          built3d = solid;
          return solid === null ? null : wallGeometry(solid);
        },
        materialFor(wallLayer, wallMaterial),
        rebuilt,
        wallLayer,
        (mesh) => {
          const solid = built3d;
          if (solid === null) return;
          mesh.userData.wallFrame = {
            origin: solid.origin,
            through: solid.through,
            thickness: solid.thickness,
          };
          for (const [face, worn] of [
            ['left', leftWorn],
            ['right', rightWorn],
          ] as const) {
            if (worn === null) continue;
            const skin = new Mesh(wallFaceGeometry(solid, face), worn);
            skin.name = `${id}:${face}`;
            skin.userData.face = face;
            mesh.add(skin);
            built += 1;
          }
        },
      );
    }
    // EZD-1007: a room's floor and ceiling finish items.
    const roomFinish = (id: string) => {
      const a = (objects.get(id)!.data.attributes ?? {}) as {
        floorFinishItemId?: string | null;
        ceilingFinishItemId?: string | null;
      };
      return { floor: a.floorFinishItemId ?? null, ceiling: a.ceilingFinishItemId ?? null };
    };
    for (const id of roomIds) {
      const room = objects.get(id)!;
      // Floors are under no row: the finish is drawn in the floors' own copy of its material, never the one a
      // row owns (a wall face with the same item makes the base the Walls row's, with that row's opacity).
      const floorBase = finishOf(roomFinish(id).floor)?.material ?? null;
      const floorWorn = floorBase === null ? null : floorFinishMaterial(floorBase);
      put(
        floors,
        id,
        [room, floorWorn],
        () => {
          const d = room.data as {
            geometry?: { boundary?: { x: number; y: number }[] };
            attributes?: { floorLevel?: number };
          };
          const boundary = d.geometry?.boundary;
          if (!Array.isArray(boundary) || boundary.length < 3) return null;
          const g = floorGeometry(boundary, d.attributes?.floorLevel ?? 0);
          return floorWorn === null ? g : addUv(g);
        },
        floorWorn ?? floorMaterial,
        rebuilt,
        null,
      );
    }
    // EZD-1001b: the ceiling parts, each keyed by the values derived for it (a room's ceiling by its outline, holes and
    // surface; a beam set by its boxes), so an edit rebuilds only the parts whose shape it changed. An object the
    // ceiling code cannot read makes no mesh.
    const derive = <T>(fn: () => T): T | null => {
      try {
        return fn();
      } catch {
        return null;
      }
    };
    const asModel = (id: string) => {
      const v = objects.get(id)!;
      return { id, type: v.type, data: v.data } as unknown as ModelObject;
    };
    // EZD-1001c: each room's ceiling, for the devices that hang from it.
    const roomCeilings: RoomCeiling3d[] = [];
    const roomByLower = new Map([...roomIds].map((id) => [id.toLowerCase(), id]));
    const levelWalls = levelObjects.filter(
      (x): x is Extract<ModelObject, { type: 'wall' }> => x.type === 'wall',
    );
    for (const id of roomIds) {
      const c = derive(() =>
        roomCeiling3d(asModel(id) as Extract<ModelObject, { type: 'room' }>, levelObjects),
      );
      if (c !== null) roomCeilings.push(c);
      const ceilingLayer = layerOf('ceiling', objects.get(id)!.data.status);
      const ceilingWorn = finishOf(roomFinish(id).ceiling)?.material ?? null;
      const ceilingDrawn = materialFor(ceilingLayer, ceilingWorn ?? ceilingMaterial);
      put(
        ceilings,
        id,
        [JSON.stringify(c), ceilingDrawn],
        () => {
          if (c === null || c.boundary.length < 3) return null;
          const g = ceilingGeometry(c.surface, c.boundary, c.holes);
          return ceilingWorn === null ? g : addUv(g);
        },
        ceilingDrawn,
        rebuilt,
        ceilingLayer,
      );
    }
    for (const id of partIds) {
      const x = asModel(id);
      const p = derive(() =>
        x.type === 'soffit'
          ? soffit3d(x, levelObjects)
          : x.type === 'ceiling_shape'
            ? ceilingShape3d(x, levelObjects)
            : null,
      );
      const partLayer = layerOf('ceiling', objects.get(id)!.data.status);
      const partDrawn = materialFor(partLayer, ceilingMaterial);
      put(
        ceilingParts,
        id,
        [JSON.stringify(p), partDrawn],
        () => (p === null ? null : prismGeometry(p)),
        partDrawn,
        rebuilt,
        partLayer,
      );
    }
    for (const id of beamIds) {
      const b = asModel(id) as Extract<ModelObject, { type: 'beam' }>;
      const roomId = roomByLower.get(String(b.data.geometry?.roomId ?? '').toLowerCase());
      const boxes =
        roomId === undefined
          ? null
          : derive(() =>
              beamBoxes(
                b.data,
                asModel(roomId) as Extract<ModelObject, { type: 'room' }>,
                levelWalls,
              ),
            );
      // EZD-1001c: a beam set's finish (EZD-516 finishItemId) is its catalog texture once that is in.
      const beamLayer = layerOf('beams', b.data.status);
      const worn = materialFor(
        beamLayer,
        finishOf((b.data.attributes as { finishItemId?: string | null }).finishItemId ?? null)
          ?.material ?? beamMaterial,
      );
      put(
        beams,
        id,
        [JSON.stringify(boxes), worn],
        () =>
          boxes === null || boxes.length === 0 ? null : addUv(finish(boxTriangles(boxes), null)),
        worn,
        rebuilt,
        beamLayer,
      );
    }
    // EZD-1001c: cabinets, countertops, fixtures, devices and tile showers. The solids are worked for the open
    // floor's objects together (a run places its members; a top sits on the boxes under it); an object the phase view
    // hides gets no group. Nothing is read when the floor has none of them.
    const sources: SolidSource[] = [];
    const onLevel = (d: Record<string, unknown>) =>
      level !== null &&
      typeof d.level === 'string' &&
      d.level.toLowerCase() === level.toLowerCase();
    for (const [id, v] of objects)
      if (SOLID_TYPES.has(v.type) && onLevel(v.data))
        sources.push({ id, type: v.type, data: v.data });
    const thingIds = new Set<string>();
    if (sources.length > 0) {
      for (const [id, v] of objects)
        if (v.type === 'wall' && onLevel(v.data)) sources.push({ id, type: v.type, data: v.data });
      const solids = derive(() =>
        objectSolids(sources, {
          ceilingAt: (p) => {
            const over = roomCeilings.find((c) => pointInRing(p, c.boundary));
            return over === undefined ? null : ceilingHeightAt(over.surface, p);
          },
          heightOf: (itemId) => finishOf(itemId)?.height ?? null,
        }),
      );
      for (const [id, solid] of solids ?? []) {
        const v = objects.get(id)!;
        if (!shown(v.type, v.data)) continue;
        thingIds.add(id);
        putThing(id, solid, layerOf(LAYER_OF_KIND[solid.kind], v.data.status), rebuilt);
      }
    }
    for (const id of [...things.keys()]) if (!thingIds.has(id)) dropThing(id);
    lastRebuilt = rebuilt;
    // EZD-1004: new meshes get their edge lines while a mode draws them; the section frame follows the model's box.
    if (rebuilt.length > 0) {
      syncEdges();
      syncFrame();
    }
    if (!fitted) fit();
    const nowEmpty = meshCount(walls) === 0 && meshCount(floors) === 0;
    const emptyChanged = nowEmpty !== empty;
    empty = nowEmpty;
    if (rebuilt.length > 0 || emptyChanged) invalidate?.();
    if (emptyChanged) for (const l of [...listeners]) l();
  };

  // Objects that did not change keep their meshes; the store, the phase view and the open floor all re-sync.
  let lastObjects: Objects | null = null;
  const onStore = () => {
    const objects = o.store.getState().objects;
    if (objects === lastObjects) return;
    lastObjects = objects;
    sync();
  };
  const unsubs = [
    o.store.subscribe(onStore),
    o.phase?.subscribe(sync) ?? (() => {}),
    o.floors?.subscribe(sync) ?? (() => {}),
  ];
  lastObjects = o.store.getState().objects;
  sync();
  lastRebuilt = [];

  const raycaster = new Raycaster();
  // EZD-1007: whether that surface is drawn in a catalog texture now.
  const finishShown = (id: string, surface: Exclude<PickSurface, null>): boolean => {
    const textured = (m: unknown) => m != null && (m as MeshLambertMaterial).map != null;
    if (surface === 'left' || surface === 'right') {
      const mesh = walls.get(id)?.mesh;
      const skin = mesh?.children.find((c) => c.userData.face === surface) as Mesh | undefined;
      return skin !== undefined && textured(skin.material);
    }
    const mesh = (surface === 'floor' ? floors : ceilings).get(id)?.mesh;
    return mesh != null && textured(mesh.material);
  };
  // EZD-1012: the Measure tool, and each mesh geometry's edge lines (local inches), made the first time it is snapped to.
  const measure = createMeasureTool3d();
  const snapEdges = new WeakMap<BufferGeometry, number[]>();
  const snapEdgesOf = (g: BufferGeometry): number[] => {
    let e = snapEdges.get(g);
    if (e === undefined) {
      const flat = g.index === null ? g : g.toNonIndexed();
      e = edgePositions(flat.getAttribute('position').array);
      if (flat !== g) flat.dispose();
      snapEdges.set(g, e);
    }
    return e;
  };
  const toScreen = (p: Xyz): { x: number; y: number } | null => {
    const v = new Vector3(p[0], p[1], p[2]).project(nav.camera);
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || v.z < -1 || v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
  };
  // EZD-1004: only the model's meshes, and only what the section keeps.
  const meshHit = (ndc: { x: number; y: number }) => {
    raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), nav.camera);
    object.updateMatrixWorld(true);
    return (
      raycaster
        .intersectObject(object, true)
        .find(
          (h) =>
            h.object !== probe &&
            drawn(h.object) &&
            (h.object as Mesh).isMesh === true &&
            section.keeps(h.point),
        ) ?? null
    );
  };
  // EZD-1005: a mesh is drawn when it and every group above it are shown (a hidden row hides the object's group).
  const drawn = (node: Object3D | null): boolean => {
    for (let n = node; n !== null && n !== object; n = n.parent) if (!n.visible) return false;
    return true;
  };
  const notifyLayers = () => {
    listLayers();
    invalidate?.();
    for (const l of [...layerListeners]) l();
  };
  const showLayers = () => {
    for (const map of [walls, floors, ceilings, ceilingParts, beams])
      for (const [id, e] of map)
        if (e.mesh !== null) e.mesh.visible = shownLayer(e.layer) && !hiddenIds.has(id);
    for (const [id, t] of things) t.group.visible = shownLayer(t.layer) && !hiddenIds.has(id);
  };
  const loadScan = () => {
    if (o.scan == null || scanLoading || scanObject !== null) return;
    scanLoading = true;
    scanFailed = false;
    o.scan().then(
      (mesh) => {
        scanLoading = false;
        // EZD-1015: a scan that arrives after the lighter mode came on is not kept.
        if (disposed || lighter) {
          (mesh as Mesh).geometry?.dispose();
          ((mesh as Mesh).material as MeshLambertMaterial | undefined)?.dispose?.();
          if (!disposed) {
            layerState.set('scan', { ...layerState.get('scan')!, visible: false });
            notifyLayers();
          }
          return;
        }
        scanObject = mesh as Mesh;
        scanObject.raycast = () => {};
        scanBaseOpacity = (scanObject.material as MeshLambertMaterial).opacity;
        object.add(scanObject);
        dressScan();
        notifyLayers();
      },
      () => {
        scanLoading = false;
        if (disposed) return;
        // The row goes back off and the panel says so (the page's signed link lasts 15 minutes: "Reload the page
        // and try again", as EZD-503's Read heights from scan); the next turn on reads the scan again.
        scanFailed = true;
        layerState.set('scan', { ...layerState.get('scan')!, visible: false });
        notifyLayers();
      },
    );
  };
  const opacitiesOf = (id: LayerId): number[] => {
    if (id === 'scan')
      return scanObject === null ? [] : [(scanObject.material as MeshLambertMaterial).opacity];
    return [...layerOfMaterial].filter(([, owner]) => owner === id).map(([m]) => m.opacity);
  };
  const setLayer = (id: LayerId, patch: { visible?: boolean; opacity?: number }) => {
    const now = layerState.get(id);
    if (now === undefined || (id === 'scan' && !hasScan)) return;
    // EZD-1015: the scan mesh stays off while lighter.
    const visible = id === 'scan' && lighter ? false : (patch.visible ?? now.visible);
    const opacity =
      patch.opacity !== undefined && OPACITY_STEPS.includes(patch.opacity) ? patch.opacity : now.opacity;
    if (visible === now.visible && opacity === now.opacity) return;
    layerState.set(id, { id, visible, opacity });
    if (id === 'scan') {
      if (visible) loadScan();
      dressScan();
    } else {
      showLayers();
      for (const [m, owner] of layerOfMaterial) if (owner === id) dress(m);
    }
    notifyLayers();
  };

  // EZD-1015: the lighter mode on: generic materials first (a frame never draws a released texture), then the
  // catalog textures, every row's copy of them and the scan mesh are released.
  const enterLighter = () => {
    const released: MeshLambertMaterial[] = [];
    for (const [id, f] of finishes) {
      if (f === 'loading' || f.material === null) continue;
      released.push(f.material);
      finishes.set(id, { material: null, height: f.height, dropped: true });
    }
    sync();
    for (const m of released) {
      for (const copy of copies.get(m)?.values() ?? []) {
        surfaces.delete(copy);
        layerOfMaterial.delete(copy);
        copy.dispose();
      }
      copies.delete(m);
      const floorCopy = floorCopies.get(m);
      if (floorCopy !== undefined) {
        surfaces.delete(floorCopy);
        floorCopy.dispose();
        floorCopies.delete(m);
      }
      surfaces.delete(m);
      layerOfMaterial.delete(m);
      m.map?.dispose();
      m.dispose();
    }
    if (scanObject !== null) {
      object.remove(scanObject);
      scanObject.geometry.dispose();
      (scanObject.material as MeshLambertMaterial).dispose();
      scanObject = null;
    }
    if (hasScan) layerState.set('scan', { ...layerState.get('scan')!, visible: false });
    notifyLayers();
  };
  // Off: the released textures are asked for again; the scan row stays off until turned on.
  const leaveLighter = () => {
    for (const [id, f] of finishes) if (f !== 'loading' && f.dropped === true) askFinish(id);
  };
  const applyLighter = (on: boolean) => {
    if (on === lighter || disposed) return;
    lighter = on;
    if (on) enterLighter();
    else leaveLighter();
    capRatio();
    invalidate?.();
    for (const l of [...lighterListeners]) l();
  };
  const memory = o.memory ?? null;
  if (memory !== null) unsubs.push(memory.subscribe(() => applyLighter(memory.lighter())));

  return {
    object,
    get camera() {
      return nav.camera;
    },
    navigation: nav,
    setSize(next) {
      size = { width: next.width, height: next.height };
      nav.setSize(next.width, next.height);
      // EZD-1015: the renderer has just set its own ratio again (render-root.ts applySize).
      if (invalidate !== null) fullRatio = null;
      capRatio();
    },
    bounds,
    pick(ndc) {
      return meshHit(ndc)?.point.clone() ?? null;
    },
    measure,
    pickSnap(ndc) {
      const hit = meshHit(ndc);
      if (hit === null) return null;
      const mesh = hit.object as Mesh;
      const local = snapEdgesOf(mesh.geometry);
      const world = new Array<number>(local.length);
      const v = new Vector3();
      for (let i = 0; i + 2 < local.length; i += 3) {
        v.set(local[i]!, local[i + 1]!, local[i + 2]!).applyMatrix4(mesh.matrixWorld);
        world[i] = v.x;
        world[i + 1] = v.y;
        world[i + 2] = v.z;
      }
      const { origin, direction } = raycaster.ray;
      return snapMeasurePoint({
        hit: [hit.point.x, hit.point.y, hit.point.z],
        edges: world,
        cursor: { x: ((ndc.x + 1) / 2) * size.width, y: ((1 - ndc.y) / 2) * size.height },
        ray: { origin: [origin.x, origin.y, origin.z], dir: [direction.x, direction.y, direction.z] },
        toScreen,
      });
    },
    toScreen,
    pickObjects(ndc) {
      raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), nav.camera);
      object.updateMatrixWorld(true);
      const hits = raycaster
        .intersectObject(object, true)
        .filter(
          (h) =>
            h.object !== probe &&
            h.object !== scanObject &&
            drawn(h.object) &&
            (h.object as Mesh).isMesh === true &&
            section.keeps(h.point),
        );
      const out: (Picked3d & { size: number })[] = [];
      for (const h of hits) {
        let top: Object3D = h.object;
        while (top.parent !== null && top.parent !== object) top = top.parent;
        if (top.parent !== object) continue;
        const id = top.name;
        const v = o.store.getState().objects.get(id);
        if (v === undefined) continue;
        let surface: PickSurface = null;
        if (walls.get(id)?.mesh === top) {
          const f = top.userData.wallFrame as
            { origin: Point; through: Point; thickness: number } | undefined;
          const skin = h.object.userData.face as 'left' | 'right' | undefined;
          if (skin !== undefined) surface = skin;
          else if (f !== undefined) {
            const depth = (h.point.x - f.origin.x) * f.through.x + (h.point.y - f.origin.y) * f.through.y;
            surface = depth < f.thickness / 2 ? 'left' : 'right';
          }
        } else if (floors.get(id)?.mesh === top) surface = 'floor';
        else if (ceilings.get(id)?.mesh === top) surface = 'ceiling';
        if (out.some((x) => x.id === id && x.surface === surface)) continue;
        const box = new Box3().setFromObject(top);
        const size = box.isEmpty() ? 0 : box.min.distanceTo(box.max);
        out.push({ id, type: v.type, surface, point: h.point.clone(), size });
        // Nothing behind the nearest wall, floor or ceiling is offered.
        if (v.type === 'wall' || v.type === 'room') break;
      }
      return out
        .sort((a, b) => a.size - b.size)
        .map(({ id, type, surface, point }) => ({ id, type, surface, point }));
    },
    finishShown,
    hidden: {
      hide(id) {
        if (hiddenIds.has(id)) return;
        hiddenIds.add(id);
        showLayers();
        invalidate?.();
        for (const l of [...hiddenListeners]) l();
      },
      showAll() {
        if (hiddenIds.size === 0) return;
        hiddenIds.clear();
        showLayers();
        invalidate?.();
        for (const l of [...hiddenListeners]) l();
      },
      count: () => hiddenIds.size,
      has: (id) => hiddenIds.has(id),
      subscribe(listener) {
        hiddenListeners.add(listener);
        return () => hiddenListeners.delete(listener);
      },
    },
    section,
    display: {
      mode: () => mode,
      set(next) {
        if (next === mode || !DISPLAY_MODES.includes(next)) return;
        mode = next;
        applyLook();
        for (const l of [...modeListeners]) l();
      },
      subscribe(listener) {
        modeListeners.add(listener);
        return () => modeListeners.delete(listener);
      },
    },
    layers: {
      list: () => layerList,
      set: setLayer,
      cycleOpacity: (id) => {
        const now = layerState.get(id);
        if (now !== undefined) setLayer(id, { opacity: nextOpacity(now.opacity) });
      },
      materialOpacities: opacitiesOf,
      scanLoading: () => scanLoading,
      scanFailed: () => scanFailed,
      subscribe(listener) {
        layerListeners.add(listener);
        return () => layerListeners.delete(listener);
      },
    },
    setInvalidate(fn) {
      invalidate = fn;
      // EZD-1015: shown, the lighter ratio; no longer shown, the renderer's own again.
      capRatio();
    },
    afterFrame(read) {
      return capture.request(() => {
        if (drawnBy === null) throw new Error('scene.no_frame');
        return read(drawnBy);
      });
    },
    isEmpty: () => empty,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    framesDrawn: () => frames,
    stats: () => {
      const count = { cabinets: 0, tops: 0, fixtures: 0, devices: 0, showers: 0, textured: 0 };
      for (const t of things.values()) {
        count[STAT_OF_KIND[t.kind]] += 1;
        if (t.textured) count.textured += 1;
      }
      return {
        walls: meshCount(walls),
        floors: meshCount(floors),
        ...count,
        ceilings: meshCount(ceilings),
        ceilingParts: meshCount(ceilingParts),
        beams: meshCount(beams),
        built,
        lastRebuilt: [...lastRebuilt],
        frames,
        lighter,
        scanLoaded: scanObject !== null,
      };
    },
    devHook: () => ({
      camera: () => {
        const cam = nav.camera;
        cam.updateMatrixWorld(true);
        const b = bounds();
        return {
          ...nav.state(),
          view: [...cam.matrixWorldInverse.elements],
          projectionMatrix: [...cam.projectionMatrix.elements],
          bounds: b.isEmpty()
            ? null
            : { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] },
        };
      },
      section: () => section.state(),
      displayMode: () => mode,
      layers: () => layerList.map((l) => ({ ...l, materials: opacitiesOf(l.id) })),
      lowMemory: () => {
        if (memory?.contextLost !== undefined) memory.contextLost();
        else applyLighter(true);
      },
      memory: () => ({
        lighter,
        pixelRatio: drawnBy?.getPixelRatio() ?? 0,
        contextLost: memory?.lost?.() ?? false,
      }),
      finishShown,
      ndcOf: ([x, y, z]) => {
        nav.camera.updateMatrixWorld(true);
        const p = new Vector3(x, y, z).project(nav.camera);
        return [p.x, p.y];
      },
    }),
    meshOf: (id) =>
      walls.get(id)?.mesh ??
      floors.get(id)?.mesh ??
      ceilingParts.get(id)?.mesh ??
      beams.get(id)?.mesh ??
      things.get(id)?.group ??
      undefined,
    ceilingOf: (id) => ceilings.get(id)?.mesh ?? undefined,
    lighter: {
      on: () => lighter,
      set(on) {
        if (memory !== null) memory.setLighter(on);
        else applyLighter(on);
      },
      subscribe(listener) {
        lighterListeners.add(listener);
        return () => lighterListeners.delete(listener);
      },
    },
    dispose() {
      disposed = true;
      capture.dispose();
      for (const u of unsubs) u();
      for (const id of [...things.keys()]) dropThing(id);
      for (const m of [...Object.values(kindMaterial), glassMaterial]) m.dispose();
      for (const f of finishes.values()) {
        if (f === 'loading' || f.material === null) continue;
        f.material.map?.dispose();
        f.material.dispose();
      }
      finishes.clear();
      for (const id of [...walls.keys()]) drop(walls, id);
      for (const id of [...floors.keys()]) drop(floors, id);
      for (const map of [ceilings, ceilingParts, beams])
        for (const id of [...map.keys()]) drop(map, id);
      probe.geometry.dispose();
      sectionFrame.geometry.dispose();
      frameMaterial.dispose();
      edgeMaterial.dispose();
      probeLinesMaterial?.dispose();
      modeListeners.clear();
      // EZD-1005: the rows' copies and the scan mesh.
      for (const mine of copies.values()) for (const m of mine.values()) m.dispose();
      for (const m of floorCopies.values()) m.dispose();
      copies.clear();
      if (scanObject !== null) {
        object.remove(scanObject);
        scanObject.geometry.dispose();
        (scanObject.material as MeshLambertMaterial).dispose();
        scanObject = null;
      }
      measure.set(false);
      layerListeners.clear();
      lighterListeners.clear();
      wallMaterial.dispose();
      floorMaterial.dispose();
      ceilingMaterial.dispose();
      beamMaterial.dispose();
      invalidate = null;
      listeners.clear();
    },
  };
}
