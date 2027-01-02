// EZD-618 slot · Code rules: Existing Building (1 of 1) (code: Existing Building; part: (1 of 1)). Made empty by EZD-2061; EZD-618
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-existing-building/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-existing-building.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-618 (phase-06 EZD-618; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-618.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Existing Building,
// catalog rules EB-001 to EB-060 (vault/spec/code-rules.json): 16 Automatic and 14 Needs data rules, each with its test
// and the numbers of the catalog's check text, and 30 Reminders, each shown once when its trigger is in the model. EB-001
// is filed under FBC-R (R101.2), the rest under FBC-EB. Every rule starts not yet verified (R19). The catalog is never
// imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-existing-building.test.ts
// compares the two.
//
// Built the way EZD-611b built Chapter 3 (whose helpers this file reuses): a value not set is never a pass and is named
// in the words of its field, on the object that holds it. The work area and the alteration level are EZD-620's
// (workArea: rooms holding a New or Demo wall, door or window; Level 1, 2 or 3).
//
// Classifier and checklist rules (EZD-616 Settled rows "Classifier and count rules" and "Automatic and Needs data rules
// that run as Checklist items"): the engine lists a result in the Checklist group only for a Reminder, and has no
// information-note result, so EB-004, EB-017 to EB-020, EB-050 and EB-053 are registered as Reminders (their catalog type
// stays in the metadata). They appear when their trigger is in the model, once, and are never counted as warnings.
import {
  ceilingHeightAt,
  isHvhzCounty,
  workArea,
  type CodeRule,
  type ModelDocument,
  type ModelObject,
  type ObjectType,
  type RoomType,
  type RuleContext,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
  type WorkArea,
} from '@ezdraft/geometry';
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-existing-building';
import type { CodeEdition } from '../../code-edition/editions';
import {
  FBC_R_CH3_RULES,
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
  projectMissing,
  projectNumber,
  projectText,
  projectYesNo,
  sameId,
  type Outcome,
  type RuleBody,
} from '../fbc-residential-ch3-rules';
import { FBC_R_CH3_2_RULES, roomCeiling } from '../fbc-residential-ch3b-rules';
import { FBC_R_CH3_3_RULES } from '../fbc-residential-ch3c-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  isAnchorRoom,
  isDemo,
  isNew,
  isRoomTypeKnown,
  kindOf,
  roomTypeOf,
  statusOf,
  type ModelIndex,
  type OpeningObject,
  type RoomObject,
  type WallObject,
} from '../model-index';
import { existingGuardBodies } from '../guard-ramp-loft-rules';
import { STAIR_NEED } from '../stair-rules';
import { isNewSkylight, isSkylight, skylightWindLoad } from '../skylight-rules';
import { garageDoorWindValues, isGarageDoor } from '../garage-door-rules';
import { enclosedPorchOrSunroom } from '../porch-sunroom-foyer-rules';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';

const URL_R1 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-1-scope-and-administration';
const EB = 'https://codes.iccsafe.org/content/FLEBC2023P1/';
const URL_1 = `${EB}chapter-1-scope-and-administration`;
const URL_2 = `${EB}chapter-2-definitions`;
const URL_3 = `${EB}chapter-3-provisions-for-all-compliance-methods`;
const URL_4 = `${EB}chapter-4-repairs`;
const URL_6 = `${EB}chapter-6-classification-of-work`;
const URL_7 = `${EB}chapter-7-alterations-level-1`;
const URL_8 = `${EB}chapter-8-alterations-level-2`;
const URL_9 = `${EB}chapter-9-alterations-level-3`;
const URL_10 = `${EB}chapter-10-change-of-occupancy`;

type Meta = {
  // The catalog's type; `engineType` is the type registered with the engine (see the header).
  type: RuleType;
  trigger: RuleTrigger;
  code: string;
  section: string;
  url: string;
  // Registered for the 8th Edition only (EB-015: "Deleted in the 9th Edition").
  eighthOnly?: boolean;
};
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const NW: RuleTrigger = 'new_work';
const WD: RuleTrigger = 'whole_dwelling';
const CU: RuleTrigger = 'change_of_use';
const m = (type: RuleType, trigger: RuleTrigger, section: string, url: string, code = 'FBC-EB'): Meta => ({
  type,
  trigger,
  code,
  section,
  url,
});

