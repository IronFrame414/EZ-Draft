// EZD-3055 (2.5D build spec "UI requirements > Behavior": "one click from any selected item to its elevation";
// "Inspector fields", Wall: "open elevation"; AC-EZD-3055-1 to -4): the elevation one selected item opens on, or null
// when it has none (floor and ceiling devices, rooms, dimensions, everything else).
// - A wall: its one inside face (a face that bounds a room, elevationFaces' list, the same the picker shows); a wall
//   between two rooms opens its 'left' face first. An opening opens its host wall the same way.
// - A wall-hosted cabinet or device: the face it is hosted on, when that face is in the list.
// - A wall fixture (shower head or handle): the face its centre is on (as faceDevices draws it).
// - An island or peninsula cabinet (hosted on the run, or a member of one with no place of its own): the run's front
//   side (EZD-3053). A wall run member with no place of its own: its run's wall, by the wall rule
//   (vault/build/assumptions/EZD-3055.md).
// - A run-side device: that side of its run.
// The editor's lazy inspector part imports this, never the editor entry (CLAUDE.md rule 11). The face lists come in as
// `geo`: a static import of @ezdraft/geometry/elevations here made the editor's first download 24 bytes bigger (its
// helpers exported for this part), past EZD-2080's room, so OpenElevation loads them on first use.
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import type { ElevationFace, elevationFaces, runSideFaces } from '@ezdraft/geometry/elevations';
import type { WallFaceSide } from '@ezdraft/geometry/walls';
import type { Objects } from '../model/patches';
import type { ElevationFaceRef } from '../shared/feature-page';
import { sameId } from '../shared/ids';

const same = sameId;

const MEMBER_TYPES: ReadonlySet<string> = new Set([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

/** Every object of the model that parses, in model order. */
export function parsedModel(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Run = Extract<ModelObject, { type: 'cabinet_run' }>;

/** The elevation `id` opens on, on floor `level`, or null when it has none. */
/** The face lists elevationTargetOf reads (@ezdraft/geometry/elevations, loaded when the button is first wanted). */
export type FaceLists = {
  readonly elevationFaces: typeof elevationFaces;
  readonly runSideFaces: typeof runSideFaces;
};

export function elevationTargetOf(
  geo: FaceLists,
  model: readonly ModelObject[],
  level: string,
  id: string,
  islandBaseHeight?: number,
): ElevationFaceRef | null {
  const item = model.find((o) => same(o.id, id));
  if (item === undefined) return null;
  let faces: ElevationFace[] | null = null;
  const wallFaces = () => (faces ??= geo.elevationFaces(model, level));
  const wallFace = (wallId: string, side: WallFaceSide): ElevationFaceRef | null => {
    const f = wallFaces().find((x) => same(x.wallId, wallId) && x.side === side);
    return f === undefined ? null : { wallId: f.wallId, side: f.side };
  };
  // A wall's one inside face, or its 'left' face when it bounds a room on each side.
  const ofWall = (wallId: string): ElevationFaceRef | null =>
    wallFace(wallId, 'left') ?? wallFace(wallId, 'right');
  const runSide = (runId: string, side: 'front' | 'back' | 'left' | 'right') => {
    const f = geo.runSideFaces(model, level, islandBaseHeight).find(
      (x) => same(x.runId, runId) && x.side === side,
    );
    return f === undefined ? null : { runId: f.runId, side: f.side };
  };
  switch (item.type) {
    case 'wall':
      return ofWall(item.id);
    case 'opening': {
      const host = item.data.geometry.hostWallId;
      return host === null ? null : ofWall(host);
    }
    case 'device': {
      const host = item.data.geometry.host;
      if (host?.kind === 'wall') return wallFace(host.wallId, host.side);
      if (host?.kind === 'run_side') return runSide(host.runId, host.side);
      return null;
    }
    case 'fixture': {
      const hostId = item.data.geometry.hostWallId;
      if (hostId === undefined || hostId === null) return null;
      const wall = model.find((o): o is Wall => o.type === 'wall' && same(o.id, hostId));
      if (wall === undefined) return null;
      // Which side of the wall line the centre is on: along the left face's normal (-dy, dx) (walls/frame.ts), worked
      // out here rather than imported, so the editor's first download does not export it for this lazy code.
      const { start: s, end: e } = wall.data.geometry;
      const c = item.data.geometry.center;
      const d = (c.x - s.x) * (s.y - e.y) + (c.y - s.y) * (e.x - s.x);
      return d === 0 ? null : wallFace(wall.id, d > 0 ? 'left' : 'right');
    }
    default:
      break;
  }
  if (!MEMBER_TYPES.has(item.type)) return null;
  const geometry = (item.data as { geometry?: { host: { kind: string; wallId?: string; runId?: string; side?: WallFaceSide } } })
    .geometry;
  const host = geometry?.host;
  if (host?.kind === 'wall' && host.wallId !== undefined && host.side !== undefined)
    return wallFace(host.wallId, host.side);
  if (host?.kind === 'run' && host.runId !== undefined) return runSide(host.runId, 'front');
  // No place of its own: the run whose rows list it.
  const run = model.find(
    (o): o is Run =>
      o.type === 'cabinet_run' &&
      [...o.data.attributes.base, ...o.data.attributes.upper].some((m) => same(m, item.id)),
  );
  if (run === undefined) return null;
  return runSide(run.id, 'front') ?? (run.data.geometry.hostWallId === null ? null : ofWall(run.data.geometry.hostWallId));
}
