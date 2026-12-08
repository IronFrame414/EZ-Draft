// EZD-616 (phase-06 EZD-616; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-616.md):
// Florida Building Code, Residential, Chapter 3, catalog rules R3-079 to R3-112 (vault/spec/code-rules.json): 18
// Automatic, 9 Needs data and 7 Reminders. Escape openings (R3-080 to R3-088), the egress path and egress door
// (R3-089, R3-090), exterior door landings and thresholds (R3-091 to R3-093) and hallway width (R3-095) run; stairs
// and handrails (R3-094, R3-096 to R3-109) run since EZD-646 (./stair-rules.ts); guards, ramps, lofts, decks and
// vehicle lifts cannot be drawn yet, so those rules are registered and
// never run (Settled rows "Rules on things the model cannot draw" and "Reminder triggers"; ./not-checked/
// fbc-residential-ch3-3.ts lists them). One rule set per edition: the 8th (section_now) and the 9th (section_next); a
// rule with no 8th Edition section (R3-079) is registered for the 9th only. Every rule starts not yet verified (R19).
// The catalog is never imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and
// fbc-residential-ch3c-rules.test.ts compares the two.
//
// Built the way EZD-611b and EZD-611c built R3-001 to R3-078 (whose helpers this file reuses): a value not set is
// never a pass and is named in the words of its field, on the object that holds it.
import type { CodeRule, ModelObject, Point, RuleContext, RuleSet, RuleTrigger, RuleType } from '@ezdraft/geometry';
import { newEvChargerRooms } from '@ezdraft/geometry/code-check/rules/nec-422-820-2';
import type { CodeEdition } from '../code-edition/editions';
import {
  FBC_R_CODE,
  NEVER,
  NEVER_TESTED,
  PASS,
  fail,
  isDoor,
  isWindow,
  ix,
  located,
  missing,
  missingAt,
  once,
  sameId,
  type Outcome,
  type RuleBody,
} from './fbc-residential-ch3-rules';
import { leastRoomDimension } from './fbc-residential-ch3b-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  isAnchorRoom,
  isDemo,
  isNew,
  isRoomTypeKnown,
  projectValue,
  roomTypeOf,
  type ModelIndex,
  type OpeningObject,
  type RoomObject,
} from './model-index';
import { NOT_CHECKED } from './not-checked/fbc-residential-ch3-3';
import { GUARD_RAMP_LOFT_BODIES } from './guard-ramp-loft-rules';
import { STAIR_BODIES, anyLiveStair } from './stair-rules';
import { windowFaces } from './porch-sunroom-foyer-rules';