// Copied from the catalog (code, type, trigger, section_now, section_next, url). Both editions give each rule the same
// section.
export const FBC_EB_META: Readonly<Record<string, Meta>> = {
  'EB-001': m(R, NW, 'R101.2', URL_R1, 'FBC-R'),
  'EB-002': m(R, WD, '101.4.2', URL_1),
  'EB-003': m(N, WD, '202', URL_2),
  'EB-004': m(A, NW, '202', URL_2),
  'EB-005': m(R, NW, '301.3', URL_3),
  'EB-006': m(R, NW, '302.2', URL_3),
  'EB-007': m(R, WD, '302.3', URL_3),
  'EB-008': m(R, NW, '302.4', URL_3),
  'EB-009': m(R, NW, '401.1', URL_4),
  'EB-010': m(N, WD, '401.5', URL_4),
  'EB-011': m(A, NW, '402.2', URL_4),
  'EB-012': m(N, WD, '403.2', URL_4),
  'EB-013': m(R, NW, '406.1', URL_4),
  'EB-014': m(R, NW, '407.1', URL_4),
  'EB-015': { ...m(R, NW, '407.1.3', URL_4), eighthOnly: true },
  'EB-016': m(N, NW, '409.2', URL_4),
  'EB-017': m(A, NW, '601.2', URL_6),
  'EB-018': m(A, NW, '602.1', URL_6),
  'EB-019': m(A, NW, '603.1', URL_6),
  'EB-020': m(A, NW, '604.1', URL_6),
  'EB-021': m(R, CU, '605.1', URL_6),
  'EB-022': m(R, NW, '701.2', URL_7),
  'EB-023': m(N, WD, '701.3', URL_7),
  'EB-024': m(R, NW, '702.1', URL_7),
  'EB-025': m(N, NW, '702.4', URL_7),
  'EB-026': m(N, NW, '702.5', URL_7),
  'EB-027': m(R, NW, '702.6', URL_7),
  'EB-028': m(R, NW, '703.1', URL_7),
  'EB-029': m(R, NW, '704.1', URL_7),
  'EB-030': m(R, NW, '707.2', URL_7),
  'EB-031': m(N, NW, '707.4', URL_7),
  'EB-032': m(N, NW, '707.4', URL_7),
  'EB-033': m(N, NW, '707.4', URL_7),
  'EB-034': m(R, NW, '707.5', URL_7),
  'EB-035': m(R, NW, '708.1', URL_7),
  'EB-036': m(R, NW, '801.3', URL_8),
  'EB-037': m(R, NW, '801.3', URL_8),
  'EB-038': m(A, NW, '801.3', URL_8),
  'EB-039': m(N, NW, '803.5', URL_8),
  'EB-040': m(A, WD, '804.4.3', URL_8),
  'EB-041': m(N, WD, '805.9', URL_8),
  'EB-042': m(N, WD, '805.11', URL_8),
  'EB-043': m(R, NW, '807.2', URL_8),
  'EB-044': m(R, NW, '807.4', URL_8),
  'EB-045': m(R, NW, '807.5', URL_8),
  'EB-046': m(R, NW, '808.1', URL_8),
  'EB-047': m(A, NW, '808.3.1', URL_8),
  'EB-048': m(A, NW, '808.3.2', URL_8),
  'EB-049': m(A, NW, '808.3.3', URL_8),
  'EB-050': m(A, NW, '808.3.4', URL_8),
  'EB-051': m(A, NW, '808.3.5', URL_8),
  'EB-052': m(A, NW, '808.3.6', URL_8),
  'EB-053': m(A, NW, '808.3.7', URL_8),
  'EB-054': m(A, CU, '809.1', URL_8),
  'EB-055': m(R, NW, '809.3', URL_8),
  'EB-056': m(R, WD, '901.2', URL_9),
  'EB-057': m(R, WD, '903.2.1', URL_9),
  'EB-058': m(R, WD, '907.4', URL_9),
  'EB-059': m(R, CU, '1001.2.1', URL_10),
  'EB-060': m(N, CU, '1012.5.6', URL_10),
};

// The Automatic rules the engine lists as Reminders (header): classifier notes and Checklist items.
export const FBC_EB_AS_REMINDER: readonly string[] = ['EB-004', 'EB-017', 'EB-018', 'EB-019', 'EB-020', 'EB-050', 'EB-053'];

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_EB_NEED = {
  roomType: 'Room type',
  ceilingHeight: 'Ceiling height',
  circuit: 'Circuit',
  alarmPower: 'Alarm power',
  gallonsPerFlush: 'Gallons per flush',
  replacement: 'Replacement in existing opening',
  sillAboveGrade: 'Sill height above exterior grade',
  requiredDesignPressure: 'Required design pressure',
  designPressureRating: 'Rated design pressure',
  productApproval: 'Product approval or NOA number',
  glazedArea: 'Glazed area',
  floodZone: 'Flood zone',
  renovationCost: 'Renovation cost',
  assessedValue: 'Assessed structure value',
  yearBuilt: 'Year built',
  windBorneDebris: 'Wind-borne debris region',
  county: 'County',
  priorGlazing: 'Glazing replaced in the prior 12 months',
  netClearOpening: 'Net clear opening',
  netClearHeight: 'Net clear opening height',
  netClearWidth: 'Net clear opening width',
} as const;
const NEED = FBC_EB_NEED;

// Numbers from the catalog's check text (and, where it has none, its note, cited).
export const FBC_EB_NUMBERS = {
  substantialShare: 0.5, // EB-003, EB-010, EB-023: cost 50 percent or more of the structure's market value
  gallonsPerFlush: 1.6, // EB-016: 1.6 gallons per flush maximum
  fallSill: 24, // EB-025: bottom of the clear opening less than 24 in. above the finished floor ...
  fallAboveGrade: 72, // ... and more than 72 in. above the grade below
  replacedShare: 0.25, // EB-032, EB-033: aggregate replaced glazed area 25 percent or less
  fbcYear: 2002, // EB-032 note: the first statewide FBC took effect March 1, 2002
  hvhzYear: 1994, // EB-033: built under codes before September 1, 1994
  ceiling: 84, // EB-038: minimum ceiling height 7 ft
  duplexes: 2, // EB-047: two duplex receptacles, or one plus a lighting outlet; EB-048: two in a kitchen
  escapeSqFt: 4, // EB-060: 4 sq ft net clear opening ...
  escapeHeight: 22, // ... 22 in. clear height ...
  escapeWidth: 20, // ... 20 in. clear width
} as const;
const NUM = FBC_EB_NUMBERS;

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;
const r2 = (n: number) => Math.round(n * 100) / 100;
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// The work area and the alteration level (EZD-620), worked out once per model.

const WORK = new WeakMap<ModelDocument, WorkArea>();
// A room with no outline (a partial object) has no area and is left out, so one such object never stops the check.
const hasOutline = (o: ModelObject) => {
  const g = (o.data as { geometry?: { boundary?: unknown } }).geometry;
  return o.type !== 'room' || Array.isArray(g?.boundary);
};
function workOf(model: ModelDocument): WorkArea {
  let w = WORK.get(model);
  if (w === undefined) {
    const objects = model.objects.filter(hasOutline);
    w = workArea(objects.length === model.objects.length ? model : { ...model, objects });
    WORK.set(model, w);
  }
  return w;
}
const levelOf = (model: ModelDocument) => workOf(model).level;
const atLeastLevel2 = (ctx: RuleContext) => levelOf(ctx.model) >= 2;
const inWorkArea = (room: ModelObject, model: ModelDocument) =>
  room.type === 'room' && workOf(model).roomIds.some((id) => lower(id) === lower(room.id));
