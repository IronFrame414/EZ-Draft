// EZD-611b (phase-06 EZD-611b; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-611b.md):
// Florida Building Code, Residential, Chapter 3, catalog rules R3-001 to R3-045 (vault/spec/code-rules.json): 8
// Automatic and 16 Needs data rules, each with its test and the numbers of the catalog's check text, and 21 Reminders,
// each with the trigger that makes it appear. One rule set per edition: the 8th Edition (FBC 2023, section_now) and
// the 9th (FBC 2026, section_next); a rule with no 8th Edition section (R3-014, R3-036) is registered for the 9th only
// (assumptions EZD-611a). Every rule starts not yet verified (R19). The catalog is never imported at run time (CLAUDE.md
// rule 11): the metadata below is copied from it, and fbc-residential-ch3-rules.test.ts compares the two.
//
// A rule that cannot check for want of a value names it in the words of its inspector or project field (EZD-612 shows
// "{need} not set in {object}"), and reports it on the object that holds the field: a wall's value on the wall, a
// room's on the room, a window's on the window, a project value once on the anchor room (`located` below). A value
// not set is never a pass (09c; AC-EZD-611b-2). Rules whose object cannot be drawn yet, and Reminders whose trigger is not in the model,
// never run (Settled rows 5 and 6); FBC_R_CH3_NOT_CHECKED lists them.
import type { CodeRule, ModelObject, RuleContext, RuleOutcome, RuleSet, RuleTrigger, RuleType } from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import type { CodeEdition } from '../code-edition/editions';
import {
  HABITABLE_ROOM_TYPES,
  codeNumber,
  codeText,
  codeYesNo,
  firstMatch,
  floorAreaSqFt,
  isAnchorRoom,
  isDemo,
  isNew,
  isRoomTypeKnown,
  kindOf,
  leftNormal,
  modelIndex,
  projectValue,
  roomTypeOf,
  type ModelIndex,
  type OpeningObject,
  type RoomObject,
  type WallObject,
} from './model-index';
import { FBC_R_CH3_NOT_CHECKED } from './not-checked';
import { enclosedPorchOrSunroom } from './porch-sunroom-foyer-rules';
import { FIREBLOCKING_BODY, STAIR_LIGHTING_BODY, UNDER_STAIR_BODY, firstNewStair } from './stair-rules';
import { isNewSkylight, isSkylight, skylightWindLoad } from './skylight-rules';
import { garageDoorGlazing, garageDoorWindValues, isGarageDoor, isNewGarageDoor } from './garage-door-rules';

export const FBC_R_CODE = 'FBC-R';

const URL_8 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-3-building-planning';
const URL_9 = 'https://codes.iccsafe.org/content/FLRC2026V1.0/chapter-3-building-planning';