const URL_8 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-3-building-planning';
const URL_9 = 'https://codes.iccsafe.org/content/FLRC2026V1.0/chapter-3-building-planning';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string | null; next: string; url: string };
const m = (type: RuleType, trigger: RuleTrigger, now: string | null, next: string, url = URL_8): Meta => ({
  type,
  trigger,
  now,
  next,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url). R3-079 has no 8th Edition section.
export const FBC_R_CH3_3_META: Readonly<Record<string, Meta>> = {
  'R3-079': m('reminder', 'new_work', null, 'R309.6, R309.7', URL_9),
  'R3-080': m('automatic', 'change_of_use', 'R310.1', 'R310.1'),
  'R3-081': m('reminder', 'new_work', 'R310.1.1', 'R310.1.1'),
  'R3-082': m('automatic', 'change_of_use', 'R310.2.1', 'R310.2.1'),
  'R3-083': m('automatic', 'change_of_use', 'R310.2.2', 'R310.2.2'),
  'R3-084': m('automatic', 'change_of_use', 'R310.2.3', 'R310.2.3'),
  'R3-085': m('reminder', 'new_work', 'R310.2.5', 'R310.2.5'),
  'R3-086': m('needs_data', 'new_work', 'R310.2.6', 'R310.2.6'),
  'R3-087': m('automatic', 'change_of_use', 'R310.3', 'R310.3'),
  'R3-088': m('reminder', 'new_work', 'R310.4', 'R310.4'),
  'R3-089': m('automatic', 'whole_dwelling', 'R311.1', 'R311.1'),
  'R3-090': m('automatic', 'whole_dwelling', 'R311.2', 'R311.2'),
  'R3-091': m('needs_data', 'new_work', 'R311.3', 'R311.3'),
  'R3-092': m('needs_data', 'new_work', 'R311.3.1', 'R311.3.1'),
  'R3-093': m('needs_data', 'new_work', 'R311.3.2', 'R311.3.2'),
  'R3-094': m('automatic', 'change_of_use', 'R311.4', 'R311.4'),
  'R3-095': m('automatic', 'new_work', 'R311.6', 'R311.6'),
  'R3-096': m('automatic', 'new_work', 'R311.7.1', 'R311.7.1'),
  'R3-097': m('automatic', 'new_work', 'R311.7.2', 'R311.7.2'),
  'R3-098': m('automatic', 'new_work', 'R311.7.3', 'R311.7.3'),
  'R3-099': m('automatic', 'new_work', 'R311.7.5.1', 'R311.7.5.1'),
  'R3-100': m('automatic', 'new_work', 'R311.7.5.2', 'R311.7.5.2'),
  'R3-101': m('automatic', 'new_work', 'R311.7.5.2.1', 'R311.7.5.2.1'),
  'R3-102': m('needs_data', 'new_work', 'R311.7.5.3', 'R311.7.5.3'),
  'R3-103': m('automatic', 'new_work', 'R311.7.6', 'R311.7.6'),
  'R3-104': m('reminder', 'new_work', 'R311.7.7', 'R311.7.7'),
  'R3-105': m('automatic', 'new_work', 'R311.7.8', 'R311.7.8'),
  'R3-106': m('needs_data', 'new_work', 'R311.7.8.1', 'R311.7.8.1'),
  'R3-107': m('reminder', 'new_work', 'R311.7.8.2', 'R311.7.8.2'),
  'R3-108': m('needs_data', 'new_work', 'R311.7.8.3', 'R311.7.8.3'),
  'R3-109': m('automatic', 'new_work', 'R311.7.10.1', 'R311.7.10.1'),
  'R3-110': m('reminder', 'new_work', 'R311.7.11', 'R311.7.11, R311.7.12'),
  'R3-111': m('needs_data', 'new_work', 'R311.8', 'R311.8'),
  'R3-112': m('needs_data', 'new_work', 'R312.1.1', 'R312.1.1'),
};

export const FBC_R_CH3_3_NOT_CHECKED: readonly string[] = NOT_CHECKED.ruleIds;

// The values a rule names when it cannot check: the inspector's own field words (en catalog
// office.code_object.field.*). Room type is the room's own type; Door is R3-089's "No door drawn in {room}" (the
// results panel words it so).
export const FBC_R_CH3_3_NEED = {
  roomType: 'Room type',
  door: 'Door',
  windowFaces: 'Window faces',
  netClearOpening: 'Net clear opening',
  gradeFloorOpening: 'Grade-floor opening',
  netClearHeight: 'Net clear opening height',
  netClearWidth: 'Net clear opening width',
  clearWidth: 'Clear width',
  clearHeight: 'Clear height',
  requiredEgressDoor: 'Required egress door',
  replacement: 'Replacement in existing opening',
  oldWindowType: 'Old window type',
  windowType: 'Window type',
  landingWidth: 'Exterior landing width',
  landingDepth: 'Exterior landing depth',
  thresholdInterior: 'Threshold height above interior floor',
  thresholdExterior: 'Threshold height above exterior landing',
} as const;
const NEED = FBC_R_CH3_3_NEED;

// Numbers from the catalog's check text (inches unless named otherwise).
export const FBC_R_CH3_3_NUMBERS = {
  escapeSqFt: 5.7, // R3-082, R3-087: net clear opening at least 5.7 sq ft ...
  gradeFloorSqFt: 5.0, // ... 5.0 sq ft for grade-floor openings
  escapeHeight: 24, // R3-083: net clear height at least 24 in. ...
  escapeWidth: 20, // ... and net clear width at least 20 in.
  escapeSill: 44, // R3-084: bottom of the clear opening not more than 44 in. above the floor
  egressWidth: 32, // R3-090: clear width at least 32 in. ...
  egressHeight: 78, // ... and clear height at least 78 in.
  landingDepth: 36, // R3-091: at least 36 in. in the direction of travel (and at least as wide as the door)
  egressThresholdInterior: 1.5, // R3-092: interior floor not more than 1-1/2 in. below the top of the threshold ...
  thresholdExterior: 7.75, // R3-092, R3-093: exterior landing up to 7-3/4 in. below the top of the threshold
  hallwayWidth: 36, // R3-095: clear width at least 36 in.
} as const;
const N = FBC_R_CH3_3_NUMBERS;

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;
const SQ_IN = 144;
const r16 = (n: number) => Math.round(n * 16) / 16;
const r2 = (n: number) => Math.round(n * 100) / 100;

const isRoom = (o: ModelObject): o is RoomObject => o.type === 'room';
// A room's outline and floor, read defensively: a stored room the schema has not checked may lack them.
const ringOf = (r: RoomObject): readonly Point[] => {
  const ring = (r.data as { geometry?: { boundary?: unknown } }).geometry?.boundary;
  return Array.isArray(ring) ? (ring as Point[]) : [];
};
const levelOf = (r: RoomObject): string => {
  const level = (r.data as { level?: unknown }).level;
  return typeof level === 'string' ? lower(level) : '';
};
const isGarage = (r: RoomObject) => roomTypeOf(r) === 'garage';
const isBedroom = (r: RoomObject) => roomTypeOf(r) === 'bedroom';

// ---------------------------------------------------------------------------------------------------------------
// Escape openings (R3-080 to R3-088).

// Settled row "R3-080, 082, 083, 084, 087 run only on the change-of-use trigger": a Bedroom when the project's change
// of use is yes, or a New Bedroom.
const escapeBedroom = (o: ModelObject, ctx: RuleContext): o is RoomObject =>
  isRoom(o) && !isDemo(o) && isBedroom(o) && (isNew(o) || projectValue(ctx, 'change_of_use') === true);

// The window does not open (fixed) or opens onto an enclosed porch or sunroom: it is no escape opening (catalog R3-080
// note). Window faces not set is asked only when no other opening of the room serves.
const NOT_OPEN_AIR = ['enclosed_porch', 'sunroom'];
// EZD-670: what the window faces as R3-047 reads it (from a Porch or lanai or Sunroom room along its wall, else typed).
const isClosedWindow = (w: OpeningObject, ctx: RuleContext) =>
  codeText(w, 'window_type') === 'fixed' || NOT_OPEN_AIR.includes(windowFaces(w, ctx) ?? '');

const exteriorOf = (room: RoomObject, ctx: RuleContext) => ix(ctx).exteriorOpeningsOf(room);
// The room's windows that may be its escape opening.
const escapeWindows = (room: RoomObject, ctx: RuleContext) =>
  exteriorOf(room, ctx).filter((o) => isWindow(o) && !isClosedWindow(o, ctx));
const exteriorDoors = (room: RoomObject, ctx: RuleContext) => exteriorOf(room, ctx).filter((o) => isDoor(o));

// R3-080: at least one operable escape opening (a window or door) opening directly outdoors.
function escapeOpening(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  if (exteriorDoors(room, ctx).length > 0) return PASS;
  const windows = escapeWindows(room, ctx);
  if (windows.some((w) => windowFaces(w, ctx) !== undefined)) return PASS;
  const unknown = windows[0];
  return unknown === undefined ? fail() : missingAt(NEED.windowFaces, unknown);
}

// One opening's answer to a rule: passes, fails with these values, or needs a value.
type Answer = 'pass' | { fail: Record<string, string | number | boolean> } | { need: string };

// The room passes when any one of its openings passes (the code asks for one escape opening that meets the rule); it
// is asked for a value on the first opening that lacks one when none passes; it fails only when every opening fails.
function anyOpening(
  openings: readonly OpeningObject[],
  answer: (o: OpeningObject) => Answer,
): Outcome {
  if (openings.length === 0) return PASS;
  const answers = openings.map((o) => [o, answer(o)] as const);
  if (answers.some(([, a]) => a === 'pass')) return PASS;
  const asked = answers.find(([, a]) => typeof a === 'object' && 'need' in a);
  if (asked !== undefined) return missingAt((asked[1] as { need: string }).need, asked[0]);
  return fail((answers[0]?.[1] as { fail: Record<string, string | number | boolean> }).fail);
}

// R3-082: net clear opening at least 5.7 sq ft; 5.0 at a grade-floor opening. Whether the window is a grade-floor
// opening is asked only when its opening lies between the two.
function netClearArea(w: OpeningObject): Answer {
  const area = codeNumber(w, 'net_clear_opening');
  if (area === undefined) return { need: NEED.netClearOpening };
  if (area >= N.escapeSqFt - tol) return 'pass';
  if (area >= N.gradeFloorSqFt - tol) {
    const grade = codeYesNo(w, 'grade_floor_opening');
    if (grade === undefined) return { need: NEED.gradeFloorOpening };
    if (grade) return 'pass';
  }
  return { fail: { netClearSqFt: area, requiredSqFt: N.escapeSqFt } };
}

// R3-083: net clear height at least 24 in. and net clear width at least 20 in.
function clearHeightWidth(w: OpeningObject): Answer {
  const h = codeNumber(w, 'net_clear_height');
  if (h === undefined) return { need: NEED.netClearHeight };
  if (h < N.escapeHeight - tol) return { fail: { measure: 'height', measured: h, required: N.escapeHeight } };
  const wd = codeNumber(w, 'net_clear_width');
  if (wd === undefined) return { need: NEED.netClearWidth };
  if (wd < N.escapeWidth - tol) return { fail: { measure: 'width', measured: wd, required: N.escapeWidth } };
  return 'pass';
}

// R3-084: the bottom of the clear opening (the window's sill height) not more than 44 in. above the floor.
const sillHeight = (w: OpeningObject): Answer =>
  w.data.attributes.sillHeight > N.escapeSill + tol
    ? { fail: { measured: w.data.attributes.sillHeight, required: N.escapeSill } }
    : 'pass';

// R3-087: a door serving as the escape opening gives the net clear opening of R310.2.1 (5.7 sq ft): its clear width
// times its clear height. Every drawn door is side-hinged (opening.ts: a door always has a swing).
function doorClearArea(d: OpeningObject): Answer {
  const w = codeNumber(d, 'clear_width');
  if (w === undefined) return { need: NEED.clearWidth };
  const h = codeNumber(d, 'clear_height');
  if (h === undefined) return { need: NEED.clearHeight };
  const area = (w * h) / SQ_IN;
  return area >= N.escapeSqFt - tol ? 'pass' : { fail: { netClearSqFt: r2(area), requiredSqFt: N.escapeSqFt } };
}

const windowRule = (answer: (w: OpeningObject) => Answer) => (o: ModelObject, ctx: RuleContext): Outcome =>
  anyOpening(escapeWindows(o as RoomObject, ctx), answer);

// R3-087 runs for a bedroom whose escape opening must be a door: it has an outdoor door and no window that may serve.
const doorEscapeRoom = (o: ModelObject, ctx: RuleContext) =>
  escapeBedroom(o, ctx) && escapeWindows(o, ctx).length === 0 && exteriorDoors(o, ctx).length > 0;

// R3-086: a New window of a bedroom that replaces one in the same opening keeps the exemption when its operating style
// is the old one's. A changed style may give less opening area: it warns, and the user accepts it with a note when the
// new style gives equal or greater area. Under a change of use the exemption does not apply (R3-082 to R3-084 run).
const replacementApplies = (o: ModelObject, ctx: RuleContext) =>
  isWindow(o) &&
  isNew(o) &&
  projectValue(ctx, 'change_of_use') !== true &&
  ix(ctx).isExteriorOpening(o) &&
  ix(ctx).roomsOfOpening(o).some(isBedroom);

function replacementWindow(o: ModelObject): Outcome {
  const replacement = codeYesNo(o, 'replacement_in_existing_opening');
  if (replacement === undefined) return missing(NEED.replacement);
  if (!replacement) return PASS;
  const oldType = codeText(o, 'old_window_type');
  if (oldType === undefined) return missing(NEED.oldWindowType);
  const newType = codeText(o, 'window_type');
  if (newType === undefined) return missing(NEED.windowType);
  return oldType === newType ? PASS : fail({ oldType, newType });
}

// ---------------------------------------------------------------------------------------------------------------
// Egress door and egress path (R3-089 to R3-093).

const liveDoors = (index: ModelIndex) =>
  index.model.objects.filter((o): o is OpeningObject => isDoor(o) && !isDemo(o));
const ticked = (o: ModelObject) => codeYesNo(o, 'required_egress_door') === true;
// An outdoor door of a room that is not a garage.
const isHouseExteriorDoor = (d: OpeningObject, index: ModelIndex) =>
  index.isExteriorOpening(d) && index.roomsOfOpening(d).some((r) => !isGarage(r));

// The required egress door: the doors ticked Required egress door; with none ticked, any outdoor door of a room that is
// not a garage may be it (Settled row "Values that Automatic rules read").
const EGRESS = new WeakMap<object, OpeningObject[]>();
function egressDoors(index: ModelIndex): OpeningObject[] {
  const cached = EGRESS.get(index.model);
  if (cached) return cached;
  const doors = liveDoors(index);
  const marked = doors.filter(ticked);
  const out = marked.length > 0 ? marked : doors.filter((d) => isHouseExteriorDoor(d, index));
  EGRESS.set(index.model, out);
  return out;
}
const isEgressDoor = (d: OpeningObject, index: ModelIndex) => egressDoors(index).some((x) => sameId(x, d));

// R3-090: at least one egress door with clear width 32 in. and clear height 78 in. (every drawn door is side-hinged).
// Reported on the first egress door, or on the anchor room when no door is the egress door.
function egressSubject(o: ModelObject, ctx: RuleContext): boolean {
  const index = ix(ctx);
  if (!index.scope.anyAltered) return false;
  const first = egressDoors(index)[0];
  return first === undefined ? isAnchorRoom(o, ctx) : sameId(first, o);
}

function egressDoorSize(_o: ModelObject, ctx: RuleContext): Outcome {
  const doors = egressDoors(ix(ctx));
  if (doors.length === 0) return missing(NEED.requiredEgressDoor);
  return anyOpening(doors, (d) => {
    const w = codeNumber(d, 'clear_width');
    if (w === undefined) return { need: NEED.clearWidth };
    if (w < N.egressWidth - tol) return { fail: { measure: 'width', measured: w, required: N.egressWidth } };
    const h = codeNumber(d, 'clear_height');
    if (h === undefined) return { need: NEED.clearHeight };
    if (h < N.egressHeight - tol) return { fail: { measure: 'height', measured: h, required: N.egressHeight } };
    return 'pass';
  });
}

// R3-089 (Settled row "R3-089 egress path"): rooms link through the doors on the walls they share, and rooms whose
// outlines meet with no wall between them are open to each other. Every room but a garage reaches an outdoor door of a
// room that is not a garage without passing through a garage. Rooms on a floor with no such door are not checked
// (stairs cannot be drawn yet, R3-094).
const TOUCH_IN = 1;
function outlinesMeet(a: RoomObject, b: RoomObject): boolean {
  if (levelOf(a) !== levelOf(b)) return false;
  const ra = ringOf(a);
  const rb = ringOf(b);
  for (let i = 0; i < ra.length; i++) {
    const p = ra[i] as Point;
    const q = ra[(i + 1) % ra.length] as Point;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len === 0) continue;
    const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    for (let j = 0; j < rb.length; j++) {
      const c = rb[j] as Point;
      const d = rb[(j + 1) % rb.length] as Point;
      const cross = (pt: Point) => Math.abs((pt.x - p.x) * u.y - (pt.y - p.y) * u.x);
      if (cross(c) > TOUCH_IN || cross(d) > TOUCH_IN) continue;
      const tc = (c.x - p.x) * u.x + (c.y - p.y) * u.y;
      const td = (d.x - p.x) * u.x + (d.y - p.y) * u.y;
      if (Math.min(len, Math.max(tc, td)) - Math.max(0, Math.min(tc, td)) > TOUCH_IN) return true;
    }
  }
  return false;
}