const anyAltered = (ctx: RuleContext) => ix(ctx).scope.anyAltered;
// EB-039 and EB-042 (EZD-648): guards, lofts and stairs in the work area (a room of it holds them).
const GUARD_BODIES = existingGuardBodies(
  (ctx) => levelOf(ctx.model),
  (o, ctx) => ix(ctx).roomsOf(o).some((r) => inWorkArea(r, ctx.model)),
);

// Every type the plan draws with a status of its own (a Reminder's "any new work" is the first New one).
const WORK_TYPES: readonly ObjectType[] = [
  'wall',
  'opening',
  'room',
  'fixture',
  'utility_point',
  'tile_shower',
  'blocking',
  'hvac',
  'device',
  'access',
  'soffit',
  'chase',
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
  'countertop_piece',
  'tile_layout',
  'beam',
  'panel',
  'circuit',
  'ceiling_shape',
  'act_grid',
  'duct_run',
];

const isKind = (o: ModelObject, type: ObjectType, ...kinds: string[]) =>
  o.type === type && kinds.includes(kindOf(o) ?? '');
const isRoomOf = (rooms: readonly RoomObject[], room: RoomObject) => rooms.some((r) => sameId(r, room));
const inRoom = (o: ModelObject, room: RoomObject, index: ModelIndex) => isRoomOf(index.roomsOf(o), room);

/** A Reminder of the project as a whole: shown once, on the anchor room, when the condition holds. */
const onProject = (cond: (ctx: RuleContext) => boolean): RuleBody => ({
  appliesTo: ['room'],
  when: (o, ctx) => cond(ctx) && isAnchorRoom(o, ctx),
});

// The first live room that the work leaves untouched (EB-002, EB-007: "parts of the house not being altered").
const firstUnaltered = (o: ModelObject, ctx: RuleContext) => {
  const index = ix(ctx);
  if (!index.scope.anyAltered) return false;
  const first = index.rooms.find((r) => live(r) && !index.scope.isAltered(r));
  return first !== undefined && sameId(first, o);
};

const ELECTRICAL: readonly ObjectType[] = ['device', 'circuit', 'panel'];
const isNewElectrical = (o: ModelObject) => ELECTRICAL.includes(o.type) && isNew(o);
const isBearingWall = (o: ModelObject): o is WallObject => o.type === 'wall' && o.data.attributes.bearing;
const hostOf = (o: ModelObject, index: ModelIndex) =>
  o.type === 'opening' ? index.wall(o.data.geometry.hostWallId) : undefined;
// A room that a Demo wall meeting `pred` bordered.
const borderedByDemo = (o: ModelObject, index: ModelIndex, pred: (w: WallObject) => boolean) =>
  o.type === 'room' &&
  index.model.objects.some((w) => w.type === 'wall' && isDemo(w) && pred(w) && inRoom(w, o, index));
const structural = (o: ModelObject, index: ModelIndex) =>
  (o.type === 'beam' && isNew(o)) ||
  (isBearingWall(o) && isNew(o)) ||
  borderedByDemo(o, index, (w) => w.data.attributes.bearing);

// ---------------------------------------------------------------------------------------------------------------
// Flood (EB-003, EB-010, EB-023): in a flood hazard area, work costing 50 percent or more of the structure's market
// value is a substantial improvement and brings the building under R322. Reported once, on the anchor room.

const floodTest =
  (historicExcluded: boolean) =>
  (_o: ModelObject, ctx: RuleContext): Outcome => {
    const zone = projectText(ctx, 'flood_zone');
    if (zone === undefined) return missing(NEED.floodZone);
    if (zone === 'x') return PASS;
    // EB-003: alterations of historic structures that keep the designation are excluded.
    if (historicExcluded && projectYesNo(ctx, 'historic_designation') === true) return PASS;
    const cost = projectNumber(ctx, 'renovation_cost');
    if (cost === undefined) return missing(NEED.renovationCost);
    const value = projectNumber(ctx, 'assessed_value');
    if (value === undefined) return missing(NEED.assessedValue);
    return cost >= NUM.substantialShare * value - tol
      ? fail({ floodZone: zone, costUsd: cost, valueUsd: value })
      : PASS;
  };
const flood = (historicExcluded: boolean): RuleBody => ({
  appliesTo: ['room'],
  when: (o, ctx) => anyAltered(ctx) && isAnchorRoom(o, ctx),
  test: floodTest(historicExcluded),
});

// ---------------------------------------------------------------------------------------------------------------
// Openings.

const isNewWindow = (o: ModelObject): o is OpeningObject => isWindow(o) && isNew(o);
const isReplacement = (o: ModelObject) => codeYesNo(o, 'replacement_in_existing_opening') === true;
const ruleOf = (list: readonly CodeRule[], id: string): CodeRule => list.find((r) => r.id === id) as CodeRule;

// EB-011: replacement glass in a hazardous location is safety glazing, by R3-067, R3-068 and R3-070's location tests
// (EZD-611c) on a New window flagged as a replacement (R3-086's field). Glass block, louvered windows and jalousies
// repaired with like materials are excepted (a jalousie window).
// EZD-646 (Settled "Other rules that name stairs"): and R3-071 and R3-072's location tests at a stair.
const R3_GLAZING = ['R3-067', 'R3-068', 'R3-070', 'R3-071', 'R3-072'].map((id) => ruleOf(FBC_R_CH3_2_RULES, id));
function replacementGlazing(o: ModelObject, ctx: RuleContext): Outcome {
  if (codeText(o, 'window_type') === 'jalousie') return PASS;
  let firstMissing: Outcome | null = null;
  for (const rule of R3_GLAZING) {
    const r = (rule.test as NonNullable<CodeRule['test']>)(o, ctx);
    if (r.status === 'fail') return fail({ ...(r.values ?? {}), location: rule.id });
    if (r.status === 'missing' && firstMissing === null) firstMissing = r;
  }
  return firstMissing ?? PASS;
}

