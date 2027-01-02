// EZD-623 slot · Code rules: Energy Conservation (1 of 1) (code: Energy Conservation; part: (1 of 1)). Made empty by EZD-2061; EZD-623
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-energy/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-energy.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-623 (phase-06 EZD-623; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-623.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Energy
// Conservation, catalog rules EN-001 to EN-065 (vault/spec/code-rules.json): 11 Automatic, 19 Needs data and 35
// Reminders. Each Automatic and Needs data rule has its test, with the numbers of the catalog's check text; each Reminder
// is shown once when its trigger is in the model. Every rule starts not yet verified (R19). The catalog is never imported
// at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-energy.test.ts compares the two.
//
// Built the way EZD-618 built Existing Building (on EZD-611b's helpers): a value not set is never a pass and is named in
// the words of its field, on the object that holds it. The climate zone comes from the county (EZD-620).
//
// Registered as Reminders (Checklist items), their catalog type kept in the metadata:
// - EN-018, EN-032, EN-054, EN-062, EN-065 (EZD-616 Settled "Automatic and Needs data rules that run as Checklist
//   items"): thermostats are not drawn, Table C404.2 is not transcribed, a removed finish is not modeled, prior room use
//   is not stored.
// - EN-037 to EN-039 (Settled row 1, Q-0780): v1 stores no Manual J load.
// EN-001, EN-002 and EN-045 are classifiers (EZD-616 Settled "Classifier and count rules"): an information note, never a
// warning.
import {
  climateZoneOf,
  type CodeRule,
  type ModelDocument,
  type ModelObject,
  type ObjectType,
  type RuleContext,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import { tubsAndShowersAgainst } from '@ezdraft/geometry/code-check/rules/fbc-construction-2';
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-energy';
import type { CodeEdition } from '../../code-edition/editions';
import {
  NEVER,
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
import { newWoodFireplace } from '../fireplace-rules';
import { isNewSkylight, isSkylight, skylightNfrc, skylightRatings } from '../skylight-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  floorAreaSqFt,
  isAnchorRoom,
  isDemo,
  isNew,
  kindOf,
  statusOf,
  type ModelIndex,
  type OpeningObject,
  type RoomObject,
  type WallObject,
} from '../model-index';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const CODE = 'FBC-EC';

const EC = 'https://codes.iccsafe.org/content/FLEC2023P1/';
const URL_1 = `${EC}chapter-1-re-scope-and-administration`;
const URL_2 = `${EC}chapter-2-re-definitions`;
const URL_3 = `${EC}chapter-3-re-general-requirements`;
const URL_4 = `${EC}chapter-4-re-residential-energy-efficiency`;
const URL_5 = `${EC}chapter-5-re-existing-buildings`;

type Meta = {
  // The catalog's type; the type registered with the engine may be Reminder (see the header).
  type: RuleType;
  trigger: RuleTrigger;
  // The section per edition; null where the edition has none (EN-036 is 9th Edition only).
  now: string | null;
  next: string;
  // The catalog's url; null where it has none (EN-036).
  url: string | null;
};
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const NW: RuleTrigger = 'new_work';
const WD: RuleTrigger = 'whole_dwelling';
const CU: RuleTrigger = 'change_of_use';
const m = (type: RuleType, trigger: RuleTrigger, section: string, url: string | null): Meta => ({
  type,
  trigger,
  now: section,
  next: section,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url); every rule is FBC-EC.
export const FBC_EC_META: Readonly<Record<string, Meta>> = {
  'EN-001': m(N, WD, 'R101.4.2', URL_1),
  'EN-002': m(A, WD, 'R202 (definition: Renovated building)', URL_2),
  'EN-003': m(R, NW, 'R103.2', URL_1),
  'EN-004': m(R, NW, 'R101.5.1', URL_1),
  'EN-005': m(R, NW, 'R303.1.1.2', URL_3),
  'EN-006': m(N, NW, 'R303.1.3', URL_3),
  'EN-007': m(N, NW, 'Table R402.1.2', URL_4),
  'EN-008': m(N, NW, 'R402.2.2', URL_4),
  'EN-009': m(R, NW, 'R402.2.3', URL_4),
  'EN-010': m(R, NW, 'R402.2.4', URL_4),
  'EN-011': m(A, NW, 'R402.4.1.1', URL_4),
  'EN-012': m(R, NW, 'R402.4.1.1', URL_4),
  'EN-013': m(R, NW, 'R402.4.1.2', URL_4),
  'EN-014': m(R, NW, 'R402.4.2', URL_4),
  'EN-015': m(N, NW, 'R402.4.3', URL_4),
  'EN-016': m(A, NW, 'R402.4.5', URL_4),
  'EN-017': m(R, NW, 'R402.4.6', URL_4),
  'EN-018': m(A, NW, 'R403.1.1', URL_4),
  'EN-019': m(R, NW, 'R403.1.2', URL_4),
  'EN-020': m(R, NW, 'R403.1.3', URL_4),
  'EN-021': m(N, NW, 'R403.3.1', URL_4),
  'EN-022': m(R, NW, 'R403.3.2', URL_4),
  'EN-023': m(N, NW, 'R403.3.3', URL_4),
  'EN-024': m(N, NW, 'R503.1.2 exception', URL_5),
  'EN-025': m(R, NW, 'R403.3.5', URL_4),
  'EN-026': m(N, NW, 'R403.3.6', URL_4),
  'EN-027': m(R, NW, 'R403.4', URL_4),
  'EN-028': m(R, NW, 'R403.5.1', URL_4),
  'EN-029': m(R, NW, 'R403.5.3', URL_4),
  'EN-030': m(R, NW, 'R403.5.5', URL_4),
  'EN-031': m(R, NW, 'R403.5.6.1', URL_4),
  'EN-032': m(N, NW, 'R403.5.6.2', URL_4),
  'EN-033': m(R, NW, 'R403.6', URL_4),
  'EN-034': m(N, NW, 'R403.6.1', URL_4),
  'EN-035': m(R, NW, 'R403.6.2', URL_4),
  // "R403.6.3 (9th Edition only)": no 8th Edition section (EZD-616 Settled "Edition sentinels"); the catalog has no url.
  'EN-036': { type: R, trigger: NW, now: null, next: 'R403.6.3', url: null },
  'EN-037': m(N, NW, 'R403.7.1', URL_4),
  'EN-038': m(N, NW, 'R403.7.1.1', URL_4),
  'EN-039': m(N, NW, 'R403.7.1.2', URL_4),
  'EN-040': m(R, NW, 'R403.13', URL_4),
  'EN-041': m(N, NW, 'R404.1', URL_4),
  'EN-042': m(R, NW, 'R404.1.1', URL_4),
  'EN-043': m(R, NW, 'R501.1.1', URL_5),
  'EN-044': m(R, NW, 'R501.5', URL_5),
  'EN-045': m(N, WD, 'R501.6', URL_5),
  'EN-046': m(R, NW, 'R501.7', URL_5),
  'EN-047': m(N, NW, 'R501.7 exc. 1-2', URL_5),
  'EN-048': m(R, NW, 'R501.7 exc. 3', URL_5),
  'EN-049': m(N, NW, 'R501.7 exc. 5', URL_5),
  'EN-050': m(R, NW, 'R501.7.1', URL_5),
  'EN-051': m(A, NW, 'R501.7.2', URL_5),
  'EN-052': m(R, NW, 'R503.1', URL_5),
  'EN-053': m(R, NW, 'R503.1.1', URL_5),
  'EN-054': m(A, NW, 'R503.1.1 exc. 2', URL_5),
  'EN-055': m(R, NW, 'R503.1.1 exc. 3', URL_5),
  'EN-056': m(A, NW, 'R503.1.1.1', URL_5),
  'EN-057': m(A, NW, 'R503.1.1.1', URL_5),
  'EN-058': m(N, NW, 'R503.1.1.1', URL_5),
  'EN-059': m(R, NW, 'R503.1.2', URL_5),
  'EN-060': m(R, NW, 'R503.1.3', URL_5),
  'EN-061': m(A, NW, 'R503.1.4', URL_5),
  'EN-062': m(A, CU, 'R503.2', URL_5),
  'EN-063': m(R, NW, 'R504.2', URL_5),
  'EN-064': m(R, CU, 'R505.1', URL_5),
  'EN-065': m(A, CU, 'R505.2', URL_5),
};

// The Automatic and Needs data rules the engine lists as Reminders (header).
export const FBC_EC_AS_REMINDER: readonly string[] = [
  'EN-018',
  'EN-032',
  'EN-037',
  'EN-038',
  'EN-039',
  'EN-054',
  'EN-062',
  'EN-065',
];

// The classifiers: their result is an information note, never a warning (header).
export const FBC_EC_NOTES: readonly string[] = ['EN-001', 'EN-002', 'EN-045'];

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_EC_NEED = {
  // Project fields.
  renovationCost: 'Renovation cost',
  assessedValue: 'Assessed structure value',
  addsConditioning: 'Adds conditioning to unconditioned space',
  historic: 'Historic designation',
  county: 'County',
  atticPresent: 'Attic at least 30 in. high over 30 sq ft',
  compliancePath: 'Energy compliance path',
  ductLeakage: 'Duct leakage test result',
  // Object fields.
  nfrcU: 'NFRC U-factor',
  nfrcShgc: 'NFRC SHGC',
  airInfiltration: 'Air infiltration rate',
  insulationR: 'Insulation R-value',
  reducedArea: 'Reduced-insulation ceiling area',
  ductLocation: 'Duct location',
  ductR: 'Duct insulation R-value',
  ductLength: 'Duct length',
  equipmentLocation: 'Equipment location',
  distanceToAccess: 'Passage length from access',
  fanCfm: 'Fan airflow',
  fanWatts: 'Fan watts',
  wholeHouse: 'Whole-house ventilation fan',
  efficacy: 'Efficacy',
  heatingType: 'Primary heating type',
  ahri: 'AHRI certificate number',
} as const;
const NEED = FBC_EC_NEED;

// Numbers from the catalog's check text (and, where it has none, its note, cited).
export const FBC_EC_NUMBERS = {
  renovatedShare: 0.3, // EN-002: cost / assessed structure value greater than 0.30
  ceilingZone1: 30, // EN-007: Zone 1 ceiling R-30 ...
  ceilingZone2: 38, // ... Zone 2 ceiling R-38
  frameWall: 13, // EN-007: wood-frame wall R-13 (both zones)
  massWallZone1: 3, // EN-007: mass wall R-3 in Zone 1 ...
  massWallZone2: 4, // ... R-4 in Zone 2
  reducedCeilingR: 30, // EN-008: where more than R-30 is required ...
  reducedMaxSqFt: 500, // ... up to 500 sq ft ...
  reducedMaxShare: 0.2, // ... or 20 percent of the insulated ceiling area, whichever is less
  windowLeakage: 0.3, // EN-015: windows, skylights and sliding glass doors 0.3 cfm per sq ft
  doorLeakage: 0.5, // ... swinging doors 0.5 cfm per sq ft
  smallDuctIn: 3, // EN-021: ducts 3 in. diameter and larger ...
  atticLarge: 8, // ... in attics R-8 ...
  atticSmall: 6, // ... R-6 for smaller
  outsideLarge: 6, // ... elsewhere outside the envelope R-6 ...
  outsideSmall: 4.2, // ... and R-4.2
  leakagePer100: 4, // EN-023: 4 cfm or less per 100 sq ft of conditioned floor area
  extensionFt: 40, // EN-024: flag when the new duct length in unconditioned space reaches 40 ft
  serviceFt: 6, // EN-026: service panel within 6 ft of an attic access (performance path)
  fanSplitCfm: 90, // EN-034: bath or utility fan under 90 cfm ...
  fanSmall: 2.8, // ... 2.8 cfm/W; ...
  fanLarge: 3.5, // ... 90 cfm and over 3.5 cfm/W
  luminaire: 45, // EN-041: at least 45 lumens per watt
  deemedDuctR: 6, // EN-049: R-6 is deemed sufficient
  uZone2: 0.4, // EN-056: Zone 2 maximum U-factor 0.40 ...
  uZone2Impact: 0.65, // ... or 0.65 for impact-rated units
  shgc: 0.25, // EN-057: maximum SHGC 0.25 in Climate Zones 1 and 2
  newLightShare: 10, // EN-061: replacing fewer than 10 percent of the luminaires in a space is exempt
} as const;
const NUM = FBC_EC_NUMBERS;

const tol = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read in the model.

const isHvac = (o: ModelObject, ...kinds: string[]) => o.type === 'hvac' && kinds.includes(kindOf(o) ?? '');
const isEquipment = (o: ModelObject) => isHvac(o, 'air_handler', 'condenser');
const isFixture = (o: ModelObject, ...kinds: string[]) => o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const isWaterHeater = (o: ModelObject) => isFixture(o, 'water_heater');
const isDuct = (o: ModelObject) => o.type === 'duct_run';
const isLight = (o: ModelObject) => o.type === 'device' && kindOf(o) === 'recessed_light';
const isOuterWall = (o: ModelObject, index: ModelIndex): o is WallObject => o.type === 'wall' && index.isOuterWall(o);
const isExteriorOpening = (o: ModelObject, index: ModelIndex): o is OpeningObject =>
  o.type === 'opening' && index.isExteriorOpening(o);
const anyAltered = (ctx: RuleContext) => ix(ctx).scope.anyAltered;
const has = (model: ModelDocument, pred: (o: ModelObject) => boolean) => model.objects.some(pred);

/** A Reminder or classifier of the project as a whole: shown once, on the anchor room, when the condition holds. */
const onProject = (cond: (ctx: RuleContext) => boolean): RuleBody => ({
  appliesTo: ['room'],
  when: (o, ctx) => cond(ctx) && isAnchorRoom(o, ctx),
});

// Every type the plan draws with a status of its own (EN-044's "new materials": the first New one).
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
  'countertop_piece',
  'tile_layout',
  'beam',
  'panel',
  'circuit',
  'ceiling_shape',
  'act_grid',
  'duct_run',
];

// The climate zone of the project's county (EZD-620): 1 or 2, null when no county is set.
const zoneOf = (ctx: RuleContext) => climateZoneOf(projectText(ctx, 'county'));

// A floor is the top floor when no floor of the model is above it (floor `order`); a level with no floor object (a
// one-storey model) is the top floor. EZD-616 Settled "Values the rules take from other rules' needs fields": a ceiling
// under an attic is a top-floor room's when RC-079's Attic present is yes.
const floorOrder = (model: ModelDocument, level: string): number | undefined => {
  const f = model.objects.find((o) => o.type === 'floor' && lower(o.id) === lower(level));
  return f?.type === 'floor' ? f.data.order : undefined;
};
const levelOf = (o: ModelObject): string | undefined => (o.data as { level?: unknown }).level as string | undefined;
function isTopFloor(o: ModelObject, model: ModelDocument): boolean {
  const level = levelOf(o);
  const own = level === undefined ? undefined : floorOrder(model, level);
  if (own === undefined) return true;
  return !model.objects.some((f) => f.type === 'floor' && f.data.order > own);
}

// The rooms an outer wall bounds.
const outerWallRooms = (index: ModelIndex): RoomObject[] => {
  const out: RoomObject[] = [];
  for (const w of index.model.objects) {
    if (!isOuterWall(w, index) || !live(w)) continue;
    for (const b of index.bordersOf(w)) if (!out.some((r) => sameId(r, b.room))) out.push(b.room);
  }
  return out;
};
const boundedByOuterWall = (room: ModelObject, index: ModelIndex) =>
  room.type === 'room' && outerWallRooms(index).some((r) => sameId(r, room));
const inRoom = (o: ModelObject, room: ModelObject, index: ModelIndex) =>
  index.roomsOf(o).some((r) => sameId(r, room));

// ---------------------------------------------------------------------------------------------------------------
// The renovated building (EN-001, EN-002): the 30 percent rule.

// The percent the cost is of the structure value, and whether it is over 30 percent; undefined when a value is not
// set (a value of 0 or less is not a structure value).
function renovation(ctx: RuleContext): { percent: number; renovated: boolean } | undefined {
  const cost = projectNumber(ctx, 'renovation_cost');
  const value = projectNumber(ctx, 'assessed_value');
  if (cost === undefined || value === undefined || value <= 0) return undefined;
  // cost / value > 0.30, kept in whole numbers so 0.30 exactly is not renovated.
  return { percent: r2((cost / value) * 100), renovated: cost * 100 > value * NUM.renovatedShare * 100 };
}
const renovated = (ctx: RuleContext) => renovation(ctx)?.renovated === true;

function renovationNeed(ctx: RuleContext): Outcome | null {
  if (projectNumber(ctx, 'renovation_cost') === undefined) return missing(NEED.renovationCost);
  if (renovation(ctx) === undefined) return missing(NEED.assessedValue);
  return null;
}

// EN-001: the Energy code covers the existing dwelling when it changes occupancy, has conditioning added to
// unconditioned space, or is a renovated building; otherwise it is exempt (no result).
function energyCodeApplies(_o: ModelObject, ctx: RuleContext): Outcome {
  if (projectYesNo(ctx, 'change_of_use') === true) return fail({ changeOfUse: true });
  if (projectYesNo(ctx, 'adds_conditioned_space') === true) return fail({ addsConditioning: true });
  const need = renovationNeed(ctx);
  if (need !== null) return need;
  const r = renovation(ctx) as { percent: number; renovated: boolean };
  if (r.renovated) return fail({ percent: r.percent });
  return projectYesNo(ctx, 'adds_conditioned_space') === undefined ? missing(NEED.addsConditioning) : PASS;
}

// EN-002: an alteration of the insulation, HVAC, water heating or exterior envelope (a New or Demo outer wall, exterior
// opening, air handler, condenser, duct run or water heater) costing more than 30 percent of the structure value.
const changesEnergySystems = (index: ModelIndex) =>
  index.model.objects.some(
    (o) =>
      (isNew(o) || isDemo(o)) &&
      (isOuterWall(o, index) || isExteriorOpening(o, index) || isEquipment(o) || isDuct(o) || isWaterHeater(o)),
  );
function renovatedBuilding(_o: ModelObject, ctx: RuleContext): Outcome {
  const need = renovationNeed(ctx);
  if (need !== null) return need;
  const r = renovation(ctx) as { percent: number; renovated: boolean };
  return r.renovated ? fail({ percent: r.percent }) : PASS;
}

// EN-045: a historic dwelling may be relieved of the Energy provisions by a signed report (a note); not historic passes.
function historicRelief(_o: ModelObject, ctx: RuleContext): Outcome {
  const historic = projectYesNo(ctx, 'historic_designation');
  if (historic === undefined) return missing(NEED.historic);
  return historic ? fail({ historic: true }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Envelope: windows, doors, insulation and air sealing.

const newExteriorWindow = (o: ModelObject, ctx: RuleContext): o is OpeningObject =>
  isWindow(o) && isNew(o) && ix(ctx).isExteriorOpening(o);
const newExteriorOpening = (o: ModelObject, ctx: RuleContext): o is OpeningObject =>
  (isWindow(o) || isDoor(o)) && isNew(o) && ix(ctx).isExteriorOpening(o);

// EN-006: a New exterior window carries its NFRC U-factor and SHGC (the labeled values).
function nfrcLabel(o: ModelObject): Outcome {
  if (codeNumber(o, 'nfrc_u_factor') === undefined) return missing(NEED.nfrcU);
  if (codeNumber(o, 'nfrc_shgc') === undefined) return missing(NEED.nfrcShgc);
  return PASS;
}

// EN-058 (EZD-649): the skylight's ratings against its zone; the county is the project's.
function skylightZoneRatings(o: ModelObject, ctx: RuleContext): Outcome {
  const zone = zoneOf(ctx);
  if (zone === null) return projectMissing(ctx, NEED.county);
  return skylightRatings(o, ctx.edition, zone);
}

// EN-015: labeled air infiltration of a New exterior window at most 0.3 cfm per sq ft, of a New exterior door 0.5 (the
// model has no sliding door, so every door is a swinging door).
function airLeakage(o: ModelObject): Outcome {
  const rate = codeNumber(o, 'air_infiltration_rate');
  if (rate === undefined) return missing(NEED.airInfiltration);
  const max = isDoor(o) ? NUM.doorLeakage : NUM.windowLeakage;
  return rate > max + tol ? fail({ cfmPerSqFt: rate, maxCfmPerSqFt: max }) : PASS;
}

// EN-007: the R-value of a New outer wall (wood-frame R-13; a masonry wall, RC-026's value, R-3 in Zone 1 and R-4 in
// Zone 2) and of the ceiling of a New top-floor room (R-30 in Zone 1, R-38 in Zone 2).
const insulationApplies = (o: ModelObject, ctx: RuleContext) =>
  isNew(o) && (isOuterWall(o, ix(ctx)) || (o.type === 'room' && isTopFloor(o, ctx.model)));
function insulation(o: ModelObject, ctx: RuleContext): Outcome {
  const zone = zoneOf(ctx);
  if (zone === null) return projectMissing(ctx, NEED.county);
  const rValue = codeNumber(o, 'insulation_r_value');
  if (rValue === undefined) return missing(NEED.insulationR);
  const required =
    o.type === 'room'
      ? zone === 1
        ? NUM.ceilingZone1
        : NUM.ceilingZone2
      : codeYesNo(o, 'masonry_wall') === true
        ? zone === 1
          ? NUM.massWallZone1
          : NUM.massWallZone2
        : NUM.frameWall;
  return rValue < required - tol ? fail({ rValue, requiredRValue: required, zone }) : PASS;
}

// EN-008: a sloped (single-slope or vaulted) ceiling of a room in the work, in Zone 2 where more than R-30 is required:
// the reduced-insulation area is at most 500 sq ft or 20 percent of the insulated ceiling area (the floor area of the
// top-floor rooms), whichever is less. Zone 1 requires R-30, so no reduction is needed.
const SLOPED = ['single_slope', 'vaulted'];
const reducedApplies = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'room' &&
  ix(ctx).scope.isAltered(o) &&
  SLOPED.includes(o.data.attributes.ceilingType ?? 'flat') &&
  isTopFloor(o, ctx.model);
function reducedCeiling(o: ModelObject, ctx: RuleContext): Outcome {
  const zone = zoneOf(ctx);
  if (zone === null) return projectMissing(ctx, NEED.county);
  if (zone === 1) return PASS;
  const area = codeNumber(o, 'reduced_insulation_area');
  if (area === undefined) return missing(NEED.reducedArea);
  const ceiling = ix(ctx)
    .rooms.filter((r) => live(r) && isTopFloor(r, ctx.model))
    .reduce((sum, r) => sum + floorAreaSqFt(r), 0);
  const max = Math.min(NUM.reducedMaxSqFt, NUM.reducedMaxShare * ceiling);
  return area > max + tol ? fail({ reducedSqFt: area, maxSqFt: r2(max) }) : PASS;
}

// EN-011: a New tub or shower placed against an outer wall: the air barrier and insulation go in first.
const isTubOrShower = (o: ModelObject) => isFixture(o, 'tub', 'shower_prefab') || o.type === 'tile_shower';
function tubOnOuterWall(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const against = ctx.model.objects.some(
    (w) => isOuterWall(w, index) && live(w) && tubsAndShowersAgainst(w, [o]).length > 0,
  );
  return against ? fail({ exteriorWall: true }) : PASS;
}

// EN-016: a New recessed light under an attic (a top-floor light when Attic present is yes) is IC-rated and airtight.
function recessedInEnvelope(o: ModelObject, ctx: RuleContext): Outcome {
  const attic = projectYesNo(ctx, 'attic_present');
  if (attic === undefined) return projectMissing(ctx, NEED.atticPresent);
  if (!attic || !isTopFloor(o, ctx.model)) return PASS;
  // Settled "EN-016": it fails unless both flags are set (a flag not set counts as off).
  const ic = codeYesNo(o, 'ic_rated') === true;
  const airtight = codeYesNo(o, 'airtight') === true;
  return ic && airtight ? PASS : fail({ icRated: ic, airtight });
}

// EN-056 and EN-057: the New exterior windows, area-weighted (width x height). Once, on the anchor room; a rating a
// window lacks is asked on that window.
const newWindowsOf = (ctx: RuleContext) => ctx.model.objects.filter((o) => newExteriorWindow(o, ctx));
const areaOf = (o: OpeningObject) => o.data.attributes.width * o.data.attributes.height;
const windowsApply = (o: ModelObject, ctx: RuleContext) => isAnchorRoom(o, ctx) && newWindowsOf(ctx).length > 0;

function windowU(_o: ModelObject, ctx: RuleContext): Outcome {
  const zone = zoneOf(ctx);
  if (zone === null) return projectMissing(ctx, NEED.county);
  if (zone === 1) return PASS;
  let area = 0;
  let u = 0;
  let max = 0;
  for (const w of newWindowsOf(ctx)) {
    const value = codeNumber(w, 'nfrc_u_factor');
    if (value === undefined) return missingAt(NEED.nfrcU, w);
    const a = areaOf(w);
    const limit = w.data.attributes.impactRating === 'impact_rated' ? NUM.uZone2Impact : NUM.uZone2;
    area += a;
    u += value * a;
    max += limit * a;
  }
  return u > max + tol * area ? fail({ uFactor: r2(u / area), maxUFactor: r2(max / area) }) : PASS;
}

function windowShgc(_o: ModelObject, ctx: RuleContext): Outcome {
  let area = 0;
  let shgc = 0;
  for (const w of newWindowsOf(ctx)) {
    const value = codeNumber(w, 'nfrc_shgc');
    if (value === undefined) return missingAt(NEED.nfrcShgc, w);
    area += areaOf(w);
    shgc += value * areaOf(w);
  }
  return shgc > (NUM.shgc + tol) * area ? fail({ shgc: r2(shgc / area), maxShgc: NUM.shgc }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Ducts (EZD-623 Settled "Duct triggers": a New duct run; its typed location, R-value and length).

const newDucts = (model: ModelDocument) => model.objects.filter((o) => isDuct(o) && isNew(o));
const ductLocation = (o: ModelObject) => codeText(o, 'duct_location');
const isRound = (o: ModelObject) => o.type === 'duct_run' && o.data.attributes.size.shape === 'round';
// The smaller of a duct's sizes: a round duct's diameter, a rectangular duct's smaller side.
const ductSize = (o: ModelObject): number => {
  if (o.type !== 'duct_run') return 0;
  const s = o.data.attributes.size;
  return s.shape === 'round' ? s.diameter : Math.min(s.width, s.height);
};

// EN-021: a New duct run outside the thermal envelope: in an attic R-8 (3 in. and larger) or R-6; elsewhere R-6 or
// R-4.2. Ducts in conditioned space are exempt.
function ductInsulation(o: ModelObject): Outcome {
  const location = ductLocation(o);
  if (location === undefined) return missing(NEED.ductLocation);
  if (location === 'conditioned') return PASS;
  const rValue = codeNumber(o, 'duct_r_value');
  if (rValue === undefined) return missing(NEED.ductR);
  const large = ductSize(o) >= NUM.smallDuctIn - tol;
  const required =
    location === 'attic'
      ? large
        ? NUM.atticLarge
        : NUM.atticSmall
      : large
        ? NUM.outsideLarge
        : NUM.outsideSmall;
  return rValue < required - tol ? fail({ rValue, requiredRValue: required, location, round: isRound(o) }) : PASS;
}

// An existing duct system the New runs extend: an Existing duct run or air handler that stays.
const existingSystem = (model: ModelDocument) =>
  has(model, (o) => (isDuct(o) || isHvac(o, 'air_handler')) && statusOf(o) === 'existing');

// The typed length of the New runs in unconditioned space; an Outcome when a run lacks its location or length.
function unconditionedLength(ctx: RuleContext): { feet: number; runs: number } | Outcome {
  let feet = 0;
  let runs = 0;
  for (const d of newDucts(ctx.model)) {
    const location = ductLocation(d);
    if (location === undefined) return missingAt(NEED.ductLocation, d);
    if (location === 'conditioned') continue;
    const length = codeNumber(d, 'duct_length');
    if (length === undefined) return missingAt(NEED.ductLength, d);
    feet += length;
    runs += 1;
  }
  return { feet, runs };
}
const isOutcome = (v: object): v is Outcome => 'status' in v;

// EN-023: New ducts outside the thermal envelope are leakage-tested: 4 cfm per 100 sq ft of conditioned floor area (the
// sum of the room areas) at most. An extension of an existing system with under 40 ft of new duct in unconditioned
// space is not tested (EN-024).
const ductsApply = (o: ModelObject, ctx: RuleContext) => isAnchorRoom(o, ctx) && newDucts(ctx.model).length > 0;
function ductLeakage(_o: ModelObject, ctx: RuleContext): Outcome {
  const length = unconditionedLength(ctx);
  if (isOutcome(length)) return length;
  if (length.runs === 0) return PASS;
  if (existingSystem(ctx.model) && length.feet < NUM.extensionFt - tol) return PASS;
  const result = projectNumber(ctx, 'duct_leakage_test');
  if (result === undefined) return projectMissing(ctx, NEED.ductLeakage);
  const floor = ix(ctx).rooms.filter(live).reduce((sum, r) => sum + floorAreaSqFt(r), 0);
  const max = (NUM.leakagePer100 * floor) / 100;
  return result > max + tol ? fail({ leakageCfm: result, maxCfm: r2(max) }) : PASS;
}

// EN-024: an existing system extended by New runs: 40 ft or more of new duct in unconditioned space is flagged (the
// leakage test is required).
const extensionApplies = (o: ModelObject, ctx: RuleContext) => ductsApply(o, ctx) && existingSystem(ctx.model);
function ductExtension(_o: ModelObject, ctx: RuleContext): Outcome {
  const length = unconditionedLength(ctx);
  if (isOutcome(length)) return length;
  return length.feet >= NUM.extensionFt - tol ? fail({ lengthFt: length.feet, limitFt: NUM.extensionFt }) : PASS;
}

// EN-049: a New duct run where a run is removed (Demo): at least the removed run's R-value, or R-6.
const replacedDuctApplies = (o: ModelObject, ctx: RuleContext) =>
  isDuct(o) && isNew(o) && has(ctx.model, (d) => isDuct(d) && isDemo(d));
function replacementDuct(o: ModelObject, ctx: RuleContext): Outcome {
  const rValue = codeNumber(o, 'duct_r_value');
  if (rValue === undefined) return missing(NEED.ductR);
  if (rValue >= NUM.deemedDuctR - tol) return PASS;
  let removed = 0;
  for (const d of ctx.model.objects) {
    if (!isDuct(d) || !isDemo(d)) continue;
    const old = codeNumber(d, 'duct_r_value');
    // A removed run is not listed (the engine gives a demolished object no result): its value is asked on the new run.
    if (old === undefined) return missing(NEED.ductR);
    removed = Math.max(removed, old);
  }
  return rValue < removed - tol ? fail({ rValue, removedRValue: removed }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Equipment, fans and lights.

// EN-026: a New air handler in the attic: not under the prescriptive path; under the performance or ERI path its
// service panel within 6 ft of the attic access.
function atticAirHandler(o: ModelObject, ctx: RuleContext): Outcome {
  const location = codeText(o, 'equipment_location');
  if (location === undefined) return missing(NEED.equipmentLocation);
  if (location !== 'attic') return PASS;
  const path = projectText(ctx, 'energy_compliance_path');
  if (path === undefined) return projectMissing(ctx, NEED.compliancePath);
  if (path === 'prescriptive') return fail({ path });
  const distance = codeNumber(o, 'distance_to_access');
  if (distance === undefined) return missing(NEED.distanceToAccess);
  return distance > NUM.serviceFt + tol ? fail({ path, distanceFt: distance, maxFt: NUM.serviceFt }) : PASS;
}

// EN-034: a New exhaust fan that is the whole-house ventilation fan: at least 2.8 cfm/W under 90 cfm, 3.5 at 90 cfm and
// over. An ordinary bath fan (not whole-house) is not covered.
function fanEfficacy(o: ModelObject): Outcome {
  const whole = codeYesNo(o, 'whole_house_ventilation');
  if (whole === undefined) return missing(NEED.wholeHouse);
  if (!whole) return PASS;
  const cfm = codeNumber(o, 'fan_cfm');
  if (cfm === undefined) return missing(NEED.fanCfm);
  const watts = codeNumber(o, 'fan_watts');
  if (watts === undefined) return missing(NEED.fanWatts);
  if (watts <= 0) return PASS;
  const min = cfm >= NUM.fanSplitCfm - tol ? NUM.fanLarge : NUM.fanSmall;
  const efficacy = cfm / watts;
  return efficacy < min - tol ? fail({ cfmPerWatt: r2(efficacy), minCfmPerWatt: min }) : PASS;
}

// EN-047: a condenser or air handler replaced alone (the other unit stays): the matched pair's AHRI certificate.
const replacedAlone = (o: ModelObject, ctx: RuleContext) => {
  if (!isEquipment(o) || !isNew(o)) return false;
  const other = kindOf(o) === 'condenser' ? 'air_handler' : 'condenser';
  return has(ctx.model, (x) => isHvac(x, other) && statusOf(x) === 'existing');
};
const matchedSystem = (o: ModelObject): Outcome => (codeText(o, 'ahri_number') === undefined ? missing(NEED.ahri) : PASS);

// EN-051: a complete central system replacement (a New air handler, and every air handler and condenser that stays is
// New) in Climate Zone 2 does not use electric resistance as its primary heat.
const fullReplacement = (o: ModelObject, ctx: RuleContext) =>
  isHvac(o, 'air_handler') &&
  isNew(o) &&
  ctx.model.objects.every((x) => !isEquipment(x) || isDemo(x) || isNew(x));
function primaryHeat(o: ModelObject, ctx: RuleContext): Outcome {
  const zone = zoneOf(ctx);
  if (zone === null) return projectMissing(ctx, NEED.county);
  if (zone === 1) return PASS;
  const heat = codeText(o, 'heating_type');
  if (heat === undefined) return missing(NEED.heatingType);
  return heat === 'electric_resistance' ? fail({ heatingType: heat, zone }) : PASS;
}

// EN-041 and EN-061 (EZD-623 Settled "EN-061 lighting alteration threshold"): per room, when the New lights are 10
// percent or more of the Existing and New lights, every New light needs EN-041's efficacy: at least 45 lm/W, or an LED
// lamp; incandescent and halogen fail; a CFL lamp is asked for its efficacy.
function efficacy(o: ModelObject): Outcome {
  const value = codeNumber(o, 'efficacy');
  if (value !== undefined)
    return value < NUM.luminaire - tol ? fail({ lumensPerWatt: value, minLumensPerWatt: NUM.luminaire }) : PASS;
  const lamp = codeText(o, 'lamp_type');
  if (lamp === 'led') return PASS;
  if (lamp === 'incandescent' || lamp === 'halogen') return fail({ lampType: lamp });
  return missing(NEED.efficacy);
}
const lightsIn = (room: ModelObject, index: ModelIndex) =>
  index.model.objects.filter((o) => isLight(o) && live(o) && inRoom(o, room, index));
// New lights times 100 against 10 times all lights, so 1 of 10 is 10 percent exactly.
const meetsShare = (room: ModelObject, index: ModelIndex) => {
  const lights = lightsIn(room, index);
  const added = lights.filter(isNew).length;
  return added > 0 && added * 100 >= NUM.newLightShare * lights.length;
};
// A New light the threshold exempts (its room's share under 10 percent) is not checked by EN-041.
const lightApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isLight(o) || !isNew(o)) return false;
  const index = ix(ctx);
  const rooms = index.roomsOf(o);
  return rooms.length === 0 || rooms.some((r) => meetsShare(r, index));
};
const lightingRoomApplies = (o: ModelObject, ctx: RuleContext) => o.type === 'room' && meetsShare(o, ix(ctx));
function lightingAlteration(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const lights = lightsIn(o, index);
  const added = lights.filter(isNew);
  let firstMissing: Outcome | null = null;
  for (const light of added) {
    const r = efficacy(light);
    if (r.status === 'fail')
      return fail({ newLights: added.length, lights: lights.length, percent: r2((added.length / lights.length) * 100) });
    if (r.status === 'missing' && firstMissing === null) firstMissing = missingAt(r.need, light);
  }
  return firstMissing ?? PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (EZD-616 Settled "Reminder triggers": the object named in applies_to, New).

const newEquipment = (o: ModelObject) => isEquipment(o) && isNew(o);
const newWaterHeater = (o: ModelObject) => isWaterHeater(o) && isNew(o);
const HOT_WATER_FIXTURES = ['lavatory', 'sink', 'tub', 'shower_prefab', 'dishwasher', 'washer', 'shower_handle'];
// EN-025 (Settled "Duct triggers": a New duct run), and a New supply or return with no duct run drawn to it (the
// catalog note: a new grille without an attached duct).
const ductOrUnducted = (o: ModelObject, index: ModelIndex) => (isDuct(o) && isNew(o)) || unducted(o, index);
const unducted = (o: ModelObject, index: ModelIndex): boolean =>
  isHvac(o, 'supply', 'return') &&
  isNew(o) &&
  !index.model.objects.some(
    (d) =>
      d.type === 'duct_run' &&
      live(d) &&
      [d.data.attributes.startId, d.data.attributes.endId].some((id) => id !== null && lower(id) === lower(o.id)),
  );
// EZD-2243 (vault/build/assumptions/EZD-2243.md): and the dedicated and floor receptacles, whose boxes EN-017 ("seal
// ordinary boxes to the air barrier") names as any electrical box.
const BOX_KINDS = [
  'receptacle_duplex',
  'receptacle_240v',
  'receptacle_dedicated',
  'receptacle_floor',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
  'data',
  'tv',
  'doorbell',
  'recessed_light',
];
const changeOfUse = (ctx: RuleContext) => projectYesNo(ctx, 'change_of_use') === true;
const envelopeOrEquipment = (index: ModelIndex) =>
  index.model.objects.some(
    (o) => isNew(o) && (isExteriorOpening(o, index) || isEquipment(o) || isWaterHeater(o)),
  );

const BODIES: Readonly<Record<string, RuleBody>> = {
  'EN-001': {
    appliesTo: ['room'],
    when: (o, ctx) => anyAltered(ctx) && isAnchorRoom(o, ctx),
    test: energyCodeApplies,
  },
  'EN-002': {
    appliesTo: ['room'],
    when: (o, ctx) => changesEnergySystems(ix(ctx)) && isAnchorRoom(o, ctx),
    test: renovatedBuilding,
  },
  'EN-003': onProject((ctx) => renovated(ctx) || envelopeOrEquipment(ix(ctx))),
  'EN-004': onProject(
    (ctx) =>
      renovated(ctx) ||
      changeOfUse(ctx) ||
      projectYesNo(ctx, 'adds_conditioned_space') === true ||
      has(ctx.model, (o) => o.type === 'room' && isNew(o)),
  ),
  'EN-005': once('EN-005', ['wall'], (o, index) => isNew(o) && isOuterWall(o, index)),
  // EZD-649: and New skylights (Settled "Skylight wind and debris widening").
  'EN-006': located(
    'EN-006',
    ['opening', 'skylight'],
    (o, ctx) => newExteriorWindow(o, ctx) || isNewSkylight(o),
    (o) => (isSkylight(o) ? skylightNfrc(o) : nfrcLabel(o)),
  ),
  'EN-007': located('EN-007', ['wall', 'room'], insulationApplies, insulation),
  'EN-008': located('EN-008', ['room'], reducedApplies, reducedCeiling),
  // Air-permeable attic insulation is not in the model (EZD-616 Settled "Reminder triggers"): not checked.
  'EN-009': NEVER,
  'EN-010': once('EN-010', ['access'], (o, index) => o.type === 'access' && index.scope.anyAltered),
  'EN-011': { appliesTo: ['fixture', 'tile_shower'], when: (o) => isTubOrShower(o) && isNew(o), test: tubOnOuterWall },
  'EN-012': once(
    'EN-012',
    ['wall', 'opening', 'soffit'],
    (o, index) => isNew(o) && (isOuterWall(o, index) || isExteriorOpening(o, index) || o.type === 'soffit'),
  ),
  'EN-013': onProject(anyAltered),
  // EZD-654 (Q-0789; Settled "Reminder triggers and RC-051"): a New wood-burning fireplace.
  'EN-014': once('EN-014', ['fireplace'], newWoodFireplace),
  'EN-015': located('EN-015', ['opening'], newExteriorOpening, airLeakage),
  'EN-016': located('EN-016', ['device', 'room'], (o) => isLight(o) && isNew(o), recessedInEnvelope),
  'EN-017': once(
    'EN-017',
    ['device'],
    (o, index) =>
      o.type === 'device' &&
      isNew(o) &&
      BOX_KINDS.includes(kindOf(o) ?? '') &&
      index.roomsOf(o).some((r) => boundedByOuterWall(r, index)),
  ),
  // Checklist item: thermostats are not drawn.
  'EN-018': once('EN-018', ['hvac'], newEquipment),
  'EN-019': once('EN-019', ['hvac'], newEquipment),
  'EN-020': once('EN-020', ['hvac'], (o) => isHvac(o, 'air_handler') && isNew(o) && codeText(o, 'heating_type') === 'heat_pump'),
  'EN-021': located('EN-021', ['duct_run'], (o) => isDuct(o) && isNew(o), ductInsulation),
  'EN-022': once('EN-022', ['hvac', 'duct_run'], (o) => isNew(o) && (isHvac(o, 'air_handler') || isDuct(o))),
  'EN-023': located('EN-023', ['room', 'duct_run'], ductsApply, ductLeakage),
  'EN-024': located('EN-024', ['room', 'duct_run'], extensionApplies, ductExtension),
  'EN-025': once('EN-025', ['hvac', 'duct_run'], (o, index) => ductOrUnducted(o, index)),
  'EN-026': located('EN-026', ['hvac', 'room'], (o) => isHvac(o, 'air_handler') && isNew(o), atticAirHandler),
  'EN-027': once('EN-027', ['hvac'], newEquipment),
  // Recirculation and heat trace are not in the model: not checked.
  'EN-028': NEVER,
  'EN-029': once(
    'EN-029',
    ['fixture'],
    (o) => isNew(o) && (isWaterHeater(o) || isFixture(o, ...HOT_WATER_FIXTURES)),
  ),
  // A storage water heater: any but a tankless one.
  'EN-030': once('EN-030', ['fixture'], (o) => newWaterHeater(o) && codeText(o, 'water_heater_type') !== 'tankless'),
  'EN-031': once('EN-031', ['fixture'], newWaterHeater),
  // Checklist item: Table C404.2 is not transcribed.
  'EN-032': once('EN-032', ['fixture'], newWaterHeater),
  'EN-033': once(
    'EN-033',
    ['hvac', 'fixture'],
    (o) => isNew(o) && (isHvac(o, 'exhaust_fan') || isFixture(o, 'hood', 'dryer')),
  ),
  'EN-034': { appliesTo: ['hvac'], when: (o) => isHvac(o, 'exhaust_fan') && isNew(o), test: fanEfficacy },
  // Ventilation intakes, flow testing and dehumidifiers are not in the model: not checked.
  'EN-035': NEVER,
  'EN-036': NEVER,
  // Settled row 1 (Q-0780): sizing from a Manual J load is a Checklist item when equipment is New.
  'EN-037': once('EN-037', ['hvac'], newEquipment),
  'EN-038': once('EN-038', ['hvac'], newEquipment),
  'EN-039': once('EN-039', ['hvac'], newEquipment),
  'EN-040': NEVER,
  'EN-041': { appliesTo: ['device'], when: lightApplies, test: efficacy },
  // Gas lighting is not in the model: not checked.
  'EN-042': NEVER,
  'EN-043': onProject(anyAltered),
  'EN-044': once('EN-044', WORK_TYPES, isNew),
  'EN-045': { appliesTo: ['room'], when: (o, ctx) => anyAltered(ctx) && isAnchorRoom(o, ctx), test: historicRelief },
  'EN-046': once(
    'EN-046',
    ['hvac', 'fixture', 'device', 'opening'],
    (o, index) => isNew(o) && (isEquipment(o) || isWaterHeater(o) || isLight(o) || isExteriorOpening(o, index)),
  ),
  'EN-047': { appliesTo: ['hvac'], when: replacedAlone, test: matchedSystem },
  // A replacement system that reuses the existing ducts: New equipment and no New duct run.
  'EN-048': once('EN-048', ['hvac'], (o, index) => newEquipment(o) && newDucts(index.model).length === 0),
  'EN-049': { appliesTo: ['duct_run'], when: replacedDuctApplies, test: replacementDuct },
  'EN-050': once('EN-050', ['hvac'], (o, index) => isEquipment(o) && statusOf(o) === 'existing' && index.scope.anyAltered),
  'EN-051': located('EN-051', ['hvac', 'room'], fullReplacement, primaryHeat),
  'EN-052': onProject(anyAltered),
  'EN-053': once(
    'EN-053',
    ['wall', 'opening'],
    (o, index) => isNew(o) && (isOuterWall(o, index) || isExteriorOpening(o, index)),
  ),
  // Checklist item: a removed finish is not modeled; a New or Demo object in a room an outer wall bounds.
  'EN-054': once(
    'EN-054',
    ['room'],
    (o, index) =>
      boundedByOuterWall(o, index) &&
      index.model.objects.some((x) => (isNew(x) || isDemo(x)) && (sameId(x, o) || inRoom(x, o, index))),
  ),
  'EN-055': onProject(anyAltered),
  'EN-056': located('EN-056', ['room', 'opening'], windowsApply, windowU),
  'EN-057': located('EN-057', ['room', 'opening'], windowsApply, windowShgc),
  // EZD-649: a New skylight's U-factor and SHGC in the county's climate zone (../skylight-rules.ts); no county is asked
  // for on the anchor room.
  'EN-058': located('EN-058', ['skylight', 'room'], (o) => isNewSkylight(o), skylightZoneRatings),
  'EN-059': once('EN-059', ['hvac', 'duct_run'], (o) => isNew(o) && (isEquipment(o) || isDuct(o))),
  'EN-060': once('EN-060', ['fixture'], newWaterHeater),
  'EN-061': located('EN-061', ['room', 'device'], lightingRoomApplies, lightingAlteration),
  // Checklist items: prior room use is not stored.
  'EN-062': onProject(changeOfUse),
  // Glass-only replacement, lamp replacement and roof repairs are not in the model: not checked.
  'EN-063': NEVER,
  'EN-064': onProject(changeOfUse),
  'EN-065': onProject(changeOfUse),
};

export const FBC_EC_RULES: readonly CodeRule[] = Object.entries(FBC_EC_META).map(([id, meta]) => {
  const sections: Record<string, string> = { [FBC9]: meta.next };
  if (meta.now !== null) sections[FBC8] = meta.now;
  return {
    id,
    code: CODE,
    type: FBC_EC_AS_REMINDER.includes(id) ? R : meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as RuleBody),
    ...(FBC_EC_NOTES.includes(id) ? { severity: 'note' as const } : {}),
  };
});

export const slot = defineRuleSetSlot({
  ticket: 'EZD-623',
  code: 'Energy Conservation',
  part: '(1 of 1)',
  // Per edition, so a rule with no section in an edition (EN-036 in the 8th) is left out of it.
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    editions.flatMap((edition) =>
      slotRuleSets(
        [edition],
        [...GEOMETRY_RULES, ...FBC_EC_RULES].filter((r) => r.sections[edition] !== undefined),
      ),
    ),
});