type EgressPath = { reached: Set<string>; checkedLevels: Set<string>; linked: Set<string> };
const PATHS = new WeakMap<object, EgressPath>();

function egressPath(index: ModelIndex): EgressPath {
  const cached = PATHS.get(index.model);
  if (cached) return cached;
  const rooms = index.rooms.filter((r) => !isDemo(r));
  const links = new Map<string, Set<string>>(rooms.map((r) => [lower(r.id), new Set<string>()]));
  const linked = new Set<string>();
  const link = (a: RoomObject, b: RoomObject) => {
    if (sameId(a, b)) return;
    links.get(lower(a.id))?.add(lower(b.id));
    links.get(lower(b.id))?.add(lower(a.id));
  };
  const exits = new Set<string>();
  for (const d of liveDoors(index)) {
    const rs = index.roomsOfOpening(d).filter((r) => !isDemo(r));
    for (const r of rs) linked.add(lower(r.id));
    for (const a of rs) for (const b of rs) link(a, b);
    if (isHouseExteriorDoor(d, index)) for (const r of rs) if (!isGarage(r)) exits.add(lower(r.id));
  }
  for (const a of rooms)
    for (const b of rooms)
      if (lower(a.id) < lower(b.id) && outlinesMeet(a, b)) {
        link(a, b);
        linked.add(lower(a.id));
        linked.add(lower(b.id));
      }
  const byId = new Map(rooms.map((r) => [lower(r.id), r]));
  const reached = new Set<string>(exits);
  const queue = [...exits];
  while (queue.length > 0) {
    const k = queue.shift() as string;
    for (const n of links.get(k) ?? []) {
      const r = byId.get(n);
      if (r === undefined || isGarage(r) || reached.has(n)) continue;
      reached.add(n);
      queue.push(n);
    }
  }
  const checkedLevels = new Set([...exits].map((k) => levelOf(byId.get(k) as RoomObject)));
  const path = { reached, checkedLevels, linked };
  PATHS.set(index.model, path);
  return path;
}

const egressPathApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isRoom(o) || isDemo(o) || isGarage(o)) return false;
  const index = ix(ctx);
  return index.scope.anyAltered && egressPath(index).checkedLevels.has(levelOf(o));
};

function egressPathTest(o: ModelObject, ctx: RuleContext): Outcome {
  const path = egressPath(ix(ctx));
  const k = lower(o.id);
  if (path.reached.has(k)) return PASS;
  return path.linked.has(k) ? fail() : missing(NEED.door);
}

// R3-091: each New outdoor door has a landing at least as wide as the door and at least 36 in. deep.
const newExteriorDoor = (o: ModelObject, ctx: RuleContext): o is OpeningObject =>
  isDoor(o) && isNew(o) && ix(ctx).isExteriorOpening(o);

function landing(o: ModelObject): Outcome {
  const door = o as OpeningObject;
  const w = codeNumber(o, 'landing_width');
  if (w === undefined) return missing(NEED.landingWidth);
  if (w < door.data.attributes.width - tol)
    return fail({ measure: 'width', measured: w, required: door.data.attributes.width });
  const d = codeNumber(o, 'landing_depth');
  if (d === undefined) return missing(NEED.landingDepth);
  return d < N.landingDepth - tol ? fail({ measure: 'depth', measured: d, required: N.landingDepth }) : PASS;
}