// EB-041 (EZD-646; Open row "EB-041 existing stair"): on a Level 3 alteration, an Existing stair with three or more
// risers has a sound handrail on at least one side: none drawn warns; one drawn is asked whether it is sound (the
// stair inspector's Existing handrail sound), and not sound warns. In a single-family dwelling a Level 3 work area is
// more than half the building, so every Existing stair is taken to serve it.
type Stair = Extract<ModelObject, { type: 'stair' }>;
const EXISTING_STAIR_RISERS = 3;
const existingStairApplies = (o: ModelObject, ctx: RuleContext): boolean =>
  o.type === 'stair' &&
  statusOf(o) === 'existing' &&
  o.data.attributes.riserCount >= EXISTING_STAIR_RISERS &&
  levelOf(ctx.model) >= 3;
function existingHandrail(o: ModelObject): Outcome {
  const a = (o as Stair).data.attributes;
  if (a.handrails === 'none') return fail({ measure: 'handrail' });
  if (a.existingHandrailSound === null) return missing(STAIR_NEED.existingHandrailSound);
  return a.existingHandrailSound ? PASS : fail({ measure: 'handrail_sound' });
}

// EB-025: a replacement window whose clear opening is under 24 in. above the floor, more than 72 in. above the grade
// below and able to open (any type but fixed) gets an opening control or fall-prevention device: listed for the
// licensed person to confirm or accept with a note.
function fallProtection(o: ModelObject): Outcome {
  const replacement = codeYesNo(o, 'replacement_in_existing_opening');
  if (replacement === undefined) return missing(NEED.replacement);
  if (!replacement) return PASS;
  const sill = (o as OpeningObject).data.attributes.sillHeight;
  if (sill >= NUM.fallSill - tol) return PASS;
  if (codeText(o, 'window_type') === 'fixed') return PASS;
  const aboveGrade = codeNumber(o, 'sill_height_above_grade');
  if (aboveGrade === undefined) return missing(NEED.sillAboveGrade);
  return aboveGrade > NUM.fallAboveGrade + tol ? fail({ sillHeight: sill, aboveGrade }) : PASS;
}

// EB-031: a replacement window or door is rated for the required design pressure (EZD-616 Settled row: the required
// pressure is typed, no table lookup) and has a product approval.
// EZD-650 (Settled "Other rules that name garage doors": EB-031 widened): and a New exterior garage door, whose rating
// and approval are its own values in its inspector's words (../garage-door-rules.ts).
function windLoad(o: ModelObject): Outcome {
  const garage = isGarageDoor(o) ? garageDoorWindValues(o) : null;
  const rating = garage === null ? codeNumber(o, 'design_pressure_rating') : garage.rating;
  const required = codeNumber(o, 'required_design_pressure');
  if (rating !== undefined && required !== undefined && rating < required - tol)
    return fail({ ratingPsf: rating, requiredPsf: required });
  if (required === undefined) return missing(NEED.requiredDesignPressure);
  if (rating === undefined) return missing(garage?.ratingNeed ?? NEED.designPressureRating);
  const approval = garage === null ? codeText(o, 'product_approval') : garage.approval;
  return approval === undefined ? missing(garage?.approvalNeed ?? NEED.productApproval) : PASS;
}
const newExteriorOpening = (o: ModelObject, ctx: RuleContext) =>
  (isWindow(o) || isDoor(o) || isGarageDoor(o)) && isNew(o) && ix(ctx).isExteriorOpening(o);

// EB-032 and EB-033: replacement glazing within a 12-month period needs no opening protection while the aggregate glazed
// area replaced (the replaced exterior windows plus the prior 12 months' value) is 25 percent or less of the dwelling's
// glazed opening area (every live exterior window and door). Above it, every replaced window is impact rated or
// shuttered. Reported once, on the anchor room; a value an opening lacks is asked on that opening.
const exteriorGlazing = (ctx: RuleContext) =>
  ctx.model.objects.filter(
    (o): o is OpeningObject => (isWindow(o) || isDoor(o)) && live(o) && ix(ctx).isExteriorOpening(o),
  );
const hasNewExteriorWindow = (ctx: RuleContext) =>
  exteriorGlazing(ctx).some((o) => isWindow(o) && isNew(o));

function replacedShare(ctx: RuleContext): Outcome {
  const openings = exteriorGlazing(ctx);
  const newWindows = openings.filter((o) => isWindow(o) && isNew(o));
  const unflagged = newWindows.find((o) => codeYesNo(o, 'replacement_in_existing_opening') === undefined);
  if (unflagged !== undefined) return missingAt(NEED.replacement, unflagged);
  const replaced = newWindows.filter(isReplacement);
  if (replaced.length === 0) return PASS;
  let total = 0;
  let replacedArea = 0;
  for (const o of openings) {
    const a = codeNumber(o, 'glazed_area');
    if (a === undefined) return missingAt(NEED.glazedArea, o);
    total += a;
    if (replaced.includes(o)) replacedArea += a;
  }
  const prior = projectNumber(ctx, 'glazing_replaced_prior_12_months');
  if (prior === undefined) return projectMissing(ctx, NEED.priorGlazing);
  replacedArea += prior;
  if (total <= 0 || replacedArea <= NUM.replacedShare * total + tol) return PASS;
  if (replaced.every((o) => o.data.attributes.impactRating !== 'not_rated')) return PASS;
  return fail({ replacedSqFt: r2(replacedArea), totalSqFt: r2(total), percent: r2((replacedArea / total) * 100) });
}

