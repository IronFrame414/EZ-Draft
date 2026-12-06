// EZD-621 (phase-06 EZD-621; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-621.md):
// Florida Building Code, Residential, construction chapters (Ch. 5-10), catalog rules RC-001 to RC-054
// (vault/spec/code-rules.json): 6 Automatic and 11 Needs data rules, each with its test and the numbers of the
// catalog's check text, and 37 Reminders, each shown on the first object its applies_to text names. One rule per id,
// registered for both editions (section_now for the 8th, section_next for the 9th; the two are the same in this range).
// Every rule starts not yet verified (R19); RC-016's catalog source is Unverified as well. The catalog is never
// imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-construction-rules.test.ts
// compares the two.
//
// Built the way EZD-611b and EZD-611c built Chapter 3 (whose helpers this file reuses): a value not set is never a
// pass and is named in the words of its field, on the object that holds it. Rules whose object cannot be drawn yet and
// Reminders whose trigger is not in the model are registered and never run (FBC_R_CONSTRUCTION_1_NOT_CHECKED).
// EZD-652 (Q-0789): the glass block rules RC-030 to RC-034 run on the glass block wall and window.
import {
  engineerRequired,
  type CodeRule,
  type ModelObject,
  type RuleContext,
  type RuleOutcome,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import type { CodeEdition } from '../code-edition/editions';
import {
  FBC_R_CODE,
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
  type Outcome,
  type RuleBody,
} from './fbc-residential-ch3-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  isAnchorRoom,
  isDemo,
  isNew,
  kindOf,
  roomTypeOf,
  type ModelIndex,
  type OpeningObject,
  type RoomObject,
  type WallObject,
} from './model-index';
import { FBC_R_CONSTRUCTION_1_NOT_CHECKED } from './not-checked';
import { isNewSkylight, isSkylight } from './skylight-rules';
import { GARAGE_DOOR_RC_040, isGarageDoor } from './garage-door-rules';
import { GLASS_BLOCK_RC_030, GLASS_BLOCK_RC_031, GLASS_BLOCK_RC_032, isNewGlassBlock } from './glass-block-rules';
import { newVeneerSurround } from './fireplace-rules';

const CH5 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-5-floors';
const CH6 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-6-wall-construction';
const CH7 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-7-wall-covering';
const CH3 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-3-building-planning';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string; next: string; url: string | null };
const m = (type: RuleType, section: string, url: string | null): Meta => ({
  type,
  trigger: 'new_work',
  now: section,
  next: section,
  url,
});
const WFCM_602 = 'R602.3 (WFCM by reference)';

// Copied from the catalog (type, trigger, section_now, section_next, url; an empty url is null). Every rule in the
// range is new-work and has the same section in both editions.
export const FBC_R_CONSTRUCTION_1_META: Readonly<Record<string, Meta>> = {
  'RC-001': m('needs_data', 'R501.1', CH5),
  'RC-002': m('reminder', 'R501.2', CH5),
  'RC-003': m('reminder', 'R502.2', CH5),
  'RC-004': m('reminder', 'R502.2 (WFCM by reference)', null),
  'RC-005': m('reminder', 'R502.11.3', CH5),
  'RC-006': m('reminder', 'R502.11.4', CH5),
  'RC-007': m('reminder', 'R502.12', CH5),
  'RC-008': m('reminder', 'R502.13', CH5),
  'RC-009': m('reminder', 'R503.1', CH5),
  'RC-010': m('reminder', 'R506.1', CH5),
  'RC-011': m('reminder', 'R506.2.1', CH5),
  'RC-012': m('reminder', 'R506.2.3', CH5),
  'RC-013': m('reminder', 'R601.2.1', CH6),
  'RC-014': m('reminder', 'R602.2', CH6),
  'RC-015': m('automatic', 'R602.3', CH6),
  'RC-016': m('needs_data', WFCM_602, null),
  'RC-017': m('reminder', WFCM_602, null),
  'RC-018': m('reminder', WFCM_602, null),
  'RC-019': m('reminder', WFCM_602, null),
  'RC-020': m('automatic', 'R302.11 (via R502.13)', CH3),
  'RC-021': m('reminder', 'R302.11 item 2', CH3),
  'RC-022': m('reminder', 'R302.11 item 4', CH3),
  'RC-023': m('reminder', 'R302.11.1', CH3),
  'RC-024': m('reminder', 'R603.1', CH6),
  'RC-025': m('needs_data', 'R702.3.3', CH7),
  'RC-026': m('needs_data', 'R606.8', CH6),
  'RC-027': m('automatic', 'R606.10', CH6),
  'RC-028': m('reminder', 'R606.3.1.1', CH6),
  'RC-029': m('reminder', 'R606.6.3', CH6),
  'RC-030': m('needs_data', 'R607.3', CH6),
  'RC-031': m('automatic', 'R607.4.3', CH6),
  'RC-032': m('needs_data', 'R607.4.2', CH6),
  'RC-033': m('reminder', 'R607.5.2', CH6),
  'RC-034': m('reminder', 'R607.7', CH6),
  'RC-035': m('reminder', 'R609.1', CH6),
  'RC-036': m('needs_data', 'R609.2', CH6),
  'RC-037': m('needs_data', 'R609.3', CH6),
  'RC-038': m('needs_data', 'R609.3.1', CH6),
  'RC-039': m('reminder', 'R609.2.1', CH6),
  'RC-040': m('needs_data', 'R609.4', CH6),
  'RC-041': m('reminder', 'R609.5', CH6),
  'RC-042': m('automatic', 'R609.6', CH6),
  'RC-043': m('reminder', 'R609.7.1', CH6),
  'RC-044': m('reminder', 'R609.7.2.1', CH6),
  'RC-045': m('reminder', 'R609.7.2.2', CH6),
  'RC-046': m('reminder', 'R609.8', CH6),
  'RC-047': m('automatic', 'R609.9', CH6),
  'RC-048': m('reminder', 'R609.10', CH6),
  'RC-049': m('reminder', 'R609.11', CH6),
  'RC-050': m('reminder', 'R702.1', CH7),
  'RC-051': m('reminder', 'R702.1', CH7),
  'RC-052': m('reminder', 'R702.2', CH7),
  'RC-053': m('reminder', 'R702.3.2', CH7),
  'RC-054': m('needs_data', 'Table R702.3.5', CH7),
};