type Meta = {
  type: RuleType;
  trigger: RuleTrigger;
  // section_now (8th Edition) and section_next (9th Edition); null when the 8th has none.
  now: string | null;
  next: string;
  url: string;
};
const m = (type: RuleType, trigger: RuleTrigger, now: string | null, next: string, url = URL_8): Meta => ({
  type,
  trigger,
  now,
  next,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url).
export const FBC_R_CH3_META: Readonly<Record<string, Meta>> = {
  'R3-001': m('reminder', 'new_work', 'R301.1.3', 'R301.1.3'),
  'R3-002': m('needs_data', 'new_work', 'R301.2.1', 'R301.2.1'),
  'R3-003': m('needs_data', 'new_work', 'R301.2.1.2', 'R301.2.1.2'),
  'R3-004': m('needs_data', 'new_work', 'R301.2.1.2', 'R301.2.1.2'),
  'R3-005': m('reminder', 'new_work', 'R301.2.1.2', 'R301.2.1.2'),
  'R3-006': m('reminder', 'new_work', 'R301.2.1.2', 'R301.2.1.2'),
  'R3-007': m('needs_data', 'whole_dwelling', 'R301.2.4', 'R301.2.4'),
  'R3-008': m('needs_data', 'new_work', 'R301.2.5', 'R301.2.5'),
  'R3-009': m('reminder', 'change_of_use', 'R301.5', 'R301.5'),
  'R3-010': m('reminder', 'new_work', 'R301.7', 'R301.7'),
  'R3-011': m('needs_data', 'new_work', 'R302.1', 'R302.1'),
  'R3-012': m('needs_data', 'new_work', 'R302.2', 'R302.2'),
  'R3-013': m('needs_data', 'new_work', 'R302.3', 'R302.3'),
  'R3-014': m('needs_data', 'new_work', null, 'R302.3.2', URL_9),
  'R3-015': m('reminder', 'new_work', 'R302.4.1', 'R302.4.1'),
  'R3-016': m('needs_data', 'new_work', 'R302.4.2', 'R302.4.2'),
  'R3-017': m('automatic', 'new_work', 'R302.5.1', 'R302.5.1'),
  'R3-018': m('needs_data', 'new_work', 'R302.5.1', 'R302.5.1'),
  'R3-019': m('automatic', 'new_work', 'R302.5.2', 'R302.5.2'),
  'R3-020': m('reminder', 'new_work', 'R302.5.2', 'R302.5.2'),
  'R3-021': m('reminder', 'new_work', 'R302.5.3', 'R302.5.3'),
  'R3-022': m('automatic', 'new_work', 'R302.6', 'R302.6'),
  'R3-023': m('needs_data', 'new_work', 'R302.6', 'R302.6'),
  'R3-024': m('reminder', 'new_work', 'R302.6', 'R302.6'),
  'R3-025': m('needs_data', 'new_work', 'R302.7', 'R302.7'),
  'R3-026': m('needs_data', 'new_work', 'R302.9', 'R302.9'),
  'R3-027': m('reminder', 'new_work', 'R302.10', 'R302.10'),
  'R3-028': m('reminder', 'new_work', 'R302.11', 'R302.11'),
  'R3-029': m('reminder', 'new_work', 'R302.11', 'R302.11'),
  'R3-030': m('reminder', 'new_work', 'R302.11', 'R302.11'),
  'R3-031': m('reminder', 'new_work', 'R302.11', 'R302.11'),
  'R3-032': m('reminder', 'new_work', 'R302.11.1', 'R302.11.1'),
  'R3-033': m('needs_data', 'new_work', 'R302.12', 'R302.12'),
  'R3-034': m('reminder', 'new_work', 'R302.13', 'R302.13'),
  'R3-035': m('needs_data', 'new_work', 'R302.14', 'R302.14'),
  'R3-036': m('reminder', 'new_work', null, 'R302.15', URL_9),
  'R3-037': m('automatic', 'new_work', 'R303.1', 'R303.1.1'),
  'R3-038': m('automatic', 'new_work', 'R303.1', 'R303.1.2'),
  'R3-039': m('automatic', 'new_work', 'R303.2', 'R303.2'),
  'R3-040': m('automatic', 'new_work', 'R303.3', 'R303.3'),
  'R3-041': m('reminder', 'new_dwellings_only', 'R303.4', 'R303.4'),
  'R3-042': m('reminder', 'new_work', 'R303.5.1', 'R303.5.1'),
  'R3-043': m('reminder', 'new_work', 'R303.5.2', 'R303.5.2'),
  'R3-044': m('reminder', 'new_work', 'R303.6', 'R303.6'),
  'R3-045': m('automatic', 'new_work', 'R303.7', 'R303.7'),
};

// Settled rows 5 and 6: registered, never run. R3-004 (garage door) asks about an object the model cannot draw (phase
// 57, Q-0789; R3-025, R3-030 and R3-045 run on the stair since EZD-646); the Reminders' triggers are not in the model (R3-005
// plywood panels are not a shutter type; R3-041 is for new dwellings only).
export { FBC_R_CH3_NOT_CHECKED };

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_R_CH3_NEED = {
  roomType: 'Room type',
  glazedArea: 'Glazed area',
  openableArea: 'Openable area',
  ceilingBoard: 'Ceiling board',
  designPressureRating: 'Rated design pressure',
  requiredDesignPressure: 'Required design pressure',
  windBorneDebris: 'Wind-borne debris region',
  floodZone: 'Flood zone',
  renovationCost: 'Renovation cost',
  assessedValue: 'Assessed structure value',
  seawardOfCccl: 'Seaward of the coastal construction control line',
  fireSeparationDistance: 'Fire separation distance',
  ratedSeparation: 'Rated separation wall',
  assemblyRating: 'Assembly rating',
  sharedAccessoryRoom: 'Shared accessory room',
  doorConstruction: 'Door construction',
  roomAboveGarage: 'Habitable room above the garage',
  flameSpreadIndex: 'Flame spread index',
  smokeDevelopedIndex: 'Smoke-developed index',
  floorAbove: 'Floor above',
  concealedSpaceArea: 'Concealed space above dropped ceiling',
  ceilingInsulated: 'Ceiling is insulated',
  icRated: 'IC-rated',
  airtight: 'Airtight (2.0 cfm label)',
  hoodType: 'Hood type',
  wholeHouseVentilation: 'Whole-house ventilation fan',
  vult: 'Ultimate design wind speed (Vult)',
  exposureCategory: 'Exposure category',
  meanRoofHeight: 'Mean roof height',
  wallZone: 'Wall wind zone',
  productApproval: 'Product approval or NOA number',
  county: 'County',
  baseFloodElevation: 'Base flood elevation',
  dwellingType: 'Dwelling type',
  atticPresent: 'Attic at least 30 in. high over 30 sq ft',
  ceilingBoardThickness: 'Ceiling board thickness',
} as const;
const NEED = FBC_R_CH3_NEED;

export type RuleBody = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;

// What a rule answers for one object it checks (its subject). A missing value may name the object that holds the
// field (`at`): the result is then listed on that object, once, and the subject itself gives none.
export type Outcome = RuleOutcome | { status: 'missing'; need: string; at: ModelObject };

export const PASS: RuleOutcome = { status: 'pass' };
export const missing = (need: string): RuleOutcome => ({ status: 'missing', need });
export const missingAt = (need: string, at: ModelObject | undefined): Outcome =>
  at === undefined ? missing(need) : { status: 'missing', need, at };
export const fail = (values?: Record<string, string | number | boolean>): RuleOutcome =>
  values === undefined ? { status: 'fail' } : { status: 'fail', values };

// Numbers from the catalog's check text.
const LIGHT_SHARE = 0.08; // R3-037: glazing at least 8 percent of the floor area
const VENT_SHARE = 0.04; // R3-038: openable area at least 4 percent of the floor area
const BORROWED_SHARE = 0.1; // R3-039: opening at least one-tenth of the interior room's floor area ...
const BORROWED_MIN_SQ_FT = 25; // ... and at least 25 sq ft
const BATH_GLAZING_SQ_FT = 3; // R3-040: at least 3 sq ft of glazing, half of it openable
const GARAGE_GYPSUM_IN = 0.5; // R3-022: not less than 1/2 in. gypsum board on the garage side
const LOT_LINE_FT = 3; // R3-011: no openings less than 3 ft from the lot line
const SUBSTANTIAL_SHARE = 0.5; // R3-007: cost of work 50 percent of the market value of the structure
const BOX_SPACING_IN = 24; // R3-016: boxes on opposite sides at least 24 in. apart horizontally
const FLAME_SPREAD_MAX = 200; // R3-026: flame spread index 200 max ...
const SMOKE_DEVELOPED_MAX = 450; // ... and smoke-developed index 450 max
const DRAFTSTOP_SQ_FT = 1000; // R3-033: no concealed area over 1,000 sq ft
const FIVE_EIGHTHS_IN = 0.625; // R3-023: not less than 5/8 in. Type X gypsum board

const lower = (id: string) => id.toLowerCase();
export const sameId = (a: ModelObject, b: ModelObject) => lower(a.id) === lower(b.id);
export const roundTo = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
export const ix = (ctx: RuleContext) => modelIndex(ctx.model);
export const hasType = (rooms: readonly RoomObject[], type: string) => rooms.some((r) => roomTypeOf(r) === type);

export const isWindow = (o: ModelObject): o is OpeningObject => o.type === 'opening' && kindOf(o) === 'window';
export const isDoor = (o: ModelObject): o is OpeningObject => o.type === 'opening' && kindOf(o) === 'door';

// A project value that is not set is reported once, on the anchor room (the project's fields have no object of their
// own); with no room drawn, on the subject.
export const projectMissing = (ctx: RuleContext, need: string): Outcome => missingAt(need, ix(ctx).anchorRoom);
export const projectNumber = (ctx: RuleContext, key: string): number | undefined => {
  const v = projectValue(ctx, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};
export const projectText = (ctx: RuleContext, key: string): string | undefined => {
  const v = projectValue(ctx, key);
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
};
export const projectYesNo = (ctx: RuleContext, key: string): boolean | undefined => {
  const v = projectValue(ctx, key);
  return typeof v === 'boolean' ? v : undefined;
};

// ---------------------------------------------------------------------------------------------------------------
// A rule whose missing values are listed on the object that holds the field.
//
// The rule's subjects (the objects `applies` holds for, demolished ones left out) are worked out once per check run.
// A subject's own answer is listed on it. A missing value that names another object is listed there instead, once
// however many subjects lack it (one line per wall for R3-011, per room for R3-035, one for a project value), and the
// subject gives no result. `appliesTo` names the subjects' types and the types of the objects a value may be on.
const TABLES = new WeakMap<RuleContext, Map<string, Map<string, RuleOutcome>>>();

export function located(
  id: string,
  appliesTo: CodeRule['appliesTo'],
  applies: (o: ModelObject, ctx: RuleContext) => boolean,
  evaluate: (o: ModelObject, ctx: RuleContext) => Outcome,
): RuleBody {
  const table = (ctx: RuleContext): Map<string, RuleOutcome> => {
    let byRule = TABLES.get(ctx);
    if (byRule === undefined) {
      byRule = new Map();
      TABLES.set(ctx, byRule);
    }
    let t = byRule.get(id);
    if (t !== undefined) return t;
    t = new Map();
    // Set before the subjects are worked out, so a rule that reads another object's answer cannot loop.
    byRule.set(id, t);
    const moved = new Map<string, RuleOutcome>();
    for (const o of ctx.model.objects) {
      if (isDemo(o) || !applies(o, ctx)) continue;
      const r = evaluate(o, ctx);
      if (r.status === 'missing' && 'at' in r && !sameId(r.at, o)) {
        if (!moved.has(lower(r.at.id))) moved.set(lower(r.at.id), missing(r.need));
      } else {
        t.set(lower(o.id), r.status === 'missing' ? missing(r.need) : r);
      }
    }
    // A subject's own warning or missing value stays; a value another subject lacks is listed where it has none.
    for (const [k, r] of moved) if ((t.get(k) ?? PASS).status === 'pass') t.set(k, r);
    return t;
  };
  return {
    appliesTo,
    when: (o, ctx) => table(ctx).has(lower(o.id)),
    test: (o, ctx) => table(ctx).get(lower(o.id)) ?? PASS,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Garage separation (R3-017 to R3-023).

// The garage's side of a wall between a garage and another drawn room: a garage on one side and a non-garage room on the
// other side along the same stretch (walls are not split at tees, so the rooms are taken by side and stretch); or null.
const garageSideOf = (wall: WallObject, index: ModelIndex): 'left' | 'right' | null => {
  const borders = index.bordersOf(wall);
  for (const g of borders) {
    if (roomTypeOf(g.room) !== 'garage') continue;
    const across = borders.some(
      (b) => b.side !== g.side && roomTypeOf(b.room) !== 'garage' && Math.min(b.to, g.to) > Math.max(b.from, g.from),
    );
    if (across) return g.side;
  }
  return null;
};

// The rooms an opening between a garage and another drawn room opens into (R3-017, R3-018), taken at the opening's
// position on its host wall; null for any other opening.
const garageOpeningRooms = (o: ModelObject, index: ModelIndex): RoomObject[] | null => {
  if (o.type !== 'opening') return null;
  const rooms = index.roomsOfOpening(o);
  return hasType(rooms, 'garage') && rooms.some((r) => roomTypeOf(r) !== 'garage') ? rooms : null;
};

// R3-017: no opening from a garage directly into a room used for sleeping. A room on the other side whose type is not
// known (none, or Other: Q-0762) cannot be told from a bedroom: Room type not set, on that room.
function garageToBedroom(o: ModelObject, ctx: RuleContext): Outcome {
  const rooms = garageOpeningRooms(o, ix(ctx)) ?? [];
  if (hasType(rooms, 'bedroom')) return fail();
  const unknown = rooms.find((r) => !isRoomTypeKnown(r));
  return unknown === undefined ? PASS : missingAt(NEED.roomType, unknown);
}

// R3-018: solid wood, solid- or honeycomb-core steel, or a 20-minute rated door; a hollow-core door fails.
function garageDoor(o: ModelObject): RuleOutcome {
  const construction = codeText(o, 'door_construction');
  if (construction === undefined) return missing(NEED.doorConstruction);
  return construction === 'hollow_core' ? fail({ construction }) : PASS;
}

// R3-019: no register or return in a garage. A register in a room of the work whose type is not known cannot be
// told from one in a garage: Room type not set, on that room (an untyped room nobody touched is not checked).
function registerInGarage(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const rooms = index.roomsOf(o);
  if (hasType(rooms, 'garage')) return fail();
  const unknown = rooms.find((r) => !isRoomTypeKnown(r) && index.scope.isAltered(r));
  return unknown === undefined ? PASS : missingAt(NEED.roomType, unknown);
}

// R3-022: the garage-side layer of a garage/house wall is at least 1/2 in. gypsum; the garage ceiling, where an attic
// is over it, has its board entered (both choices are at least 1/2 in. gypsum). Whether there is an attic is a project
// value: not set, it is asked for (once); no attic, the ceiling is not checked.
function garageSeparation(o: ModelObject, ctx: RuleContext): Outcome {
  if (o.type === 'room') {
    const attic = projectYesNo(ctx, 'attic_present');
    if (attic === undefined) return projectMissing(ctx, NEED.atticPresent);
    if (!attic) return PASS;
    return codeText(o, 'ceiling_board') === undefined ? missing(NEED.ceilingBoard) : PASS;
  }
  const wall = o as WallObject;
  const side = garageSideOf(wall, ix(ctx));
  const layers = wall.data.attributes.layers;
  const layer = side === 'left' ? layers[0] : side === 'right' ? layers[layers.length - 1] : undefined;
  if (layer === undefined) return fail({ measured: 0, required: GARAGE_GYPSUM_IN });
  const measured = layer.material === 'drywall' ? layer.thickness : 0;
  return measured >= GARAGE_GYPSUM_IN ? PASS : fail({ measured, required: GARAGE_GYPSUM_IN });
}

const garageSeparationApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  if (o.type === 'room') return roomTypeOf(o) === 'garage';
  return o.type === 'wall' && garageSideOf(o, ix(ctx)) !== null;
};

// R3-023: a garage with habitable rooms above has a 5/8 in. Type X gypsum ceiling.
function garageCeiling(o: ModelObject): RuleOutcome {
  const above = codeYesNo(o, 'room_above_garage');
  if (above === undefined) return missing(NEED.roomAboveGarage);
  if (!above) return PASS;
  const board = codeText(o, 'ceiling_board');
  if (board === undefined) return missing(NEED.ceilingBoard);
  if (board !== 'five_eighths_type_x') return fail({ board });
  const thickness = codeNumber(o, 'ceiling_board_thickness');
  if (thickness === undefined) return missing(NEED.ceilingBoardThickness);
  return thickness < FIVE_EIGHTHS_IN ? fail({ measured: thickness, required: FIVE_EIGHTHS_IN }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Light and ventilation (R3-037 to R3-040).
//
// Each rule works out an answer per room. A value the room's openings do not hold yet is reported on the object that
// lacks it (Settled row 3: "Glazed area not set in {window}"; a kitchen hood's Hood type; a fan's Whole-house
// ventilation fan), so the line names it and Go to selects it; the room itself then gives no result for that rule. A
// room with no type is reported on the room.

// A share of the floor area from a room's outward openings: their set values add up; a window with the value not set
// is unknown (Settled row 3: no default from width x height); a door counts only when its value is set (a door often
// has no glass). Short with a window unknown: missing on that window.
function shareOutcome(
  openings: readonly OpeningObject[],
  key: 'glazed_area' | 'openable_area',
  required: number,
  need: string,
): Outcome {
  let known = 0;
  let unknown: OpeningObject | null = null;
  for (const o of openings) {
    const v = codeNumber(o, key);
    if (v !== undefined) known += v;
    else if (unknown === null && kindOf(o) === 'window') unknown = o;
  }
  if (known >= required) return PASS;
  if (unknown !== null) return missingAt(need, unknown);
  return fail({ measuredSqFt: roundTo(known, 2), requiredSqFt: roundTo(required, 2) });
}

const isHabitableOrUnknown = (room: RoomObject, ctx: RuleContext): boolean => {
  if (isRoomTypeKnown(room)) return HABITABLE_ROOM_TYPES.includes(roomTypeOf(room) as never);
  // An untyped room asks for its type only when it is in the work (assumptions EZD-611b).
  return ix(ctx).scope.isAltered(room);
};
const isHabitable = (room: RoomObject) =>
  isRoomTypeKnown(room) && HABITABLE_ROOM_TYPES.includes(roomTypeOf(room) as never);

// The openings in the common wall of two rooms (R3-039): on a wall with the rooms on opposite sides, within the stretch
// both rooms run along.
function commonOpenings(a: RoomObject, b: RoomObject, index: ModelIndex): { openings: OpeningObject[]; length: number } {
  const openings: OpeningObject[] = [];
  let length = 0;
  for (const s of index.commonStretches(a, b)) {
    length += s.to - s.from;
    for (const x of index.openingsOn(s.wall)) {
      const t = index.alongWall(x);
      if (t !== null && t >= s.from && t <= s.to && !openings.some((y) => sameId(y, x))) openings.push(x);
    }
  }
  return { openings, length };
}

// The adjoining rooms an interior room borrows from (R3-039): rooms sharing a common wall that has an opening in it.
function borrowSources(room: RoomObject, index: ModelIndex): RoomObject[] {
  return index.rooms.filter(
    (r) => !sameId(r, room) && !isDemo(r) && commonOpenings(room, r, index).openings.length > 0,
  );
}

// An outward opening that gives light: a window, or a door with glazed area set above zero (catalog R3-037 "windows,
// glazed doors and skylights").
const givesLight = (o: OpeningObject) => isWindow(o) || (codeNumber(o, 'glazed_area') ?? 0) > 0;

// A habitable room with no outward opening that gives light, which opens to an adjoining room, is R3-039's; R3-037 and
// R3-038 test every other habitable room on its own openings.
const borrowsLight = (room: RoomObject, index: ModelIndex): boolean =>
  !index.exteriorOpeningsOf(room).some(givesLight) && borrowSources(room, index).length > 0;

const lightVentApplies = (o: ModelObject, ctx: RuleContext): boolean =>
  o.type === 'room' && isHabitableOrUnknown(o, ctx) && !(isRoomTypeKnown(o) && borrowsLight(o, ix(ctx)));

function naturalLight(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  if (!isRoomTypeKnown(room)) return missing(NEED.roomType);
  return shareOutcome(ix(ctx).exteriorOpeningsOf(room), 'glazed_area', LIGHT_SHARE * floorAreaSqFt(room), NEED.glazedArea);
}

const hoodsIn = (room: RoomObject, index: ModelIndex) =>
  index.model.objects.filter(
    (x) => x.type === 'fixture' && !isDemo(x) && kindOf(x) === 'hood' && index.roomsOf(x).some((r) => sameId(r, room)),
  );

// R3-038 exceptions: a kitchen may use a local exhaust (a hood in the room whose Hood type is Ducted); another room
// whole-house mechanical ventilation (an exhaust fan marked as the whole-house ventilation fan). A room short of
// openable area whose exception cannot be told yet names the value that would tell: the hood's Hood type, or the first
// exhaust fan with Whole-house ventilation fan not set.
function naturalVentilation(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  if (!isRoomTypeKnown(room)) return missing(NEED.roomType);
  const index = ix(ctx);
  const kitchen = roomTypeOf(room) === 'kitchen';
  const hoods = kitchen ? hoodsIn(room, index) : [];
  if (kitchen && hoods.some((h) => codeText(h, 'hood_type') === 'ducted')) return PASS;
  const fans = kitchen
    ? []
    : index.model.objects.filter((x) => x.type === 'hvac' && !isDemo(x) && kindOf(x) === 'exhaust_fan');
  if (fans.some((f) => codeYesNo(f, 'whole_house_ventilation') === true)) return PASS;
  const v = shareOutcome(index.exteriorOpeningsOf(room), 'openable_area', VENT_SHARE * floorAreaSqFt(room), NEED.openableArea);
  if (v.status === 'pass') return v;
  const unsetHood = hoods.find((h) => codeText(h, 'hood_type') === undefined);
  if (unsetHood !== undefined) return missingAt(NEED.hoodType, unsetHood);
  const unsetFan = fans.find((f) => codeYesNo(f, 'whole_house_ventilation') === undefined);
  return unsetFan !== undefined ? missingAt(NEED.wholeHouseVentilation, unsetFan) : v;
}

const wallLength = (w: WallObject) =>
  Math.hypot(w.data.geometry.end.x - w.data.geometry.start.x, w.data.geometry.end.y - w.data.geometry.start.y);

// R3-039: the common wall at least one-half open (the openings' widths against the common walls' length), the opening
// at least one-tenth of the interior room's floor area and 25 sq ft; then 8 and 4 percent of the combined floor area.
function borrowedLight(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const index = ix(ctx);
  const area = floorAreaSqFt(room);
  let firstMissing: Outcome | null = null;
  for (const source of borrowSources(room, index)) {
    const { openings, length: wallLen } = commonOpenings(room, source, index);
    const openWidth = openings.reduce((s, x) => s + x.data.attributes.width, 0);
    const openSqFt = openings.reduce((s, x) => s + (x.data.attributes.width * x.data.attributes.height) / 144, 0);
    if (openWidth < wallLen / 2) continue;
    if (openSqFt < Math.max(BORROWED_SHARE * area, BORROWED_MIN_SQ_FT)) continue;
    const combined = area + floorAreaSqFt(source);
    const outward = [...index.exteriorOpeningsOf(room), ...index.exteriorOpeningsOf(source)];
    const light = shareOutcome(outward, 'glazed_area', LIGHT_SHARE * combined, NEED.glazedArea);
    const vent = shareOutcome(outward, 'openable_area', VENT_SHARE * combined, NEED.openableArea);
    if (light.status === 'pass' && vent.status === 'pass') return PASS;
    for (const r of [light, vent]) if (r.status === 'missing' && firstMissing === null) firstMissing = r;
  }
  return firstMissing ?? fail();
}

// R3-040: a window with 3 sq ft of glazing, half of it openable; or a local exhaust fan in the room (the room's light
// is taken as given: lights are not always drawn as devices; assumptions EZD-611b).
function bathLightVent(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const index = ix(ctx);
  const fan = index.model.objects.some(
    (x) =>
      x.type === 'hvac' && !isDemo(x) && kindOf(x) === 'exhaust_fan' && index.roomsOf(x).some((r) => sameId(r, room)),
  );
  if (fan) return PASS;
  const outward = index.exteriorOpeningsOf(room);
  const glazed = shareOutcome(outward, 'glazed_area', BATH_GLAZING_SQ_FT, NEED.glazedArea);
  if (glazed.status !== 'pass') return glazed;
  return shareOutcome(outward, 'openable_area', BATH_GLAZING_SQ_FT / 2, NEED.openableArea);
}

// ---------------------------------------------------------------------------------------------------------------
// Separations between dwellings (R3-012 to R3-016).

const RATED = ['townhouse', 'dwelling_unit'];
// EZD-2243 (vault/build/assumptions/EZD-2243.md): and the dedicated receptacle, a wall box (R3-016 "boxes on opposite
// sides of the wall"); the floor receptacle is in a floor box, not in the wall, and is left out by name.
const BOX_KINDS = [
  'receptacle_duplex',
  'receptacle_240v',
  'receptacle_dedicated',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
  'data',
  'tv',
  'doorbell',
];
const BOX_REACH_IN = 1; // a box counts as in the wall within 1" of a face

// The boxes in a wall, with their side and their distance along it.
function boxesIn(wall: WallObject, index: ModelIndex): { side: 'left' | 'right'; along: number }[] {
  const n = leftNormal(wall);
  if (n === null) return [];
  const { start, end } = wall.data.geometry;
  const len = wallLength(wall);
  const t = wall.data.attributes.thickness;
  const side = wall.data.attributes.thicknessSide;
  const leftBy = side === 'right' ? 0 : side === 'left' ? t : t / 2;
  // The wall's centerline, offset from the line along the left normal.
  const c = leftBy - t / 2;
  const cs = { x: start.x + n.x * c, y: start.y + n.y * c };
  const ux = (end.x - start.x) / len;
  const uy = (end.y - start.y) / len;
  const out: { side: 'left' | 'right'; along: number }[] = [];
  for (const d of index.model.objects) {
    if (d.type !== 'device' || isDemo(d) || !BOX_KINDS.includes(kindOf(d) ?? '')) continue;
    if (d.data.level.toLowerCase() !== wall.data.level.toLowerCase()) continue;
    // EZD-3013: the box's plan point, worked out from its host (devicePlanPoint).
    const p = devicePlanPoint(d, index.model.objects);
    if (p === null) continue;
    const along = (p.x - cs.x) * ux + (p.y - cs.y) * uy;
    const across = (p.x - cs.x) * n.x + (p.y - cs.y) * n.y;
    if (along < 0 || along > len || Math.abs(across) > t / 2 + BOX_REACH_IN || across === 0) continue;
    out.push({ side: across > 0 ? 'left' : 'right', along });
  }
  return out;
}

const dwellingType = (ctx: RuleContext) => projectText(ctx, 'dwelling_type');

// R3-016: boxes on opposite sides of a rated separation wall at least 24 in. apart. A wall with boxes that is not
// marked: asked for in a townhouse or two-family project; with the Dwelling type not set, that is asked for first
// (once); in a single-family house the wall is no separation.
function boxSpacing(o: ModelObject, ctx: RuleContext): Outcome {
  const wall = o as WallObject;
  const rated = codeText(wall, 'rated_separation');
  if (rated === undefined) {
    const dwelling = dwellingType(ctx);
    if (dwelling === undefined) return projectMissing(ctx, NEED.dwellingType);
    return dwelling === 'townhouse' || dwelling === 'two_family' ? missing(NEED.ratedSeparation) : PASS;
  }
  if (!RATED.includes(rated)) return PASS;
  const boxes = boxesIn(wall, ix(ctx));
  let closest = Infinity;
  for (const a of boxes)
    for (const b of boxes) if (a.side === 'left' && b.side === 'right') closest = Math.min(closest, Math.abs(a.along - b.along));
  if (closest >= BOX_SPACING_IN) return PASS;
  return fail({ measured: Math.round(closest * 16) / 16, required: BOX_SPACING_IN });
}

// A wall that may be the separation from the next dwelling (R3-012 townhouse, R3-013 two-family): a wall marked as
// that separation; or a wall not marked either way that is in the work and has drawn rooms on one side only (the
// neighbor's side is not drawn), unless the project is known to be another dwelling type.
const separationApplies =
  (type: 'townhouse' | 'two_family', flag: 'townhouse' | 'dwelling_unit') =>
  (o: ModelObject, ctx: RuleContext): boolean => {
    if (o.type !== 'wall') return false;
    const rated = codeText(o, 'rated_separation');
    if (rated !== undefined) return rated === flag;
    const index = ix(ctx);
    const dwelling = dwellingType(ctx);
    return (dwelling === undefined || dwelling === type) && index.scope.isAltered(o) && index.isOuterWall(o);
  };

// The wall not marked: with the Dwelling type not set, that is asked for (once, on the anchor room); in a project of
// the rule's dwelling type, the wall's Rated separation wall.
const separationUnmarked = (ctx: RuleContext): Outcome =>
  dwellingType(ctx) === undefined ? projectMissing(ctx, NEED.dwellingType) : missing(NEED.ratedSeparation);

// R3-012: no openings cut in the townhouse separation wall (no plumbing or ducts in it), and the wall rated.
function townhouseWall(o: ModelObject, ctx: RuleContext): Outcome {
  const wall = o as WallObject;
  if (codeText(wall, 'rated_separation') === undefined) return separationUnmarked(ctx);
  const cut = ix(ctx).openingsOn(wall).filter(isNew).length;
  if (cut > 0) return fail({ openings: cut });
  const rating = codeText(wall, 'assembly_rating');
  if (rating === undefined) return missing(NEED.assemblyRating);
  return rating === 'none' ? fail({ rating }) : PASS;
}

// R3-013: the dwelling-unit separation rated 1 hour (two-hour or one-hour pass; none fails).
function dwellingUnitWall(o: ModelObject, ctx: RuleContext): Outcome {
  if (codeText(o, 'rated_separation') === undefined) return separationUnmarked(ctx);
  const rating = codeText(o, 'assembly_rating');
  if (rating === undefined) return missing(NEED.assemblyRating);
  return rating === 'none' ? fail({ rating }) : PASS;
}

// R3-014 (9th Edition): no opening from a shared accessory room directly into a sleeping room. A room marked either
// way is checked; a laundry or storage room in the work that is not marked is asked about in a two-family project,
// and with the Dwelling type not set that is asked for first (once).
const sharedRoomApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  if (o.type !== 'room') return false;
  if (codeYesNo(o, 'shared_accessory_room') !== undefined) return true;
  const dwelling = dwellingType(ctx);
  return (
    (dwelling === undefined || dwelling === 'two_family') &&
    ix(ctx).scope.isAltered(o) &&
    (roomTypeOf(o) === 'laundry' || roomTypeOf(o) === 'closet')
  );
};

function sharedAccessoryRoom(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const shared = codeYesNo(room, 'shared_accessory_room');
  if (shared === undefined) {
    return dwellingType(ctx) === undefined
      ? projectMissing(ctx, NEED.dwellingType)
      : missing(NEED.sharedAccessoryRoom);
  }
  if (!shared) return PASS;
  const index = ix(ctx);
  // The rooms the shared room's openings lead into.
  const beyond: RoomObject[] = [];
  for (const x of index.model.objects) {
    if (x.type !== 'opening' || isDemo(x)) continue;
    const rooms = index.roomsOfOpening(x);
    if (rooms.some((r) => sameId(r, room))) beyond.push(...rooms.filter((r) => !sameId(r, room)));
  }
  if (hasType(beyond, 'bedroom')) return fail();
  // A room beyond whose type is not known cannot be told from a bedroom.
  const unknown = beyond.find((r) => !isRoomTypeKnown(r));
  return unknown === undefined ? PASS : missingAt(NEED.roomType, unknown);
}

// ---------------------------------------------------------------------------------------------------------------
// Rules on the opening (R3-002, R3-003, R3-011).

const newExteriorOpening = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'opening' && isNew(o) && ix(ctx).isExteriorOpening(o);

// R3-002: the product's rated design pressure meets or exceeds the required pressure. The required pressure comes from
// the site's Vult, exposure, roof height and wall zone by the code's tables, which are not in the catalog: it is
// entered per opening. Every value the catalog's needs column names is asked for (the three site values once, on the
// anchor room); a rating already known to be short is a warning whatever else is not set.
// EZD-650 (phase-57 EZD-650 "widens R3-002 to garage doors"): a garage door's rating and approval are its own values,
// named in its inspector's words (./garage-door-rules.ts); the required pressure and wall zone are its Code fields.
function designPressure(o: ModelObject, ctx: RuleContext): Outcome {
  const garage = isGarageDoor(o) ? garageDoorWindValues(o) : null;
  const rating = garage === null ? codeNumber(o, 'design_pressure_rating') : garage.rating;
  const required = codeNumber(o, 'required_design_pressure');
  if (rating !== undefined && required !== undefined && rating < required) {
    return fail({ ratingPsf: rating, requiredPsf: required });
  }
  if (projectNumber(ctx, 'vult') === undefined) return projectMissing(ctx, NEED.vult);
  if (projectText(ctx, 'exposure_category') === undefined) return projectMissing(ctx, NEED.exposureCategory);
  if (projectNumber(ctx, 'mean_roof_height') === undefined) return projectMissing(ctx, NEED.meanRoofHeight);
  if (codeText(o, 'wall_zone') === undefined) return missing(NEED.wallZone);
  if (required === undefined) return missing(NEED.requiredDesignPressure);
  if (rating === undefined) return missing(garage?.ratingNeed ?? NEED.designPressureRating);
  const approval = garage === null ? codeText(o, 'product_approval') : garage.approval;
  if (approval === undefined) return missing(garage?.approvalNeed ?? NEED.productApproval);
  return PASS;
}

// EZD-649 (Settled "Skylight wind and debris widening", "R3-002's required pressure"): a New skylight is asked for the
// site's three values (on the anchor room), then its own rating and approval; its required pressure is not in the
// catalog (./skylight-rules.ts).
function skylightDesignPressure(o: ModelObject, ctx: RuleContext): Outcome {
  if (projectNumber(ctx, 'vult') === undefined) return projectMissing(ctx, NEED.vult);
  if (projectText(ctx, 'exposure_category') === undefined) return projectMissing(ctx, NEED.exposureCategory);
  if (projectNumber(ctx, 'mean_roof_height') === undefined) return projectMissing(ctx, NEED.meanRoofHeight);
  return skylightWindLoad(o);
}

// R3-004 (EZD-650; AC-EZD-650-2): a New garage door's glazing in a wind-borne debris region (or the HVHZ) is impact
// rated or shuttered. The region is asked for as R3-003 asks (once, on the anchor room); the door's part is
// ./garage-door-rules.ts.
function garageDoorDebris(o: ModelObject, ctx: RuleContext): Outcome {
  const wbd = projectYesNo(ctx, 'wind_borne_debris');
  const hvhz = projectYesNo(ctx, 'hvhz');
  if (wbd !== true && hvhz !== true) {
    if (wbd === undefined) return projectMissing(ctx, NEED.windBorneDebris);
    return hvhz === undefined ? projectMissing(ctx, NEED.county) : PASS;
  }
  return garageDoorGlazing(o);
}

// R3-003: in a wind-borne debris region (or the HVHZ), a glazed opening is impact rated or shown with a shutter. Every
// new outer window and door is checked: a door is glazed when its glazed area is above zero, and a door whose glazed
// area is not set cannot be checked (Settled: glazed area has no default). Out of the region only when the project
// says so and its county is not in the HVHZ: with either not set, that is asked for (once, on the anchor room).
function debrisProtection(o: ModelObject, ctx: RuleContext): Outcome {
  const wbd = projectYesNo(ctx, 'wind_borne_debris');
  const hvhz = projectYesNo(ctx, 'hvhz');
  if (wbd !== true && hvhz !== true) {
    if (wbd === undefined) return projectMissing(ctx, NEED.windBorneDebris);
    // The HVHZ flag comes from the county (project-data.ts): no county, not known.
    return hvhz === undefined ? projectMissing(ctx, NEED.county) : PASS;
  }
  if (isDoor(o)) {
    const glazed = codeNumber(o, 'glazed_area');
    if (glazed === undefined) return missing(NEED.glazedArea);
    if (glazed <= 0) return PASS;
  }
  return (o as OpeningObject).data.attributes.impactRating === 'not_rated' ? fail() : PASS;
}

// R3-011: no opening in an exterior wall less than 3 ft from the lot line. The Fire separation distance is the host
// wall's value: not set, it is asked for on the wall (once per wall); the warning is on the opening.
function lotLine(o: ModelObject, ctx: RuleContext): Outcome {
  const wall = ix(ctx).wall((o as OpeningObject).data.geometry.hostWallId);
  const fsd = wall === undefined ? undefined : codeNumber(wall, 'fire_separation_distance');
  if (fsd === undefined) return missingAt(NEED.fireSeparationDistance, wall);
  return fsd < LOT_LINE_FT ? fail({ distanceFt: fsd, requiredFt: LOT_LINE_FT }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Project-level rules (R3-007, R3-008): reported once, on the anchor room.

// R3-007: in a flood hazard area, work costing 50 percent or more of the structure's value brings the whole building
// under R322. Every value the catalog's needs column names is asked for in a flood hazard area.
function floodHazard(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  const zone = projectText(ctx, 'flood_zone');
  if (zone === undefined) return missing(NEED.floodZone);
  if (zone === 'x') return PASS;
  const cost = projectNumber(ctx, 'renovation_cost');
  if (cost === undefined) return missing(NEED.renovationCost);
  const value = projectNumber(ctx, 'assessed_value');
  if (value === undefined) return missing(NEED.assessedValue);
  if (cost >= SUBSTANTIAL_SHARE * value) return fail({ floodZone: zone, costUsd: cost, valueUsd: value });
  return projectNumber(ctx, 'base_flood_elevation') === undefined ? missing(NEED.baseFloodElevation) : PASS;
}

// R3-008: a dwelling seaward of the CCCL is designed for the 100-year storm (FBC-B 3109) and needs a DEP permit.
function coastalLine(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  const seaward = projectYesNo(ctx, 'seaward_of_cccl');
  if (seaward === undefined) return missing(NEED.seawardOfCccl);
  return seaward ? fail() : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Other Needs data rules (R3-026, R3-033, R3-035).

// R3-026: a finish other than gypsum board: flame spread 200 max, smoke-developed 450 max. A wall's layers are stud,
// drywall or tile backer only, so the wall has another finish when its Finish material is entered.
function finishFlammability(o: ModelObject): RuleOutcome {
  const flame = codeNumber(o, 'flame_spread_index');
  const smoke = codeNumber(o, 'smoke_developed_index');
  if ((flame !== undefined && flame > FLAME_SPREAD_MAX) || (smoke !== undefined && smoke > SMOKE_DEVELOPED_MAX)) {
    const values: Record<string, number> = {};
    if (flame !== undefined) values.flameSpread = flame;
    if (smoke !== undefined) values.smokeDeveloped = smoke;
    return fail(values);
  }
  if (flame === undefined) return missing(NEED.flameSpreadIndex);
  if (smoke === undefined) return missing(NEED.smokeDevelopedIndex);
  return PASS;
}

// R3-033: a dropped ceiling (an ACT grid) under a floor with usable space above: no concealed area over 1,000 sq ft.
function draftstop(o: ModelObject): RuleOutcome {
  const above = codeYesNo(o, 'floor_above');
  if (above === undefined) return missing(NEED.floorAbove);
  if (!above) return PASS;
  const area = codeNumber(o, 'concealed_space_area');
  if (area === undefined) return missing(NEED.concealedSpaceArea);
  return area > DRAFTSTOP_SQ_FT ? fail({ areaSqFt: area, maxSqFt: DRAFTSTOP_SQ_FT }) : PASS;
}

const hasActGrid = (room: ModelObject, ctx: RuleContext) =>
  ctx.model.objects.some(
    (x) => x.type === 'act_grid' && !isDemo(x) && lower(x.data.geometry.roomId) === lower(room.id),
  );

// R3-035: in an insulated ceiling a recessed light is IC-rated (and airtight, FBC-Energy). Ceiling is insulated is the
// room's value: not set, it is asked for on the room (once per room), unless the light is IC-rated and airtight, which
// passes either way. IC-rated and Airtight are the light's values. A light in no drawn room has no room to ask.
function recessedInsulation(o: ModelObject, ctx: RuleContext): Outcome {
  const rooms = ix(ctx).roomsOf(o);
  const ic = codeYesNo(o, 'ic_rated');
  const airtight = codeYesNo(o, 'airtight');
  if (rooms.some((r) => codeYesNo(r, 'ceiling_insulated') === true)) {
    if (ic === false) return fail({ icRated: false });
    if (airtight === false) return fail({ airtight: false });
    if (ic === undefined) return missing(NEED.icRated);
    return airtight === undefined ? missing(NEED.airtight) : PASS;
  }
  if (ic === true && airtight === true) return PASS;
  const unknown = rooms.find((r) => codeYesNo(r, 'ceiling_insulated') === undefined);
  if (rooms.length > 0 && unknown === undefined) return PASS;
  return missingAt(NEED.ceilingInsulated, unknown);
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (each reported once, on the first object that meets it).

const inGarage = (o: ModelObject, index: ModelIndex): boolean => {
  if (o.type === 'duct_run') return hasType(index.roomsAt(o.data.geometry.points, o.data.level), 'garage');
  return hasType(index.roomsOf(o), 'garage');
};

// R3-001: a new opening in a bearing or exterior wall, or a room a demolished bearing wall bordered.
const engineeredDesign = (o: ModelObject, index: ModelIndex): boolean => {
  if (o.type === 'opening') {
    const host = index.wall(o.data.geometry.hostWallId);
    return isNew(o) && host !== undefined && (host.data.attributes.bearing || index.isExteriorOpening(o));
  }
  if (o.type !== 'room') return false;
  return index.model.objects.some(
    (w) => w.type === 'wall' && isDemo(w) && w.data.attributes.bearing && index.roomsOf(w).some((r) => sameId(r, o)),
  );
};

const newFramedWall = (o: ModelObject) =>
  o.type === 'wall' && isNew(o) && o.data.attributes.layers.some((l) => l.material === 'stud');
const newSoffitOrDroppedCeiling = (o: ModelObject) =>
  (o.type === 'soffit' || o.type === 'act_grid' || o.type === 'ceiling_shape') && isNew(o);
const PENETRATING = ['duct_run', 'utility_point', 'fixture', 'hvac', 'device'];
const newPenetration = (o: ModelObject) => PENETRATING.includes(o.type) && isNew(o);
const newExhaust = (o: ModelObject, withDryer: boolean) =>
  isNew(o) &&
  ((o.type === 'hvac' && kindOf(o) === 'exhaust_fan') ||
    (o.type === 'fixture' && (kindOf(o) === 'hood' || (withDryer && kindOf(o) === 'dryer'))));

export const NEVER: RuleBody = { appliesTo: [] };
export const NEVER_TESTED: RuleBody = { appliesTo: [], test: () => PASS };
export const once = (id: string, appliesTo: CodeRule['appliesTo'], trigger: Parameters<typeof firstMatch>[1]): RuleBody => ({
  appliesTo,
  when: firstMatch(id, trigger),
});
const isRoomOfType = (type: string) => (o: ModelObject) => o.type === 'room' && roomTypeOf(o) === type;

const BODIES: Readonly<Record<string, RuleBody>> = {
  'R3-001': once('R3-001', ['opening', 'room'], engineeredDesign),
  // EZD-649: and New skylights (Settled "Skylight wind and debris widening"); a skylight's impact rating is read as an
  // opening's.
  'R3-002': located(
    'R3-002',
    ['opening', 'room', 'skylight'],
    (o, ctx) => newExteriorOpening(o, ctx) || isNewSkylight(o),
    (o, ctx) => (isSkylight(o) ? skylightDesignPressure(o, ctx) : designPressure(o, ctx)),
  ),
  'R3-003': located(
    'R3-003',
    ['opening', 'room', 'skylight'],
    (o, ctx) => (newExteriorOpening(o, ctx) && (isWindow(o) || isDoor(o))) || isNewSkylight(o),
    debrisProtection,
  ),
  // EZD-650: on the New garage door (./garage-door-rules.ts).
  'R3-004': located('R3-004', ['opening', 'room'], (o) => isNewGarageDoor(o), garageDoorDebris),
  'R3-005': NEVER,
  // EZD-670 (Q-0791): on a Porch or lanai or Sunroom room with a New wall or opening along its edges.
  'R3-006': { appliesTo: ['room'], when: enclosedPorchOrSunroom },
  'R3-007': { appliesTo: ['room'], when: isAnchorRoom, test: floodHazard },
  'R3-008': { appliesTo: ['room'], when: isAnchorRoom, test: coastalLine },
  // EZD-646 (Settled "Other rules that name stairs"): a change of use, on the anchor room; else a New stair, on the
  // first one.
  'R3-009': {
    appliesTo: ['room', 'stair', 'guard', 'loft'], // EZD-648: a New guard or loft as well
    when: (o, ctx) =>
      projectValue(ctx, 'change_of_use') === true ? isAnchorRoom(o, ctx) : firstNewStair(o, ctx),
  },
  'R3-010': once('R3-010', ['beam', 'wall'], (o) => (o.type === 'beam' || o.type === 'wall') && isNew(o)),
  'R3-011': located('R3-011', ['opening', 'wall'], newExteriorOpening, lotLine),
  'R3-012': located('R3-012', ['wall', 'room'], separationApplies('townhouse', 'townhouse'), townhouseWall),
  'R3-013': located('R3-013', ['wall', 'room'], separationApplies('two_family', 'dwelling_unit'), dwellingUnitWall),
  'R3-014': located('R3-014', ['room'], sharedRoomApplies, sharedAccessoryRoom),
  'R3-015': once(
    'R3-015',
    ['wall'],
    (o, index) => o.type === 'wall' && RATED.includes(codeText(o, 'rated_separation') ?? '') && index.scope.isAltered(o),
  ),
  'R3-016': located('R3-016', ['wall', 'room'], (o, ctx) => o.type === 'wall' && boxesIn(o, ix(ctx)).length > 0, boxSpacing),
  'R3-017': located('R3-017', ['opening', 'room'], (o, ctx) => garageOpeningRooms(o, ix(ctx)) !== null, garageToBedroom),
  'R3-018': {
    appliesTo: ['opening'],
    when: (o, ctx) => isDoor(o) && isNew(o) && garageOpeningRooms(o, ix(ctx)) !== null,
    test: garageDoor,
  },
  'R3-019': located(
    'R3-019',
    ['hvac', 'room'],
    (o) => o.type === 'hvac' && (kindOf(o) === 'supply' || kindOf(o) === 'return'),
    registerInGarage,
  ),
  'R3-020': once(
    'R3-020',
    ['duct_run', 'hvac'],
    (o, index) => (o.type === 'duct_run' || o.type === 'hvac') && isNew(o) && inGarage(o, index),
  ),
  'R3-021': once('R3-021', ['duct_run', 'utility_point', 'fixture', 'hvac', 'device'], (o, index) =>
    newPenetration(o) && inGarage(o, index),
  ),
  'R3-022': located('R3-022', ['wall', 'room'], garageSeparationApplies, garageSeparation),
  'R3-023': {
    appliesTo: ['room'],
    when: (o, ctx) => o.type === 'room' && roomTypeOf(o) === 'garage' && ix(ctx).scope.isAltered(o),
    test: garageCeiling,
  },
  'R3-024': NEVER,
  // EZD-646: the space under a New stair (./stair-rules.ts).
  'R3-025': UNDER_STAIR_BODY,
  'R3-026': { appliesTo: ['wall'], when: (o) => codeText(o, 'finish_material') !== undefined, test: finishFlammability },
  'R3-027': NEVER,
  'R3-028': once('R3-028', ['wall'], newFramedWall),
  'R3-029': once('R3-029', ['soffit', 'act_grid', 'ceiling_shape'], newSoffitOrDroppedCeiling),
  'R3-030': FIREBLOCKING_BODY,
  'R3-031': once('R3-031', ['duct_run', 'utility_point', 'fixture', 'hvac', 'device'], newPenetration),
  'R3-032': once(
    'R3-032',
    ['wall', 'soffit', 'act_grid', 'ceiling_shape', 'duct_run', 'utility_point', 'fixture', 'hvac', 'device'],
    (o) => newFramedWall(o) || newSoffitOrDroppedCeiling(o) || newPenetration(o),
  ),
  'R3-033': { appliesTo: ['room'], when: hasActGrid, test: draftstop },
  'R3-034': NEVER,
  'R3-035': located(
    'R3-035',
    ['device', 'room'],
    (o) => o.type === 'device' && kindOf(o) === 'recessed_light' && isNew(o),
    recessedInsulation,
  ),
  'R3-036': NEVER,
  'R3-037': located('R3-037', ['room', 'opening'], lightVentApplies, naturalLight),
  'R3-038': located('R3-038', ['room', 'opening', 'fixture', 'hvac'], lightVentApplies, naturalVentilation),
  'R3-039': located(
    'R3-039',
    ['room', 'opening'],
    (o, ctx) => o.type === 'room' && isHabitable(o) && borrowsLight(o, ix(ctx)),
    borrowedLight,
  ),
  'R3-040': located('R3-040', ['room', 'opening'], isRoomOfType('bath'), bathLightVent),
  'R3-041': NEVER,
  'R3-042': NEVER,
  'R3-043': once('R3-043', ['hvac', 'fixture'], (o) => newExhaust(o, true)),
  'R3-044': once('R3-044', ['hvac', 'fixture'], (o) => newExhaust(o, false)),
  // EZD-646: an interior stair's light and switch (./stair-rules.ts).
  'R3-045': STAIR_LIGHTING_BODY,
};

// The 8th Edition is fbc8_nec2020 (section_now), the 9th fbc9_nec2023 (section_next).
export const FBC_R_CH3_RULES: readonly CodeRule[] = Object.entries(FBC_R_CH3_META).map(([id, meta]) => {
  const sections: Record<string, string> = { fbc9_nec2023: meta.next };
  if (meta.now !== null) sections.fbc8_nec2020 = meta.now;
  const body = BODIES[id] as RuleBody;
  return { id, code: FBC_R_CODE, type: meta.type, trigger: meta.trigger, sections, url: meta.url, ...body };
});

/** The Chapter 3 (1 of 4) rule set for each edition given: only the rules with a section in that edition. */
export function fbcResidentialCh3RuleSets(editions: readonly CodeEdition[]): RuleSet[] {
  return editions.map((edition) => ({
    code: FBC_R_CODE,
    edition,
    rules: FBC_R_CH3_RULES.filter((r) => r.sections[edition] !== undefined),
  }));
}