// R3-092: the egress door: interior floor not more than 1-1/2 in. and the exterior landing not more than 7-3/4 in.
// below the top of the threshold. R3-093: any other outdoor door: the exterior landing not more than 7-3/4 in. below.
function threshold(interior: boolean) {
  return (o: ModelObject): Outcome => {
    if (interior) {
      const i = codeNumber(o, 'threshold_height_interior');
      if (i === undefined) return missing(NEED.thresholdInterior);
      if (i > N.egressThresholdInterior + tol)
        return fail({ measure: 'interior', measured: i, required: N.egressThresholdInterior });
    }
    const e = codeNumber(o, 'threshold_height_exterior');
    if (e === undefined) return missing(NEED.thresholdExterior);
    return e > N.thresholdExterior + tol ? fail({ measure: 'exterior', measured: e, required: N.thresholdExterior }) : PASS;
  };
}

// R3-094 (EZD-646; Open row "R3-094 vertical egress"): on a change of use, a level with habitable rooms and no egress
// door, in a plan that has one on another level, is served by a stairway. Floors are not linked, so any live stair
// drawn serves it. Reported once per level, on its first habitable room.
const HABITABLE: readonly string[] = ['bedroom', 'living', 'kitchen'];
const FIRST_ON_LEVEL = new WeakMap<object, Map<string, string>>();
function verticalEgressApplies(o: ModelObject, ctx: RuleContext): boolean {
  if (!isRoom(o) || isDemo(o) || projectValue(ctx, 'change_of_use') !== true) return false;
  const index = ix(ctx);
  let firsts = FIRST_ON_LEVEL.get(index.model);
  if (firsts === undefined) {
    firsts = new Map();
    const levels = egressPath(index).checkedLevels;
    if (levels.size > 0)
      for (const r of index.rooms)
        if (!isDemo(r) && HABITABLE.includes(roomTypeOf(r) ?? '') && !levels.has(levelOf(r)) && !firsts.has(levelOf(r)))
          firsts.set(levelOf(r), lower(r.id));
    FIRST_ON_LEVEL.set(index.model, firsts);
  }
  return firsts.get(levelOf(o)) === lower(o.id);
}
const verticalEgress = (_o: ModelObject, ctx: RuleContext): Outcome =>
  anyLiveStair(ctx) ? PASS : fail({ measure: 'stairway' });