export { FBC_R_CONSTRUCTION_1_NOT_CHECKED };

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_R_CONSTRUCTION_1_NEED = {
  county: 'County',
  studSpacing: 'Stud spacing',
  studGauge: 'Stud gauge or standard',
  masonryWall: 'Masonry wall',
  recessDepth: 'Recess depth',
  recessWidth: 'Recess width',
  vult: 'Ultimate design wind speed (Vult)',
  exposureCategory: 'Exposure category',
  meanRoofHeight: 'Mean roof height',
  wallZone: 'Wall wind zone',
  requiredDesignPressure: 'Required design pressure',
  designPressureRating: 'Rated design pressure',
  productApproval: 'Product approval or NOA number',
  maxApprovedSize: 'Maximum approved size',
  windBorneDebris: 'Wind-borne debris region',
  glazedArea: 'Glazed area',
  ceilingFramingSpacing: 'Ceiling framing spacing',
  ceilingBoardThickness: 'Ceiling board thickness',
} as const;
const NEED = FBC_R_CONSTRUCTION_1_NEED;

// Numbers from the catalog's check text (inches unless named otherwise).
export const FBC_R_CONSTRUCTION_1_NUMBERS = {
  fireblockHeight: 120, // RC-020: fireblocking at intervals of 10 ft or less
  partitionStudDepth: 3.5, // RC-016: 2x4 studs (3-1/2 in. actual depth) ...
  partitionStudSpacing: 24, // ... at 16 in. or 24 in. on center
  chaseDepthShare: 1 / 3, // RC-026: no deeper than 1/3 of the wall thickness
  chaseMasonryBehind: 8, // RC-026: at least 8 in. of masonry behind it
  chaseLength: 48, // RC-026: a horizontal chase no longer than 4 ft
  chaseLintelWidth: 12, // RC-026: masonry above a chase wider than 12 in. needs a lintel
  sealantJoint: 0.25, // RC-047: perimeter sealant joint no wider than 1/4 in.
  board38: 0.375, // RC-054: 3/8 in. board ...
  board38Spacing: 16, // ... framing at most 16 in. on center
  board12: 0.5, // RC-054: 1/2 in. board: walls up to 24 in. ...
  board12WallSpacing: 24,
  board12CeilingSpacing: 16, // ... ceilings 16 in. (24 in. only with board perpendicular to framing)
  board58: 0.625, // RC-054: 5/8 in. board: up to 24 in. on center
  board58Spacing: 24,
} as const;
const N = FBC_R_CONSTRUCTION_1_NUMBERS;

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

type Note = Extract<ModelObject, { type: 'engineer_note' }>;
type Floor = Extract<ModelObject, { type: 'floor' }>;

// ---------------------------------------------------------------------------------------------------------------
// What the rules read off the model.

