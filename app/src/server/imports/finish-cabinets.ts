// EZD-2112 (08 Imports "Supplier kitchen drawings | Vector PDF | Walls, runs, dimensions; cabinet labels (W3030,
// B24...) set size and type"; 06 W2 step 5 "Finish: accepted items become model objects with status Existing"; S02
// Finish import; vault/build/assumptions/EZD-915.md Settled "Finish import writes a cabinet_run and its boxes (EZD-402
// schema; status existing like other imports; default face per EZD-408's library rule). A run whose wall was imported
// or exists within the measurement tolerance is hosted on it; otherwise it is unhosted"; AC-EZD-2112-1, -3;
// vault/build/assumptions/EZD-2112.md): the cabinet runs and boxes Finish import writes for the accepted supplier
// cabinets. Pure: the caller gives the walls (imported and already in the model) and ids.
// - Each box's type and size come from its label (the review item), never from the drawing.
// - A box stands on the wall face its back lies on: the box centre is half its depth off one face of a wall, within
//   the measurement tolerance, and along the wall's length. The run then starts on that face as a drawn run does
//   (editor/cabinets/cabinet-start.ts faceLine): on the left face it goes the way the wall was drawn, on the right
//   face the other way.
// - The boxes of one review run (boxes that touch) on one wall face are one run, starting at the leftmost box's left
//   end: wall (W) boxes in the upper row, the rest in the base row, each in order along the run. A run's rows have no
//   gaps or offsets (schema/cabinet.ts), so both rows pack from the run's start (assumptions EZD-2112).
// - A box on no wall goes in an unhosted run (EZD-410) with the boxes of its review run, along the plan's x axis.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  wallFaceOffsets,
  wallLength,
  type CabinetBoxData,
  type CabinetFaceLayout,
  type CabinetHingeSide,
  type CabinetRunData,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
import type { ReviewCabinet } from '../../lib/imports/review';

export type CabinetStored = {
  id: string;
  type: 'cabinet_run' | 'cabinet_box';
  schema_version: number;
  data: CabinetRunData | CabinetBoxData;
};

export type CabinetImportContext = {
  level: string;
  /** The measurement tolerance (in) a box's back may be off a wall face and still stand on it. */
  tolerance: number;
  /** The number of the first new run's name (the runs already in the model + 1). */
  firstRunNumber: number;
  runName: (n: number) => string;
  newId: () => string;
};

const SIXTEENTH = 16;
const round16 = (v: number) => Math.round(v * SIXTEENTH) / SIXTEENTH;

// EZD-408's library face rule (editor/cabinets/cabinet-library.ts `face`, board S04 and Auto-fill): one door with a
// drawer to 24", two doors with a drawer above; a drawer base has three drawers, a sink base a false drawer, a wall
// box doors only.
export function importedCabinetFace(
  boxType: ReviewCabinet['boxType'],
  width: number,
): { faceLayout: CabinetFaceLayout; hingeSide: CabinetHingeSide } {
  const two = width > 24;
  switch (boxType) {
    case 'drawer_base':
      return { faceLayout: 'drawers_3', hingeSide: 'none' };
    case 'sink_base':
      return two
        ? { faceLayout: 'false_drawer_doors_2', hingeSide: 'pair' }
        : { faceLayout: 'false_drawer_door_1', hingeSide: 'left' };
    case 'wall':
      return two
        ? { faceLayout: 'doors_2', hingeSide: 'pair' }
        : { faceLayout: 'door_1', hingeSide: 'left' };
    default:
      return two
        ? { faceLayout: 'drawer_doors_2', hingeSide: 'pair' }
        : { faceLayout: 'drawer_door_1', hingeSide: 'left' };
  }
}

type Face = { key: string; hostWallId: string | null; start: Point; axis: Point; left: Point };

type Placed = { cabinet: ReviewCabinet; face: Face; u: number };

/** The face line of one side of a wall: its left end at the face and its direction (cabinet-start.ts faceLine). */
function wallFace(wall: WallObject, side: 'left' | 'right'): Face | null {
  const { start, end } = wall.data.geometry;
  const L = wallLength(wall.data.geometry);
  if (!(L > 0)) return null;
  const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
  const left = { x: -d.y, y: d.x };
  const { oL, oR } = wallFaceOffsets(wall);
  if (side === 'left') {
    return {
      key: `${wall.id}|left`,
      hostWallId: wall.id,
      start: { x: start.x + left.x * oL, y: start.y + left.y * oL },
      axis: d,
      left,
    };
  }
  const axis = { x: -d.x, y: -d.y };
  return {
    key: `${wall.id}|right`,
    hostWallId: wall.id,
    start: { x: end.x + left.x * oR, y: end.y + left.y * oR },
    axis,
    left: { x: -axis.y, y: axis.x },
  };
}