// EB-032: a dwelling built under a pre-FBC code (built before 2002, the catalog note's year) in the wind-borne debris
// region, outside the HVHZ (EB-033's).
function preFbcGlazing(_o: ModelObject, ctx: RuleContext): Outcome {
  if (isHvhzCounty(projectText(ctx, 'county')) === true) return PASS;
  const year = projectNumber(ctx, 'year_built');
  if (year === undefined) return projectMissing(ctx, NEED.yearBuilt);
  if (year >= NUM.fbcYear) return PASS;
  const wbdr = projectYesNo(ctx, 'wind_borne_debris');
  if (wbdr === undefined) return projectMissing(ctx, NEED.windBorneDebris);
  return wbdr ? replacedShare(ctx) : PASS;
}

// EB-033: a dwelling in the HVHZ (Miami-Dade, Broward) built before September 1, 1994 (a year before 1994).
function hvhzGlazing(_o: ModelObject, ctx: RuleContext): Outcome {
  const county = projectText(ctx, 'county');
  if (county === undefined) return projectMissing(ctx, NEED.county);
  if (isHvhzCounty(county) !== true) return PASS;
  const year = projectNumber(ctx, 'year_built');
  if (year === undefined) return projectMissing(ctx, NEED.yearBuilt);
  return year < NUM.hvhzYear ? replacedShare(ctx) : PASS;
}

// EB-060: under a change of occupancy, a bedroom's existing window may serve as its escape opening when it gives 4 sq
// ft net clear opening, 22 in. clear height and 20 in. clear width. The room passes when one of its exterior windows
// does.
const escapeRoomApplies = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'room' &&
  projectYesNo(ctx, 'change_of_use') === true &&
  roomTypeOf(o) === 'bedroom' &&
  ix(ctx).exteriorOpeningsOf(o).some(isWindow);

function escapeWindow(o: ModelObject, ctx: RuleContext): Outcome {
  let firstMissing: Outcome | null = null;
  let best = 0;
  for (const w of ix(ctx).exteriorOpeningsOf(o as RoomObject).filter(isWindow)) {
    const area = codeNumber(w, 'net_clear_opening');
    const height = codeNumber(w, 'net_clear_height');
    const width = codeNumber(w, 'net_clear_width');
    if (area !== undefined) best = Math.max(best, area);
    if (area !== undefined && area < NUM.escapeSqFt - tol) continue;
    if (height !== undefined && height < NUM.escapeHeight - tol) continue;
    if (width !== undefined && width < NUM.escapeWidth - tol) continue;
    const need =
      area === undefined
        ? NEED.netClearOpening
        : height === undefined
          ? NEED.netClearHeight
          : width === undefined
            ? NEED.netClearWidth
            : null;
    if (need === null) return PASS;
    if (firstMissing === null) firstMissing = missingAt(need, w);
  }
  return firstMissing ?? fail({ netClearSqFt: best, requiredSqFt: NUM.escapeSqFt });
}

// ---------------------------------------------------------------------------------------------------------------
// Rooms in the work area (Level 2 and 3): ceilings, smoke alarms, receptacles, lights and ventilation.

const isLight = (o: ModelObject) => live(o) && isKind(o, 'device', 'recessed_light', 'ceiling_fan');
// EZD-2243 (vault/build/assumptions/EZD-2243.md): the floor receptacle is a duplex receptacle to the check text of
// EB-047, EB-048 and EB-049 ("duplex receptacle"); the dedicated receptacle an appliance creates serves that one
// appliance and is left out by name, except the washer's 125 V one, which EB-049 names ("near the laundry equipment on
// an independent circuit"). A dedicated receptacle on a 2-pole circuit is a 240 V one.
const isDuplexOrFloor = (o: ModelObject) => live(o) && isKind(o, 'device', 'receptacle_duplex', 'receptacle_floor');
const is240Dedicated = (o: ModelObject, model: RuleContext['model']) => {
  if (!isKind(o, 'device', 'receptacle_dedicated') || o.type !== 'device') return false;
  const id = o.data.attributes.circuit ?? null;
  const c = id === null ? undefined : model.objects.find((k) => k.type === 'circuit' && lower(k.id) === lower(id));
  return c !== undefined && c.type === 'circuit' && c.data.attributes.poles === 2;
};
const isLaundryReceptacle = (o: ModelObject, model: RuleContext['model']) =>
  isDuplexOrFloor(o) || (live(o) && isKind(o, 'device', 'receptacle_dedicated') && !is240Dedicated(o, model));
const countIn = (room: RoomObject, ctx: RuleContext, pred: (o: ModelObject) => boolean) => {
  const index = ix(ctx);
  return ctx.model.objects.filter((o) => pred(o) && inRoom(o, room, index)).length;
};

/** A work-area room of a Level 2 or 3 project whose type is one of `types` (and, when `askUntyped`, one with none). */
const workRoomOf =
  (types: readonly RoomType[], askUntyped = false) =>
  (o: ModelObject, ctx: RuleContext): o is RoomObject => {
    if (o.type !== 'room' || !atLeastLevel2(ctx) || !inWorkArea(o, ctx.model)) return false;
    if (isRoomTypeKnown(o)) return types.includes(roomTypeOf(o) as RoomType);
    return askUntyped;
  };
const askType = (room: RoomObject, r: Outcome): Outcome =>
  !isRoomTypeKnown(room) && r.status === 'fail' ? missing(NEED.roomType) : r;

// EB-038: a newly created room (bounded by at least one New wall) of a Level 2 or 3 project: its lowest ceiling point
// at least 7 ft (habitable rooms and halls; a room with no type is asked for it only when it would fail).
const HABITABLE_AND_HALL: readonly RoomType[] = ['bedroom', 'living', 'kitchen', 'hallway'];
const newlyCreated = (o: ModelObject, ctx: RuleContext) => {
  const index = ix(ctx);
  return (
    o.type === 'room' &&
    ctx.model.objects.some((w) => w.type === 'wall' && isNew(w) && inRoom(w, o, index))
  );
};
function newSpaceCeiling(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const s = roomCeiling(room, ctx);
  if (s === null) return missing(NEED.ceilingHeight);
  const low = Math.min(s.low, ...room.data.geometry.boundary.map((p) => ceilingHeightAt(s, p)));
  return askType(room, low >= NUM.ceiling - tol ? PASS : fail({ measured: low, required: NUM.ceiling }));
}

