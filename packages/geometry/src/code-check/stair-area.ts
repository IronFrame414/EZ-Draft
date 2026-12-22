// EZD-646 (Q-0789; vault/build/assumptions/EZD-646.md Settled "R3-045 and NE2-124 switches at top and bottom",
// "Glazing beside and below a stair (R3-071, R3-072)", "Other rules that name stairs"): what the code rules read off a
// stair. The area a stair's light and bottom switch may be in is the stair outline (bottom nosing to top riser) and the
// rooms holding the stair; floors are not linked, so the top of the flight is not read. The walking surface beside a
// point is the tread nearest it along the flight. Pure; shared by the app's Florida Residential rules and the NEC rules.
import { devicePlanPoint } from '../electrical/device-place';
import { stairOutline, type StairObject } from '../fixtures/stair-drawing';
import { pointInRing } from '../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../schema';

type Room = Extract<ModelObject, { type: 'room' }>;

const lower = (s: string) => s.toLowerCase();
const statusOf = (o: ModelObject): unknown => (o.data as { status?: unknown }).status;
const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? lower(l) : null;
};
// EZD-3013: a device's point is its place in plan, worked out from its host.
const pointOf = (o: ModelObject, objects: readonly ModelObject[]): Point | null => {
  if (o.type === 'device') return devicePlanPoint(o, objects);
  const p = (o.data as { geometry?: { point?: unknown } }).geometry?.point as Point | undefined;
  return p !== undefined && typeof p.x === 'number' && typeof p.y === 'number' ? p : null;
};

export const isStairObject = (o: ModelObject): o is StairObject => o.type === 'stair';
/** A stair that is not being demolished. */
export const isLiveStair = (o: ModelObject): o is StairObject => isStairObject(o) && statusOf(o) !== 'demo';
export const isNewStair = (o: ModelObject): o is StairObject => isStairObject(o) && statusOf(o) === 'new';
export const isInteriorStair = (o: ModelObject): o is StairObject =>
  isLiveStair(o) && o.data.attributes.location === 'interior';

/** The live stairs of the model. */
export const liveStairs = (model: ModelDocument): StairObject[] => model.objects.filter(isLiveStair);

function centreOf(ring: readonly Point[]): Point {
  return {
    x: ring.reduce((s, p) => s + p.x, 0) / ring.length,
    y: ring.reduce((s, p) => s + p.y, 0) / ring.length,
  };
}

/** The live rooms on the stair's floor holding its bottom nosing or the middle of its outline. */
export function stairRooms(model: ModelDocument, stair: StairObject): Room[] {
  const level = levelOf(stair);
  const probes = [stair.data.geometry.point, centreOf(stairOutline(stair))];
  return model.objects.filter(
    (o): o is Room =>
      o.type === 'room' &&
      statusOf(o) !== 'demo' &&
      levelOf(o) === level &&
      probes.some((p) => pointInRing(p, o.data.geometry.boundary)),
  );
}

/** The object (a light, a switch) stands on the stair's floor inside its outline or in a room holding it. */
export function inStairArea(model: ModelDocument, stair: StairObject, o: ModelObject): boolean {
  const p = pointOf(o, model.objects);
  if (p === null || levelOf(o) !== levelOf(stair)) return false;
  if (pointInRing(p, stairOutline(stair))) return true;
  return stairRooms(model, stair).some((r) => pointInRing(p, r.data.geometry.boundary));
}

/** How far `p` is up the flight from the bottom nosing, along the direction of travel (negative below it). */
export function alongStair(stair: StairObject, p: Point): number {
  const { point, axis } = stair.data.geometry;
  return (p.x - point.x) * axis.x + (p.y - point.y) * axis.y;
}

/**
 * The height above the stair's floor of the walking surface beside `p`: the floor below the bottom nosing, the tread
 * reached at `p` along the flight (the k-th nosing, k from 1, is at k risers), and the upper floor past the last nosing.
 */
export function stairWalkingHeight(stair: StairObject, p: Point): number {
  const { riserCount, riserHeight, treadDepth } = stair.data.attributes;
  const s = alongStair(stair, p);
  if (s < 0) return 0;
  const treads = riserCount - 1;
  const k = Math.floor(s / treadDepth) + 1;
  return (k > treads ? riserCount : k) * riserHeight;
}
