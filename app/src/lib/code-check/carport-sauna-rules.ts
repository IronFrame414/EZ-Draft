// EZD-651 (Q-0789; phase-57 EZD-651 "Turns on R3-076 (carport), M-102 (electric sauna heater in a Sauna room) and
// G-082 (gas sauna heater); widens R3-070 to saunas and R3-077 and M-017 to carports"; AC-EZD-651-1, -2;
// vault/build/assumptions/EZD-651.md): what the rules read of a Carport room, a Sauna room and the sauna heater (an
// hvac kind, EZD-644, placed with EZD-655). The rule files of EZD-611c, EZD-624, EZD-625 and EZD-626 take these pieces.
// This file imports no rule file, so each of them may import it.
import type { CodeRule, ModelDocument, ModelObject, Point, RuleContext, RuleOutcome } from '@ezdraft/geometry';
import { isDemo, isNew, kindOf, projectValue, roomTypeOf, type ModelIndex, type RoomObject } from './model-index';

type Body = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;
type WallObject = Extract<ModelObject, { type: 'wall' }>;
type HvacObject = Extract<ModelObject, { type: 'hvac' }>;

const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// Carport (R3-076).

/** R3-076's number, from its catalog check text: "open on at least two sides". */
export const CARPORT_MIN_OPEN_SIDES = 2;

export const isCarportRoom = (o: ModelObject): o is RoomObject =>
  o.type === 'room' && live(o) && roomTypeOf(o) === 'carport';

// The border test of ./model-index.ts (an outline edge parallel to a wall, within the wall's thickness of its line and
// overlapping it along its length, on the same floor).
const BORDER_TOLERANCE_IN = 0.01;
const PARALLEL_SIN_TOLERANCE = 0.02;
// Two walls meeting end to end at a corner share no length; a wall counts along an edge only past this overlap.
const MIN_OVERLAP_IN = 0.5;

function wallAlong(wall: WallObject, a: Point, b: Point): boolean {
  const { start, end } = wall.data.geometry;
  const wx = end.x - start.x;
  const wy = end.y - start.y;
  const len = Math.hypot(wx, wy);
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const eLen = Math.hypot(ex, ey);
  if (len === 0 || eLen === 0) return false;
  if (Math.abs(ex * wy - ey * wx) / (eLen * len) > PARALLEL_SIN_TOLERANCE) return false;
  const u = { x: wx / len, y: wy / len };
  const n = { x: -u.y, y: u.x };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (Math.abs((mid.x - start.x) * n.x + (mid.y - start.y) * n.y) > wall.data.attributes.thickness + BORDER_TOLERANCE_IN)
    return false;
  const ta = (a.x - start.x) * u.x + (a.y - start.y) * u.y;
  const tb = (b.x - start.x) * u.x + (b.y - start.y) * u.y;
  return Math.min(len, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb)) > MIN_OVERLAP_IN;
}

// The sides of an outline: its edges, with edges that continue in one straight line counted as one side.
function sidesOf(ring: readonly Point[]): [Point, Point][][] {
  const edges: [Point, Point][] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] as Point;
    if (Math.hypot(b.x - a.x, b.y - a.y) > 0) edges.push([a, b]);
  });
  const straight = (p: [Point, Point], q: [Point, Point]) => {
    const px = p[1].x - p[0].x;
    const py = p[1].y - p[0].y;
    const qx = q[1].x - q[0].x;
    const qy = q[1].y - q[0].y;
    const sin = Math.abs(px * qy - py * qx) / (Math.hypot(px, py) * Math.hypot(qx, qy));
    return sin <= PARALLEL_SIN_TOLERANCE && px * qx + py * qy > 0;
  };
  const sides: [Point, Point][][] = [];
  for (const e of edges) {
    const last = sides[sides.length - 1];
    if (last && straight(last[last.length - 1] as [Point, Point], e)) last.push(e);
    else sides.push([e]);
  }
  // The outline closes: its last side may continue into its first.
  if (sides.length > 1) {
    const first = sides[0] as [Point, Point][];
    const last = sides[sides.length - 1] as [Point, Point][];
    if (straight(last[last.length - 1] as [Point, Point], first[0] as [Point, Point])) {
      sides.pop();
      first.unshift(...last);
    }
  }
  return sides;
}

/**
 * A carport's open sides (Settled "Carport open sides": worked out, not stored): the sides of the room's outline with
 * no Existing or New wall along them. A Demo wall is gone after the work, so its side is open.
 */
export function carportOpenSides(room: RoomObject, model: ModelDocument): number {
  const level = lower(room.data.level);
  const walls = model.objects.filter(
    (o): o is WallObject => o.type === 'wall' && live(o) && lower(o.data.level) === level,
  );
  return sidesOf(room.data.geometry.boundary).filter(
    (side) => !side.some(([a, b]) => walls.some((w) => wallAlong(w, a, b))),
  ).length;
}

// R3-076 (catalog trigger change-of-use; Settled "R3-076 and R3-077 triggers"): with the project's change of use set
// to yes, a Carport room open on fewer than two sides is a garage and warns; two or more pass (AC-EZD-651-1).
export const CARPORT_R3_076: Body = {
  appliesTo: ['room'],
  when: (o: ModelObject, ctx: RuleContext) => isCarportRoom(o) && projectValue(ctx, 'change_of_use') === true,
  test: (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    const openSides = carportOpenSides(o as RoomObject, ctx.model);
    return openSides >= CARPORT_MIN_OPEN_SIDES
      ? { status: 'pass' }
      : { status: 'fail', values: { openSides, required: CARPORT_MIN_OPEN_SIDES } };
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Sauna (M-102, G-082, R3-070).

export const isSaunaRoom = (o: ModelObject): o is RoomObject => o.type === 'room' && live(o) && roomTypeOf(o) === 'sauna';

const GAS_FUELS: readonly string[] = ['natural_gas', 'lp'];
const isNewSaunaHeater = (o: ModelObject): o is HvacObject => o.type === 'hvac' && kindOf(o) === 'sauna_heater' && isNew(o);
const fuelOf = (o: HvacObject) => o.data.attributes.fuel ?? null;
const gasServed = (o: ModelObject, index: ModelIndex) =>
  index.model.objects.some(
    (p) =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'gas' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );

/** M-102's trigger: a New sauna heater whose fuel is electric, in a Sauna room (AC-EZD-651-2). */
export const newElectricSaunaHeater = (o: ModelObject, index: ModelIndex): boolean =>
  isNewSaunaHeater(o) && fuelOf(o) === 'electric' && index.roomsOf(o).some(isSaunaRoom);

/**
 * G-082's trigger: a New gas-fired sauna heater, one whose fuel is natural gas or LP, or with no fuel set that a gas
 * utility point serves (the EZD-616 "Gas-fired appliance" reading; AC-EZD-651-2).
 */
export const newGasSaunaHeater = (o: ModelObject, index: ModelIndex): boolean => {
  if (!isNewSaunaHeater(o)) return false;
  const fuel = fuelOf(o);
  return fuel === null ? gasServed(o, index) : GAS_FUELS.includes(fuel);
};