// EB-040: a Level 2 or 3 project gives every bedroom of the dwelling a smoke alarm (the catalog note: R314.2.2's whole
// dwelling); with no bedroom typed, the dwelling has one at all (on the anchor room).
const isSmokeAlarm = (o: ModelObject) => live(o) && isKind(o, 'device', 'smoke_detector', 'smoke_co_detector');
const bedrooms = (ctx: RuleContext) => ix(ctx).rooms.filter((r) => live(r) && roomTypeOf(r) === 'bedroom');
const smokeApplies = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'room' &&
  atLeastLevel2(ctx) &&
  (roomTypeOf(o) === 'bedroom' || (bedrooms(ctx).length === 0 && isAnchorRoom(o, ctx)));
function smokeAlarms(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const n = roomTypeOf(room) === 'bedroom' ? countIn(room, ctx, isSmokeAlarm) : ctx.model.objects.filter(isSmokeAlarm).length;
  return n > 0 ? PASS : fail({ smokeAlarms: 0 });
}

// EB-047: two duplex receptacles, or one plus a lighting outlet (a recessed light or ceiling fan).
function roomOutlets(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const duplex = countIn(room, ctx, isDuplexOrFloor);
  const lights = countIn(room, ctx, isLight);
  const ok = duplex >= NUM.duplexes || (duplex >= 1 && lights >= 1);
  return askType(room, ok ? PASS : fail({ receptacles: duplex, lights }));
}

// EB-048: two duplex receptacles in a kitchen.
function kitchenOutlets(o: ModelObject, ctx: RuleContext): Outcome {
  const duplex = countIn(o as RoomObject, ctx, isDuplexOrFloor);
  return duplex >= NUM.duplexes ? PASS : fail({ receptacles: duplex, required: NUM.duplexes });
}

// EB-049: a duplex receptacle in the laundry on an independent circuit: no other live device on that circuit.
function laundryOutlet(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const index = ix(ctx);
  const receptacles = ctx.model.objects.filter((d) => isLaundryReceptacle(d, ctx.model) && inRoom(d, room, index));
  if (receptacles.length === 0) return fail({ receptacles: 0 });
  let unset: ModelObject | undefined;
  for (const r of receptacles) {
    const circuit = r.type === 'device' ? (r.data.attributes.circuit ?? null) : null;
    if (circuit === null) {
      unset ??= r;
      continue;
    }
    const shared = ctx.model.objects.some(
      (d) =>
        d.type === 'device' &&
        d.id !== r.id &&
        live(d) &&
        lower(d.data.attributes.circuit ?? '') === lower(circuit),
    );
    if (!shared) return PASS;
  }
  return unset !== undefined ? missingAt(NEED.circuit, unset) : fail({ independentCircuit: false });
}

// EB-051 and EB-052: at least one lighting outlet.
function lightingOutlet(o: ModelObject, ctx: RuleContext): Outcome {
  return countIn(o as RoomObject, ctx, isLight) > 0 ? PASS : fail({ lights: 0 });
}
// EB-052: a utility or storage room (no basement or utility type: a closet, laundry or untyped room) holding equipment
// that needs service (an air handler or water heater).
const holdsEquipment = (o: ModelObject, ctx: RuleContext) =>
  countIn(
    o as RoomObject,
    ctx,
    (x) => live(x) && (isKind(x, 'hvac', 'air_handler') || isKind(x, 'fixture', 'water_heater')),
  ) > 0;

// EB-054: a reconfigured habitable room (R3-038's rooms in the work area of a Level 2 or 3 project) has natural
// ventilation by R3-038 (openable area 4 percent of the floor, EZD-611b) or an exhaust fan in the room. R3-038 lists a
// value it needs on the object that holds it (a window's openable area, a hood's type, a fan's whole-house value) and
// then has no answer for the room itself: EB-054 names that value on the same object. A room R3-038 does not check (not
// habitable, or one that borrows light: R3-039's) passes.
const R3_038 = ruleOf(FBC_R_CH3_RULES, 'R3-038');
const r38When = R3_038.when as NonNullable<CodeRule['when']>;
const r38Test = R3_038.test as NonNullable<CodeRule['test']>;
const ventilationApplies = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'room' && atLeastLevel2(ctx) && inWorkArea(o, ctx.model);
function ventilation(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  if (countIn(room, ctx, (x) => live(x) && isKind(x, 'hvac', 'exhaust_fan')) > 0) return PASS;
  if (r38When(room, ctx)) return r38Test(room, ctx);
  const index = ix(ctx);
  const holders = [
    ...index.exteriorOpeningsOf(room),
    ...ctx.model.objects.filter((x) => x.type === 'fixture' && live(x) && inRoom(x, room, index)),
    ...ctx.model.objects.filter((x) => x.type === 'hvac' && live(x)),
  ];
  for (const x of holders) {
    if (!r38When(x, ctx)) continue;
    const r = r38Test(x, ctx);
    if (r.status === 'missing') return missingAt(r.need, x);
  }
  return PASS;
}

// EB-012: a New smoke alarm's power. Sealed 10-year batteries instead of hard-wiring are for a repair or a Level 1
// alteration only; on a Level 2 or 3 project such an alarm warns.
function alarmPower(o: ModelObject, ctx: RuleContext): Outcome {
  const power = codeText(o, 'alarm_power');
  if (power === undefined) return missing(NEED.alarmPower);
  const level = levelOf(ctx.model);
  return power === 'sealed_10_year_battery' && level >= 2 ? fail({ alarmPower: power, level }) : PASS;
}