// ---------------------------------------------------------------------------------------------------------------
// Hallway width (R3-095, Settled row "R3-095 hallway clear width"): the narrowest distance between facing walls of a
// Hallway in the work, finished face to finished face (the room outline is on the walls' inside faces, Q-0559). A room
// in the work with no type is asked for its type only when it would fail as a hallway.
const hallwayApplies = (o: ModelObject, ctx: RuleContext) =>
  isRoom(o) &&
  ix(ctx).scope.isAltered(o) &&
  (roomTypeOf(o) === 'hallway' ||
    (!isRoomTypeKnown(o) && leastRoomDimension(ringOf(o)) < N.hallwayWidth - tol));

function hallwayWidth(o: ModelObject): Outcome {
  const room = o as RoomObject;
  const width = leastRoomDimension(ringOf(room));
  if (width >= N.hallwayWidth - tol) return PASS;
  if (!isRoomTypeKnown(room)) return missing(NEED.roomType);
  return fail({ measured: r16(width), required: N.hallwayWidth });
}

// ---------------------------------------------------------------------------------------------------------------
// Reminders (each reported once, on the first object that meets its trigger).

// R3-081: a New window or door opening outdoors from a bedroom.
const newBedroomEscape = (o: ModelObject, index: ModelIndex) =>
  o.type === 'opening' && isNew(o) && index.isExteriorOpening(o) && index.roomsOfOpening(o).some(isBedroom);

