// EZD-627 (phase-06 EZD-627 "Catalog rules P-001 to P-052 ... 11 Automatic and 9 Needs data rules, each a check
// function registered for its code and edition with the test and numbers in the catalog's check text; 32 Reminder
// rules, each with the trigger that makes it appear"; 09c Code check engine, Code rules catalog; R26 R34; Q-0704;
// AC-EZD-627-1..4; vault/build/assumptions/EZD-627.md): Florida Residential plumbing rules P-001 to P-052. Pure.
//
// Numbers come from the catalog's check text (vault/spec/code-rules.json); sections per edition from its section_now
// (8th Edition with the 2020 NEC) and section_next (9th Edition with the 2023 NEC) columns. The catalog itself is never
// imported at run time (CLAUDE.md rule 11): ./plumbing-1.test.ts compares this table with it. Every rule here is
// sourced from the code text, so the engine's not-yet-verified tag (R19) is all it carries until a licensed person
// marks it verified.
//
// - Automatic rules measure the drawing; Needs data rules read the values EZD-620 put on the object (`data.code`)
//   or on the project (RuleContext.project) under the keys RULE_NEEDS names, and name the first one missing.
// - Reminders appear only when their trigger object exists. Those about plumbing work as a whole appear once, on the
//   first New object that triggers them; those about one object appear on each New one. A reminder whose object
//   cannot be drawn yet (a backflow assembly, a hub drain, a hand-held shower) waits for phase 57 (Q-0789).
// - P-025, P-026, P-027, P-035 and P-038 measure what EZD-228's company rules measure, at the code minimum; a failing
//   catalog result replaces the company one on the same object (CodeRule.replaces; assumptions EZD-228 "Double
//   results").
import {
  BATH_CLEARANCE_RULE_IDS as BC,
  frontClearance,
  nextFixtureOffset,
  showerOpeningWidth,
  showerSize,
  sideClearance,
  type BathFrame,
} from '../../checks/bath-clearance';
import { fixtureOutline } from '../../fixtures/fixtures';
import { doorSymbol } from '../../openings/door-symbol';
import { plumbingLocations } from '../../plumbing/locations';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../schema';
import { isWallFixtureKind } from '../../schema/fixture';
import { COMPARISON_TOLERANCE_IN } from '../../tolerance';
import { cross, sub } from '../../vec';
import { wallFaceLines, type WallObject } from '../../walls/wall';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleTrigger, RuleType } from '../engine';
import { roomLocator } from '../scope';

const tol = COMPARISON_TOLERANCE_IN;

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type TileShower = Extract<ModelObject, { type: 'tile_shower' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Segment = { a: Point; b: Point };

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text of each rule).

export const PLUMBING_1_NUMBERS = {
  // P-025, P-026: centerline to a side wall or partition, and center to center to the next fixture.
  side: 15,
  centerToCenter: 30,
  // P-027: clear in front of a water closet or lavatory.
  front: 21,
  // P-031: standpipe above its trap weir.
  standpipeMin: 18,
  standpipeMax: 42,
  // P-032: standpipe above its trap weir, and tray outlet to the standpipe trap, with a laundry tray.
  trayStandpipeMin: 30,
  trayOutletMax: 30,
  // P-023: the access opening's smallest dimension.
  accessLeast: 12,
  // P-035 (Q-0704): 900 sq in with a 30" least dimension, or 1,300 sq in with 25".
  showerArea: 900,
  showerLeast: 30,
  showerAltArea: 1300,
  showerAltLeast: 25,
  // P-038: clear finished opening.
  showerOpening: 22,
  // P-039: drain outlet, and the 2" trap above 5.7 gpm.
  showerDrainMin: 1.5,
  showerDrainLarge: 2,
  showerLargeFlowGpm: 5.7,
  // P-044 (Q-0704): curb above the top of the drain.
  curbMin: 2,
  curbMax: 9,
  // P-045 (Q-0704): finished floor slope, inches per foot.
  slopeMin: 0.25,
  slopeMax: 0.5,
  // P-050: nonabsorbent wall surface above the floor (6 ft).
  wallFinish: 72,
  // P-052: gallons per flush.
  gallonsPerFlush: 1.6,
} as const;
const N = PLUMBING_1_NUMBERS;

// ---------------------------------------------------------------------------------------------------------------
// Object helpers.

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const statusOf = (o: ModelObject): string | null => {
  const s = (o.data as { status?: unknown }).status;
  return typeof s === 'string' ? s : null;
};

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};

const isNew = (o: ModelObject) => statusOf(o) === 'new';
const live = (o: ModelObject) => statusOf(o) !== 'demo';
const sameLevel = (a: ModelObject, b: ModelObject) => {
  const la = levelOf(a);
  const lb = levelOf(b);
  return la !== null && lb !== null && same(la, lb);
};

const isFixtureOf =
  (kinds: ReadonlySet<string>) =>
  (o: ModelObject): o is Fixture =>
    o.type === 'fixture' && kinds.has(o.data.attributes.kind);