// EB-016: a New water closet: 1.6 gallons per flush maximum.
function flushVolume(o: ModelObject): Outcome {
  const gpf = codeNumber(o, 'gallons_per_flush');
  if (gpf === undefined) return missing(NEED.gallonsPerFlush);
  return gpf > NUM.gallonsPerFlush + tol ? fail({ gallonsPerFlush: gpf, maxGallonsPerFlush: NUM.gallonsPerFlush }) : PASS;
}

const R3_086 = ruleOf(FBC_R_CH3_3_RULES, 'R3-086');

// ---------------------------------------------------------------------------------------------------------------
// The rules.

const workAreaShown = (ctx: RuleContext) => workOf(ctx.model).roomIds.length > 0;

// EZD-619 (Q-0787; AC-EZD-619-3; vault/build/assumptions/EZD-619.md Settled row 2): the project value the check run
// sets when the permit set holds the cover A0.0, which prints the work-area plan whenever there is a work area. Not set
// (a run that did not read the set) is never a pass: EB-017 stays a Checklist item.
export const WORK_AREA_PLAN_PRINTED = 'work_area_plan_printed';
const workAreaPrinted = (ctx: RuleContext) => ctx.project[WORK_AREA_PLAN_PRINTED] === true;

const BODIES: Readonly<Record<string, RuleBody>> = {
  'EB-001': onProject(anyAltered),
  'EB-002': { appliesTo: ['room'], when: firstUnaltered },
  'EB-003': flood(true),
  // Information note: the work area (EZD-620's numbers; EZD-619 prints them on A0.0).
  'EB-004': onProject(workAreaShown),
  'EB-005': onProject(anyAltered),
  'EB-006': once('EB-006', WORK_TYPES, isNew),
  'EB-007': { appliesTo: ['room'], when: firstUnaltered },
  'EB-008': once('EB-008', WORK_TYPES, isNew),
  'EB-009': once('EB-009', ['pin'], (o) => isKind(o, 'pin', 'damage_moisture')),
  'EB-010': flood(false),
  'EB-011': {
    appliesTo: ['opening'],
    when: (o) => isNewWindow(o) && isReplacement(o),
    test: replacementGlazing,
  },
  'EB-012': { appliesTo: ['device'], when: (o) => isSmokeAlarm(o) && isNew(o), test: alarmPower },
  'EB-013': once('EB-013', ['pin'], (o) => isKind(o, 'pin', 'damage_moisture')),
  'EB-014': once('EB-014', ELECTRICAL, isNewElectrical),
  // A New duplex receptacle on an Existing circuit: a receptacle replaced on wiring that may have no ground.
  // EZD-2243: and a dedicated or floor receptacle, which the check text ("replacing two-prong receptacles") names too.
  'EB-015': once('EB-015', ['device'], (o, index) => {
    if (!(isDuplexOrFloor(o) || (live(o) && isKind(o, 'device', 'receptacle_dedicated'))) || !isNew(o) || o.type !== 'device') return false;
    const id = o.data.attributes.circuit ?? null;
    const circuit = id === null ? undefined : index.model.objects.find((c) => c.type === 'circuit' && lower(c.id) === lower(id));
    return circuit !== undefined && statusOf(circuit) === 'existing';
  }),
  'EB-016': { appliesTo: ['fixture'], when: (o) => isKind(o, 'fixture', 'toilet') && isNew(o), test: flushVolume },
  // Checklist item "Show the work area on the drawings" while the set does not print the work-area plan; passes
  // (no result) when A0.0 is in the permit set and prints it (EZD-619; EZD-616 Settled row 6).
  'EB-017': onProject((ctx) => workAreaShown(ctx) && !workAreaPrinted(ctx)),
  // Information notes: the alteration level.
  'EB-018': onProject((ctx) => anyAltered(ctx) && levelOf(ctx.model) === 1),
  'EB-019': onProject((ctx) => levelOf(ctx.model) === 2),
  'EB-020': onProject((ctx) => levelOf(ctx.model) === 3),
  'EB-021': onProject((ctx) => projectYesNo(ctx, 'change_of_use') === true),
  'EB-022': onProject(anyAltered),
  'EB-023': flood(false),
  'EB-024': once(
    'EB-024',
    ['wall', 'tile_layout', 'tile_shower', 'soffit', 'act_grid', 'ceiling_shape'],
    (o) => ['wall', 'tile_layout', 'tile_shower', 'soffit', 'act_grid', 'ceiling_shape'].includes(o.type) && isNew(o),
  ),
  'EB-025': { appliesTo: ['opening'], when: (o) => isNewWindow(o), test: fallProtection },
  'EB-026': { appliesTo: ['opening'], when: R3_086.when, test: R3_086.test },
  'EB-027': once('EB-027', WORK_TYPES, isNew),
  'EB-028': onProject(anyAltered),
  'EB-029': onProject(anyAltered),
  'EB-030': once(
    'EB-030',
    ['hvac', 'fixture', 'countertop_piece'],
    (o) =>
      isNew(o) &&
      (isKind(o, 'hvac', 'air_handler') || isKind(o, 'fixture', 'water_heater', 'tub') || o.type === 'countertop_piece'),
  ),
  // EZD-649 (Settled "Skylight wind and debris widening"): and a New skylight (../skylight-rules.ts).
  'EB-031': {
    appliesTo: ['opening', 'skylight'],
    when: (o, ctx) => newExteriorOpening(o, ctx) || isNewSkylight(o),
    test: (o) => (isSkylight(o) ? skylightWindLoad(o) : windLoad(o)),
  },
  'EB-032': located(
    'EB-032',
    ['room', 'opening'],
    (o, ctx) => isAnchorRoom(o, ctx) && hasNewExteriorWindow(ctx),
    preFbcGlazing,
  ),
  'EB-033': located(
    'EB-033',
    ['room', 'opening'],
    (o, ctx) => isAnchorRoom(o, ctx) && hasNewExteriorWindow(ctx),
    hvhzGlazing,
  ),
  // EZD-670 (Q-0791): an enclosed porch or sunroom: a Porch or lanai or Sunroom room with a New wall or opening along
  // its edges.
  'EB-034': { appliesTo: ['room'], when: enclosedPorchOrSunroom },
  'EB-035': onProject(anyAltered),
  'EB-036': once('EB-036', WORK_TYPES, (o, index) => isNew(o) && levelOf(index.model) >= 2),
  // A window added (New, not a replacement) to a room that is not itself New, on a Level 2 project.
  'EB-037': once(
    'EB-037',
    ['opening'],
    (o, index) =>
      isNewWindow(o) &&
      !isReplacement(o) &&
      levelOf(index.model) === 2 &&
      index.roomsOfOpening(o).some((r) => !isNew(r)),
  ),
  'EB-038': {
    appliesTo: ['room'],
    when: (o, ctx) => workRoomOf(HABITABLE_AND_HALL, true)(o, ctx) && newlyCreated(o, ctx),
    test: newSpaceCeiling,
  },
  // The stair's EB-041 runs since EZD-646; the guards' EB-039 and EB-042 since EZD-648 (../guard-ramp-loft-rules.ts).
  'EB-039': GUARD_BODIES['EB-039'] as RuleBody,
  'EB-040': { appliesTo: ['room'], when: smokeApplies, test: smokeAlarms },
  'EB-041': { appliesTo: ['stair'], when: existingStairApplies, test: existingHandrail },
  'EB-042': GUARD_BODIES['EB-042'] as RuleBody,
  'EB-043': once(
    'EB-043',
    ['beam', 'wall'],
    (o) => isNew(o) && (o.type === 'beam' || isBearingWall(o)),
  ),
  'EB-044': once(
    'EB-044',
    ['opening', 'room'],
    (o, index) =>
      (o.type === 'opening' && isNew(o) && hostOf(o, index)?.data.attributes.bearing === true) ||
      borderedByDemo(o, index, (w) => w.data.attributes.bearing),
  ),
  'EB-045': once(
    'EB-045',
    ['opening', 'room'],
    (o, index) =>
      (o.type === 'opening' && isNew(o) && index.isExteriorOpening(o)) ||
      borderedByDemo(o, index, (w) => index.isOuterWall(w)),
  ),
  'EB-046': once('EB-046', ELECTRICAL, (o, index) => isNewElectrical(o) && levelOf(index.model) >= 2),
  'EB-047': { appliesTo: ['room'], when: workRoomOf(['bedroom', 'living'], true), test: roomOutlets },
  'EB-048': { appliesTo: ['room'], when: workRoomOf(['kitchen']), test: kitchenOutlets },
  'EB-049': located('EB-049', ['room', 'device'], workRoomOf(['laundry']), laundryOutlet),
  // Checklist item: a New receptacle; its GFCI is the NEC rule's (EZD-630, Settled row 1).
  // EZD-2243: "New receptacle outlets": the dedicated and floor receptacles too.
  'EB-050': once('EB-050', ['device'], (o) =>
    isNew(o) && isKind(o, 'device', 'receptacle_duplex', 'receptacle_240v', 'receptacle_dedicated', 'receptacle_floor'),
  ),
  'EB-051': { appliesTo: ['room'], when: workRoomOf(['bath', 'hallway', 'garage']), test: lightingOutlet },
  'EB-052': {
    appliesTo: ['room'],
    when: (o, ctx) => workRoomOf(['closet', 'laundry', 'other'], true)(o, ctx) && holdsEquipment(o, ctx),
    test: lightingOutlet,
  },
  // Checklist item: a panel in a work-area room; its clearance is the NEC rule's (EZD-631, Settled row 1).
  'EB-053': once(
    'EB-053',
    ['panel'],
    (o, index) => o.type === 'panel' && index.roomsOf(o).some((r) => inWorkArea(r, index.model)),
  ),
  'EB-054': located('EB-054', ['room', 'opening', 'fixture', 'hvac'], ventilationApplies, ventilation),
  'EB-055': once(
    'EB-055',
    ['fixture'],
    (o, index) => isNew(o) && isKind(o, 'fixture', 'range', 'cooktop', 'dryer') && levelOf(index.model) >= 2,
  ),
  'EB-056': onProject((ctx) => levelOf(ctx.model) === 3),
  'EB-057': onProject(
    (ctx) => levelOf(ctx.model) === 3 && ['townhouse', 'two_family'].includes(projectText(ctx, 'dwelling_type') ?? ''),
  ),
  'EB-058': onProject(
    (ctx) => levelOf(ctx.model) === 3 && ctx.model.objects.some((o) => structural(o, ix(ctx))),
  ),
  'EB-059': onProject((ctx) => projectYesNo(ctx, 'change_of_use') === true),
  'EB-060': located('EB-060', ['room', 'opening'], escapeRoomApplies, escapeWindow),
};

export const FBC_EB_RULES: readonly CodeRule[] = Object.entries(FBC_EB_META).map(([id, meta]) => {
  const sections: Record<string, string> = { [FBC8]: meta.section };
  if (meta.eighthOnly !== true) sections[FBC9] = meta.section;
  return {
    id,
    code: meta.code,
    type: FBC_EB_AS_REMINDER.includes(id) ? R : meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as RuleBody),
  };
});

export const slot = defineRuleSetSlot({
  ticket: 'EZD-618',
  code: 'Existing Building',
  part: '(1 of 1)',
  // Per edition, so a rule with no section in an edition (EB-015 in the 9th) is left out of it.
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    editions.flatMap((edition) =>
      slotRuleSets(
        [edition],
        [...GEOMETRY_RULES, ...FBC_EB_RULES].filter((r) => r.sections[edition] !== undefined),
      ),
    ),
});
