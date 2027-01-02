// EZD-3057 (2.5D build spec "Input and editing > Placement behavior" Cabinet: "pick from the catalog, then click near a
// wall to add it to that wall's run"; "Tools by view" Plan "Cabinet"; audit "Decisions after the audit" row 1 "Keep
// inside-face"; AC-EZD-3057-1, -2, -3; vault/build/assumptions/EZD-3057.md): what one click of the Plan's Cabinet tool
// adds. Pure: no React, no DOM.
// - "Near a wall" (ticket record): the click is on the room side of a wall's inside face (geometry walls/frame.ts
//   wallInsideSide, the face on the wall's stored line) and no farther from it than the picked cabinet's depth, or on
//   the wall itself, within the wall's length. The nearest such wall wins.
// - EZD-3058 ("Base cabinets clicked in open floor start or join an island run"; "Model data > Island or peninsula
//   run"; AC-EZD-3058-1 to -4; vault/build/assumptions/EZD-3058.md): a click near no wall with a base-group cabinet
//   joins an island run when it is within 8" of one of the run's ends (the cabinet abuts that end and takes the run's
//   rotation), else, in open floor (farther than the cabinet's depth from every wall's inside face), starts a new
//   island run at rotation 0 with the project's island base height, the box centred on the click. Wall, tall and
//   appliance cabinets place nothing off a wall. The island-run part is in island-run.ts.
// - The cabinet is hosted on that face (EZD-3006 shape { host: wall and side, offset }), the click's point along the
//   wall its centre, and then run through EZD-3020's placement (8" snap, nearest free side, refusal).
// - The new box is one object, listed in no run (EZD-3006 settled: a member no run lists reads as the base row; its
//   layer comes from its box type, drawing/model-layers.ts), so one applyEdit is one undo step.
import {
  CURRENT_SCHEMA_VERSION,
  type ModelObject,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import {
  CABINET_PLACEMENT_MESSAGE_KEYS,
  placeCabinetOnWall,
  type CabinetFromCatalog,
  type CabinetPlacementRefusal,
} from '@ezdraft/geometry/cabinets';
import {
  offsetOfPoint,
  wallDirection,
  wallInsideNormal,
  wallInsideSide,
  type WallFaceSide,
} from '@ezdraft/geometry/walls';
import {
  COMPARISON_TOLERANCE_IN,
  wallFaceLines,
  wallLength,
  type WallObject,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';
import { spaceApplianceChanges, type SpaceAppliance } from './appliance-space';
import { islandClick } from './island-run';

const tol = COMPARISON_TOLERANCE_IN;

/** One standard configuration the picker offers: the catalog item and the box it places. */
export type CabinetChoice = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly attributes: CabinetFromCatalog;
  // EZD-2241: for an appliance space (DW24, RNG30, REF36), the appliances the catalog links to it, the default first.
  readonly appliances?: readonly SpaceAppliance[];
};

export type CabinetToolWall = {
  wallId: string;
  side: WallFaceSide;
  offset: number;
  distance: number;
};

/**
 * The wall a click at `at` is near, for a cabinet `depth` deep: on the room side of the wall's inside face, no farther
 * from it than `depth` (inclusive), or on the wall between its faces, and between the wall's ends. The nearest face wins; null when no wall is near.
 */
export function cabinetToolWallAt(
  walls: readonly WallObject[],
  at: Point,
  depth: number,
): CabinetToolWall | null {
  let best: CabinetToolWall | null = null;
  for (const wall of walls) {
    const u = wallDirection(wall);
    if (u === null) continue;
    const side = wallInsideSide(wall);
    const n = wallInsideNormal(wall, side)!;
    const face = wallFaceLines(wall.data)[side];
    const distance = (at.x - face.start.x) * n.x + (at.y - face.start.y) * n.y;
    // On the wall itself (between its faces) counts too: clicking the wall is the natural gesture, as for doors.
    if (distance < -wall.data.attributes.thickness - tol || distance > depth + tol) continue;
    const offset = offsetOfPoint(wall, at);
    if (offset < -tol || offset > wallLength(wall.data.geometry) + tol) continue;
    if (best !== null && Math.abs(distance) >= Math.abs(best.distance)) continue;
    best = { wallId: wall.id, side, offset, distance };
  }
  return best;
}

export type CabinetToolClick =
  | { kind: 'placed'; changes: Change[]; offset: number; wallId: string }
  | { kind: 'refused'; reason: CabinetPlacementRefusal; message: string }
  | { kind: 'island'; changes: Change[]; runId: string; joined: boolean }
  | { kind: 'not_near' };

export type CabinetToolInput = {
  // The open floor's walls and its cabinets (runs and members), as model objects.
  objects: readonly ModelObject[];
  at: Point;
  choice: CabinetChoice;
  level: string;
  status: ObjectStatus;
  newId: () => string;
  // EZD-3058: the project's island_base_height (EZD-3003), stored on a new island run; absent reads 34 1/2.
  islandBaseHeight?: number;
  // EZD-2241: the whole model (every floor, for the panel a created circuit goes on) and the project's Defaults (the
  // created devices' mounting heights); absent reads as `objects` and the spec's heights.
  model?: readonly ModelObject[];
  defaults?: Readonly<Record<string, unknown>> | null;
};

/** AC-EZD-3057-1 to -3: what a click adds: one hosted box, a refusal with its message key, or nothing. */
export function cabinetToolClick(input: CabinetToolInput): CabinetToolClick {
  const { objects, at, choice } = input;
  const a = choice.attributes;
  const walls = objects.filter((o): o is WallObject => o.type === 'wall');
  const near = cabinetToolWallAt(walls, at, a.depth);
  const group = a.group ?? 'base';
  if (near === null) return group === 'base' ? islandClick(input, walls) : { kind: 'not_near' };
  const placed = placeCabinetOnWall({
    objects,
    wallId: near.wallId,
    side: near.side,
    group,
    width: a.width,
    boxHeight: a.height,
    clickOffset: near.offset,
  });
  if (!placed.ok)
    return {
      kind: 'refused',
      reason: placed.reason,
      message: CABINET_PLACEMENT_MESSAGE_KEYS[placed.reason],
    };
  const id = input.newId();
  const change: Change = {
    id,
    value: {
      type: 'cabinet_box',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: {
          host: { kind: 'wall', wallId: near.wallId, side: near.side },
          offset: placed.offset,
        },
        status: input.status,
        level: input.level,
        attributes: { ...a, group },
      },
    },
  };
  // EZD-2241 (AC-EZD-2241-1): an appliance space adds the items its appliance creates, in the same edit.
  const created = spaceApplianceChanges({
    box: change,
    appliances: choice.appliances,
    model: input.model ?? objects,
    defaults: input.defaults ?? null,
    newId: input.newId,
    status: input.status,
  });
  return { kind: 'placed', changes: [change, ...created], offset: placed.offset, wallId: near.wallId };
}