// P-126's kinds (Settled row 2): the fixtures and appliances that discharge waste.
const DISCHARGING = new Set(['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'dishwasher', 'washer']);
// Plumbing fixtures proper (set, secured and tested), a tile shower besides.
const FIXTURES = new Set(['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink']);
// Everything with a water supply.
const WATER = new Set([...DISCHARGING, 'water_heater', 'shower_head', 'shower_handle']);
// Fixtures, drains and plumbing appliances (P-011).
const PLUMBING = new Set([...WATER, 'disposal']);

const isDischarging = isFixtureOf(DISCHARGING);
const isUtility = (o: ModelObject, kind: 'water' | 'drain') =>
  o.type === 'utility_point' && o.data.attributes.kind === kind;

// Plumbing work: a plumbing fixture or appliance, a tile shower, or a water or drain utility point.
const isPlumbingObject = (o: ModelObject) =>
  isFixtureOf(PLUMBING)(o) || o.type === 'tile_shower' || isUtility(o, 'water') || isUtility(o, 'drain');
// Drainage: a fixture that discharges, a tile shower (its drain is part of it) or a drain utility point.
const isDrainObject = (o: ModelObject) => isDischarging(o) || o.type === 'tile_shower' || isUtility(o, 'drain');
// Water supply: a fixture with a supply, a tile shower or a water utility point.
const isWaterObject = (o: ModelObject) => isFixtureOf(WATER)(o) || o.type === 'tile_shower' || isUtility(o, 'water');
// Fixtures set (P-006, P-024): a plumbing fixture proper or a tile shower.
const isSetFixture = (o: ModelObject) => isFixtureOf(FIXTURES)(o) || o.type === 'tile_shower';

const PLUMBING_TYPES: readonly ObjectType[] = ['fixture', 'tile_shower', 'utility_point'];

// A per-object value EZD-620 stores in `data.code`.
function codeValue(o: ModelObject, key: string): unknown {
  const code = (o.data as { code?: Record<string, unknown> }).code;
  return code === undefined ? undefined : code[key];
}
const numberOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const textOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

// The names a cannot-check result gives (EZD-612 shows "{need} not set in {object}"): the inspector's own field
// labels (en.ts office.code_object.field.* and office.code_project.field.*), so the two read alike.
export const PLUMBING_1_NEED = {
  flood_zone: 'Flood zone',
  design_flood_elevation: 'Design flood elevation',
  floor_elevation: 'Floor elevation',
  trap_connection: 'Trap connection',
  standpipe_height: 'Standpipe height',
  trap_weir_height: 'Trap weir height',
  pan_outlet_distance: 'Pan outlet to standpipe distance',
  backer_type: 'Backer type',
  shower_drain_size: 'Shower drain size',
  shower_total_gpm: 'Total shower flow',
  shower_valve: 'Shower valve',
  head_gpm: 'Shower head flow',
  waterproofing: 'Waterproofing or liner',
  gallons_per_flush: 'Gallons per flush',
  shower_finish_material: 'Wall finish material',
  shower_finish_height: 'Wall finish height',
} as const;
type NeedKey = keyof typeof PLUMBING_1_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: PLUMBING_1_NEED[key] });

const r4 = (n: number) => Math.round(n * 10000) / 10000;

// Per-model caches: the room locator and the "first triggering object" of each once-per-project reminder.
const locators = new WeakMap<ModelDocument, (o: ModelObject) => Extract<ModelObject, { type: 'room' }>[]>();
function roomsOf(model: ModelDocument, o: ModelObject) {
  let locate = locators.get(model);
  if (locate === undefined) {
    locate = roomLocator(model);
    locators.set(model, locate);
  }
  return locate(o);
}

const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
// True for the first object of the model, in model order, that `pred` picks: a reminder about the work as a whole
// appears once.
function firstOf(key: string, pred: (o: ModelObject, model: ModelDocument) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    if (!byKey.has(key)) byKey.set(key, ctx.model.objects.find((x) => pred(x, ctx.model))?.id ?? null);
    const id = byKey.get(key);
    return id !== null && id !== undefined && same(id, o.id);
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry.

const ring = (pts: readonly Point[]): Segment[] => pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length]! }));

function fixtureFrame(f: Fixture): BathFrame {
  const { center, axis } = f.data.geometry;
  return {
    c: center,
    axis,
    back: { x: -axis.y, y: axis.x },
    hw: f.data.attributes.width / 2,
    hd: f.data.attributes.depth / 2,
  };
}

// A floor fixture: not a hood (it hangs above the range) or a wall fixture (EZD-2044).
const isFloorFixture = (o: ModelObject): o is Fixture =>
  o.type === 'fixture' && o.data.attributes.kind !== 'hood' && !isWallFixtureKind(o.data.attributes.kind);

const ARC_STEPS = 24;

type Swing = { door: Opening; hinge: Point; radius: number; start: number; end: number };