const isWall = (o: ModelObject): o is WallObject => o.type === 'wall';
const hasLayer = (w: WallObject, material: string) => w.data.attributes.layers.some((l) => l.material === material);
// A framed (or furred) wall has a stud layer.
const isFramed = (w: WallObject) => hasLayer(w, 'stud');
// Framing material not set reads as wood: the stud layer is wood framing unless the wall is marked metal.
const isMetalFramed = (w: WallObject) => codeText(w, 'framing_material') === 'metal';
const isWoodFramed = (w: WallObject) => isFramed(w) && !isMetalFramed(w);
const isMasonry = (w: WallObject) => codeYesNo(w, 'masonry_wall') === true;
const studDepth = (w: WallObject) =>
  w.data.attributes.layers.filter((l) => l.material === 'stud').reduce((s, l) => Math.max(s, l.thickness), 0);

const hostOf = (o: OpeningObject, index: ModelIndex) => index.wall(o.data.geometry.hostWallId);
const onMasonryWall = (o: ModelObject, index: ModelIndex) => {
  if (o.type !== 'opening') return false;
  const host = hostOf(o, index);
  return host !== undefined && isMasonry(host);
};

// A door is glazed when its glazed area is above zero (EZD-611b's door glazing field); a window always is.
const isGlazed = (o: OpeningObject) => isWindow(o) || (codeNumber(o, 'glazed_area') ?? 0) > 0;
const newExteriorOpening = (o: ModelObject, index: ModelIndex): o is OpeningObject =>
  o.type === 'opening' && isNew(o) && index.isExteriorOpening(o);

// Floors: the lowest floor sits on the slab; any floor above it is framed (assumptions EZD-621). With no floor drawn,
// every level is taken as on the slab.
function floorsOf(index: ModelIndex): Floor[] {
  return index.model.objects.filter((o): o is Floor => o.type === 'floor');
}
function floorOrder(index: ModelIndex, level: string): number | null {
  const f = floorsOf(index).find((x) => lower(x.id) === lower(level));
  return f === undefined ? null : f.data.order;
}
const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};
function onFramedFloor(o: ModelObject, index: ModelIndex): boolean {
  const level = levelOf(o);
  if (level === null) return false;
  const order = floorOrder(index, level);
  if (order === null) return false;
  return floorsOf(index).some((f) => f.data.order < order);
}
function onSlab(o: ModelObject, index: ModelIndex): boolean {
  const level = levelOf(o);
  return level !== null && !onFramedFloor(o, index);
}
function belowFramedFloor(o: ModelObject, index: ModelIndex): boolean {
  const level = levelOf(o);
  if (level === null) return false;
  const order = floorOrder(index, level);
  if (order === null) return false;
  return floorsOf(index).some((f) => f.data.order > order);
}

const PLUMBING_KINDS = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'washer', 'dishwasher'];
const isNewPlumbing = (o: ModelObject) =>
  isNew(o) &&
  (o.type === 'tile_shower' ||
    (o.type === 'fixture' && PLUMBING_KINDS.includes(kindOf(o) ?? '')) ||
    (o.type === 'utility_point' && ['water', 'drain'].includes(kindOf(o) ?? '')));
const PENETRATING = ['duct_run', 'utility_point', 'fixture', 'hvac', 'device'];
const isNewPenetration = (o: ModelObject) => PENETRATING.includes(o.type) && isNew(o);
const isNewFramedWall = (o: ModelObject) => isWall(o) && isNew(o) && isFramed(o);
const isNewSoffitOrCeiling = (o: ModelObject) =>
  (o.type === 'soffit' || o.type === 'chase' || o.type === 'act_grid' || o.type === 'ceiling_shape') && isNew(o);
const HEAVY_KINDS = ['tub', 'water_heater'];
const isNewHeavyItem = (o: ModelObject) =>
  isNew(o) &&
  (o.type === 'tile_shower' ||
    o.type === 'countertop_piece' ||
    (o.type === 'fixture' && HEAVY_KINDS.includes(kindOf(o) ?? '')));
const WET_ROOMS = ['bath', 'kitchen', 'laundry'];

// ---------------------------------------------------------------------------------------------------------------
// RC-001: in the HVHZ (Miami-Dade or Broward, from the county) the project follows FBC-R Chapter 44. Once, on the
// anchor room; the county not set is asked for.
function hvhz(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  const flag = projectYesNo(ctx, 'hvhz');
  if (flag === undefined) return missing(NEED.county);
  return flag ? fail({ hvhz: true }) : PASS;
}
// RC-015 (Settled row 1; Q-0704, Q-0708): bearing-wall work needs a design until its engineer note has "Engineer letter
// on file" ticked. A New opening on a bearing wall (a new or widened opening, EZD-215) is reported on the wall unless a
// note for that wall's opening has the tick; a Demo or deleted bearing wall is not checked by the engine (it is going
// away), so its note is reported instead until ticked.
function notesOf(index: ModelIndex): Note[] {
  return index.model.objects.filter((o): o is Note => o.type === 'engineer_note');
}
const noteFor = (index: ModelIndex, wallId: string, action: string) =>
  notesOf(index).filter((n) => lower(n.data.attributes.wallId) === lower(wallId) && n.data.attributes.action === action);
