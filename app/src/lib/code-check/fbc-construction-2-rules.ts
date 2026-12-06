// EZD-622 (phase-06 EZD-622; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-622.md):
// Florida Building Code, Residential, construction chapters (Ch. 7-10), catalog rules RC-055 to RC-108
// (vault/spec/code-rules.json): 7 Automatic and 10 Needs data rules, each with its test and the numbers of the
// catalog's check text, and 37 Reminders, each shown on the first object its applies_to text names. One rule per id,
// registered for both editions (section_now for the 8th, section_next for the 9th; the two are the same in this range).
// Every rule starts not yet verified (R19); RC-082's catalog source is Unverified as well. The catalog is never
// imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-construction-2-rules.test.ts
// compares the two.
//
// Built the way EZD-621 built RC-001 to RC-054 (whose helpers this file reuses): a value not set is never a pass and is
// named in the words of its field, on the object that holds it. Fireplaces, chimneys and masonry heaters cannot be
// drawn (EZD-620 "not drawn" row, Q-0789), and truss work and unvented attics are not in the model: those rules are
// registered and never run (./not-checked/fbc-construction-2.ts lists them). EZD-654 (Q-0789): RC-083 to RC-108 run on
// the fireplace (./fireplace-rules.ts); only RC-072, RC-077 and RC-078 stay not checked.
import {
  isCeilingHvac,
  type CodeRule,
  type ModelObject,
  type RuleContext,
  type RuleOutcome,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import { objectsUnderHatch, tubsAndShowersAgainst } from '@ezdraft/geometry/code-check/rules/fbc-construction-2';
import type { CodeEdition } from '../code-edition/editions';
import {
  FBC_R_CODE,
  NEVER,
  PASS,
  fail,
  ix,
  missing,
  once,
  projectNumber,
  projectYesNo,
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
  type RoomObject,
  type WallObject,
} from './model-index';
import {
  extensionThickness,
  fireboxDepth,
  hearthExtension,
  hearthThickness,
  listedUnit,
  mantelClearance,
  newFactoryBuiltFireplace,
  newMasonryFireplace,
  newMasonryHeater,
  newMasonryOrFactoryBuilt,
  trimClearance,
} from './fireplace-rules';
import { NOT_CHECKED } from './not-checked/fbc-construction-2';
import { isNewSkylight, isSkylight, skylightTrussCut } from './skylight-rules';

const CH7 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-7-wall-covering';
const CH8 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-8-roof-ceiling-construction';
const CH10 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-10-chimneys-and-fireplaces';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string; next: string; url: string | null };
const m = (type: RuleType, section: string, url: string | null, trigger: RuleTrigger = 'new_work'): Meta => ({
  type,
  trigger,
  now: section,
  next: section,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url; an empty url is null). Every rule in the
// range has the same section in both editions; RC-079 is whole-dwelling, the rest new-work.
export const FBC_R_CONSTRUCTION_2_META: Readonly<Record<string, Meta>> = {
  'RC-055': m('reminder', 'Table R702.3.5', CH7),
  'RC-056': m('needs_data', 'Table R702.3.5 note d', CH7),
  'RC-057': m('needs_data', 'Table R702.3.5', CH7),
  'RC-058': m('reminder', 'R702.3.5', CH7),
  'RC-059': m('reminder', 'R702.3.5.1', CH7),
  'RC-060': m('reminder', 'R702.3.6', CH7),
  'RC-061': m('reminder', 'R702.3.7', CH7),
  'RC-062': m('automatic', 'R702.3.7.1', CH7),
  'RC-063': m('reminder', 'R702.4.1', CH7),
  'RC-064': m('automatic', 'R702.4.2', CH7),
  'RC-065': m('needs_data', 'R702.5', CH7),
  'RC-066': m('reminder', 'R702.7', CH7),
  'RC-067': m('reminder', 'R703.4', CH7),
  'RC-068': m('reminder', 'R802.2', CH8),
  'RC-069': m('reminder', 'R802.7.1', CH8),
  'RC-070': m('reminder', 'R802.7.2', CH8),
  'RC-071': m('automatic', 'R802.10.4', CH8),
  'RC-072': m('reminder', 'R802.10.1', CH8),
  'RC-073': m('reminder', 'R805.1', CH8),
  'RC-074': m('reminder', 'R806.1', CH8),
  'RC-075': m('needs_data', 'R806.2', CH8),
  'RC-076': m('reminder', 'R806.3', CH8),
  'RC-077': m('reminder', 'R806.5', CH8),
  'RC-078': m('reminder', 'R806.5 item 5.2', CH8),
  'RC-079': m('needs_data', 'R807.1', CH8, 'whole_dwelling'),
  'RC-080': m('automatic', 'R807.1', CH8),
  'RC-081': m('automatic', 'R807.1', CH8),
  'RC-082': m('reminder', 'R903.2', null),
  'RC-083': m('reminder', 'R1001.5', CH10),
  'RC-084': m('needs_data', 'R1001.6', CH10),
  'RC-085': m('reminder', 'R1001.7', CH10),
  'RC-086': m('reminder', 'R1001.9', CH10),
  'RC-087': m('needs_data', 'R1001.9.1', CH10),
  'RC-088': m('needs_data', 'R1001.9.2', CH10),
  'RC-089': m('automatic', 'R1001.10', CH10),
  'RC-090': m('reminder', 'R1001.11', CH10),
  'RC-091': m('reminder', 'R1001.11 exc. 2', CH10),
  'RC-092': m('needs_data', 'R1001.11 exc. 3', CH10),
  'RC-093': m('automatic', 'R1001.11 exc. 4', CH10),
  'RC-094': m('reminder', 'R1001.12', CH10),
  'RC-095': m('reminder', 'R1001.13', CH10),
  'RC-096': m('reminder', 'R1002.5', CH10),
  'RC-097': m('reminder', 'R1003.9', CH10),
  'RC-098': m('reminder', 'R1003.11', CH10),
  'RC-099': m('reminder', 'R1003.18', CH10),
  'RC-100': m('needs_data', 'R1004.1', CH10),
  'RC-101': m('reminder', 'R1004.2', CH10),
  'RC-102': m('reminder', 'R1004.4', CH10),
  'RC-103': m('reminder', 'R1004.5', CH10),
  'RC-104': m('reminder', 'R1005.1', CH10),
  'RC-105': m('reminder', 'R1005.7', CH10),
  'RC-106': m('reminder', 'R1005.8', CH10),
  'RC-107': m('reminder', 'R1006.1', CH10),
  'RC-108': m('reminder', 'R1006.2', CH10),
};

export const FBC_R_CONSTRUCTION_2_NOT_CHECKED: readonly string[] = NOT_CHECKED.ruleIds;

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_R_CONSTRUCTION_2_NEED = {
  backerType: 'Backer type',
  ceilingFinish: 'Ceiling finish',
  ceilingFramingSpacing: 'Ceiling framing spacing',
  ceilingBoard: 'Ceiling board',
  ceilingBoardThickness: 'Ceiling board thickness',
  roomAboveGarage: 'Habitable room above the garage',
  panelingThickness: 'Paneling thickness',
  studSpacing: 'Stud spacing',
  atticPresent: 'Attic at least 30 in. high over 30 sq ft',
  atticArea: 'Attic area',
  atticVentExisting: 'Existing attic vent net free area',
  atticVentNew: 'New attic vent net free area',
} as const;
const NEED = FBC_R_CONSTRUCTION_2_NEED;

// Numbers from the catalog's check text (inches unless named otherwise).
export const FBC_R_CONSTRUCTION_2_NUMBERS = {
  textureBoard16: 0.5, // RC-056: 1/2 in. board on framing at 16 in. ...
  textureSpacing16: 16,
  textureBoard24: 0.625, // ... and 5/8 in. board at 24 in.
  textureSpacing24: 24,
  garageSpacing: 24, // RC-057: 5/8 in. Type X ... at 24 in. on center or less
  panelingSpacing: 16, // RC-065: framing at 16 in. on center or less
  thinPaneling: 0.25, // RC-065: paneling thinner than 1/4 in. ...
  panelingBacker: 0.375, // ... needs a gypsum board backer at least 3/8 in. thick
  trussClear: 22.5, // RC-071: wider than about 22-1/2 in. (clear space between trusses at 24 in. on center)
  ventShare: 1 / 150, // RC-075: net free vent area at least 1/150 of the vented space
  accessWidth: 22, // RC-080: rough-framed opening at least 22 in. ...
  accessLength: 30, // ... by 30 in.
} as const;
const N = FBC_R_CONSTRUCTION_2_NUMBERS;

const tol = 1e-6;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Access = Extract<ModelObject, { type: 'access' }>;

// ---------------------------------------------------------------------------------------------------------------
// What the rules read off the model.

const isWall = (o: ModelObject): o is WallObject => o.type === 'wall';
const isRoom = (o: ModelObject): o is RoomObject => o.type === 'room';
const hasLayer = (w: WallObject, material: string) => w.data.attributes.layers.some((l) => l.material === material);
const isFramed = (w: WallObject) => hasLayer(w, 'stud');
const isHatch = (o: ModelObject): o is Access => o.type === 'access' && o.data.attributes.kind === 'attic_hatch';
const isNewHatch = (o: ModelObject): o is Access => isHatch(o) && isNew(o);
const ceilingTypeOf = (r: RoomObject) => r.data.attributes.ceilingType ?? 'flat';
const SLOPED = ['single_slope', 'vaulted'];
const RE_FRAMED = ['single_slope', 'vaulted', 'tray', 'coffered'];
// A room the remodel touches: drawn New, or altered (it holds new or demolished work).
const roomInWork = (r: RoomObject, index: ModelIndex) => !isDemo(r) && (isNew(r) || index.scope.isAltered(r));
const boardOf = (room: RoomObject): number | undefined => {
  const t = codeNumber(room, 'ceiling_board_thickness');
  if (t !== undefined) return t;
  const kind = codeText(room, 'ceiling_board');
  return kind === 'half_inch_gypsum' ? 0.5 : kind === 'five_eighths_type_x' ? 0.625 : undefined;
};

// ---------------------------------------------------------------------------------------------------------------
// Automatic rules.

// RC-062 and RC-064 (Settled row 2): the Backer type of every wall bounding a tub or shower (a tub, a prefab shower or
// a tile shower: two corners of its outline on a face of the wall), when the wall or that tub or shower is New.
const bathWallApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  if (!isWall(o)) return false;
  const against = tubsAndShowersAgainst(o, ctx.model.objects);
  return against.length > 0 && (isNew(o) || against.some(isNew));
};
const PAPER_FACED = new Set(['regular_gypsum', 'moisture_resistant_gypsum']);
function noGreenBoard(o: ModelObject): RuleOutcome {
  const backer = codeText(o, 'backer_type');
  if (backer === undefined) return missing(NEED.backerType);
  return PAPER_FACED.has(backer) ? fail({ backer }) : PASS;
}
// The four the code lists: glass-mat gypsum (C1178), fiber-reinforced gypsum (C1278), fiber-cement (C1288 or ISO
// 8336 Category C) and fiber-mat cementitious backer units (C1325, the Cement board choice).
const LISTED_BACKERS = new Set(['glass_mat_gypsum', 'fiber_reinforced_gypsum', 'fiber_cement', 'cement_board']);
function listedBacker(o: ModelObject): RuleOutcome {
  const backer = codeText(o, 'backer_type');
  if (backer === undefined) return missing(NEED.backerType);
  return LISTED_BACKERS.has(backer) ? PASS : fail({ backer });
}

// RC-071: no altered trusses. A new attic hatch whose narrower side is wider than the clear space between trusses at
// 24 in. on center, and new equipment whose Equipment location is the attic, are flagged (truss layout is not in the
// model, so a warning).
const EQUIPMENT = (o: ModelObject) =>
  (o.type === 'fixture' && kindOf(o) === 'water_heater') || (o.type === 'hvac' && kindOf(o) === 'air_handler');
const trussApplies = (o: ModelObject) =>
  isNewHatch(o) || (EQUIPMENT(o) && isNew(o) && codeText(o, 'equipment_location') === 'attic');
function noTrussCut(o: ModelObject): RuleOutcome {
  if (!isHatch(o)) return fail({ location: 'attic' });
  const narrow = Math.min(o.data.attributes.width, o.data.attributes.depth);
  return narrow > N.trussClear + tol ? fail({ widthIn: narrow, maxIn: N.trussClear }) : PASS;
}

// RC-080: a new attic hatch's rough opening (its width and depth) is at least 22 in. by 30 in.
function accessSize(o: ModelObject): RuleOutcome {
  const a = (o as Access).data.attributes;
  const short = Math.min(a.width, a.depth);
  const long = Math.max(a.width, a.depth);
  if (short < N.accessWidth - tol) return fail({ measured: short, required: N.accessWidth });
  if (long < N.accessLength - tol) return fail({ measured: long, required: N.accessLength });
  return PASS;
}

// RC-081 (Settled row 1): a new attic hatch is in a Hallway, or in a room where no cabinet box, fixture or shelf sits
// under it. The 30 in. headroom above it is not in the model (the Check list's closing line names it).
function accessLocation(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const hatch = o as Access;
  if (ix(ctx).roomsOf(hatch).some((r) => roomTypeOf(r) === 'hallway')) return PASS;
  const under = objectsUnderHatch(hatch, ctx.model.objects);
  return under.length > 0 ? fail({ blocked: under.length }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Needs data rules.

// RC-056: a ceiling that gets a water-based texture: 1/2 in. board at 16 in., 5/8 in. at 24 in.; 3/8 in. board may
// carry neither texture nor insulation. Read on a New room and on a room in the work whose Ceiling finish is set.
// The 1/2 in. sag-resistant board allowed at 24 in. is not a choice of the model, so 24 in. needs 5/8 in.
// (assumptions EZD-622).
const textureApplies = (o: ModelObject, ctx: RuleContext) =>
  isRoom(o) && roomInWork(o, ix(ctx)) && (isNew(o) || codeText(o, 'ceiling_finish') !== undefined);
function texturedCeiling(o: ModelObject): RuleOutcome {
  const room = o as RoomObject;
  const finish = codeText(room, 'ceiling_finish');
  if (finish === undefined) return missing(NEED.ceilingFinish);
  const insulated = codeYesNo(room, 'ceiling_insulated') === true;
  if (finish !== 'textured' && !insulated) return PASS;
  const board = boardOf(room);
  if (board === undefined) return missing(NEED.ceilingBoardThickness);
  if (board < N.textureBoard16 - tol) return fail({ boardIn: board, minIn: N.textureBoard16 });
  if (finish !== 'textured') return PASS;
  const spacing = codeNumber(room, 'ceiling_framing_spacing');
  if (spacing === undefined) return missing(NEED.ceilingFramingSpacing);
  if (spacing <= N.textureSpacing16 + tol) return PASS;
  if (spacing <= N.textureSpacing24 + tol) {
    return board >= N.textureBoard24 - tol ? PASS : fail({ boardIn: board, spacingIn: spacing, minIn: N.textureBoard24 });
  }
  return fail({ spacingIn: spacing, maxIn: N.textureSpacing24 });
}

// RC-057: a garage ceiling in the work with a habitable room above: 5/8 in. Type X board at 24 in. on center or less.
const garageApplies = (o: ModelObject, ctx: RuleContext) =>
  isRoom(o) && roomTypeOf(o) === 'garage' && roomInWork(o, ix(ctx));
function garageCeiling(o: ModelObject): RuleOutcome {
  const room = o as RoomObject;
  const above = codeYesNo(room, 'room_above_garage');
  if (above === undefined) return missing(NEED.roomAboveGarage);
  if (!above) return PASS;
  const board = codeText(room, 'ceiling_board');
  if (board === undefined) return missing(NEED.ceilingBoard);
  if (board !== 'five_eighths_type_x') return fail({ board });
  const spacing = codeNumber(room, 'ceiling_framing_spacing');
  if (spacing === undefined) return missing(NEED.ceilingFramingSpacing);
  return spacing > N.garageSpacing + tol ? fail({ spacingIn: spacing, maxIn: N.garageSpacing }) : PASS;
}

// RC-065: wood or hardboard paneling (a wall in the work with a Paneling thickness, or a finish material naming
// paneling): framing at 16 in. or less, and a 3/8 in. gypsum backer under paneling thinner than 1/4 in. (the wall's
// thickest drywall layer).
const PANELING = /panel/i;
const panelingApplies = (o: ModelObject, ctx: RuleContext) =>
  isWall(o) &&
  ix(ctx).scope.isAltered(o) &&
  (codeNumber(o, 'paneling_thickness') !== undefined || PANELING.test(codeText(o, 'finish_material') ?? ''));
function paneling(o: ModelObject): RuleOutcome {
  const w = o as WallObject;
  const thickness = codeNumber(w, 'paneling_thickness');
  if (thickness === undefined) return missing(NEED.panelingThickness);
  const spacing = codeNumber(w, 'stud_spacing');
  if (spacing === undefined) return missing(NEED.studSpacing);
  if (spacing > N.panelingSpacing + tol) return fail({ spacingIn: spacing, maxIn: N.panelingSpacing });
  if (thickness < N.thinPaneling - tol) {
    const backer = w.data.attributes.layers
      .filter((l) => l.material === 'drywall')
      .reduce((s, l) => Math.max(s, l.thickness), 0);
    if (backer < N.panelingBacker - tol) return fail({ panelingIn: thickness, backerIn: backer, minIn: N.panelingBacker });
  }
  return PASS;
}

// RC-075: a remodel that changes the attic (a New or demolished attic hatch, a room in the work given a sloped or
// vaulted ceiling, or new attic vents entered): net free vent area, existing plus new, at least 1/150 of the attic
// area. The 1/300 option needs the vents' split between ridge and eave, which is not in the model (assumptions
// EZD-622). Once, on the anchor room.
function changesAttic(ctx: RuleContext): boolean {
  const index = ix(ctx);
  if ((projectNumber(ctx, 'attic_vent_area_new') ?? 0) > 0) return true;
  return index.model.objects.some(
    (o) =>
      (isHatch(o) && (isNew(o) || isDemo(o))) ||
      (isRoom(o) && SLOPED.includes(ceilingTypeOf(o)) && roomInWork(o, index)),
  );
}
const ventApplies = (o: ModelObject, ctx: RuleContext) => isAnchorRoom(o, ctx) && changesAttic(ctx);
function atticVents(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (projectYesNo(ctx, 'attic_present') === false) return PASS;
  const area = projectNumber(ctx, 'attic_area');
  if (area === undefined) return missing(NEED.atticArea);
  const existing = projectNumber(ctx, 'attic_vent_area_existing');
  if (existing === undefined) return missing(NEED.atticVentExisting);
  const added = projectNumber(ctx, 'attic_vent_area_new');
  if (added === undefined) return missing(NEED.atticVentNew);
  const required = area * 144 * N.ventShare; // sq ft to sq in.
  const total = existing + added;
  return total < required - tol ? fail({ ventSqIn: total, requiredSqIn: r2(required) }) : PASS;
}

// RC-079: when the remodel touches ceilings or halls or removes an access (an attic hatch demolished, a Hallway in the
// work, or a New soffit, ceiling shape or ACT grid), a dwelling with an attic keeps an attic access. Once, on the anchor
// room.
const CEILING_WORK = ['soffit', 'ceiling_shape', 'act_grid'];
function touchesAccess(ctx: RuleContext): boolean {
  const index = ix(ctx);
  return index.model.objects.some(
    (o) =>
      (isHatch(o) && isDemo(o)) ||
      (isRoom(o) && roomTypeOf(o) === 'hallway' && roomInWork(o, index)) ||
      (CEILING_WORK.includes(o.type) && isNew(o)),
  );
}
const accessApplies = (o: ModelObject, ctx: RuleContext) => isAnchorRoom(o, ctx) && touchesAccess(ctx);
function atticAccess(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  const attic = projectYesNo(ctx, 'attic_present');
  if (attic === undefined) return missing(NEED.atticPresent);
  if (!attic) return PASS;
  return ctx.model.objects.some((o) => isHatch(o) && !isDemo(o)) ? PASS : fail({ access: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Reminders: each shown once, on the first object (in model order, not demolished) its applies_to text names.

const newGypsum = (o: ModelObject) =>
  (isWall(o) && isNew(o) && hasLayer(o, 'drywall')) || ((o.type === 'soffit' || o.type === 'chase') && isNew(o));
const GYPSUM_TYPES: CodeRule['appliesTo'] = ['wall', 'soffit', 'chase'];
const TILE = /tile|porcelain|ceramic/i;
const ceilingPenetration = (o: ModelObject) =>
  isNew(o) &&
  ((o.type === 'device' && kindOf(o) === 'recessed_light') ||
    o.type === 'duct_run' ||
    (o.type === 'hvac' && isCeilingHvac(o.data)));
const reFramedCeiling = (o: ModelObject, index: ModelIndex) =>
  (isRoom(o) && RE_FRAMED.includes(ceilingTypeOf(o)) && roomInWork(o, index)) ||
  (o.type === 'ceiling_shape' && isNew(o) && ['tray', 'coffer'].includes(kindOf(o) ?? ''));

const FIREPLACE: CodeRule['appliesTo'] = ['fireplace'];

const BODIES: Readonly<Record<string, RuleBody>> = {
  'RC-055': once('RC-055', GYPSUM_TYPES, newGypsum),
  'RC-056': { appliesTo: ['room'], when: textureApplies, test: texturedCeiling },
  'RC-057': { appliesTo: ['room'], when: garageApplies, test: garageCeiling },
  'RC-058': once('RC-058', GYPSUM_TYPES, newGypsum),
  'RC-059': once('RC-059', GYPSUM_TYPES, newGypsum),
  // A ceiling removed down to its framing: the room's ceiling framing is Full demo.
  'RC-060': once('RC-060', ['room'], (o) => isRoom(o) && o.data.attributes.framing?.known === 'full_demo'),
  'RC-061': once('RC-061', ['tile_layout', 'wall'], (o, index) =>
    (o.type === 'tile_layout' && isNew(o) && o.data.geometry.host.kind === 'wall') ||
    (isWall(o) && index.scope.isAltered(o) && TILE.test(codeText(o, 'finish_material') ?? '')),
  ),
  'RC-062': { appliesTo: ['wall'], when: bathWallApplies, test: noGreenBoard },
  'RC-063': once('RC-063', ['tile_layout', 'tile_shower', 'room'], (o, index) =>
    ((o.type === 'tile_layout' || o.type === 'tile_shower') && isNew(o)) ||
    (isRoom(o) && roomInWork(o, index) && TILE.test(o.data.attributes.floorFinish)),
  ),
  'RC-064': { appliesTo: ['wall'], when: bathWallApplies, test: listedBacker },
  'RC-065': { appliesTo: ['wall'], when: panelingApplies, test: paneling },
  'RC-066': once('RC-066', ['wall'], (o, index) =>
    isWall(o) &&
    isFramed(o) &&
    index.isOuterWall(o) &&
    (isNew(o) || (index.scope.isAltered(o) && codeNumber(o, 'insulation_r_value') !== undefined)),
  ),
  'RC-067': once('RC-067', ['opening'], (o, index) => o.type === 'opening' && isNew(o) && index.isExteriorOpening(o)),
  'RC-068': once('RC-068', ['room', 'ceiling_shape'], reFramedCeiling),
  'RC-069': once('RC-069', ['device', 'duct_run', 'hvac'], ceilingPenetration),
  'RC-070': once('RC-070', ['device', 'duct_run', 'hvac', 'access'], (o) => ceilingPenetration(o) || isNewHatch(o)),
  // EZD-649 (Settled "RC-071 about 22-1/2 in."): and a New skylight, by its narrower side.
  'RC-071': {
    appliesTo: ['access', 'fixture', 'hvac', 'skylight'],
    when: (o) => trussApplies(o) || isNewSkylight(o),
    test: (o) => (isSkylight(o) ? skylightTrussCut(o) : noTrussCut(o)),
  },
  'RC-072': NEVER,
  'RC-073': once('RC-073', ['room', 'soffit', 'ceiling_shape', 'act_grid'], (o) =>
    isNew(o) && (o.type === 'room' || o.type === 'soffit' || o.type === 'ceiling_shape' || o.type === 'act_grid'),
  ),
  'RC-074': once('RC-074', ['room'], (o, index) => isRoom(o) && SLOPED.includes(ceilingTypeOf(o)) && roomInWork(o, index)),
  'RC-075': { appliesTo: ['room'], when: ventApplies, test: atticVents },
  'RC-076': once('RC-076', ['room'], (o, index) =>
    isRoom(o) && roomInWork(o, index) && codeYesNo(o, 'ceiling_insulated') === true,
  ),
  'RC-077': NEVER,
  'RC-078': NEVER,
  'RC-079': { appliesTo: ['room'], when: accessApplies, test: atticAccess },
  'RC-080': { appliesTo: ['access'], when: isNewHatch, test: accessSize },
  'RC-081': { appliesTo: ['access'], when: isNewHatch, test: accessLocation },
  // EZD-649: and a New skylight or tubular skylight (the catalog's "skylight or sun tunnel").
  'RC-082': once('RC-082', ['hvac', 'fixture', 'skylight'], (o) =>
    isNewSkylight(o) ||
    (isNew(o) && ((o.type === 'hvac' && kindOf(o) === 'exhaust_fan') || (o.type === 'fixture' && kindOf(o) === 'hood'))),
  ),
  // EZD-654 (Q-0789; Settled "Reminder triggers and RC-051"): the fireplace rules, on a New fireplace
  // (./fireplace-rules.ts).
  'RC-083': once('RC-083', FIREPLACE, newMasonryFireplace),
  'RC-084': { appliesTo: FIREPLACE, when: newMasonryFireplace, test: fireboxDepth },
  'RC-085': once('RC-085', FIREPLACE, newMasonryFireplace),
  'RC-086': once('RC-086', FIREPLACE, newMasonryFireplace),
  'RC-087': { appliesTo: FIREPLACE, when: newMasonryFireplace, test: hearthThickness },
  'RC-088': { appliesTo: FIREPLACE, when: newMasonryFireplace, test: extensionThickness },
  'RC-089': { appliesTo: FIREPLACE, when: newMasonryFireplace, test: hearthExtension },
  'RC-090': once('RC-090', FIREPLACE, newMasonryFireplace),
  'RC-091': once('RC-091', FIREPLACE, newMasonryFireplace),
  'RC-092': { appliesTo: FIREPLACE, when: newMasonryFireplace, test: trimClearance },
  'RC-093': { appliesTo: FIREPLACE, when: newMasonryFireplace, test: mantelClearance },
  'RC-094': once('RC-094', FIREPLACE, newMasonryFireplace),
  'RC-095': once('RC-095', FIREPLACE, newMasonryFireplace),
  'RC-096': once('RC-096', FIREPLACE, newMasonryHeater),
  'RC-097': once('RC-097', FIREPLACE, newMasonryFireplace),
  'RC-098': once('RC-098', FIREPLACE, newMasonryFireplace),
  'RC-099': once('RC-099', FIREPLACE, newMasonryFireplace),
  'RC-100': { appliesTo: FIREPLACE, when: newFactoryBuiltFireplace, test: listedUnit },
  'RC-101': once('RC-101', FIREPLACE, newFactoryBuiltFireplace),
  'RC-102': once('RC-102', FIREPLACE, newFactoryBuiltFireplace),
  'RC-103': once('RC-103', FIREPLACE, newFactoryBuiltFireplace),
  'RC-104': once('RC-104', FIREPLACE, newFactoryBuiltFireplace),
  'RC-105': once('RC-105', FIREPLACE, newFactoryBuiltFireplace),
  'RC-106': once('RC-106', FIREPLACE, newFactoryBuiltFireplace),
  'RC-107': once('RC-107', FIREPLACE, newMasonryOrFactoryBuilt),
  'RC-108': once('RC-108', FIREPLACE, newMasonryFireplace),
};

export const FBC_R_CONSTRUCTION_2_RULES: readonly CodeRule[] = Object.entries(FBC_R_CONSTRUCTION_2_META).map(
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

/** The construction chapters (2 of 2) rule set for each edition given. */
export function fbcConstruction2RuleSets(editions: readonly CodeEdition[]): RuleSet[] {
  return editions.map((edition) => ({ code: FBC_R_CODE, edition, rules: FBC_R_CONSTRUCTION_2_RULES }));
}