// The swing of each live door on the object's level: the quarter circle its leaf sweeps (EZD-204b door symbol).
function doorSwings(self: ModelObject, objects: readonly ModelObject[]): Swing[] {
  const walls = new Map<string, WallObject>();
  for (const o of objects) if (o.type === 'wall') walls.set(o.id.toLowerCase(), o);
  const out: Swing[] = [];
  for (const o of objects) {
    if (o.type !== 'opening' || o.data.attributes.kind !== 'door' || !live(o) || !sameLevel(o, self)) continue;
    const host = o.data.geometry.hostWallId;
    const s = doorSymbol(o, host === null ? null : (walls.get(host.toLowerCase()) ?? null));
    if (s === null) continue;
    out.push({ door: o, hinge: s.hinge, radius: s.radius, start: s.startAngle, end: s.endAngle });
  }
  return out;
}

const arcPoint = (s: Swing, deg: number): Point => ({
  x: s.hinge.x + s.radius * Math.cos((deg * Math.PI) / 180),
  y: s.hinge.y + s.radius * Math.sin((deg * Math.PI) / 180),
});

// The swing's outline: both leaf positions and the arc between them.
function swingSegments(s: Swing): Segment[] {
  const pts = Array.from({ length: ARC_STEPS + 1 }, (_, i) => arcPoint(s, s.start + ((s.end - s.start) * i) / ARC_STEPS));
  const segs: Segment[] = [
    { a: s.hinge, b: pts[0]! },
    { a: s.hinge, b: pts[ARC_STEPS]! },
  ];
  for (let i = 0; i < ARC_STEPS; i++) segs.push({ a: pts[i]!, b: pts[i + 1]! });
  return segs;
}

// What stands in front of a fixture (P-027): wall faces, other floor fixtures, tile showers and door swings.
function frontObstacles(self: Fixture, objects: readonly ModelObject[]): Segment[] {
  const out: Segment[] = [];
  for (const o of objects) {
    if (same(o.id, self.id) || !live(o) || !sameLevel(o, self)) continue;
    if (o.type === 'wall') {
      const { left, right } = wallFaceLines(o.data);
      out.push({ a: left.start, b: left.end }, { a: right.start, b: right.end });
    } else if (isFloorFixture(o)) {
      out.push(...ring(fixtureOutline(o.data)));
    } else if (o.type === 'tile_shower') {
      out.push(...ring(o.data.geometry.footprint));
    }
  }
  for (const s of doorSwings(self, objects)) out.push(...swingSegments(s));
  return out;
}

// What stands beside a fixture (P-025, P-026): wall faces, tile showers and floor fixtures other than toilets and
// lavatories (those are the center to center measure's), as EZD-228 measures it.
const SIDE_KINDS = new Set(['toilet', 'lavatory']);
function sideObstacles(self: Fixture, objects: readonly ModelObject[]): Segment[] {
  const out: Segment[] = [];
  for (const o of objects) {
    if (same(o.id, self.id) || !live(o) || !sameLevel(o, self)) continue;
    if (o.type === 'wall') {
      const { left, right } = wallFaceLines(o.data);
      out.push({ a: left.start, b: left.end }, { a: right.start, b: right.end });
    } else if (isFloorFixture(o) && !SIDE_KINDS.has(o.data.attributes.kind)) {
      out.push(...ring(fixtureOutline(o.data)));
    } else if (o.type === 'tile_shower') {
      out.push(...ring(o.data.geometry.footprint));
    }
  }
  return out;
}