function bearingOpened(w: WallObject, index: ModelIndex): boolean {
  return w.data.attributes.bearing && !isDemo(w) && index.openingsOn(w).some(isNew);
}
// A Demo bearing wall with no demo or delete note (a note removed on its own, or an import): the engine never checks the
// wall, so it is reported on the first room along it, once per wall.
const UNNOTED = new WeakMap<ModelIndex, Map<string, string>>();
function unnotedDemoWalls(index: ModelIndex): Map<string, string> {
  let byRoom = UNNOTED.get(index);
  if (byRoom !== undefined) return byRoom;
  byRoom = new Map();
  for (const w of index.model.objects) {
    if (!isWall(w) || !w.data.attributes.bearing || !isDemo(w)) continue;
    if (noteFor(index, w.id, 'demo').length > 0 || noteFor(index, w.id, 'delete').length > 0) continue;
    const first = index.bordersOf(w)[0]?.room;
    if (first !== undefined && !byRoom.has(lower(first.id))) byRoom.set(lower(first.id), w.id);
  }
  UNNOTED.set(index, byRoom);
  return byRoom;
}
const bearingApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  const index = ix(ctx);
  if (isWall(o)) return bearingOpened(o, index);
  if (o.type === 'room') return unnotedDemoWalls(index).has(lower(o.id));
  if (o.type !== 'engineer_note') return false;
  // An opening note whose wall is still standing is reported on the wall.
  if (o.data.attributes.action !== 'opening') return true;
  const wall = index.wall(o.data.attributes.wallId);
  return wall === undefined || isDemo(wall);
};
function bearingWork(o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (o.type === 'room') return fail({ action: 'demo' });
  if (o.type === 'engineer_note') {
    return engineerRequired(o.data) ? fail({ action: o.data.attributes.action }) : PASS;
  }
  const w = o as WallObject;
  const cleared = noteFor(ix(ctx), w.id, 'opening').some((n) => !engineerRequired(n.data));
  return cleared ? PASS : fail({ action: 'opening' });
}

// RC-016 (Unverified source; Settled row 2): a new interior nonbearing wood partition is 2x4 studs at 16 or 24 in. on
// center.
const partitionApplies = (o: ModelObject, ctx: RuleContext) =>
  isWall(o) && isNew(o) && !o.data.attributes.bearing && isWoodFramed(o) && !ix(ctx).isOuterWall(o);
function partitionFraming(o: ModelObject): RuleOutcome {
  const w = o as WallObject;
  const spacing = codeNumber(w, 'stud_spacing');
  const depth = studDepth(w);
  if (depth < N.partitionStudDepth - tol) {
    return fail({ studDepthIn: depth, requiredIn: N.partitionStudDepth });
  }
  if (spacing === undefined) return missing(NEED.studSpacing);
  return spacing > N.partitionStudSpacing + tol
    ? fail({ spacingIn: spacing, maxIn: N.partitionStudSpacing })
    : PASS;
}

// RC-020: a new framed or furred wall taller than 10 ft needs mid-height fireblocking.
function fireblockHeight(o: ModelObject): RuleOutcome {
  const h = (o as WallObject).data.attributes.height;
  return h > N.fireblockHeight + tol ? fail({ heightIn: h, maxIn: N.fireblockHeight }) : PASS;
}

// RC-025: a new interior partition framed with steel studs names its stud gauge and standard: nonbearing to AISI S220,
// load-bearing to AISI S240. A standard named that does not match the wall is a warning (assumptions EZD-621).
const steelApplies = (o: ModelObject, ctx: RuleContext) =>
  isWall(o) && isNew(o) && isMetalFramed(o) && !ix(ctx).isOuterWall(o);
function steelStuds(o: ModelObject): RuleOutcome {
  const w = o as WallObject;
  const gauge = codeText(w, 'stud_gauge');
  if (gauge === undefined) return missing(NEED.studGauge);
  const required = w.data.attributes.bearing ? 'S240' : 'S220';
  const other = w.data.attributes.bearing ? 'S220' : 'S240';
  const named = gauge.toUpperCase().replace(/\s+/g, '');
  return named.includes(other) && !named.includes(required) ? fail({ standard: other, required }) : PASS;
}

// RC-026: a recess or chase in a masonry wall: no deeper than 1/3 of the wall, 8 in. of masonry behind it, no longer
// than 4 ft, and a lintel over one wider than 12 in. Checked on a masonry wall once either recess value is entered.
const chaseApplies = (o: ModelObject) =>
  isWall(o) &&
  isMasonry(o) &&
  (codeNumber(o, 'recess_depth') !== undefined || codeNumber(o, 'recess_width') !== undefined);