// R3-088: a shutter (storm shutters or panels) on a New outdoor opening of a bedroom or on a New egress door.
const shutteredEscape = (o: ModelObject, index: ModelIndex) =>
  o.type === 'opening' &&
  isNew(o) &&
  o.data.attributes.shutterType !== null &&
  (newBedroomEscape(o, index) || (isDoor(o) && isEgressDoor(o, index)));

// ---------------------------------------------------------------------------------------------------------------

// R3-079 (EZD-672, Q-0791; Settled "Parts not modeled and Reminder triggers"): its EV charging part, on a New EV
// charger in a Garage room (9th Edition only, as registered), its room read as the NEC device rules read it (a charger
// on the Garage's wall is in the Garage). The vehicle-lift part stays not placed.
const newChargerInGarage = (o: ModelObject, index: ModelIndex) =>
  newEvChargerRooms(index.model, o).some((r) => roomTypeOf(r) === 'garage');

const BODIES: Readonly<Record<string, RuleBody>> = {
  'R3-079': once('R3-079', ['device'], newChargerInGarage),
  'R3-080': located('R3-080', ['room', 'opening'], escapeBedroom, escapeOpening),
  'R3-081': once('R3-081', ['opening'], newBedroomEscape),
  'R3-082': located('R3-082', ['room', 'opening'], escapeBedroom, windowRule(netClearArea)),
  'R3-083': located('R3-083', ['room', 'opening'], escapeBedroom, windowRule(clearHeightWidth)),
  'R3-084': located('R3-084', ['room', 'opening'], escapeBedroom, windowRule(sillHeight)),
  'R3-085': NEVER,
  'R3-086': { appliesTo: ['opening'], when: replacementApplies, test: replacementWindow },
  'R3-087': located('R3-087', ['room', 'opening'], doorEscapeRoom, (o, ctx) =>
    anyOpening(exteriorDoors(o as RoomObject, ctx), doorClearArea),
  ),
  'R3-088': once('R3-088', ['opening'], shutteredEscape),
  'R3-089': { appliesTo: ['room'], when: egressPathApplies, test: egressPathTest },
  'R3-090': located('R3-090', ['room', 'opening'], egressSubject, egressDoorSize),
  'R3-091': { appliesTo: ['opening'], when: newExteriorDoor, test: landing },
  'R3-092': {
    appliesTo: ['opening'],
    when: (o, ctx) => newExteriorDoor(o, ctx) && isEgressDoor(o, ix(ctx)),
    test: threshold(true),
  },
  'R3-093': {
    appliesTo: ['opening'],
    when: (o, ctx) => newExteriorDoor(o, ctx) && !isEgressDoor(o, ix(ctx)),
    test: threshold(false),
  },
  'R3-094': { appliesTo: ['room'], when: verticalEgressApplies, test: verticalEgress },
  'R3-095': { appliesTo: ['room'], when: hallwayApplies, test: hallwayWidth },
  'R3-096': STAIR_BODIES['R3-096'] as RuleBody,
  'R3-097': STAIR_BODIES['R3-097'] as RuleBody,
  'R3-098': STAIR_BODIES['R3-098'] as RuleBody,
  'R3-099': STAIR_BODIES['R3-099'] as RuleBody,
  'R3-100': STAIR_BODIES['R3-100'] as RuleBody,
  'R3-101': STAIR_BODIES['R3-101'] as RuleBody,
  'R3-102': STAIR_BODIES['R3-102'] as RuleBody,
  'R3-103': STAIR_BODIES['R3-103'] as RuleBody,
  'R3-104': STAIR_BODIES['R3-104'] as RuleBody,
  'R3-105': STAIR_BODIES['R3-105'] as RuleBody,
  'R3-106': STAIR_BODIES['R3-106'] as RuleBody,
  'R3-107': STAIR_BODIES['R3-107'] as RuleBody,
  'R3-108': STAIR_BODIES['R3-108'] as RuleBody,
  'R3-109': STAIR_BODIES['R3-109'] as RuleBody,
  // EZD-648: the loft, ramp and guard rules (./guard-ramp-loft-rules.ts).
  'R3-110': GUARD_RAMP_LOFT_BODIES['R3-110'] as RuleBody,
  'R3-111': GUARD_RAMP_LOFT_BODIES['R3-111'] as RuleBody,
  'R3-112': GUARD_RAMP_LOFT_BODIES['R3-112'] as RuleBody,
};

// The 8th Edition is fbc8_nec2020 (section_now), the 9th fbc9_nec2023 (section_next).
export const FBC_R_CH3_3_RULES: readonly CodeRule[] = Object.entries(FBC_R_CH3_3_META).map(([id, meta]) => {
  const sections: Record<string, string> = { fbc9_nec2023: meta.next };
  if (meta.now !== null) sections.fbc8_nec2020 = meta.now;
  return {
    id,
    code: FBC_R_CODE,
    type: meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as RuleBody),
  };
});

/** The Chapter 3 (3 of 4) rule set for each edition given; a rule with no section in an edition is left out of it. */
export function fbcResidentialCh3cRuleSets(editions: readonly CodeEdition[]): RuleSet[] {
  return editions.map((edition) => ({
    code: FBC_R_CODE,
    edition,
    rules: FBC_R_CH3_3_RULES.filter((r) => r.sections[edition] !== undefined),
  }));
}