const turn = (o: Point, a: Point, b: Point) => cross(sub(a, o), sub(b, o));
// True when segments a-b and c-d cross at a point inside both (touching ends do not count).
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = turn(c, d, a);
  const d2 = turn(c, d, b);
  const d3 = turn(a, b, c);
  const d4 = turn(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function inPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Strictly inside the swing: nearer the hinge than the leaf's length, and between its two leaf positions.
function inSwing(p: Point, s: Swing): boolean {
  const dx = p.x - s.hinge.x;
  const dy = p.y - s.hinge.y;
  const d = Math.hypot(dx, dy);
  if (d <= tol || d >= s.radius - tol) return false;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  while (deg < s.start) deg += 360;
  while (deg >= s.start + 360) deg -= 360;
  const margin = (tol / d) * (180 / Math.PI);
  return deg > s.start + margin && deg < s.end - margin;
}

// P-028: a fixture outline and a door swing overlap (more than touch).
function collides(outline: readonly Point[], s: Swing): boolean {
  if (outline.some((p) => inSwing(p, s))) return true;
  const edges = ring(outline);
  return swingSegments(s).some((g) => edges.some((e) => crosses(g.a, g.b, e.a, e.b)));
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// Distance from a point to an outline; 0 inside it.
function distanceToOutline(p: Point, outline: readonly Point[]): number {
  if (inPolygon(p, outline)) return 0;
  return Math.min(...ring(outline).map((e) => distanceToSegment(p, e.a, e.b)));
}

// A shower head serves a tub when its center is within this of the tub's outline (assumptions EZD-627).
export const TUB_SHOWER_HEAD_REACH_IN = 12;
// An access panel serves a tub's trap when its center is within this of the tub's outline (assumptions EZD-627).
export const TUB_ACCESS_REACH_IN = 12;

// A tub with a wall shower head over it (P-037, P-050).
function tubHasShowerHead(tub: Fixture, objects: readonly ModelObject[]): boolean {
  const outline = fixtureOutline(tub.data);
  return objects.some(
    (o) =>
      o.type === 'fixture' &&
      o.data.attributes.kind === 'shower_head' &&
      live(o) &&
      sameLevel(o, tub) &&
      distanceToOutline(o.data.geometry.center, outline) <= TUB_SHOWER_HEAD_REACH_IN + tol,
  );
}
const isTubWithShower = (o: ModelObject, ctx: RuleContext): o is Fixture =>
  o.type === 'fixture' && o.data.attributes.kind === 'tub' && tubHasShowerHead(o, ctx.model.objects);

// A wall that a tub-with-shower stands against (P-037): one of its faces runs along an edge of the tub's outline (two
// of the outline's corners lie on that face).
function wallOfTubShower(wall: WallObject, objects: readonly ModelObject[]): boolean {
  const { left, right } = wallFaceLines(wall.data);
  return objects.some((o) => {
    if (o.type !== 'fixture' || o.data.attributes.kind !== 'tub' || !live(o) || !sameLevel(o, wall)) return false;
    if (!tubHasShowerHead(o, objects)) return false;
    const corners = fixtureOutline(o.data);
    return [left, right].some(
      (f) => corners.filter((c) => distanceToSegment(c, f.start, f.end) <= 1).length >= 2,
    );
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

const CH25 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-25-plumbing-administration';
const CH26 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-26-general-plumbing-requirements';
const CH27 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-27-plumbing-fixtures';

type Spec = {
  id: string;
  type: RuleType;
  trigger?: RuleTrigger;
  // [8th Edition, 9th Edition]; one string when both are the same.
  section: string | readonly [string, string];
  url: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
};

function rule(s: Spec): CodeRule {
  const [now, next] = typeof s.section === 'string' ? [s.section, s.section] : s.section;
  const r: CodeRule = {
    id: s.id,
    code: 'FBC-R',
    type: s.type,
    trigger: s.trigger ?? 'new_work',
    sections: { fbc8_nec2020: now, fbc9_nec2023: next },
    url: s.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  return r;
}

// A reminder about the plumbing work as a whole: once, on the first New object `pred` picks.
const once = (id: string, section: string | readonly [string, string], url: string, pred: (o: ModelObject) => boolean) =>
  rule({
    id,
    type: 'reminder',
    section,
    url,
    appliesTo: PLUMBING_TYPES,
    when: firstOf(id, (o) => isNew(o) && pred(o)),
  });

// A reminder on each New object `pred` picks.
const each = (
  id: string,
  section: string,
  url: string,
  appliesTo: readonly ObjectType[],
  pred: (o: ModelObject, ctx: RuleContext) => boolean,
) => rule({ id, type: 'reminder', section, url, appliesTo, when: (o, ctx) => isNew(o) && pred(o, ctx) });

// A reminder whose trigger object cannot be drawn yet (Q-0789: phase 57 adds it): registered, never shown.
const notDrawn = (id: string, section: string, url: string) =>
  rule({ id, type: 'reminder', section, url, appliesTo: [] });

const atLeast = (measured: number, required: number, values: Record<string, string | number>): RuleOutcome =>
  measured >= required - tol ? { status: 'pass' } : { status: 'fail', values: { ...values, measured: r4(measured), required } };

// P-025, P-026: centerline to the side, then center to center.
function sideAndSpacing(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as Fixture;
  const fixture = f.data.attributes.kind;
  const side = sideClearance(fixtureFrame(f), sideObstacles(f, ctx.model.objects));
  const bySide = atLeast(side, N.side, { fixture, measure: 'side' });
  if (bySide.status !== 'pass') return bySide;
  return atLeast(nextFixtureOffset(f, ctx.model.objects), N.centerToCenter, { fixture, measure: 'center_to_center' });
}

const SIDE_REPLACES = [
  { ruleId: BC.side, measure: 'side' },
  { ruleId: BC.centerToCenter, measure: 'center_to_center' },
] as const;

// Checks a stored select value against the values the check text allows; any other stored value fails.
function oneOf(o: ModelObject, key: NeedKey, allowed: ReadonlySet<string>): RuleOutcome {
  const v = textOf(codeValue(o, key));
  if (v === null) return missing(key);
  return allowed.has(v) ? { status: 'pass' } : { status: 'fail', values: { [key]: v } };
}

// EZD-662: the backflow assemblies the code has tested (P2503.8.2).
const TESTABLE_BACKFLOW: ReadonlySet<string> = new Set(['rpz', 'double_check', 'pvb']);

const isShower = (o: ModelObject) =>
  o.type === 'tile_shower' || (o.type === 'fixture' && o.data.attributes.kind === 'shower_prefab');

const FLOOD_FREE_ZONES = new Set(['x']);
const BACKERS = new Set(['cement_board', 'fiber_cement', 'glass_mat_gypsum']);
const VALVES = new Set(['pressure_balance', 'thermostatic', 'combination']);
const LINERS = new Set(['pvc_liner', 'cpe_liner', 'liquid_membrane', 'sheet_membrane']);

// ---------------------------------------------------------------------------------------------------------------
// The rules.

export const PLUMBING_1_RULES: readonly CodeRule[] = [
  // P-001: the whole drainage system replaced: every live drainage object is New.
  rule({
    id: 'P-001',
    type: 'reminder',
    trigger: 'whole_dwelling',
    section: 'P2502.1',
    url: CH25,
    appliesTo: PLUMBING_TYPES,
    when: (o, ctx) => {
      const drains = ctx.model.objects.filter((x) => live(x) && isDrainObject(x));
      if (drains.length === 0 || !drains.every(isNew)) return false;
      return firstOf('P-001', (x) => isNew(x) && isDrainObject(x))(o, ctx);
    },
  }),
  once('P-002', 'P2502.2', CH25, isPlumbingObject),
  once('P-003', 'P2503.1', CH25, isPlumbingObject),
  once('P-004', 'P2503.2', CH25, isPlumbingObject),
  once('P-005', 'P2503.5.1', CH25, isDrainObject),
  once('P-006', 'P2503.5.2', CH25, isSetFixture),
  each('P-007', 'P2503.6', CH25, ['tile_shower'], () => true),
  once('P-008', 'P2503.7', CH25, isWaterObject),
  // EZD-662 (Q-0789; AC-EZD-662-1): a New testable backflow assembly (RPZ, double check, PVB; the catalog's applies_to),
  // never an atmospheric vacuum breaker.
  each('P-009', 'P2503.8.2', CH25, ['valve'], (o) => o.type === 'valve' && TESTABLE_BACKFLOW.has(o.data.attributes.kind)),

  // P-010 (Settled row 2): a drain utility point serves it, or EZD-729 derives its drain location.
  rule({
    id: 'P-010',
    type: 'automatic',
    section: 'P2601.2',
    url: CH26,
    appliesTo: ['fixture'],
    when: isDischarging,
    test: (o, ctx) => {
      const f = o as Fixture;
      const served = ctx.model.objects.some(
        (x) =>
          x.type === 'utility_point' &&
          x.data.attributes.kind === 'drain' &&
          live(x) &&
          x.data.attributes.servesObjectId !== null &&
          same(x.data.attributes.servesObjectId, f.id),
      );
      if (served || plumbingLocations(f).some((l) => l.kind === 'drain')) return { status: 'pass' };
      return { status: 'fail', values: { fixture: f.data.attributes.kind } };
    },
  }),

  // P-011: in a flood hazard area a room holding New fixtures, drains or plumbing appliances has its floor at or
  // above the design flood elevation. It runs on the room, which holds the floor elevation (EZD-620), so a value not
  // set is named where it is entered; the flood zone and design flood elevation are the project's.
  rule({
    id: 'P-011',
    type: 'needs_data',
    section: 'P2601.3',
    url: CH26,
    appliesTo: ['room'],
    when: (o, ctx) =>
      ctx.model.objects.some(
        (x) =>
          isNew(x) &&
          (x.type === 'tile_shower' || isFixtureOf(PLUMBING)(x)) &&
          roomsOf(ctx.model, x).some((r) => same(r.id, o.id)),
      ),
    test: (o, ctx) => {
      const zone = textOf(ctx.project.flood_zone);
      if (zone === null) return missing('flood_zone');
      if (FLOOD_FREE_ZONES.has(zone.toLowerCase())) return { status: 'pass' };
      const dfe = numberOf(ctx.project.design_flood_elevation);
      if (dfe === null) return missing('design_flood_elevation');
      const floor = numberOf(codeValue(o, 'floor_elevation'));
      if (floor === null) return missing('floor_elevation');
      // Feet, not inches: named so the Check list does not show them as inch lengths (measured/required are inches).
      return floor >= dfe
        ? { status: 'pass' }
        : { status: 'fail', values: { floor_elevation: floor, design_flood_elevation: dfe } };
    },
  }),

  once('P-012', 'P2603.1', CH26, isPlumbingObject),
  once('P-013', 'P2603.2', CH26, isPlumbingObject),
  once('P-014', ['P2603.2.1', 'P2603.2.1, P2603.2.1.1'], CH26, isPlumbingObject),
  once('P-015', 'P2603.3', CH26, isWaterObject),
  once('P-016', 'P2603.3.1', CH26, isDrainObject),
  once('P-017', 'P2605.1', CH26, isPlumbingObject),
  each('P-018', 'P2606.1', CH26, ['fixture'], isFixtureOf(new Set(['water_heater']))),
  each('P-019', 'P2607.2', CH26, ['fixture'], isFixtureOf(new Set(['water_heater']))),
  once('P-020', 'P2609.4', CH26, isPlumbingObject),
  each('P-021', 'P2702.1', CH27, ['fixture', 'tile_shower'], (o) =>
    o.type === 'tile_shower' || isFixtureOf(new Set(['lavatory', 'sink', 'tub', 'shower_prefab']))(o),
  ),
  each('P-022', 'P2703.1', CH27, ['fixture'], isFixtureOf(new Set(['sink', 'dishwasher', 'tub', 'lavatory']))),

  // P-023: a slip-joint trap under a tub is enclosed: an access panel of 12" least side is drawn at the tub.
  // A lavatory or sink stands open under its cabinet, so its slip joints are reached without one.
  rule({
    id: 'P-023',
    type: 'needs_data',
    section: 'P2704.1',
    url: CH27,
    appliesTo: ['fixture'],
    when: isFixtureOf(new Set(['lavatory', 'sink', 'tub'])),
    test: (o, ctx) => {
      const f = o as Fixture;
      const trap = textOf(codeValue(f, 'trap_connection'));
      if (trap === null) return missing('trap_connection');
      if (trap !== 'slip_joint' || f.data.attributes.kind !== 'tub') return { status: 'pass' };
      const outline = fixtureOutline(f.data);
      const panels = ctx.model.objects.filter(
        (x): x is Extract<ModelObject, { type: 'access' }> =>
          x.type === 'access' &&
          x.data.attributes.kind === 'access_panel' &&
          live(x) &&
          sameLevel(x, f) &&
          distanceToOutline(x.data.geometry.center, outline) <= TUB_ACCESS_REACH_IN + tol,
      );
      if (panels.length === 0) return { status: 'fail', values: { trap_connection: trap, access: 'none' } };
      const least = Math.max(...panels.map((p) => Math.min(p.data.attributes.width, p.data.attributes.depth)));
      return atLeast(least, N.accessLeast, { measure: 'access' });
    },
  }),

  each('P-024', 'P2705.1(1-4)', CH27, ['fixture', 'tile_shower'], isSetFixture),

  rule({
    id: 'P-025',
    type: 'automatic',
    section: 'P2705.1(5)',
    url: CH27,
    appliesTo: ['fixture'],
    when: isFixtureOf(new Set(['toilet'])),
    test: sideAndSpacing,
    replaces: SIDE_REPLACES,
  }),
  rule({
    id: 'P-026',
    type: 'automatic',
    section: 'P2705.1(5)',
    url: CH27,
    appliesTo: ['fixture'],
    when: isFixtureOf(new Set(['lavatory'])),
    test: sideAndSpacing,
    replaces: SIDE_REPLACES,
  }),
  rule({
    id: 'P-027',
    type: 'automatic',
    section: 'P2705.1(5)',
    url: CH27,
    appliesTo: ['fixture'],
    when: isFixtureOf(SIDE_KINDS),
    test: (o, ctx) => {
      const f = o as Fixture;
      const d = frontClearance(fixtureFrame(f), frontObstacles(f, ctx.model.objects));
      return atLeast(d, N.front, { fixture: f.data.attributes.kind, measure: 'front' });
    },
    replaces: [{ ruleId: BC.front, measure: 'front' }],
  }),

  // P-028: no door swing sweeps across a floor fixture or a tile shower. Windows carry no sash data, so only doors.
  rule({
    id: 'P-028',
    type: 'automatic',
    section: 'P2705.1(6)',
    url: CH27,
    appliesTo: ['fixture', 'tile_shower'],
    when: (o) => o.type === 'tile_shower' || isFloorFixture(o),
    test: (o, ctx) => {
      const outline = o.type === 'tile_shower' ? o.data.geometry.footprint : fixtureOutline((o as Fixture).data);
      const hit = doorSwings(o, ctx.model.objects).find((s) => collides(outline, s));
      return hit === undefined ? { status: 'pass' } : { status: 'fail', values: { door: hit.door.id } };
    },
  }),

  each('P-029', 'P2706.1', CH27, ['fixture'], isFixtureOf(new Set(['washer']))),
  notDrawn('P-030', 'P2706.1.1', CH27),

  // P-031: standpipe top 18" to 42" above the trap weir (both heights above the floor).
  rule({
    id: 'P-031',
    type: 'needs_data',
    section: 'P2706.1.2',
    url: CH27,
    appliesTo: ['fixture'],
    when: isFixtureOf(new Set(['washer'])),
    test: (o) => {
      const top = numberOf(codeValue(o, 'standpipe_height'));
      if (top === null) return missing('standpipe_height');
      const weir = numberOf(codeValue(o, 'trap_weir_height'));
      if (weir === null) return missing('trap_weir_height');
      const above = r4(top - weir);
      if (above >= N.standpipeMin - tol && above <= N.standpipeMax + tol) return { status: 'pass' };
      return { status: 'fail', values: { measured: above, min: N.standpipeMin, max: N.standpipeMax } };
    },
  }),

  // P-032: a laundry tray (a sink in the washer's room) drains into the standpipe: 30" above the weir, outlet within
  // 30" of the standpipe trap.
  rule({
    id: 'P-032',
    type: 'needs_data',
    section: 'P2706.1.2.1',
    url: CH27,
    appliesTo: ['fixture'],
    when: (o, ctx) => {
      if (!isFixtureOf(new Set(['washer']))(o)) return false;
      const rooms = new Set(roomsOf(ctx.model, o).map((r) => r.id.toLowerCase()));
      if (rooms.size === 0) return false;
      return ctx.model.objects.some(
        (x) =>
          isFixtureOf(new Set(['sink']))(x) &&
          live(x) &&
          roomsOf(ctx.model, x).some((r) => rooms.has(r.id.toLowerCase())),
      );
    },
    test: (o) => {
      const top = numberOf(codeValue(o, 'standpipe_height'));
      if (top === null) return missing('standpipe_height');
      const weir = numberOf(codeValue(o, 'trap_weir_height'));
      if (weir === null) return missing('trap_weir_height');
      const distance = numberOf(codeValue(o, 'pan_outlet_distance'));
      if (distance === null) return missing('pan_outlet_distance');
      const above = r4(top - weir);
      if (above < N.trayStandpipeMin - tol)
        return { status: 'fail', values: { measure: 'standpipe', measured: above, required: N.trayStandpipeMin } };
      if (distance > N.trayOutletMax + tol)
        return { status: 'fail', values: { measure: 'outlet', measured: distance, max: N.trayOutletMax } };
      return { status: 'pass' };
    },
  }),

  each('P-033', 'P2706.2', CH27, ['fixture', 'hvac'], (o) =>
    isFixtureOf(new Set(['washer', 'water_heater']))(o) || (o.type === 'hvac' && o.data.attributes.kind === 'air_handler'),
  ),
  // P-034: a kitchen sink with a disposer or dishwasher in its room.
  each('P-034', 'P2707.1', CH27, ['fixture'], (o, ctx) => {
    if (!isFixtureOf(new Set(['sink']))(o)) return false;
    const rooms = new Set(roomsOf(ctx.model, o).map((r) => r.id.toLowerCase()));
    return ctx.model.objects.some(
      (x) =>
        isFixtureOf(new Set(['disposal', 'dishwasher']))(x) &&
        live(x) &&
        roomsOf(ctx.model, x).some((r) => rooms.has(r.id.toLowerCase())),
    );
  }),

  // P-035 (Q-0704): 900 sq in with a 30" least dimension, or 1,300 sq in with 25"; a fixed bench taken out.
  rule({
    id: 'P-035',
    type: 'automatic',
    section: 'P2708.1',
    url: CH27,
    appliesTo: ['fixture', 'tile_shower'],
    when: isShower,
    test: (o) => {
      const { area, least } = showerSize(o as Fixture | TileShower);
      const fits = (a: number, l: number) => area >= a - tol && least >= l - tol;
      if (fits(N.showerArea, N.showerLeast) || fits(N.showerAltArea, N.showerAltLeast)) return { status: 'pass' };
      return { status: 'fail', values: { fixture: 'shower', measure: 'size', area: r4(area), least: r4(least) } };
    },
    replaces: [{ ruleId: BC.showerSize, measure: 'size' }],
  }),
  // P-036: a hinged glass door does not open inward only.
  rule({
    id: 'P-036',
    type: 'automatic',
    section: 'P2708.1',
    url: CH27,
    appliesTo: ['tile_shower'],
    when: (o) => o.type === 'tile_shower' && o.data.attributes.glass.some((g) => g.type === 'door'),
    test: (o) => {
      const inward = (o as TileShower).data.attributes.glass.some((g) => g.type === 'door' && g.swing === 'in');
      return inward ? { status: 'fail', values: { swing: 'in' } } : { status: 'pass' };
    },
  }),
  // P-037: cement, fiber-cement or glass-mat backer at a tile shower and at the walls of a tub with a shower head.
  rule({
    id: 'P-037',
    type: 'needs_data',
    section: 'P2708.1',
    url: CH27,
    appliesTo: ['tile_shower', 'wall'],
    when: (o, ctx) => o.type === 'tile_shower' || (o.type === 'wall' && wallOfTubShower(o, ctx.model.objects)),
    test: (o) => oneOf(o, 'backer_type', BACKERS),
  }),
  rule({
    id: 'P-038',
    type: 'automatic',
    section: 'P2708.1.1',
    url: CH27,
    appliesTo: ['tile_shower'],
    test: (o) => atLeast(showerOpeningWidth(o as TileShower), N.showerOpening, { fixture: 'shower', measure: 'opening' }),
    replaces: [{ ruleId: BC.showerAccess, measure: 'opening' }],
  }),
  // P-039: drain at least 1 1/2"; 2" when the shower flows more than 5.7 gpm.
  rule({
    id: 'P-039',
    type: 'needs_data',
    section: 'P2708.2',
    url: CH27,
    appliesTo: ['fixture', 'tile_shower'],
    when: isShower,
    test: (o) => {
      const size = numberOf(codeValue(o, 'shower_drain_size'));
      if (size === null) return missing('shower_drain_size');
      const gpm = numberOf(codeValue(o, 'shower_total_gpm'));
      if (gpm === null) return missing('shower_total_gpm');
      const required = gpm > N.showerLargeFlowGpm ? N.showerDrainLarge : N.showerDrainMin;
      return size >= required - tol
        ? { status: 'pass' }
        : { status: 'fail', values: { measured: size, required, gpm } };
    },
  }),
  each('P-040', 'P2708.3', CH27, ['fixture'], isFixtureOf(new Set(['shower_head']))),
  // P-041: pressure-balanced, thermostatic or combination valve.
  rule({
    id: 'P-041',
    type: 'needs_data',
    section: 'P2708.4',
    url: CH27,
    appliesTo: ['fixture'],
    // The valve's type is on the shower handle; the head's flow on the shower head (EZD-620). No valve flow rating is
    // stored, so a head's flow, once set, passes.
    when: isFixtureOf(new Set(['shower_handle', 'shower_head'])),
    test: (o) => {
      if ((o as Fixture).data.attributes.kind === 'shower_handle') return oneOf(o, 'shower_valve', VALVES);
      return numberOf(codeValue(o, 'head_gpm')) === null ? missing('head_gpm') : { status: 'pass' };
    },
  }),
  each('P-042', 'P2708.4', CH27, ['fixture'], isFixtureOf(new Set(['shower_handle']))),
  notDrawn('P-043', 'P2708.5', CH27),
  // P-044 (Q-0704): a curb 2" to 9" above the top of the drain.
  rule({
    id: 'P-044',
    type: 'automatic',
    section: 'P2709.1',
    url: CH27,
    appliesTo: ['tile_shower'],
    when: (o) => o.type === 'tile_shower' && o.data.attributes.curb !== null,
    test: (o) => {
      const h = (o as TileShower).data.attributes.curb!.height;
      if (h >= N.curbMin - tol && h <= N.curbMax + tol) return { status: 'pass' };
      return { status: 'fail', values: { measured: h, min: N.curbMin, max: N.curbMax } };
    },
  }),
  // P-045 (Q-0704): the pan slopes 1/4" to 1/2" per foot.
  rule({
    id: 'P-045',
    type: 'automatic',
    section: 'P2709.1',
    url: CH27,
    appliesTo: ['tile_shower'],
    test: (o) => {
      const s = (o as TileShower).data.attributes.panSlope;
      if (s >= N.slopeMin - 1e-9 && s <= N.slopeMax + 1e-9) return { status: 'pass' };
      return { status: 'fail', values: { measured: s, min: N.slopeMin, max: N.slopeMax } };
    },
  }),
  // P-046: a liner or membrane the check text lists.
  rule({
    id: 'P-046',
    type: 'needs_data',
    section: 'P2709.2',
    url: CH27,
    appliesTo: ['tile_shower'],
    test: (o) => oneOf(o, 'waterproofing', LINERS),
  }),
  each('P-047', 'P2709.2', CH27, ['tile_shower'], () => true),
  each('P-048', 'P2709.3', CH27, ['tile_shower'], () => true),
  each('P-049', 'P2709.4', CH27, ['tile_shower'], () => true),
  // P-050 (Settled row 3): a tub with a shower head reads its wall finish material and height (R3-062's fields);
  // tile and prefab showers pass by their type, so the rule does not run on them.
  rule({
    id: 'P-050',
    type: 'automatic',
    section: 'P2710.1',
    url: CH27,
    appliesTo: ['fixture'],
    when: isTubWithShower,
    test: (o) => {
      if (textOf(codeValue(o, 'shower_finish_material')) === null) return missing('shower_finish_material');
      const h = numberOf(codeValue(o, 'shower_finish_height'));
      if (h === null) return missing('shower_finish_height');
      return atLeast(h, N.wallFinish, { measure: 'wall_finish' });
    },
  }),
  each('P-051', 'P2711.3', CH27, ['fixture'], isFixtureOf(new Set(['lavatory']))),
  // P-052: at most 1.6 gallons per flush.
  rule({
    id: 'P-052',
    type: 'needs_data',
    section: 'P2712.1',
    url: CH27,
    appliesTo: ['fixture'],
    when: isFixtureOf(new Set(['toilet'])),
    test: (o) => {
      const gpf = numberOf(codeValue(o, 'gallons_per_flush'));
      if (gpf === null) return missing('gallons_per_flush');
      return gpf <= N.gallonsPerFlush + 1e-9
        ? { status: 'pass' }
        : { status: 'fail', values: { measured: gpf, max: N.gallonsPerFlush } };
    },
  }),
];

/** The FBC-R plumbing rule set P-001 to P-052 for each edition given. */
export function plumbingRuleSets1(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'FBC-R', edition, rules: PLUMBING_1_RULES }));
}
