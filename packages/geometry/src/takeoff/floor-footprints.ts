// EZD-3098 (2.5D build spec "Takeoff > Finish and fixture quantities": "Flooring: floor area less the footprint of
// base, tall, island and appliance-space cabinets"; vault/build/assumptions/EZD-3098.md): the plan footprint, width x
// depth, of every non-demo floor-standing cabinet box, and the point it stands at (the middle of its footprint), read
// from the hosted cabinets of EZD-3006 and EZD-3007. A box hosted on a wall face stands at its offset along that face,
// its depth running off the face into the room on that side; a box hosted on an island or peninsula run stands at its
// own plan position, or else at its offset along the run with its depth to the left of the run's axis (the run's
// start is the back). A box with no host of its own stands in its run's list (cabinetRunRowPlaces), its depth to the
// side of the run line that is inside a room. Wall cabinets (group 'wall') stand over the floor and take nothing off.
// Pure: no DOM, no Node API.
import { cabinetGroup, cabinetHost } from '../cabinets/hosting';
import { isCabinetRunMember } from '../cabinets/run';
import { cabinetRunRowPlaces, cabinetRunViewsByLevel } from '../cabinets/run-view';
import { pointInRing } from '../rooms/area';
import type { CabinetRow, ModelObject, Point } from '../schema';
import { add } from '../vec';

export type CabinetFloorFootprint = {
  id: string;
  level: string;
  // The middle of the box's footprint in plan.
  at: Point;
  areaSqIn: number;
};

type Box = Extract<ModelObject, { type: 'cabinet_box' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

const lower = (s: string) => s.toLowerCase();
// The unit normal to the left (+90 degrees) and to the right of a direction.
const leftOf = (d: Point): Point => ({ x: -d.y, y: d.x });
const rightOf = (d: Point): Point => ({ x: d.y, y: -d.x });

function floorBox(o: ModelObject, row: CabinetRow): o is Box {
  return o.type === 'cabinet_box' && o.data.status !== 'demo' && cabinetGroup(o, row) !== 'wall';
}

export function cabinetFloorFootprints(objects: readonly ModelObject[]): CabinetFloorFootprint[] {
  const rooms = objects.filter((o): o is Room => o.type === 'room' && o.data.status !== 'demo');
  const viewsOn = cabinetRunViewsByLevel(objects);
  const levels: string[] = [];
  for (const o of objects)
    if (isCabinetRunMember(o) || o.type === 'cabinet_run')
      if (!levels.some((l) => lower(l) === lower(o.data.level))) levels.push(o.data.level);

  const seen = new Set<string>();
  const out: CabinetFloorFootprint[] = [];
  const keep = (b: Box, at: Point) => {
    seen.add(lower(b.id));
    const { width, depth } = b.data.attributes;
    out.push({ id: b.id, level: b.data.level, at, areaSqIn: width * depth });
  };

  // Hosted boxes, from the run views (one view per wall face, one per island or peninsula run).
  for (const level of levels) {
    for (const view of viewsOn(level)) {
      for (const row of ['base', 'upper'] as const) {
        for (const { member: m, x } of view[row]) {
          if (seen.has(lower(m.id)) || !floorBox(m, row)) continue;
          const { width, depth } = m.data.attributes;
          const mid = add(view.start, view.axis, x + width / 2);
          if (view.host.kind === 'wall') {
            const n = view.host.side === 'left' ? leftOf(view.axis) : rightOf(view.axis);
            keep(m, add(mid, n, depth / 2));
          } else {
            const own = m.data.geometry?.position;
            keep(m, own !== undefined ? { ...own } : add(mid, leftOf(view.axis), depth / 2));
          }
        }
      }
    }
  }

  // Boxes with no host of its own, at their place in their run's list.
  const inRoom = (p: Point) => rooms.some((r) => pointInRing(p, r.data.geometry.boundary));
  for (const run of objects) {
    if (run.type !== 'cabinet_run') continue;
    const { start, axis } = run.data.geometry;
    for (const row of ['base', 'upper'] as const) {
      for (const { member: m, x } of cabinetRunRowPlaces(
        run,
        row,
        objects,
        viewsOn(run.data.level),
      )) {
        if (cabinetHost(m) !== null || seen.has(lower(m.id)) || !floorBox(m, row)) continue;
        const { width, depth } = m.data.attributes;
        const mid = add(start, axis, x + width / 2);
        const left = add(mid, leftOf(axis), depth / 2);
        keep(m, inRoom(left) ? left : add(mid, rightOf(axis), depth / 2));
      }
    }
  }
  // In model order, so the same boxes give the same list however they are hosted.
  const index = new Map(objects.map((o, i) => [lower(o.id), i]));
  return out.sort((a, b) => index.get(lower(a.id))! - index.get(lower(b.id))!);
}
