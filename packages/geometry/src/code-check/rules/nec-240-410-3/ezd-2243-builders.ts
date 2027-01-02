// EZD-2243 test builders: the models the dedicated and floor receptacle tests of each NEC slot share (the slots'
// own tests keep their own builders). Rooms are rectangles drawn to the inside finished face; a fixture of width w and
// depth d centered at (cx, cy) with axis (1, 0) covers x cx ± w/2 and y cy ± d/2. Test-only, never imported by the app.
import { F1, uid } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult, type CodeRule } from '../../engine';

export const FBC9 = 'fbc9_nec2023';
export const FBC8 = 'fbc8_nec2020';
export { uid };

type Status = 'new' | 'existing' | 'demo';

export const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

export function room(id: string, boundary: Point[], roomType: string | null, code?: Record<string, unknown>): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'new',
      level: F1,
      attributes: { name: 'Room', floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
      closureOverride: null,
      ...(code ? { code } : {}),
    },
  } as ModelObject;
}

export type DevOpts = {
  status?: Status;
  circuit?: string;
  height?: number;
  zone?: string;
  protection?: 'gfci' | 'afci' | 'dual';
  code?: Record<string, unknown>;
};
export function dev(id: string, kind: string, point: Point, o: DevOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = { kind };
  if (o.circuit) attributes.circuit = o.circuit;
  if (o.height !== undefined) attributes.height = o.height;
  if (o.zone) attributes.zone = o.zone;
  if (o.protection) attributes.protection = o.protection;
  return {
    id,
    type: 'device',
    data: { geometry: { point }, status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}
/** The dedicated receptacle placing an appliance creates (cabinets/created-items.ts), and the floor receptacle. */
export const dedicated = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_dedicated', point, o);
export const floor = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_floor', point, o);
export const duplex = (id: string, point: Point, o: DevOpts = {}) => dev(id, 'receptacle_duplex', point, o);

export type CircuitOpts = {
  status?: Status;
  breaker?: number;
  poles?: 1 | 2;
  wire?: string;
  material?: 'copper' | 'aluminum';
  dedicated?: boolean;
  protection?: 'gfci' | 'afci' | 'dual' | null;
  code?: Record<string, unknown>;
};
export function circuit(id: string, o: CircuitOpts = {}): ModelObject {
  const attributes: Record<string, unknown> = {
    panel: uid(999),
    space: 1,
    poles: o.poles ?? 1,
    name: 'C',
    breaker: o.breaker ?? 20,
    protection: o.protection ?? null,
    dedicated: o.dedicated ?? false,
    load: 0,
  };
  if (o.wire) attributes.wire = o.wire;
  if (o.material) attributes.material = o.material;
  return {
    id,
    type: 'circuit',
    data: { status: o.status ?? 'new', level: F1, attributes, ...(o.code ? { code: o.code } : {}) },
  } as ModelObject;
}

export function fixture(
  id: string,
  kind: string,
  center: Point,
  width: number,
  depth: number,
  o: { status?: Status; code?: Record<string, unknown>; attributes?: Record<string, unknown> } = {},
): ModelObject {
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind, width, depth, ...(o.attributes ?? {}) },
      ...(o.code ? { code: o.code } : {}),
    },
  } as ModelObject;
}

export function hvac(id: string, kind: string, center: Point, width: number, depth: number): ModelObject {
  return {
    id,
    type: 'hvac',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind, width, depth } },
  } as ModelObject;
}

export function electricPoint(id: string, point: Point, serves: string, circuitId: string, amps: number | null): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point },
      status: 'new',
      level: F1,
      attributes: { kind: 'electric', volts: 120, amps, servesObjectId: serves, circuit: circuitId, protection: null },
    },
  } as ModelObject;
}

export function top(id: string, outline: Point[]): ModelObject {
  return { id, type: 'countertop_piece', data: { geometry: { outline }, status: 'new', level: F1, attributes: {} } } as ModelObject;
}

export function zone(id: string, roomId: string, boundary: Point[]): ModelObject {
  return {
    id,
    type: 'switch_zone',
    data: { geometry: { roomId, boundary }, status: 'new', level: F1, attributes: { dimmer: false } },
  } as ModelObject;
}

type Expect = (actual: unknown, message?: string) => { toHaveLength(n: number): void; toEqual(v: unknown): void };
/** Runs one rule alone (so no other rule's result replaces it), as the engine runs it; the test passes its expect. */
export function runner(rulesOf: (edition: string) => readonly CodeRule[], expect: Expect) {
  const results = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}): CheckResult[] => {
    const r = rulesOf(edition).find((x) => x.id === id);
    if (r === undefined) throw new Error(id);
    const registry = createRuleRegistry([{ code: r.code, edition, rules: [r] }]);
    return runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project });
  };
  const one = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) => {
    const list = results(id, objects, edition, project);
    expect(list, id).toHaveLength(1);
    return list[0]!;
  };
  const none = (id: string, objects: ModelObject[], edition = FBC9, project: Record<string, unknown> = {}) =>
    expect(results(id, objects, edition, project), id).toEqual([]);
  return { results, one, none };
}