function masonryChase(o: ModelObject): RuleOutcome {
  const w = o as WallObject;
  const depth = codeNumber(w, 'recess_depth');
  if (depth === undefined) return missing(NEED.recessDepth);
  const width = codeNumber(w, 'recess_width');
  if (width === undefined) return missing(NEED.recessWidth);
  const t = w.data.attributes.thickness;
  if (depth > t * N.chaseDepthShare + tol) return fail({ depthIn: depth, maxIn: r4(t * N.chaseDepthShare) });
  if (t - depth < N.chaseMasonryBehind - tol) {
    return fail({ behindIn: r4(t - depth), requiredIn: N.chaseMasonryBehind });
  }
  if (width > N.chaseLength + tol) return fail({ widthIn: width, maxIn: N.chaseLength });
  if (width > N.chaseLintelWidth + tol) return fail({ widthIn: width, lintelOverIn: N.chaseLintelWidth });
  return PASS;
}

// RC-027 and RC-047 read the host wall's Masonry wall value (no wall layer is masonry): not set, it is asked for on the
// wall, once.
function masonryHost(o: ModelObject, ctx: RuleContext): { wall: WallObject | undefined; masonry: boolean | undefined } {
  const wall = hostOf(o as OpeningObject, ix(ctx));
  return { wall, masonry: wall === undefined ? false : codeYesNo(wall, 'masonry_wall') };
}
const newHostedOpening = (o: ModelObject) => o.type === 'opening' && isNew(o) && o.data.geometry.hostWallId !== null;

// RC-027: every new or widened opening in a masonry wall needs a lintel detail.
function masonryLintel(o: ModelObject, ctx: RuleContext): Outcome {
  const { wall, masonry } = masonryHost(o, ctx);
  if (masonry === undefined) return missingAt(NEED.masonryWall, wall);
  return masonry ? fail({ lintel: true }) : PASS;
}

// RC-047: a new window in a masonry rough opening: (rough opening - unit) / 2 is 1/4 in. or less per side, width and
// height.
function sealantJoint(o: ModelObject, ctx: RuleContext): Outcome {
  const { wall, masonry } = masonryHost(o, ctx);
  if (masonry === undefined) return missingAt(NEED.masonryWall, wall);
  if (!masonry) return PASS;
  const a = (o as OpeningObject).data.attributes;
  const side = Math.max((a.roughOpening.width - a.width) / 2, (a.roughOpening.height - a.height) / 2);
  return side > N.sealantJoint + tol ? fail({ jointIn: r4(side), maxIn: N.sealantJoint }) : PASS;
}

// RC-036: the unit's rated design pressure meets the required pressure for its opening. The required pressure comes
// from the code's tables (not in the catalog), so it is entered per opening, as for R3-002; the site values the needs
// column names are asked for once, on the anchor room.
function designPressure(o: ModelObject, ctx: RuleContext): Outcome {
  const rating = codeNumber(o, 'design_pressure_rating');
  const required = codeNumber(o, 'required_design_pressure');
  if (rating !== undefined && required !== undefined && rating < required) {
    return fail({ ratingPsf: rating, requiredPsf: required });
  }
  if (projectNumber(ctx, 'vult') === undefined) return projectMissing(ctx, NEED.vult);
  if (projectText(ctx, 'exposure_category') === undefined) return projectMissing(ctx, NEED.exposureCategory);
  if (projectNumber(ctx, 'mean_roof_height') === undefined) return projectMissing(ctx, NEED.meanRoofHeight);
  if (codeText(o, 'wall_zone') === undefined) return missing(NEED.wallZone);
  if (required === undefined) return missing(NEED.requiredDesignPressure);
  if (rating === undefined) return missing(NEED.designPressureRating);
  return PASS;
}