/** Where a box stands: the wall face its back is on, or null when it is on none. */
function hostFace(c: ReviewCabinet, walls: readonly WallObject[], tol: number): Face | null {
  let best: { face: Face; err: number } | null = null;
  for (const wall of walls) {
    const L = wallLength(wall.data.geometry);
    for (const side of ['left', 'right'] as const) {
      const face = wallFace(wall, side);
      if (face === null) continue;
      const rel = { x: c.center.x - face.start.x, y: c.center.y - face.start.y };
      // On a face the room side is the run's left: the box's centre is half its depth into it.
      const across = rel.x * face.left.x + rel.y * face.left.y;
      const along = rel.x * face.axis.x + rel.y * face.axis.y;
      const err = Math.abs(across - c.depth / 2);
      if (err > tol || along < -tol || along > L + tol) continue;
      if (best === null || err < best.err) best = { face, err };
    }
  }
  return best?.face ?? null;
}

/**
 * The cabinet runs and boxes for these accepted supplier cabinets, in run order (each run, then its boxes). Null when
 * one cannot become a valid object.
 */
export function cabinetImportObjects(
  cabinets: readonly ReviewCabinet[],
  walls: readonly WallObject[],
  ctx: CabinetImportContext,
): CabinetStored[] | null {
  const tol = ctx.tolerance > 0 ? ctx.tolerance : 0.5;
  const onLevel = walls.filter((w) => w.data.level.toLowerCase() === ctx.level.toLowerCase());
  const placed: Placed[] = cabinets.map((cabinet) => {
    const host = hostFace(cabinet, onLevel, tol);
    const face: Face = host ?? {
      key: `run|${cabinet.run}`,
      hostWallId: null,
      start: { x: 0, y: 0 },
      axis: { x: 1, y: 0 },
      left: { x: 0, y: 1 },
    };
    const rel = { x: cabinet.center.x - face.start.x, y: cabinet.center.y - face.start.y };
    const u = rel.x * face.axis.x + rel.y * face.axis.y - cabinet.width / 2;
    return { cabinet, face, u };
  });

  // One run per review run on one wall face (EZD-915 Settled "Boxes in one row of labels along a wall become one run
  // in label order. Upper (W) codes go in the upper row"). Unhosted runs start at their boxes' back edge (least y).
  const groups = new Map<string, Placed[]>();
  for (const p of placed) {
    const key = `${p.face.key}#${p.cabinet.run}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const along = (a: Placed, b: Placed) => a.u - b.u || a.cabinet.number - b.cabinet.number;

  type Run = { face: Face; u: number; base: Placed[]; upper: Placed[] };
  const runs: Run[] = [];
  for (const group of groups.values()) {
    let face = group[0]!.face;
    if (face.hostWallId === null) {
      const back = Math.min(...group.map((p) => p.cabinet.center.y - p.cabinet.depth / 2));
      face = { ...face, start: { x: 0, y: back } };
    }
    runs.push({
      face,
      u: Math.min(...group.map((p) => p.u)),
      base: group.filter((p) => p.cabinet.boxType !== 'wall').sort(along),
      upper: group.filter((p) => p.cabinet.boxType === 'wall').sort(along),
    });
  }
  runs.sort((a, b) => a.face.key.localeCompare(b.face.key) || a.u - b.u);

  const out: CabinetStored[] = [];
  let n = ctx.firstRunNumber;
  for (const run of runs) {
    const boxes = [...run.base, ...run.upper].map((p) => {
      const c = p.cabinet;
      const data: CabinetBoxData = {
        status: 'existing',
        level: ctx.level,
        attributes: {
          code: c.code,
          boxType: c.boxType,
          width: c.width,
          depth: c.depth,
          height: c.height,
          ...importedCabinetFace(c.boxType, c.width),
          finishedEnds: 'none',
          catalogItemId: null,
          finish: null,
        },
      };
      return {
        item: c.id,
        stored: {
          id: ctx.newId(),
          type: 'cabinet_box' as const,
          schema_version: CURRENT_SCHEMA_VERSION,
          data,
        },
      };
    });
    const idOf = new Map(boxes.map((b) => [b.item, b.stored.id] as const));
    const u = round16(run.u);
    const { face } = run;
    const data: CabinetRunData = {
      geometry: {
        hostWallId: face.hostWallId,
        start: { x: face.start.x + face.axis.x * u, y: face.start.y + face.axis.y * u },
        // + 0 turns a -0 from the reversed axis into 0.
        axis: { x: face.axis.x + 0, y: face.axis.y + 0 },
      },
      level: ctx.level,
      attributes: {
        name: ctx.runName(n),
        base: run.base.map((p) => idOf.get(p.cabinet.id)!),
        upper: run.upper.map((p) => idOf.get(p.cabinet.id)!),
      },
    };
    n += 1;
    const stored: CabinetStored[] = [
      { id: ctx.newId(), type: 'cabinet_run', schema_version: CURRENT_SCHEMA_VERSION, data },
      ...boxes.map((b) => b.stored),
    ];
    for (const s of stored) if (!parseStoredObject(s).ok) return null;
    out.push(...stored);
  }
  return out;
}
