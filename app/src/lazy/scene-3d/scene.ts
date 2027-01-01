// EZD-1001a (phase-10.md EZD-1001a; S07 Data shown, States; 11 rules 4, 6, 7; vault/spikes/EZD-030.md): the
// perspective 3D scene. Built from the editor's in-memory model store (the same routed store the plan draws, never
// a saved version) on the first open of the 3D tab, then kept current per changed object: each wall's mesh is
// cached by its id with the values it was built from (the wall and its hosted openings), and a store change
// rebuilds only the meshes whose inputs changed. Walls are their face extruded through the thickness
// (`wallSolid`, no CSG); room floors are flat at their floor level. No frame loop: a change asks the shared renderer
// for one frame.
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
// EZD-1614 (AC-EZD-1614-2 "The same holds in 3D"; vault/build/assumptions/EZD-1614.md Settled "3D drawing and
// limits"): a tile layout is drawn as lines on its face (scene3d/tile-faces.ts): a wall layout's on that face of its
// wall mesh, cut around the wall's openings and laid as its elevation lays it; a floor layout's on its room's floor.
// The lines are children of the face's mesh (its row, floor and hiding), not meshes: no pick, no count. Over 20,000
// tiles there are no lines and the face keeps its plain finish.
// EZD-1007 (S07 Controls "Click object", "Right-click object", "Apply finish"; vault/build/assumptions/EZD-1007.md
// Settled rows): a wall face, a room's floor or ceiling with a catalog finish (wall `finishItemId.left/right`, room
// `floorFinishItemId`, `ceilingFinishItemId`) is drawn in that item's texture once it is in: the floor and ceiling
// take the textured material, and a wall face gets a skin (its face outline a hair off the face) in it, so the wall's
// own mesh, edges and layer stay as they were. `pickObjects` lists the objects under a viewport point, the smallest
// first, among those in front of and including the nearest wall, floor or ceiling (repeated clicks cycle outward);
// `hidden` hides objects for the session (Right-click Hide; "Show hidden" in Layers).
// EZD-1022 (Q-0776; AC-EZD-1022-1, -2, -3; vault/build/assumptions/EZD-1022.md Settled rows): every floor is shown,
// stacked. A floor's meshes are built as before (each floor's walls, rooms, ceilings and objects worked out with that
// floor's own objects only) and stand at the floor's elevation (geometry/scene3d/floor-stack.ts) through their
// position, so picking, Measure snaps, Fit and the section read them where they are drawn. The Defaults wall height
// (`setWallHeight`, 96" until the editor gives it) stands in for a floor with no height typed and no walls. Each floor
// is a Layers row of its own (`layers.floors`, one per floor): its eye hides that floor's meshes only, and
// its opacity is put on that floor's materials, times the type row's. A material is owned by the first (type row,
// floor) pair that draws it; any other pair draws its own copy, so neither row's opacity reaches another floor.
// EZD-663 (Q-0789; Q-0775; AC-EZD-663-1, -2, -3; vault/build/assumptions/EZD-663.md): the phase 57 code-rule
// objects (stairs, guards, ramps, lofts, skylights, garage doors, glass block windows, fireplaces, fuel appliances and
// generators, pools and spas) are objects like the fixtures: one Group each, named by its id, from the massing of
// geometry/scene3d/code-object-solids.ts, under the row layers.ts gives its kind. A glass block wall is drawn in a
// translucent material. Floor drains and valves have no 3D.
// EZD-3133 (2.5D build spec "Selections and materials": "The browser 3D view and the Blender render read the same
// material data"; AC-EZD-3133-2, -3; vault/build/assumptions/EZD-3133.md): with finishes on, the surfaces that hold a
// selection are drawn from the materials file (lib/selections/materials-file.ts) of the model and the project's
// selections (`selections`), read when finishes turn on: a flat color, a picture repeated by its real size, a tile
// pattern, a slab once at its placement (selection-materials.ts). Each wall face zone with a selection is a skin over
// its pieces; the room floor and ceiling and an object's solid take theirs. A neutral entry keeps what the surface had
// before (the generic material, or the old catalog finish of EZD-1001c and EZD-1007); a picture that fails to load
// leaves the surface so, with no error.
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
  type ModelDocument,
  type ModelObject,
  type OpeningData,
  type StoredObject,
  type Point,
  type RoomCeiling3d,
  type TileLayoutObject,
  type Triangle2,
  type WallData,
  type WallFaceFinish,
  type WallSolid,
} from '@ezdraft/geometry';
import {
  CODE_SOLID_TYPES,
  floorElevations,
  isGlassBlockWall,
  objectSolids,
  openingLeafSolid,
  tileLines3d,
  type BeamBox,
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
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { Objects } from '../../editor/model/patches';
import { objectShownBy, type PhaseFilter } from '../../lib/plan/phase-view';
import { listFloors } from '../../editor/floors/floors';
import { tokenRgb } from '../../editor/plan/color';
import { createFrameCapture } from '../../editor/plan/frame-capture';
import { sceneLights, sceneSurfaceMaterial } from '../../editor/plan/scene-warmup';
import { CAPTURE_TIMEOUT_MS } from '../../lib/thumbnail/thumbnail';
import { edgePositions } from './edges';
import { createCheckMarks3d, type CheckMark3d, type CheckMarkTarget } from './check-markers-3d';
import { boxCorners, createNavigation, type Navigation } from './navigation';
import { createSection, type Section } from './section';
import { createMeasureTool3d, snapMeasurePoint, type MeasureTool3d, type Snap3d, type Xyz } from './measure';
import { modelLayerOf, type ModelLayer } from '@ezdraft/geometry/drawing';
import { createModelLayerState, type ModelLayerState } from '../../editor/layers/model-layer-state';
import { materialsFile, materialsFileKey, type MaterialsFileEntry } from '../../lib/selections/materials-file';
import type { MaterialSelection } from '../../lib/selections/kinds';
import type { RealSize } from '../../lib/selections/image-repeat';
import {
  AREA_SKIN_IN,
  BAND_SKIN_IN,
  colorMaterial,
  inchUv,
  pictureMaterial,
  zoneSize,
  zoneSkinGeometry,
  type FaceHole,
  type PictureMaterial,
  type SelectionSource,
  type SelectionTexture,
} from './selection-materials';
import {
  FALLBACK_OF_KIND,
  LAYER_IDS,
  OPACITY_STEPS,
  isModelLayer,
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
  // EZD-663: the phase 57 code-rule objects (stairs, guards, ramps, lofts, skylights, garage doors, glass block,
  // fireplaces, fuel appliances and generators, pools and spas).
  massing: number;
  // EZD-3042: ordinary doors and windows (their leaf or pane in the opening).
  openings: number;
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
// EZD-3072 (2.5D build spec "3D view": "line drawing (white faces with edges, hidden edges removed)", "shaded gray",
// "Selections and colors show only when the user turns on finishes"; vault/build/assumptions/EZD-3072.md): with
// finishes off every surface is drawn in the one neutral gray; in Lines every surface is opaque white, so the depth
// test hides an edge behind a nearer face.
export const NEUTRAL_GRAY_TOKEN = '--ez-border';
export const LINES_WHITE_TOKEN = '--ez-surface';
// The section frame reaches this far past the model on the plane, in inches.
const SECTION_FRAME_MARGIN_IN = 12;
// EZD-1022: the Defaults wall height (registry wall_height, 96") until the editor gives the company's.
export const DEFAULT_WALL_HEIGHT_IN = 96;
// EZD-1022: a floor's Layers row: the floor's id and name (its order in the list), its eye and opacity.
export type FloorLayerState = {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly opacity: number;
};
const FLOOR_ROW_DEFAULT = Object.freeze({ visible: true, opacity: 1 });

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
  // EZD-1022: each floor row with its elevation, its materials' opacities and how many of its meshes and object
  // groups are drawn now.
  floors(): (FloorLayerState & { elevation: number; materials: number[]; drawn: number })[];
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
  // EZD-1010: the lowest and highest z of an object's mesh as drawn now (null with none), so a spec reads which
  // design option the viewport shows.
  heightsOf(id: string): [number, number] | null;
  // EZD-3117: the check markers shown now (their object, count and place).
  checkMarkers(): CheckMark3d[];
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
    // EZD-3072: whether selections and colors are shown (off when the scene is made, so for each session).
    finishes(): boolean;
    setFinishes(on: boolean): void;
    subscribe(listener: () => void): () => void;
  };
  // EZD-1005: the layer rows and what each draws.
  layers: {
    list(): readonly LayerState[];
    set(id: LayerId, patch: { visible?: boolean; opacity?: number }): void;
    cycleOpacity(id: LayerId): void;
    // The opacity of each material drawn under the row now (the scan mesh's once it is read).
    materialOpacities(id: LayerId): number[];
    // EZD-1022: the floor rows (one per floor), in the floors' order, and their eye, opacity and materials.
    floors(): readonly FloorLayerState[];
    setFloor(id: string, patch: { visible?: boolean; opacity?: number }): void;
    cycleFloorOpacity(id: string): void;
    floorMaterialOpacities(id: string): number[];
    // True while the scan mesh is being read.
    scanLoading(): boolean;
    // True after a scan read failed (a refused or expired link, an unreadable file), until the next read starts.
    scanFailed(): boolean;
    subscribe(listener: () => void): () => void;
  };
  // The shared renderer gives the scene its one-frame request while the scene is shown (render-root.ts).
  // EZD-1022: the Defaults wall height, for a floor with no height typed and no walls (96" until given); and where a
  // floor stands (null for an id that is not a floor).
  setWallHeight(inches: number): void;
  elevationOf(floorId: string): number | null;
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
  // EZD-3117: the code check's markers (check-markers-3d.ts): one per marked object the scene draws. Empty until set,
  // and only the editor's scene sets them.
  checkMarkers: {
    set(targets: readonly CheckMarkTarget[]): void;
    list(): CheckMark3d[];
  };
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
// EZD-1022: `floor` is the floor it stands on (its level id in lower case), with that floor's row.
type Entry = { inputs: readonly unknown[]; mesh: Mesh | null; layer: LayerId | null; floor: string | null };
// EZD-1001c: one object's group, with the kind it counts under and whether it wears a catalog texture.
type Thing = {
  inputs: readonly unknown[];
  group: Group;
  kind: SolidKind;
  textured: boolean;
  layer: LayerId;
  floor: string | null;
};
// EZD-1015: `dropped` is true for a finish whose texture the lighter mode released (asked for again when it ends).
type LoadedFinish = { material: MeshLambertMaterial | null; height: number | null; dropped?: boolean };
const STAT_OF_KIND = {
  cabinet: 'cabinets',
  top: 'tops',
  fixture: 'fixtures',
  device: 'devices',
  shower: 'showers',
  stair: 'massing',
  guard: 'massing',
  ramp: 'massing',
  loft: 'massing',
  skylight: 'massing',
  garage_door: 'massing',
  glass_block: 'massing',
  fireplace: 'massing',
  appliance: 'massing',
  pool: 'massing',
  door: 'openings',
  window: 'openings',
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
  // EZD-663: the phase 57 code-rule objects; an opening makes one only as a garage door or a glass block window.
  ...CODE_SOLID_TYPES,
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

// EZD-3133: the size of a plan outline's box, which a floor's or ceiling's texture coordinates span (addUv).
function boundsOf(points: readonly { x: number; y: number }[] | undefined): RealSize {
  if (points === undefined || points.length === 0) return { width: 0, height: 0 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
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

// EZD-3042: a door's leaf or window's pane in its own frame: its boxes less their first corner (rounded to 1e-6 in, so
// the same leaf moved gives the same numbers), and that corner in plan. Any other solid stays where it is.
const FRAME_ROUND = 1e6;
function framed(solid: ObjectSolid): { solid: ObjectSolid; at: { x: number; y: number } } {
  if (solid.kind !== 'door' && solid.kind !== 'window') return { solid, at: { x: 0, y: 0 } };
  const first = (solid.boxes[0] ?? solid.glass[0])?.[0];
  if (first === undefined) return { solid, at: { x: 0, y: 0 } };
  const [x0, y0] = first;
  const r = (v: number) => Math.round(v * FRAME_ROUND) / FRAME_ROUND;
  const shift = (b: BeamBox): BeamBox => b.map(([x, y, z]) => [r(x - x0), r(y - y0), z]) as BeamBox;
  return {
    solid: { ...solid, boxes: solid.boxes.map(shift), glass: solid.glass.map(shift) },
    at: { x: x0, y: y0 },
  };
}

const sameInputs = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function createScene3d(o: {
  store: Source;
  phase?: (PhaseFilter & Watched) | null;
  // EZD-1022: no longer read; every floor is shown, stacked.
  floors?: { getState(): { chosenId: string | null } } & Watched;
  // EZD-1001c: where catalog finishes come from (index.ts gives the catalog's; a test gives a stub). Without it
  // every object keeps the generic material.
  finishes?: FinishSource;
  // EZD-3133: the project's selections and their pictures (index.ts gives the project's; a test gives a stub). Without
  // it no surface is drawn from a selection.
  selections?: SelectionSource | null;
  // EZD-1005: reads the project's scan mesh (scan-mesh.ts); without it there is no Scan mesh row.
  scan?: (() => Promise<Object3D>) | null;
  // EZD-1015: the session's lighter mode; without it the scene keeps its own.
  memory?: LighterSource | null;
  // EZD-3042: the session's eye and opacity of the ten model layers, shared with the Plan's panel; without it the
  // scene keeps its own, Demo off.
  modelLayers?: ModelLayerState;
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
    // EZD-663 (vault/build/assumptions/EZD-663.md Open "Colours"): walking surfaces in the floor's colour, panels in
    // the wall's; skylights and glass block draw only their glass.
    stair: sceneSurfaceMaterial(rgb('--ez-border')),
    ramp: sceneSurfaceMaterial(rgb('--ez-border')),
    loft: sceneSurfaceMaterial(rgb('--ez-border')),
    guard: sceneSurfaceMaterial(rgb('--ez-surface')),
    garage_door: sceneSurfaceMaterial(rgb('--ez-surface')),
    glass_block: sceneSurfaceMaterial(rgb('--ez-surface')),
    skylight: sceneSurfaceMaterial(rgb('--ez-surface')),
    fireplace: sceneSurfaceMaterial(rgb('--ez-slate-500')),
    appliance: sceneSurfaceMaterial(rgb('--ez-canvas-grid')),
    pool: sceneSurfaceMaterial(rgb('--ez-hover')),
    // EZD-3042 (vault/build/assumptions/EZD-3042.md Open "Door and window meshes"): a door leaf a shade darker than
    // the wall; a window draws only its glass.
    door: sceneSurfaceMaterial(rgb('--ez-slate-300')),
    window: sceneSurfaceMaterial(rgb('--ez-surface')),
  };
  const glassMaterial = sceneSurfaceMaterial(rgb('--ez-cobalt-tint'));
  glassMaterial.transparent = true;
  glassMaterial.opacity = 0.35;
  // EZD-663: a glass block wall (EZD-652) is drawn translucent (vault/build/assumptions/EZD-663.md Open "Glass block").
  const glassBlockMaterial = sceneSurfaceMaterial(rgb('--ez-cobalt-tint'));
  glassBlockMaterial.transparent = true;
  glassBlockMaterial.opacity = 0.6;
  object.add(...sceneLights());

  // EZD-1004: every surface material with the opacity it has in Shaded; the display mode and the section plane are
  // put on all of them (`applyLook`). A finish material joins when its texture arrives.
  // EZD-3072: and its own colour and texture, which it shows only with finishes on and not in Lines.
  type SurfaceLook = { opacity: number; transparent: boolean; color: Color; map: Texture | null };
  const surfaces = new Map<MeshLambertMaterial, SurfaceLook>();
  const addSurface = (m: MeshLambertMaterial) =>
    surfaces.set(m, { opacity: m.opacity, transparent: m.transparent, color: m.color.clone(), map: m.map });
  const neutralGray = rgb(NEUTRAL_GRAY_TOKEN);
  const linesWhite = rgb(LINES_WHITE_TOKEN);
  for (const m of [
    wallMaterial,
    floorMaterial,
    ceilingMaterial,
    beamMaterial,
    ...Object.values(kindMaterial),
    glassMaterial,
    glassBlockMaterial,
  ])
    addSurface(m);
  const edgeMaterial = new LineBasicMaterial({ color: rgb('--ez-slate-700'), toneMapped: false });
  const edgesOf = new Map<Mesh, LineSegments>();
  // EZD-1614: the tile lines, whole pieces and cut ones.
  const tileLineMaterial = new LineBasicMaterial({ color: rgb('--ez-slate-400'), toneMapped: false });
  const tileCutMaterial = new LineBasicMaterial({ color: rgb('--ez-slate-500'), toneMapped: false });
  const dropEdges = (mesh: Mesh) => {
    const lines = edgesOf.get(mesh);
    if (lines === undefined) return;
    mesh.remove(lines);
    lines.geometry.dispose();
    edgesOf.delete(mesh);
  };
  // EZD-1005: each row's eye and opacity; the row that owns each material; each row's copies of other rows' materials.
  // EZD-3042: the ten model layers' rows come from the session's shared store (one of the scene's own, Demo off, when
  // none is given); Ceiling, Beams and Scan mesh are the scene's.
  const modelLayers = o.modelLayers ?? createModelLayerState({ demo: { visible: false } });
  const modelRow = (id: ModelLayer): LayerState => ({ id, ...modelLayers.get(id) });
  const layerState = new Map<LayerId, LayerState>(
    LAYER_IDS.map((id) => [id, isModelLayer(id) ? modelRow(id) : layerDefault(id)]),
  );
  const layerListeners = new Set<() => void>();
  // EZD-1022: a material's row is its (type row, floor) pair; a floor's room floors are under no type row.
  type Row = { layer: LayerId | null; floor: string | null };
  const rowKey = (layer: LayerId | null, floor: string | null) => `${layer ?? ''}|${floor ?? ''}`;
  const rowOfMaterial = new Map<MeshLambertMaterial, Row>();
  const copies = new Map<MeshLambertMaterial, Map<string, MeshLambertMaterial>>();
  // EZD-1022: each floor's row (eye and opacity, for the session), its elevation, and the rows as listed.
  const floorState = new Map<string, { visible: boolean; opacity: number }>();
  const floorStateOf = (floor: string) => floorState.get(floor) ?? FLOOR_ROW_DEFAULT;
  let elevations = new Map<string, number>();
  let wallHeight = DEFAULT_WALL_HEIGHT_IN;
  let floorList: readonly FloorLayerState[] = [];
  const elevationOf = (floor: string | null) => (floor === null ? 0 : (elevations.get(floor) ?? 0));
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
  const shownFloor = (floor: string | null) => floor === null || floorStateOf(floor).visible;
  const shownRow = (layer: LayerId | null, floor: string | null, id: string) =>
    shownLayer(layer) && shownFloor(floor) && !hiddenIds.has(id);
  let mode: DisplayMode = 'shaded';
  // EZD-3072: finishes off for each session (the scene is made once a session).
  let finishesOn = false;
  // Whether a selection's texture or an object's own colour is drawn now.
  const finishesShown = () => finishesOn && mode !== 'lines';
  const modeListeners = new Set<() => void>();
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
  // EZD-3117: how many frame captures wait (the markers are hidden while one does).
  let capturing = 0;
  // EZD-3117: the check markers, placed after each sync and each change of what is shown; out of the box and the picks.
  const checkMarks = createCheckMarks3d({
    parent: object,
    ids: () => o.store.getState().objects.keys(),
    meshOf: (id) =>
      walls.get(id)?.mesh ??
      floors.get(id)?.mesh ??
      ceilingParts.get(id)?.mesh ??
      beams.get(id)?.mesh ??
      things.get(id)?.group ??
      undefined,
    drawn: (node) => drawn(node),
    color: rgb('--ez-amber-strong'),
    invalidate: () => invalidate?.(),
  });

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
      // EZD-1007: a wall's face skins. EZD-1614: its tile lines.
      for (const c of e.mesh.children)
        if (c instanceof Mesh || c instanceof LineSegments) c.geometry.dispose();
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
    floor: string | null,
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
      map.set(id, { inputs, mesh: null, layer, floor });
      return;
    }
    const mesh = new Mesh(geometry, material);
    mesh.name = id;
    mesh.visible = shownRow(layer, floor, id);
    mesh.position.z = elevationOf(floor);
    dressMesh?.(mesh);
    object.add(mesh);
    map.set(id, { inputs, mesh, layer, floor });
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

  // EZD-3133: the project's selection rows (null until read), each picture once by its selection and layout, and
  // the material of each selection look (a color by its hex; a picture by its layout and the surface size it spans).
  let selectionRows: readonly MaterialSelection[] | null = null;
  let readingRows = false;
  const askedFor = new Set<string>();
  const pictures = new Map<string, SelectionTexture | 'loading' | null>();
  const selectionLooks = new Map<string, MeshLambertMaterial | null>();
  const readRows = () => {
    if (o.selections == null || readingRows || disposed) return;
    readingRows = true;
    o.selections.read().then(
      (rows) => {
        readingRows = false;
        if (disposed) return;
        selectionRows = rows ?? selectionRows ?? [];
        sync();
      },
      () => {
        readingRows = false;
        selectionRows = selectionRows ?? [];
      },
    );
  };
  // The file's entries by key while finishes are on; empty otherwise (nothing is read with finishes off).
  const fileEntries = (objects: Objects): Map<string, MaterialsFileEntry> => {
    const out = new Map<string, MaterialsFileEntry>();
    if (!finishesOn || o.selections == null) return out;
    if (selectionRows === null) {
      readRows();
      return out;
    }
    let entries: MaterialsFileEntry[] = [];
    try {
      const model = {
        objects: [...objects].map(([id, v]) => ({ id, type: v.type, data: v.data })),
      } as unknown as ModelDocument;
      entries = materialsFile(model, selectionRows).entries;
    } catch {
      // A model the slot code cannot read draws no selection; the rest of the scene still draws.
      entries = [];
    }
    // A slot naming a selection made since the rows were read: read them again, once per id.
    const known = new Set(selectionRows.map((r) => r.id.toLowerCase()));
    for (const v of objects.values()) {
      const text = JSON.stringify((v.data as { attributes?: unknown }).attributes ?? null);
      for (const n of text.matchAll(/"selectionId":"([0-9a-fA-F-]{36})"/g)) {
        const sid = n[1]!.toLowerCase();
        if (!known.has(sid) && !askedFor.has(sid)) {
          askedFor.add(sid);
          readRows();
        }
      }
    }
    for (const e of entries) out.set(materialsFileKey(e), e);
    return out;
  };
  // The material a file entry is drawn in on a surface whose texture coordinates span `surface` inches (1 x 1: in
  // inches); null for a neutral entry, a picture not in yet, one that failed, or any picture while lighter.
  const selectionLook = (e: MaterialsFileEntry | undefined, surface: RealSize): MeshLambertMaterial | null => {
    if (e === undefined || e.material === 'neutral' || e.selectionId === null) return null;
    const m = e.material;
    if (m.type === 'color') {
      const key = `color|${m.hex.toLowerCase()}`;
      let made = selectionLooks.get(key);
      if (made === undefined) {
        made = colorMaterial(m.hex);
        addSurface(made);
        selectionLooks.set(key, made);
      }
      return made;
    }
    if (lighter) return null;
    const pkey = `${e.selectionId.toLowerCase()}|${JSON.stringify(m)}`;
    const pic = pictures.get(pkey);
    if (pic === undefined) {
      pictures.set(pkey, 'loading');
      const settle = (t: SelectionTexture | null) => {
        if (disposed) return;
        pictures.set(pkey, t);
        if (t !== null) sync();
      };
      o.selections!.texture(e.selectionId, m as PictureMaterial).then(settle, () => settle(null));
      return null;
    }
    if (pic === 'loading' || pic === null) return null;
    const key = `${pkey}|${surface.width}|${surface.height}`;
    let made = selectionLooks.get(key);
    if (made === undefined) {
      try {
        made = pictureMaterial(m as PictureMaterial, pic, surface);
      } catch {
        // A picture the renderer cannot take leaves the surface neutral.
        made = null;
      }
      if (made !== null) addSurface(made);
      selectionLooks.set(key, made);
    }
    return made;
  };
  const objectSlotOf: Partial<Record<string, readonly string[]>> = {
    // A cabinet's solid is one box: it wears its fronts, else its box (assumptions EZD-3133).
    cabinet_box: ['fronts', 'box'],
    countertop_piece: ['counter'],
    fixture: ['body'],
    device: ['body'],
  };

  // EZD-1005: the material as drawn under a row: the material itself for the row that first draws it, else that
  // row's own copy of it (same colour and texture, from the warm-up material).
  // EZD-1007: a room's floor is under no type row (`layer` null): it draws its own copy of a finish material, so no
  // type row's opacity reaches it. EZD-1022: the row is the (type row, floor) pair.
  const materialFor = (
    layer: LayerId | null,
    floor: string | null,
    base: MeshLambertMaterial,
  ): MeshLambertMaterial => {
    const owner = rowOfMaterial.get(base);
    if (owner === undefined) {
      rowOfMaterial.set(base, { layer, floor });
      dress(base);
      return base;
    }
    if (owner.layer === layer && owner.floor === floor) return base;
    let mine = copies.get(base);
    if (mine === undefined) copies.set(base, (mine = new Map()));
    const key = rowKey(layer, floor);
    let copy = mine.get(key);
    if (copy === undefined) {
      const look = surfaces.get(base)!;
      copy = sceneSurfaceMaterial(look.color.clone());
      copy.map = look.map;
      surfaces.set(copy, { ...look });
      rowOfMaterial.set(copy, { layer, floor });
      dress(copy);
      mine.set(key, copy);
    }
    return copy;
  };

  const putThing = (
    id: string,
    placed: ObjectSolid,
    layer: LayerId,
    floor: string | null,
    rebuilt: string[],
    // EZD-3133: the object's selection material (null while its picture is out or when it failed), which takes the
    // place of its finish; undefined when it holds no selection.
    picked?: MeshLambertMaterial | null,
  ) => {
    // EZD-3042 (11 rule 6, perf row buffers-rebuilt-per-edit): a door's leaf or window's pane is built in its own frame
    // and placed at its corner, so moving its host wall moves the group and rebuilds no buffer.
    const { solid, at } = framed(placed);
    const worn = picked !== undefined ? picked : (finishOf(solid.finish)?.material ?? null);
    const material = materialFor(layer, floor, worn ?? kindMaterial[solid.kind]);
    const uvOf = picked == null ? addUv : inchUv;
    // Only an object with glass draws the glass, so only its row owns or copies it.
    // EZD-663: a pool's water plane is drawn in the glass too.
    const glass =
      solid.glass.length > 0 || solid.water !== undefined ? materialFor(layer, floor, glassMaterial) : null;
    const inputs = [JSON.stringify(solid), material, glass];
    const t = things.get(id);
    if (t !== undefined && sameInputs(t.inputs, inputs)) {
      if (t.group.position.x !== at.x || t.group.position.y !== at.y) {
        t.group.position.x = at.x;
        t.group.position.y = at.y;
        invalidate?.();
      }
      return;
    }
    dropThing(id);
    const group = new Group();
    group.name = id;
    group.position.x = at.x;
    group.position.y = at.y;
    const add = (geometry: BufferGeometry, m: MeshLambertMaterial) => {
      group.add(new Mesh(m === material ? uvOf(geometry) : addUv(geometry), m));
      built += 1;
    };
    if (solid.boxes.length > 0) add(finish(boxTriangles(solid.boxes), null), material);
    if (solid.slab !== null) add(slabGeometry(solid.slab), material);
    if (glass !== null && solid.glass.length > 0) add(finish(boxTriangles(solid.glass), null), glass);
    if (glass !== null && solid.water !== undefined) add(slabGeometry(solid.water), glass);
    group.visible = shownRow(layer, floor, id);
    group.position.z = elevationOf(floor);
    object.add(group);
    things.set(id, { inputs, group, kind: solid.kind, textured: worn !== null, layer, floor });
    rebuilt.push(id);
  };

  // EZD-1002: the box of every visible mesh (walls, floors, ceilings, beams and objects), not the empty probe.
  const bounds = (): Box3 => {
    const box = new Box3();
    object.updateMatrixWorld(true);
    const walk = (node: Object3D) => {
      if (!node.visible || node === probe || node === scanObject || node === checkMarks.group) return;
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
    // EZD-1005: the row's opacity, times the display mode's. EZD-1022: times the floor row's.
    const owner = rowOfMaterial.get(m);
    const factor =
      owner === undefined
        ? 1
        : (owner.layer === null ? 1 : layerState.get(owner.layer)!.opacity) *
          (owner.floor === null ? 1 : floorStateOf(owner.floor).opacity);
    // EZD-3072: Lines draws every face opaque white; with finishes off every face is the neutral gray.
    const lines = mode === 'lines';
    const transparent = xray || (!lines && base.transparent) || factor < 1;
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      // The shader is built for an opaque or a see-through material.
      m.needsUpdate = true;
    }
    m.color.copy(lines ? linesWhite : finishesOn ? base.color : neutralGray);
    const map = finishesShown() ? base.map : null;
    if (m.map !== map) {
      m.map = map;
      // The shader is built with or without a texture.
      m.needsUpdate = true;
    }
    m.opacity = (xray ? XRAY_OPACITY : lines ? 1 : base.opacity) * factor;
    m.depthWrite = !xray && factor === 1;
    // The faces stand a hair behind their own edge lines in the depth buffer, so an edge on a face is not hidden by it.
    m.polygonOffset = lines;
    m.polygonOffsetFactor = lines ? 1 : 0;
    m.polygonOffsetUnits = lines ? 1 : 0;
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
  // EZD-3072: the wall face skins (selections) are drawn only while finishes are shown.
  const syncSkins = () => {
    const shown = finishesShown();
    for (const e of walls.values())
      for (const c of e.mesh?.children ?? []) if (c.userData.face !== undefined) c.visible = shown;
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
    tileLineMaterial.clippingPlanes = section.on() ? clip : null;
    tileCutMaterial.clippingPlanes = section.on() ? clip : null;
    syncSkins();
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

  // EZD-1022: each floor's elevation, from the floors' typed heights, their walls and the Defaults wall height, and
  // the floor rows (one per floor) in the floors' order; the panel is told when the rows change.
  const syncFloors = (objects: Objects, entries: ReturnType<typeof listFloors>) => {
    const stackWalls: { level: string; height: number }[] = [];
    for (const v of objects.values()) {
      if (v.type !== 'wall') continue;
      const h = (v.data.attributes as { height?: unknown } | undefined)?.height;
      if (typeof v.data.level === 'string' && typeof h === 'number' && Number.isFinite(h) && h > 0)
        stackWalls.push({ level: v.data.level, height: h });
    }
    elevations = floorElevations(
      entries.map((f) => {
        const h = (objects.get(f.id)!.data as { heightToNext?: unknown }).heightToNext;
        return { id: f.id, order: f.order, heightToNext: typeof h === 'number' ? h : null };
      }),
      stackWalls,
      wallHeight,
    );
    const next = entries.map((f) => ({
      id: f.id,
      name: f.name,
      ...floorStateOf(f.id.toLowerCase()),
    }));
    const same =
      next.length === floorList.length &&
      next.every((r, i) => {
        const was = floorList[i]!;
        return r.id === was.id && r.name === was.name && r.visible === was.visible && r.opacity === was.opacity;
      });
    if (!same) {
      floorList = next;
      for (const l of [...layerListeners]) l();
    }
  };
  // EZD-1022: every mesh and object group at its floor's elevation; true when one moved.
  const placeFloors = (): boolean => {
    let moved = false;
    const place = (node: Object3D, floor: string | null) => {
      const z = elevationOf(floor);
      if (node.position.z === z) return;
      node.position.z = z;
      moved = true;
    };
    for (const map of [walls, floors, ceilings, ceilingParts, beams])
      for (const e of map.values()) if (e.mesh !== null) place(e.mesh, e.floor);
    for (const t of things.values()) place(t.group, t.floor);
    return moved;
  };

  const sync = () => {
    const objects = o.store.getState().objects;
    // EZD-1022: every floor, stacked; an object stands on the floor its level names.
    const floorEntries = listFloors(objects);
    const floorKeys = new Set(floorEntries.map((f) => f.id.toLowerCase()));
    const floorOf = (d: Record<string, unknown>): string | null => {
      const l = typeof d.level === 'string' ? d.level.toLowerCase() : null;
      return l !== null && floorKeys.has(l) ? l : null;
    };
    const phase = o.phase ?? null;
    const shown = (type: string, d: Record<string, unknown>) =>
      floorOf(d) !== null &&
      objectShownBy(phase, type, d.status, (d.attributes as { kind?: unknown } | undefined)?.kind);
    syncFloors(objects, floorEntries);
    // EZD-3042: the layer each object has on the Plan (geometry modelLayerOf). A cabinet member's row is read from the
    // run that holds it, so only the runs are passed as its model.
    const runs: StoredObject[] = [];
    for (const [id, v] of objects)
      if (v.type === 'cabinet_run') runs.push({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    const modelOf = (id: string): ModelLayer | null => {
      const v = objects.get(id);
      if (v === undefined) return null;
      return modelLayerOf({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }, runs);
    };
    const rowOf = (id: string, own: LayerId) => layerOf(modelOf(id), own, objects.get(id)?.data.status);
    // EZD-3133: the materials file of this model, by entry key, while finishes are on.
    const file = fileEntries(objects);
    const entryOf = (id: string, slot: string) => file.get(materialsFileKey({ objectId: id, slot, partId: null }));
    // A surface whose entry holds a selection is drawn from it alone: until its picture is in, or when it fails, the
    // surface is neutral, never the old catalog finish (that is read only where the slot is empty, as surfaceSlots).
    const held = (e: MaterialsFileEntry | undefined): e is MaterialsFileEntry =>
      e !== undefined && e.material !== 'neutral';
    const zonesOf = new Map<string, MaterialsFileEntry[]>();
    for (const e of file.values())
      if (e.zone !== null && e.material !== 'neutral') {
        const k = e.objectId.toLowerCase();
        zonesOf.set(k, [...(zonesOf.get(k) ?? []), e]);
      }

    const wallIds = new Set<string>();
    const roomIds = new Set<string>();
    // EZD-1001b: soffits, trays and coffers (crown is trim: ceiling-mesh.ts gives it no mesh), and beam sets.
    const partIds = new Set<string>();
    const beamIds = new Set<string>();
    const hosted = new Map<string, { id: string; value: unknown }[]>();
    // EZD-1614: the tile layouts on each wall and room floor (by lower-case id), and the cabinet runs on each wall
    // (a run's face sets how its elevation, and so the 3D face, lays the wall's tile).
    const tilesOnWall = new Map<string, TileLayoutObject[]>();
    const tilesOnRoom = new Map<string, TileLayoutObject[]>();
    const runsOnWall = new Map<string, ModelObject[]>();
    const listOf = <T>(map: Map<string, T[]>, key: string, item: T) =>
      map.set(key, [...(map.get(key) ?? []), item]);
    for (const [id, v] of objects) {
      if (v.type === 'tile_layout' && shown('tile_layout', v.data)) {
        const t = { id, type: 'tile_layout', data: v.data } as unknown as TileLayoutObject;
        const h = t.data.geometry?.host as { kind?: unknown; wallId?: unknown; roomId?: unknown } | undefined;
        if (h?.kind === 'wall' && typeof h.wallId === 'string')
          listOf(tilesOnWall, h.wallId.toLowerCase(), t);
        else if (h?.kind === 'floor' && typeof h.roomId === 'string')
          listOf(tilesOnRoom, h.roomId.toLowerCase(), t);
      } else if (v.type === 'cabinet_run') {
        const host = (v.data.geometry as { hostWallId?: unknown } | undefined)?.hostWallId;
        if (typeof host === 'string')
          listOf(runsOnWall, host.toLowerCase(), {
            id,
            type: 'cabinet_run',
            data: v.data,
          } as unknown as ModelObject);
      }
    }
    // EZD-1614: a face's tile lines as children of its mesh; a layout the tile code cannot read draws none.
    const addTileLines = (mesh: Mesh, layouts: readonly TileLayoutObject[], hostObjects: ModelObject[]) => {
      for (const t of layouts) {
        let l: ReturnType<typeof tileLines3d> = null;
        try {
          l = tileLines3d(t, [...hostObjects, t]);
        } catch {
          l = null;
        }
        if (l === null) continue;
        for (const [kind, positions, material] of [
          ['tile', l.joints, tileLineMaterial],
          ['tile-cut', l.cuts, tileCutMaterial],
        ] as const) {
          if (positions.length === 0) continue;
          const lines = new LineSegments(finishLines(positions), material);
          lines.name = `${t.id}:${kind}`;
          lines.userData.tileLayout = t.id;
          lines.raycast = () => {};
          mesh.add(lines);
        }
      }
    };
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
    const floorOfId = (id: string) => floorOf(objects.get(id)!.data);
    // EZD-504: each floor's walls and rooms, read for the wall tops only when a room's ceiling on it is sloped.
    // EZD-1022: per floor, so a floor's ceilings and wall tops never read another floor's rooms.
    const sloped = new Set<string>();
    for (const id of roomIds) {
      const a = objects.get(id)!.data.attributes as
        { ceilingType?: unknown; ceiling?: { ridge?: unknown } | null } | undefined;
      if (
        (a?.ceilingType === 'single_slope' || a?.ceilingType === 'vaulted') &&
        a.ceiling?.ridge != null
      )
        sloped.add(floorOfId(id)!);
    }
    // EZD-1001b: read for the ceilings too (the plate height and the tray holes) whenever the floor has a room.
    const floorsWithRooms = new Set([...roomIds].map(floorOfId));
    const levelObjectsOf = new Map<string | null, ModelObject[]>();
    for (const id of [...wallIds, ...roomIds, ...partIds]) {
      const f = floorOfId(id);
      if (!floorsWithRooms.has(f)) continue;
      const list = levelObjectsOf.get(f) ?? [];
      list.push({ id, type: objects.get(id)!.type, data: objects.get(id)!.data } as unknown as ModelObject);
      levelObjectsOf.set(f, list);
    }
    const levelObjectsFor = (f: string | null): ModelObject[] => levelObjectsOf.get(f) ?? [];
    for (const id of wallIds) {
      const wall = objects.get(id)!;
      const wallFloor = floorOfId(id);
      const levelObjects = levelObjectsFor(wallFloor);
      const wallLayer = rowOf(id, 'walls');
      // EZD-1007: each face's finish, drawn under the wall's row.
      const faces = wallFaceFinish(
        (wall.data.attributes ?? {}) as Parameters<typeof wallFaceFinish>[0],
      );
      const faceWorn = (itemId: string | null) => {
        const m = finishOf(itemId)?.material ?? null;
        return m === null ? null : materialFor(wallLayer, wallFloor, m);
      };
      // EZD-3133: the face zones drawn from a selection, each in its own material; a face with any takes no old skin.
      const zoneLooks: { entry: MaterialsFileEntry; material: MeshLambertMaterial }[] = [];
      for (const e of zonesOf.get(id.toLowerCase()) ?? []) {
        const m = selectionLook(e, zoneSize(e.zone!));
        if (m !== null) zoneLooks.push({ entry: e, material: materialFor(wallLayer, wallFloor, m) });
      }
      const zoned = (face: 'left' | 'right') =>
        (zonesOf.get(id.toLowerCase()) ?? []).some((e) => e.zone!.face === face);
      const leftWorn = zoned('left') ? null : faceWorn(faces.left);
      const rightWorn = zoned('right') ? null : faceWorn(faces.right);
      let built3d: WallSolid | null = null;
      const openings = (hosted.get(id) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1));
      let top: ReturnType<typeof wallTopProfile> = null;
      if (wallFloor !== null && sloped.has(wallFloor)) {
        try {
          top = wallTopProfile({ id, data: wall.data as unknown as WallData }, levelObjects);
        } catch {
          // A room or wall the ceiling code cannot read leaves this wall flat.
          top = null;
        }
      }
      const wallTiles = tilesOnWall.get(id.toLowerCase()) ?? [];
      const wallRuns = wallTiles.length === 0 ? [] : (runsOnWall.get(id.toLowerCase()) ?? []);
      put(
        walls,
        id,
        [
          wall,
          ...openings.map((x) => x.value),
          JSON.stringify(top),
          leftWorn,
          rightWorn,
          JSON.stringify([wallTiles, wallRuns.map((r) => (r.data as { geometry?: unknown }).geometry)]),
          JSON.stringify(zoneLooks.map((z) => z.entry)),
          ...zoneLooks.map((z) => z.material),
        ],
        () => {
          const solid = wallSolid(
            { data: wall.data as unknown as WallData },
            openings.map((x) => ({ data: (x.value as { data: unknown }).data as OpeningData })),
            top,
          );
          built3d = solid;
          return solid === null ? null : wallGeometry(solid);
        },
        materialFor(
          wallLayer,
          wallFloor,
          isGlassBlockWall(wall.data.attributes) ? glassBlockMaterial : wallMaterial,
        ),
        rebuilt,
        wallLayer,
        wallFloor,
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
            // EZD-3072: a face's selection is drawn only while finishes are shown.
            skin.visible = finishesShown();
            mesh.add(skin);
            built += 1;
          }
          // EZD-3133: each zone's skin over its pieces, the openings cut out (placed as wallSolid places them).
          if (zoneLooks.length > 0) {
            const start = (wall.data as unknown as WallData).geometry.start;
            const holes: FaceHole[] = openings.map((x) => {
              const d = (x.value as { data: OpeningData }).data;
              const at =
                (d.geometry.center.x - start.x) * solid.along.x + (d.geometry.center.y - start.y) * solid.along.y;
              const lo = at - d.attributes.width / 2;
              return {
                lo,
                hi: lo + d.attributes.width,
                bottom: d.attributes.sillHeight,
                top: d.attributes.sillHeight + d.attributes.height,
              };
            });
            for (const { entry, material } of zoneLooks) {
              const zone = entry.zone!;
              const g = zoneSkinGeometry(solid, zone, holes, zone.kind === 'band' ? BAND_SKIN_IN : AREA_SKIN_IN);
              if (g === null) continue;
              const skin = new Mesh(g, material);
              skin.name = `${id}:${entry.slot}`;
              skin.userData.face = zone.face;
              skin.userData.zone = entry.slot;
              skin.visible = finishesShown();
              mesh.add(skin);
              built += 1;
            }
          }
          if (wallTiles.length > 0)
            addTileLines(mesh, wallTiles, [
              { id, type: 'wall', data: wall.data } as unknown as ModelObject,
              ...openings.map(
                (x) =>
                  ({
                    id: x.id,
                    type: 'opening',
                    data: (x.value as { data: unknown }).data,
                  }) as unknown as ModelObject,
              ),
              ...wallRuns,
            ]);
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
      const roomFloor = floorOfId(id);
      // Floors are under no row: the finish is drawn in the floors' own copy of its material, never the one a
      // row owns (a wall face with the same item makes the base the Walls row's, with that row's opacity).
      // EZD-1022: under the floor's row only.
      // EZD-3133: the floor's selection, laid across the floor's box, before the old catalog finish.
      const floorEntry = entryOf(id, 'floor');
      const floorBase = held(floorEntry)
        ? selectionLook(floorEntry, boundsOf((room.data as { geometry?: { boundary?: Point[] } }).geometry?.boundary))
        : (finishOf(roomFinish(id).floor)?.material ?? null);
      const floorWorn = floorBase === null ? null : materialFor(null, roomFloor, floorBase);
      const floorDrawn = floorWorn ?? materialFor(null, roomFloor, floorMaterial);
      const roomTiles = tilesOnRoom.get(id.toLowerCase()) ?? [];
      put(
        floors,
        id,
        [room, floorWorn, JSON.stringify(roomTiles)],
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
        floorDrawn,
        rebuilt,
        null,
        roomFloor,
        roomTiles.length === 0
          ? undefined
          : (mesh) =>
              addTileLines(mesh, roomTiles, [
                { id, type: 'room', data: room.data } as unknown as ModelObject,
              ]),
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
    // EZD-1001c: each room's ceiling, for the devices that hang from it (EZD-1022: by floor).
    const roomCeilings = new Map<string | null, RoomCeiling3d[]>();
    const roomByLower = new Map([...roomIds].map((id) => [id.toLowerCase(), id]));
    const levelWallsFor = (f: string | null) =>
      levelObjectsFor(f).filter((x): x is Extract<ModelObject, { type: 'wall' }> => x.type === 'wall');
    for (const id of roomIds) {
      const roomFloor = floorOfId(id);
      const c = derive(() =>
        roomCeiling3d(asModel(id) as Extract<ModelObject, { type: 'room' }>, levelObjectsFor(roomFloor)),
      );
      if (c !== null) roomCeilings.set(roomFloor, [...(roomCeilings.get(roomFloor) ?? []), c]);
      const ceilingLayer = layerOf(null, 'ceiling', objects.get(id)!.data.status);
      const ceilingEntry = entryOf(id, 'ceiling');
      const ceilingWorn = held(ceilingEntry)
        ? selectionLook(ceilingEntry, boundsOf(c?.boundary))
        : (finishOf(roomFinish(id).ceiling)?.material ?? null);
      const ceilingDrawn = materialFor(ceilingLayer, roomFloor, ceilingWorn ?? ceilingMaterial);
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
        roomFloor,
      );
    }
    for (const id of partIds) {
      const x = asModel(id);
      const partFloor = floorOfId(id);
      const levelObjects = levelObjectsFor(partFloor);
      const p = derive(() =>
        x.type === 'soffit'
          ? soffit3d(x, levelObjects)
          : x.type === 'ceiling_shape'
            ? ceilingShape3d(x, levelObjects)
            : null,
      );
      const partLayer = layerOf(null, 'ceiling', objects.get(id)!.data.status);
      const partDrawn = materialFor(partLayer, partFloor, ceilingMaterial);
      put(
        ceilingParts,
        id,
        [JSON.stringify(p), partDrawn],
        () => (p === null ? null : prismGeometry(p)),
        partDrawn,
        rebuilt,
        partLayer,
        partFloor,
      );
    }
    for (const id of beamIds) {
      const b = asModel(id) as Extract<ModelObject, { type: 'beam' }>;
      const beamFloor = floorOfId(id);
      const levelWalls = levelWallsFor(beamFloor);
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
      const beamLayer = layerOf(null, 'beams', b.data.status);
      const worn = materialFor(
        beamLayer,
        beamFloor,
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
        beamFloor,
      );
    }
    // EZD-1001c: cabinets, countertops, fixtures, devices and tile showers. The solids are worked for each floor's
    // objects together (a run places its members; a top sits on the boxes under it); an object the phase view hides
    // gets no group. Nothing is read for a floor with none of them.
    const sourcesOf = new Map<string, SolidSource[]>();
    for (const [id, v] of objects) {
      if (!SOLID_TYPES.has(v.type)) continue;
      const f = floorOf(v.data);
      if (f === null) continue;
      const list = sourcesOf.get(f) ?? [];
      list.push({ id, type: v.type, data: v.data });
      sourcesOf.set(f, list);
    }
    const thingIds = new Set<string>();
    for (const [floor, sources] of sourcesOf) {
      for (const [id, v] of objects)
        if (v.type === 'wall' && floorOf(v.data) === floor)
          sources.push({ id, type: v.type, data: v.data });
      const ceilingsHere = roomCeilings.get(floor) ?? [];
      const solids = derive(() =>
        objectSolids(sources, {
          ceilingAt: (p) => {
            const over = ceilingsHere.find((c) => pointInRing(p, c.boundary));
            return over === undefined ? null : ceilingHeightAt(over.surface, p);
          },
          heightOf: (itemId) => finishOf(itemId)?.height ?? null,
        }),
      );
      for (const [id, solid] of solids ?? []) {
        const v = objects.get(id)!;
        if (!shown(v.type, v.data)) continue;
        thingIds.add(id);
        // EZD-3133: the object's selection, in inches on every face.
        const chosen = (objectSlotOf[v.type] ?? []).map((slot) => entryOf(id, slot)).find(held);
        const picked = chosen === undefined ? undefined : selectionLook(chosen, { width: 1, height: 1 });
        putThing(id, solid, rowOf(id, FALLBACK_OF_KIND[solid.kind]), floor, rebuilt, picked);
      }
      // EZD-3042 (AC-EZD-3042-2): an ordinary door's leaf or window's pane, under Doors and windows (Demo when it is
      // marked demo).
      const byId = new Map(sources.map((x) => [x.id.toLowerCase(), x]));
      for (const x of sources) {
        if (x.type !== 'opening' || solids?.has(x.id) === true) continue;
        const v = objects.get(x.id)!;
        if (!shown(v.type, v.data)) continue;
        let leaf: ObjectSolid | null = null;
        try {
          leaf = openingLeafSolid(x, byId);
        } catch {
          leaf = null;
        }
        if (leaf === null) continue;
        thingIds.add(x.id);
        putThing(x.id, leaf, rowOf(x.id, FALLBACK_OF_KIND[leaf.kind]), floor, rebuilt);
      }
    }
    for (const id of [...things.keys()]) if (!thingIds.has(id)) dropThing(id);
    // EZD-1022: a changed floor-to-floor height moves the floors above it without a rebuild.
    const moved = placeFloors();
    lastRebuilt = rebuilt;
    // EZD-1004: new meshes get their edge lines while a mode draws them; the section frame follows the model's box.
    if (rebuilt.length > 0) syncEdges();
    if (rebuilt.length > 0 || moved) syncFrame();
    if (!fitted) fit();
    const nowEmpty = meshCount(walls) === 0 && meshCount(floors) === 0;
    const emptyChanged = nowEmpty !== empty;
    empty = nowEmpty;
    if (rebuilt.length > 0 || moved || emptyChanged) invalidate?.();
    if (emptyChanged) for (const l of [...listeners]) l();
    checkMarks.place();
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
      const skin = mesh?.children.find(
        (c) => c.userData.face === surface && c.userData.zone === undefined,
      ) as Mesh | undefined;
      return skin !== undefined && skin.visible && textured(skin.material);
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
      for (const [id, e] of map) if (e.mesh !== null) e.mesh.visible = shownRow(e.layer, e.floor, id);
    for (const [id, t] of things) t.group.visible = shownRow(t.layer, t.floor, id);
    checkMarks.place();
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
    return [...rowOfMaterial].filter(([, owner]) => owner.layer === id).map(([m]) => m.opacity);
  };
  // EZD-1022: a floor row's eye and opacity, as a type row's; the floor's id in any case.
  const floorMaterialOpacities = (id: string): number[] => {
    const floor = id.toLowerCase();
    return [...rowOfMaterial].filter(([, owner]) => owner.floor === floor).map(([m]) => m.opacity);
  };
  const setFloor = (id: string, patch: { visible?: boolean; opacity?: number }) => {
    const floor = id.toLowerCase();
    if (!floorList.some((r) => r.id.toLowerCase() === floor)) return;
    const now = floorStateOf(floor);
    const visible = patch.visible ?? now.visible;
    const opacity =
      patch.opacity !== undefined && OPACITY_STEPS.includes(patch.opacity) ? patch.opacity : now.opacity;
    if (visible === now.visible && opacity === now.opacity) return;
    floorState.set(floor, { visible, opacity });
    floorList = floorList.map((r) => (r.id.toLowerCase() === floor ? { ...r, visible, opacity } : r));
    showLayers();
    for (const [m, owner] of rowOfMaterial) if (owner.floor === floor) dress(m);
    notifyLayers();
  };
  const setLayer = (id: LayerId, patch: { visible?: boolean; opacity?: number }) => {
    const now = layerState.get(id);
    if (now === undefined || (id === 'scan' && !hasScan)) return;
    // EZD-1015: the scan mesh stays off while lighter.
    const visible = id === 'scan' && lighter ? false : (patch.visible ?? now.visible);
    const opacity =
      patch.opacity !== undefined && OPACITY_STEPS.includes(patch.opacity) ? patch.opacity : now.opacity;
    if (visible === now.visible && opacity === now.opacity) return;
    // EZD-3042: a model layer is changed in the shared store; its listener redraws the row (onModelLayers).
    if (isModelLayer(id)) {
      modelLayers.set(id, { visible, opacity });
      return;
    }
    layerState.set(id, { id, visible, opacity });
    if (id === 'scan') {
      if (visible) loadScan();
      dressScan();
    } else {
      showLayers();
      for (const [m, owner] of rowOfMaterial) if (owner.layer === id) dress(m);
    }
    notifyLayers();
  };

  // EZD-3042: the shared store changed (here or in another panel): each model layer that differs is redrawn.
  const onModelLayers = () => {
    if (disposed) return;
    let changed = false;
    for (const id of LAYER_IDS) {
      if (!isModelLayer(id)) continue;
      const now = layerState.get(id)!;
      const next = modelRow(id);
      if (next.visible === now.visible && next.opacity === now.opacity) continue;
      layerState.set(id, next);
      for (const [m, owner] of rowOfMaterial) if (owner.layer === id) dress(m);
      changed = true;
    }
    if (!changed) return;
    showLayers();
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
    // EZD-3133: the selection pictures' materials too; colors stay.
    for (const [key, m] of [...selectionLooks]) {
      if (key.startsWith('color|')) continue;
      selectionLooks.delete(key);
      if (m !== null) released.push(m);
    }
    sync();
    for (const m of released) {
      for (const copy of copies.get(m)?.values() ?? []) {
        surfaces.delete(copy);
        rowOfMaterial.delete(copy);
        copy.dispose();
      }
      copies.delete(m);
      (surfaces.get(m)?.map ?? m.map)?.dispose();
      surfaces.delete(m);
      rowOfMaterial.delete(m);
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
    // EZD-3133: the selection pictures are laid again from the images already in.
    if (finishesOn) sync();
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
  unsubs.push(modelLayers.subscribe(onModelLayers));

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
      finishes: () => finishesOn,
      setFinishes(on) {
        if (on === finishesOn) return;
        finishesOn = on;
        // EZD-3133: each turn on reads the project's selections again and draws them once they are in.
        if (on && o.selections != null) {
          askedFor.clear();
          readRows();
          sync();
        }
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
      floors: () => floorList,
      setFloor,
      cycleFloorOpacity: (id) => {
        const row = floorList.find((r) => r.id.toLowerCase() === id.toLowerCase());
        if (row !== undefined) setFloor(id, { opacity: nextOpacity(row.opacity) });
      },
      floorMaterialOpacities,
      scanLoading: () => scanLoading,
      scanFailed: () => scanFailed,
      subscribe(listener) {
        layerListeners.add(listener);
        return () => layerListeners.delete(listener);
      },
    },
    setWallHeight(inches) {
      if (!(Number.isFinite(inches) && inches > 0) || inches === wallHeight) return;
      wallHeight = inches;
      sync();
    },
    elevationOf: (floorId) => elevations.get(floorId.toLowerCase()) ?? null,
    setInvalidate(fn) {
      invalidate = fn;
      // EZD-1015: shown, the lighter ratio; no longer shown, the renderer's own again.
      capRatio();
    },
    afterFrame(read) {
      // EZD-3117: a captured frame is kept or sent (a saved view's thumbnail, an option snapshot, a render's input), so
      // the check markers, a working-view overlay, are left out of it: hidden until the capture ends either way.
      capturing += 1;
      checkMarks.group.visible = false;
      const done = () => {
        capturing -= 1;
        if (capturing > 0) return;
        checkMarks.group.visible = true;
        invalidate?.();
      };
      const p = capture.request(() => {
        if (drawnBy === null) throw new Error('scene.no_frame');
        return read(drawnBy);
      });
      p.then(done, done);
      return p;
    },
    isEmpty: () => empty,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    framesDrawn: () => frames,
    stats: () => {
      const count = {
        cabinets: 0,
        tops: 0,
        fixtures: 0,
        devices: 0,
        showers: 0,
        massing: 0,
        openings: 0,
        textured: 0,
      };
      for (const t of things.values()) {
        count[STAT_OF_KIND[t.kind]] += 1;
        // EZD-3072: a texture counts only while finishes are shown.
        if (t.textured && finishesShown()) count.textured += 1;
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
      floors: () =>
        floorList.map((r) => {
          const floor = r.id.toLowerCase();
          let count = 0;
          for (const map of [walls, floors, ceilings, ceilingParts, beams])
            for (const e of map.values()) if (e.floor === floor && e.mesh?.visible === true) count += 1;
          for (const t of things.values()) if (t.floor === floor && t.group.visible) count += 1;
          return {
            ...r,
            elevation: elevationOf(floor),
            materials: floorMaterialOpacities(floor),
            drawn: count,
          };
        }),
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
      checkMarkers: () => checkMarks.list(),
      heightsOf: (id) => {
        const m = beams.get(id)?.mesh ?? walls.get(id)?.mesh ?? things.get(id)?.group;
        if (!m) return null;
        const b = new Box3().setFromObject(m);
        return b.isEmpty() ? null : [b.min.z, b.max.z];
      },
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
    checkMarkers: { set: checkMarks.set, list: checkMarks.list },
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
      for (const m of [...Object.values(kindMaterial), glassMaterial, glassBlockMaterial]) m.dispose();
      for (const f of finishes.values()) {
        if (f === 'loading' || f.material === null) continue;
        (surfaces.get(f.material)?.map ?? f.material.map)?.dispose();
        f.material.dispose();
      }
      finishes.clear();
      // EZD-3133: the selection materials and their textures.
      for (const m of selectionLooks.values()) {
        if (m === null) continue;
        (surfaces.get(m)?.map ?? m.map)?.dispose();
        m.dispose();
      }
      selectionLooks.clear();
      pictures.clear();
      for (const id of [...walls.keys()]) drop(walls, id);
      for (const id of [...floors.keys()]) drop(floors, id);
      for (const map of [ceilings, ceilingParts, beams])
        for (const id of [...map.keys()]) drop(map, id);
      probe.geometry.dispose();
      sectionFrame.geometry.dispose();
      frameMaterial.dispose();
      edgeMaterial.dispose();
      tileLineMaterial.dispose();
      tileCutMaterial.dispose();
      modeListeners.clear();
      // EZD-1005: the rows' copies and the scan mesh.
      for (const mine of copies.values()) for (const m of mine.values()) m.dispose();
      copies.clear();
      if (scanObject !== null) {
        object.remove(scanObject);
        scanObject.geometry.dispose();
        (scanObject.material as MeshLambertMaterial).dispose();
        scanObject = null;
      }
      measure.set(false);
      checkMarks.dispose();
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