// RC-037: each new exterior window and door lists a Florida product approval (FL followed by its number) or a
// Miami-Dade NOA number (NOA, or its yy-mmdd.nn form). Text in neither form is a warning (assumptions EZD-621).
const APPROVAL = /^\s*(FL\s*#?\s*\d|NOA\b|\d{2}-\d{4}\.\d{2})/i;
function productApproval(o: ModelObject): RuleOutcome {
  const text = codeText(o, 'product_approval');
  if (text === undefined) return missing(NEED.productApproval);
  return APPROVAL.test(text) ? PASS : fail({ approval: text });
}

// RC-038: the unit is no larger than the maximum size of its approval, entered as width x height in inches
// (assumptions EZD-621). Text that does not read as two sizes cannot be checked.
const SIZE = /^\s*(\d+(?:\.\d+)?)\s*(?:in\.?|")?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:in\.?|")?\s*$/i;
export function parseApprovedSize(text: string): { width: number; height: number } | null {
  const hit = SIZE.exec(text);
  if (hit === null) return null;
  return { width: Number(hit[1]), height: Number(hit[2]) };
}
function approvedSize(o: ModelObject): RuleOutcome {
  const text = codeText(o, 'max_approved_size');
  const max = text === undefined ? null : parseApprovedSize(text);
  if (max === null) return missing(NEED.maxApprovedSize);
  const a = (o as OpeningObject).data.attributes;
  if (a.width > max.width + tol || a.height > max.height + tol) {
    return fail({ widthIn: a.width, heightIn: a.height, maxWidthIn: max.width, maxHeightIn: max.height });
  }
  return PASS;
}

// RC-042 (Settled row 3): in a wind-borne debris region a new or replacement exterior glazed opening is impact rated
// or has a shutter. A door with its glazed area not set cannot be checked.
// EZD-649 (Settled "Skylight wind and debris widening"): and a New skylight, read by its impact rating (it has no
// shutter).
// EZD-650 (vault/build/assumptions/EZD-650.md): a garage door's glazing protection is R3-004's, so RC-042 leaves it out.
const debrisApplies = (o: ModelObject, ctx: RuleContext) =>
  isNewSkylight(o) ||
  (o.type === 'opening' &&
  !isGarageDoor(o) &&
  !isDemo(o) &&
  (isNew(o) || codeYesNo(o, 'replacement_in_existing_opening') === true) &&
  ix(ctx).isExteriorOpening(o));
function debrisProtection(o: ModelObject, ctx: RuleContext): Outcome {
  const wbd = projectYesNo(ctx, 'wind_borne_debris');
  if (wbd === undefined) return projectMissing(ctx, NEED.windBorneDebris);
  if (!wbd) return PASS;
  if (isSkylight(o)) {
    const rating = o.data.attributes.impactRating;
    return rating === 'not_rated' ? fail({ impactRating: rating }) : PASS;
  }
  const op = o as OpeningObject;
  if (isDoor(op)) {
    const glazed = codeNumber(op, 'glazed_area');
    if (glazed === undefined) return missing(NEED.glazedArea);
    if (glazed <= 0) return PASS;
  }
  const a = op.data.attributes;
  return a.impactRating === 'not_rated' && a.shutterType === null ? fail({ impactRating: a.impactRating }) : PASS;
}

// RC-054: gypsum board thickness against framing spacing. Walls: the thinnest drywall layer of a new wall against its
// stud spacing. Ceilings: a new room's ceiling board thickness against its ceiling framing spacing; 1/2 in. board is
// held to 16 in. because the model does not say the board runs perpendicular (assumptions EZD-621).
function maxSpacing(board: number, ceiling: boolean): number | null {
  if (board >= N.board58 - tol) return N.board58Spacing;
  if (board >= N.board12 - tol) return ceiling ? N.board12CeilingSpacing : N.board12WallSpacing;
  if (board >= N.board38 - tol) return N.board38Spacing;
  return null;
}
const BOARD_BY_KIND: Readonly<Record<string, number>> = { half_inch_gypsum: 0.5, five_eighths_type_x: 0.625 };
const gypsumApplies = (o: ModelObject) =>
  (isWall(o) && isNew(o) && hasLayer(o, 'drywall')) || (o.type === 'room' && isNew(o));
function gypsumSpacing(o: ModelObject): RuleOutcome {
  if (isWall(o)) {
    const board = Math.min(...o.data.attributes.layers.filter((l) => l.material === 'drywall').map((l) => l.thickness));
    const spacing = codeNumber(o, 'stud_spacing');
    if (spacing === undefined) return missing(NEED.studSpacing);
    const max = maxSpacing(board, false);
    return max === null || spacing > max + tol ? fail({ boardIn: board, spacingIn: spacing, maxIn: max ?? 0 }) : PASS;
  }
  const room = o as RoomObject;
  const spacing = codeNumber(room, 'ceiling_framing_spacing');
  if (spacing === undefined) return missing(NEED.ceilingFramingSpacing);
  const board = codeNumber(room, 'ceiling_board_thickness') ?? BOARD_BY_KIND[codeText(room, 'ceiling_board') ?? ''];
  if (board === undefined) return missing(NEED.ceilingBoardThickness);
  const max = maxSpacing(board, true);
  return max === null || spacing > max + tol ? fail({ boardIn: board, spacingIn: spacing, maxIn: max ?? 0 }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminders: each shown once, on the first object (in model order, not demolished) its applies_to text names.

const inWetRoomOnFramedFloor = (o: ModelObject, index: ModelIndex) =>
  o.type === 'room' && WET_ROOMS.includes(roomTypeOf(o) ?? '') && index.scope.isAltered(o) && onFramedFloor(o, index);
const slabTrench = (o: ModelObject, index: ModelIndex) => isNewPlumbing(o) && onSlab(o, index);
const inConditionedRoom = (o: ModelObject, index: ModelIndex) =>
  index.roomsOf(o).some((r) => roomTypeOf(r) !== 'garage');
const newGlazedExterior = (o: ModelObject, index: ModelIndex) => newExteriorOpening(o, index) && isGlazed(o);
const newGlazedOnWall = (o: ModelObject, index: ModelIndex, masonry: boolean) => {
  if (!newGlazedExterior(o, index)) return false;
  const host = hostOf(o as OpeningObject, index);
  return host !== undefined && (masonry ? isMasonry(host) : !isMasonry(host) && isFramed(host));
};
const PLASTER = /plaster|stucco/i;

const newWindowOrDoor = (o: ModelObject, ctx: RuleContext) => newExteriorOpening(o, ix(ctx)) && !isGarageDoor(o);

const BODIES: Readonly<Record<string, RuleBody>> = {
  'RC-001': { appliesTo: ['room'], when: isAnchorRoom, test: hvhz },
  'RC-002': once('RC-002', ['fixture', 'tile_shower', 'countertop_piece'], (o, index) =>
    isNewHeavyItem(o) && onFramedFloor(o, index),
  ),
  'RC-003': NEVER,
  'RC-004': once('RC-004', ['duct_run', 'utility_point', 'fixture', 'hvac', 'device'], (o, index) =>
    isNewPenetration(o) && onFramedFloor(o, index),
  ),
  'RC-005': NEVER,
  'RC-006': NEVER,
  'RC-007': once('RC-007', ['soffit', 'act_grid', 'ceiling_shape'], (o, index) =>
    (o.type === 'soffit' || o.type === 'act_grid' || o.type === 'ceiling_shape') &&
    isNew(o) &&
    belowFramedFloor(o, index),
  ),
  'RC-008': once(
    'RC-008',
    ['wall', 'soffit', 'chase', 'act_grid', 'ceiling_shape', 'duct_run', 'utility_point', 'fixture', 'hvac', 'device'],
    (o) => isNewFramedWall(o) || isNewSoffitOrCeiling(o) || isNewPenetration(o),
  ),
  'RC-009': once('RC-009', ['room'], inWetRoomOnFramedFloor),
  'RC-010': once('RC-010', ['fixture', 'tile_shower', 'utility_point'], slabTrench),
  'RC-011': once('RC-011', ['fixture', 'tile_shower', 'utility_point'], slabTrench),
  'RC-012': once('RC-012', ['fixture', 'tile_shower', 'utility_point'], (o, index) =>
    slabTrench(o, index) && inConditionedRoom(o, index),
  ),
  'RC-013': once('RC-013', ['wall'], (o) => isWall(o) && isNew(o)),
  'RC-014': once('RC-014', ['wall'], (o) => isWall(o) && isNew(o) && isWoodFramed(o)),
  'RC-015': { appliesTo: ['wall', 'engineer_note', 'room'], when: bearingApplies, test: bearingWork },
  'RC-016': { appliesTo: ['wall'], when: partitionApplies, test: partitionFraming },
  'RC-017': once('RC-017', ['device', 'utility_point', 'fixture', 'tile_shower'], (o) =>
    isNew(o) && (o.type === 'device' || isNewPlumbing(o)),
  ),
  'RC-018': once('RC-018', ['duct_run', 'utility_point'], (o) =>
    isNew(o) && (o.type === 'duct_run' || (o.type === 'utility_point' && ['water', 'drain', 'gas'].includes(kindOf(o) ?? ''))),
  ),
  'RC-019': once('RC-019', ['opening'], (o, index) => {
    if (o.type !== 'opening' || !isNew(o) || !isDoor(o)) return false;
    const host = hostOf(o, index);
    return host !== undefined && isNew(host) && !host.data.attributes.bearing;
  }),
  'RC-020': { appliesTo: ['wall'], when: (o) => isNewFramedWall(o), test: fireblockHeight },
  'RC-021': once('RC-021', ['soffit', 'chase', 'act_grid', 'ceiling_shape'], isNewSoffitOrCeiling),
  'RC-022': once('RC-022', ['duct_run', 'utility_point', 'fixture', 'hvac', 'device'], isNewPenetration),
  'RC-023': once(
    'RC-023',
    ['wall', 'soffit', 'chase', 'act_grid', 'ceiling_shape', 'duct_run', 'utility_point', 'fixture', 'hvac', 'device'],
    (o) => isNewFramedWall(o) || isNewSoffitOrCeiling(o) || isNewPenetration(o),
  ),
  'RC-024': once('RC-024', ['wall'], (o) => isWall(o) && isNew(o) && o.data.attributes.bearing && isMetalFramed(o)),
  'RC-025': { appliesTo: ['wall'], when: steelApplies, test: steelStuds },
  'RC-026': { appliesTo: ['wall'], when: chaseApplies, test: masonryChase },
  'RC-027': located('RC-027', ['opening', 'wall'], newHostedOpening, masonryLintel),
  'RC-028': once('RC-028', ['opening'], (o, index) => o.type === 'opening' && isNew(o) && onMasonryWall(o, index)),
  'RC-029': once('RC-029', ['beam'], (o, index) =>
    o.type === 'beam' &&
    isNew(o) &&
    index.model.objects.some((w) => isWall(w) && !isDemo(w) && isMasonry(w) && levelOf(w) === levelOf(o)),
  ),
  // EZD-652 (Q-0789): on the New glass block wall or glass block window (./glass-block-rules.ts); the two Reminders
  // once, on the first of them.
  'RC-030': GLASS_BLOCK_RC_030 as RuleBody,
  'RC-031': GLASS_BLOCK_RC_031 as RuleBody,
  'RC-032': GLASS_BLOCK_RC_032 as RuleBody,
  'RC-033': once('RC-033', ['wall', 'opening'], (o) => isNewGlassBlock(o)),
  'RC-034': once('RC-034', ['wall', 'opening'], (o) => isNewGlassBlock(o)),
  'RC-035': once('RC-035', ['opening'], (o, index) => newExteriorOpening(o, index)),
  // EZD-650 (vault/build/assumptions/EZD-650.md): a garage door's rating and approval are R609.4's (RC-040), read from
  // its own values, so the window and door sections R609.2 and R609.3 leave it out.
  'RC-036': located('RC-036', ['opening', 'room'], (o, ctx) => newWindowOrDoor(o, ctx), designPressure),
  'RC-037': { appliesTo: ['opening'], when: (o, ctx) => newWindowOrDoor(o, ctx), test: productApproval },
  'RC-038': { appliesTo: ['opening'], when: (o, ctx) => newWindowOrDoor(o, ctx), test: approvedSize },
  'RC-039': NEVER,
  'RC-040': GARAGE_DOOR_RC_040 as RuleBody, // EZD-650: on the New garage door (./garage-door-rules.ts)
  'RC-041': NEVER,
  'RC-042': located('RC-042', ['opening', 'room', 'skylight'], debrisApplies, debrisProtection),
  'RC-043': once('RC-043', ['opening'], newGlazedExterior),
  'RC-044': once('RC-044', ['opening'], (o, index) => newGlazedOnWall(o, index, true)),
  'RC-045': once('RC-045', ['opening'], (o, index) => newGlazedOnWall(o, index, false)),
  'RC-046': NEVER,
  'RC-047': located('RC-047', ['opening', 'wall'], (o) => isWindow(o) && newHostedOpening(o), sealantJoint),
  'RC-048': NEVER,
  'RC-049': once('RC-049', ['opening'], (o) => o.type === 'opening' && o.data.attributes.shutterType !== null),
  'RC-050': once('RC-050', ['wall'], (o, index) =>
    isWall(o) &&
    index.scope.isAltered(o) &&
    (codeText(o, 'finish_material') !== undefined || codeNumber(o, 'paneling_thickness') !== undefined),
  ),
  // EZD-654 (Q-0789; Settled "Reminder triggers and RC-051"): a New fireplace with a masonry veneer surround (an accent
  // wall of veneer is not modeled).
  'RC-051': once('RC-051', ['fireplace'], newVeneerSurround),
  'RC-052': once('RC-052', ['wall'], (o, index) =>
    isWall(o) && index.scope.isAltered(o) && PLASTER.test(codeText(o, 'finish_material') ?? ''),
  ),
  'RC-053': once('RC-053', ['wall'], (o) => isWall(o) && isNew(o) && hasLayer(o, 'drywall') && isWoodFramed(o)),
  'RC-054': { appliesTo: ['wall', 'room'], when: gypsumApplies, test: gypsumSpacing },
};

export const FBC_R_CONSTRUCTION_1_RULES: readonly CodeRule[] = Object.entries(FBC_R_CONSTRUCTION_1_META).map(
  ([id, meta]) => ({
    id,
    code: FBC_R_CODE,
    type: meta.type,
    trigger: meta.trigger,
    sections: { fbc8_nec2020: meta.now, fbc9_nec2023: meta.next },
    url: meta.url,
    ...(BODIES[id] as RuleBody),
  }),
);

/** The construction chapters (1 of 2) rule set for each edition given. */
export function fbcConstruction1RuleSets(editions: readonly CodeEdition[]): RuleSet[] {
  return editions.map((edition) => ({ code: FBC_R_CODE, edition, rules: FBC_R_CONSTRUCTION_1_RULES }));
}
