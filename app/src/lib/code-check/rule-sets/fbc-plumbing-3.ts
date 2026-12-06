// EZD-629 slot · Code rules: Plumbing (3 of 3) (code: Plumbing; part: (3 of 3)). Made empty by EZD-2061; EZD-629
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-plumbing-3/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-plumbing-3.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-629 (phase-06 EZD-629; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-629.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Residential,
// plumbing chapters 29 to 32, catalog rules P-109 to P-174 (vault/spec/code-rules.json): 3 Automatic, 11 Needs data and
// 52 Reminders. Each Automatic and Needs data rule has its test, with the numbers of the catalog's check text; each
// Reminder appears when its trigger object is in the model. Every rule starts not yet verified (R19). The catalog is
// never imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-plumbing-3.test.ts
// compares the two.
//
// Built the way EZD-628 built Plumbing (2 of 3): a value not set is never a pass and is named in the words of its
// field, on the object that holds it. P-113 is 9th Edition only (empty section_now), so the sets are made per edition.
// P-111 and P-173 run as Checklist items (EZD-616 Settled "Automatic and Needs data rules that run as Checklist items"),
// P-126 is a count with an information note (Settled "Classifier and count rules"). The d.f.u., trap sizes and branch
// limits are EZD-730's plumbing diagram's (Settled "P-126, P-140, P-141, P-174").
import type { CodeRule, ModelObject, RuleContext, RuleSet, RuleTrigger, RuleType } from '@ezdraft/geometry';
import { branchDfuLimit, plumbingDiagram, type PlumbingDiagramRow } from '@ezdraft/geometry';
import {
  RULES as GEOMETRY_RULES,
  awayFromWalls,
  backToBack,
  buildingDrainDfuLimit,
  showerTrapIn,
  trapArmLimitFt,
} from '@ezdraft/geometry/code-check/rules/fbc-plumbing-3';
import type { CodeEdition } from '../../code-edition/editions';
import {
  NEVER,
  NEVER_TESTED,
  PASS,
  fail,
  ix,
  located,
  missing,
  once,
  projectMissing,
  projectNumber,
  projectText,
  projectYesNo,
  type Outcome,
  type RuleBody,
} from '../fbc-residential-ch3-rules';
import { codeNumber, codeText, firstMatch, isAnchorRoom, isDemo, isNew, kindOf, type ModelIndex } from '../model-index';
import { liveAav, newValve } from '../valve-rules';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const CODE = 'FBC-R';

const URL_29 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-29-water-supply-and-distribution';
const URL_30 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-30-sanitary-drainage';
const URL_31 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-31-vents';
const URL_32 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-32-traps';

type Meta = {
  type: RuleType;
  trigger: RuleTrigger;
  // The section per edition; null where the edition has none (P-113 in the 8th).
  now: string | null;
  next: string | null;
  url: string;
};
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const NW: RuleTrigger = 'new_work';
const WD: RuleTrigger = 'whole_dwelling';
const s = (type: RuleType, section: string, url: string, trigger: RuleTrigger = NW): Meta => ({
  type,
  trigger,
  now: section,
  next: section,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url); every rule is FBC-R.
export const FBC_P3_META: Readonly<Record<string, Meta>> = {
  'P-109': s(R, 'P2903.8.2', URL_29),
  'P-110': s(R, 'P2903.9.1', URL_29, WD),
  'P-111': s(A, 'P2903.9.3', URL_29),
  'P-112': s(R, 'P2903.9.5', URL_29),
  // Empty section_now: 9th Edition only (EZD-616 Settled "Edition sentinels", row 632).
  'P-113': { type: R, trigger: NW, now: null, next: 'P2903.12', url: URL_29 },
  'P-114': s(N, 'P2905.3', URL_29),
  'P-115': s(R, 'P2906.2.1', URL_29),
  'P-116': s(N, 'P2906.5', URL_29),
  'P-117': s(R, 'P2906.6.1', URL_29),
  'P-118': s(R, 'P2906.7', URL_29),
  'P-119': s(R, 'P2906.9.1', URL_29),
  'P-120': s(R, 'P2906.18', URL_29),
  'P-121': s(R, 'P2909.2', URL_29),
  'P-122': s(N, 'P2904.1', URL_29),
  'P-123': s(R, 'P3002.1', URL_30),
  'P-124': s(R, 'P3002.3.1', URL_30),
  'P-125': s(R, 'P3003.9.2', URL_30),
  'P-126': s(A, 'P3004.1', URL_30),
  'P-127': s(R, 'P3005.1', URL_30),
  'P-128': s(R, 'P3005.1.1', URL_30),
  'P-129': s(R, 'P3005.1.4', URL_30),
  'P-130': s(R, 'P3005.1.5', URL_30),
  'P-131': s(R, 'P3005.1.6', URL_30),
  'P-132': s(R, 'P3005.2.1', URL_30),
  'P-133': s(R, 'P3005.2.3', URL_30, WD),
  'P-134': s(R, 'P3005.2.4', URL_30),
  'P-135': s(R, 'P3005.2.5', URL_30),
  'P-136': s(N, 'P3005.2.9', URL_30),
  'P-137': s(R, 'P3005.2.10', URL_30),
  'P-138': s(R, 'P3005.2.11', URL_30),
  'P-139': s(N, 'P3005.3', URL_30),
  'P-140': s(N, 'P3005.4.1', URL_30),
  'P-141': s(N, 'P3005.4.2', URL_30, WD),
  'P-142': s(R, 'P3007.1', URL_30),
  'P-143': s(R, 'P3008.1', URL_30),
  'P-144': s(R, 'P3010.1', URL_30),
  'P-145': s(R, 'P3011.1', URL_30),
  'P-146': s(R, 'P3101.2.1', URL_31),
  'P-147': s(R, 'P3102.1', URL_31, WD),
  'P-148': s(R, 'P3103.1.1', URL_31),
  'P-149': s(R, 'P3103.1.4', URL_31),
  'P-150': s(N, 'P3103.5', URL_31),
  'P-151': s(R, 'P3104.4', URL_31),
  'P-152': s(N, 'P3105.1', URL_31),
  'P-153': s(R, 'P3105.2', URL_31),
  'P-154': s(R, 'P3105.3', URL_31),
  'P-155': s(R, 'P3107.1', URL_31),
  'P-156': s(R, 'P3108.1', URL_31),
  'P-157': s(R, 'P3108.3', URL_31),
  'P-158': s(R, 'P3108.4', URL_31),
  'P-159': s(R, 'P3109.2', URL_31),
  'P-160': s(R, 'P3110.1', URL_31),
  'P-161': s(R, 'P3111.1', URL_31),
  'P-162': s(R, 'P3112.1', URL_31),
  'P-163': s(R, 'P3113.1', URL_31),
  'P-164': s(N, 'P3114.3', URL_31),
  'P-165': s(R, 'P3114.4', URL_31),
  'P-166': s(R, 'P3114.5', URL_31),
  'P-167': s(R, 'P3114.7', URL_31, WD),
  'P-168': s(R, 'P3201.1', URL_32),
  'P-169': s(R, 'P3201.2', URL_32),
  'P-170': s(R, 'P3201.2.1', URL_32),
  'P-171': s(R, 'P3201.5', URL_32),
  'P-172': s(R, 'P3201.6', URL_32),
  'P-173': s(A, 'P3201.6', URL_32),
  'P-174': s(N, 'P3201.7', URL_32),
};

// The Automatic rules the engine lists as Checklist items (EZD-616 Settled "Automatic and Needs data rules that run as
// Checklist items": stop valves are not drawn, a shared trap is not modeled). Their catalog type stays in the metadata.
export const FBC_P3_AS_REMINDER: readonly string[] = ['P-111', 'P-173'];
// The count whose result is an information note, never a warning (EZD-616 Settled "Classifier and count rules").
export const FBC_P3_NOTES: readonly string[] = ['P-126'];

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_P3_NEED = {
  // Project fields.
  waterPipeMaterial: 'Water pipe material',
  fireSprinklers: 'Fire sprinklers',
  buildingDrainSize: 'Building drain size',
  buildingDrainSlope: 'Building drain slope per foot',
  // Object fields.
  hotWaterRun: 'Hot water pipe run length',
  drainRunLength: 'Drain run length',
  availableFall: 'Available fall',
  branchSize: 'Existing branch or stack size',
  trapToVent: 'Trap to vent distance',
  trapSize: 'Trap size',
  ventMethod: 'Vent method',
  showerFlow: 'Total shower flow',
} as const;
const NEED = FBC_P3_NEED;

// Numbers from the catalog's check text.
export const FBC_P3_NUMBERS = {
  hotWaterRunFt: 100, // P-114: developed length to each hot water fixture not over 100 ft
  slopeSmall: 0.25, // P-139: at least 1/4 in. per ft for pipe 2-1/2 in. and smaller ...
  slopeLarge: 0.125, // ... at least 1/8 in. per ft for 3 in. and larger
  largePipeIn: 3, // ... (3 in. and larger)
  waterClosetMinIn: 3, // P-140, P-141: no water closets on pipes (drains) smaller than 3 in.
} as const;
const NUM = FBC_P3_NUMBERS;

// P-116: Table P2906.5's materials the project field offers; "PVC and PE are service-only materials, not allowed for
// distribution inside the dwelling".
const SERVICE_ONLY = ['pvc'];

const tol = 1e-9;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read in the model.

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;
const isFixture = (o: ModelObject, ...kinds: string[]): o is Fixture =>
  o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const newFixture =
  (...kinds: string[]) =>
  (o: ModelObject) =>
    isNew(o) && isFixture(o, ...kinds);
const sameLevel = (a: ModelObject, b: ModelObject) =>
  lower(String((a.data as { level?: unknown }).level)) === lower(String((b.data as { level?: unknown }).level));
const isUtility = (o: ModelObject, kind: 'water' | 'drain') =>
  o.type === 'utility_point' && o.data.attributes.kind === kind;

// The fixtures that hold the drain and trap fields (EZD-620 PLUMBING_FIXTURES and the tile shower): their trap, trap arm,
// vent, run, fall and branch values.
const DRAINED = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'washer'];
const isDrained = (o: ModelObject) => o.type === 'tile_shower' || isFixture(o, ...DRAINED);
const newDrained = (o: ModelObject) => isNew(o) && isDrained(o);
// Those with a trap of their own (a water closet's is part of it; P-153 "water closets excepted"), the dishwasher too.
const TRAPPED = ['lavatory', 'tub', 'shower_prefab', 'sink', 'dishwasher', 'washer'];
const newTrapped = (o: ModelObject) => isNew(o) && (o.type === 'tile_shower' || isFixture(o, ...TRAPPED));
// Drain work (EZD-627's rows): a New fixture that discharges, a tile shower or a drain utility point.
const DISCHARGING = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'dishwasher', 'washer'];
const isDischarging = (o: ModelObject) => o.type === 'tile_shower' || isFixture(o, ...DISCHARGING);
const newDrainWork = (o: ModelObject) => isNew(o) && (isDischarging(o) || isUtility(o, 'drain'));
// Water work (EZD-628's rows): a New fixture or appliance with a water supply, a tile shower or a water utility point.
const SUPPLIED = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'dishwasher', 'washer', 'shower_handle', 'water_heater'];
const newWaterWork = (o: ModelObject) =>
  isNew(o) && (o.type === 'tile_shower' || isFixture(o, ...SUPPLIED) || isUtility(o, 'water'));
const newPlumbingWork = (o: ModelObject) => newDrainWork(o) || newWaterWork(o);
// P-114: the fixtures with hot water that hold the run length field.
const HOT = ['lavatory', 'tub', 'shower_prefab', 'sink', 'dishwasher', 'washer'];
const newHot = (o: ModelObject) => isNew(o) && (o.type === 'tile_shower' || isFixture(o, ...HOT));
const isShower = (o: ModelObject) => o.type === 'tile_shower' || isFixture(o, 'shower_prefab');

// EZD-730's diagram rows (d.f.u. and minimum trap per fixture, Existing and New, demolished ones left out), once per
// model.
const DIAGRAMS = new WeakMap<object, readonly PlumbingDiagramRow[]>();
const rowsIn = (model: RuleContext['model']): readonly PlumbingDiagramRow[] => {
  let rows = DIAGRAMS.get(model);
  if (rows === undefined) {
    rows = plumbingDiagram(model.objects).rows;
    DIAGRAMS.set(model, rows);
  }
  return rows;
};
const rowsOf = (ctx: RuleContext) => rowsIn(ctx.model);
const rowIn = (o: ModelObject, model: RuleContext['model']) =>
  rowsIn(model).find((r) => lower(r.objectId) === lower(o.id));
const rowOf = (o: ModelObject, ctx: RuleContext) => rowIn(o, ctx.model);
const dfuSum = (rows: readonly PlumbingDiagramRow[]) => rows.reduce((t, r) => t + (r.dfu ?? 0), 0);
// P-126: a New fixture that adds d.f.u.
const addsDfu = (o: ModelObject, index: ModelIndex) => isNew(o) && (rowIn(o, index.model)?.dfu ?? null) !== null;

// The live fixtures (and tile showers) of each room on its floor.
const fixturesIn = (room: ModelObject, index: ModelIndex) =>
  index.model.objects.filter(
    (o) =>
      (o.type === 'fixture' || o.type === 'tile_shower') &&
      live(o) &&
      index.roomsOf(o).some((r) => lower(r.id) === lower(room.id)),
  );
const roommates = (o: ModelObject, index: ModelIndex, pred: (x: ModelObject) => boolean) => {
  const rooms = new Set(index.roomsOf(o).map((r) => lower(r.id)));
  return index.model.objects.filter(
    (x) =>
      lower(x.id) !== lower(o.id) &&
      live(x) &&
      pred(x) &&
      index.roomsOf(x).some((r) => rooms.has(lower(r.id))),
  );
};

// ---------------------------------------------------------------------------------------------------------------
// Automatic rules.

// P-126 (Settled "P-126, P-140, P-141, P-174"; EZD-616 Settled "Classifier and count rules"): the added drainage load,
// the New fixtures' d.f.u. from EZD-730's diagram (lavatory 1, tub 2, toilet 3, ...), shown once as a note on the first
// New fixture that adds any.
function addedLoad(_o: ModelObject, ctx: RuleContext): Outcome {
  return fail({ dfu: dfuSum(rowsOf(ctx).filter((r) => r.status === 'new')) });
}

// ---------------------------------------------------------------------------------------------------------------
// Needs data rules.

// P-114: the hot water run to a New fixture with hot water not over 100 ft. Measured and required in inches, as the
// Check list prints lengths.
function hotWaterRun(o: ModelObject): Outcome {
  const ft = codeNumber(o, 'hot_water_run_length');
  if (ft === undefined) return missing(NEED.hotWaterRun);
  return ft > NUM.hotWaterRunFt + tol ? fail({ measured: ft * 12, required: NUM.hotWaterRunFt * 12 }) : PASS;
}

// P-116: the project's water pipe material is one of Table P2906.5's distribution materials; PVC is service-only.
function pipeMaterial(_o: ModelObject, ctx: RuleContext): Outcome {
  const material = projectText(ctx, 'water_pipe_material');
  if (material === undefined) return projectMissing(ctx, NEED.waterPipeMaterial);
  return SERVICE_ONLY.includes(material) ? fail({ material }) : PASS;
}

// P-122: a dwelling with fire sprinklers where walls are moved needs its sprinkler coverage laid out again, which the
// model does not hold: yes warns, no passes.
function sprinklers(_o: ModelObject, ctx: RuleContext): Outcome {
  const v = projectYesNo(ctx, 'fire_sprinklers');
  if (v === undefined) return projectMissing(ctx, NEED.fireSprinklers);
  return v ? fail({ sprinklers: true }) : PASS;
}
const wallsMoved = (ctx: RuleContext) => ctx.model.objects.some((o) => o.type === 'wall' && (isNew(o) || isDemo(o)));

// P-139: the available fall covers the run at the slope for the fixture's drain: 1/4 in. per ft up to 2-1/2 in., 1/8 in.
// per ft for 3 in. and larger (the fixture's drain is its EZD-730 minimum trap, a water closet's 3 in.).
function drainSlope(o: ModelObject, ctx: RuleContext): Outcome {
  const run = codeNumber(o, 'drain_run_length');
  if (run === undefined) return missing(NEED.drainRunLength);
  const fall = codeNumber(o, 'available_fall');
  if (fall === undefined) return missing(NEED.availableFall);
  const pipe = rowOf(o, ctx)?.trapIn ?? 0;
  const slope = pipe >= NUM.largePipeIn - tol ? NUM.slopeLarge : NUM.slopeSmall;
  const required = run * slope;
  return fall < required - tol ? fail({ measured: fall, required }) : PASS;
}

// P-140 (Settled "P-126, P-140, P-141, P-174"): the New d.f.u. on the fixture's floor (EZD-730 gives each floor one
// branch) within the limit of the typed existing branch or stack size; no water closet on a branch under 3 in.
function branchCapacity(o: ModelObject, ctx: RuleContext): Outcome {
  const size = codeNumber(o, 'branch_size');
  if (size === undefined) return missing(NEED.branchSize);
  if (isFixture(o, 'toilet') && size < NUM.waterClosetMinIn - tol)
    return fail({ sizeIn: size, waterClosetMinIn: NUM.waterClosetMinIn });
  const level = rowOf(o, ctx)?.level;
  const added = dfuSum(rowsOf(ctx).filter((r) => r.status === 'new' && lower(r.level) === lower(String(level))));
  const limit = branchDfuLimit(size);
  if (limit === null || added > limit) return fail({ sizeIn: size, dfu: added, maxDfu: limit ?? 0 });
  return PASS;
}

// P-141 (Settled "P-126, P-140, P-141, P-174"): every live fixture's d.f.u. after the remodel within the limit of the
// typed building drain size at its slope (3 in. at 1/4 in. per ft takes 42); no water closet on a drain under 3 in.
function buildingDrain(_o: ModelObject, ctx: RuleContext): Outcome {
  const size = projectNumber(ctx, 'building_drain_size');
  if (size === undefined) return projectMissing(ctx, NEED.buildingDrainSize);
  const slope = projectNumber(ctx, 'building_drain_slope');
  if (slope === undefined) return projectMissing(ctx, NEED.buildingDrainSlope);
  const rows = rowsOf(ctx);
  if (rows.some((r) => r.kind === 'toilet') && size < NUM.waterClosetMinIn - tol)
    return fail({ sizeIn: size, waterClosetMinIn: NUM.waterClosetMinIn });
  const total = dfuSum(rows);
  const limit = buildingDrainDfuLimit(size, slope);
  if (limit === null || total > limit) return fail({ sizeIn: size, slope, dfu: total, maxDfu: limit ?? 0 });
  return PASS;
}

// P-152: the trap arm within Table P3105.1's length for the trap size (1-1/4 in. 5 ft ... 4 in. 16 ft). Measured and
// required in inches.
function trapArm(o: ModelObject): Outcome {
  const ft = codeNumber(o, 'trap_to_vent_distance');
  if (ft === undefined) return missing(NEED.trapToVent);
  const trap = codeNumber(o, 'trap_size');
  if (trap === undefined) return missing(NEED.trapSize);
  const limit = trapArmLimitFt(trap);
  if (limit === null) return fail({ trapIn: trap });
  return ft > limit + tol ? fail({ measured: ft * 12, required: limit * 12 }) : PASS;
}

// P-164: a fixture vented conventionally passes; one on an air admittance valve warns, since the valve's type, floor and
// rating are not modeled.
function ventMethod(o: ModelObject): Outcome {
  const v = codeText(o, 'vent_method');
  if (v === undefined) return missing(NEED.ventMethod);
  return v === 'aav' ? fail({ vent: 'aav' }) : PASS;
}

// P-174 (Settled "P-126, P-140, P-141, P-174"): the typed trap at least the minimum for the fixture (EZD-730's from
// P-174; a shower's from its total flow), and not larger than the typed branch it enters.
function trapSize(o: ModelObject, ctx: RuleContext): Outcome {
  const trap = codeNumber(o, 'trap_size');
  if (trap === undefined) return missing(NEED.trapSize);
  let min = rowOf(o, ctx)?.trapIn ?? 0;
  if (isShower(o)) {
    const gpm = codeNumber(o, 'shower_total_gpm');
    if (gpm === undefined) return missing(NEED.showerFlow);
    min = showerTrapIn(gpm);
  }
  if (trap < min - tol) return fail({ measured: trap, required: min });
  const branch = codeNumber(o, 'branch_size');
  if (branch !== undefined && trap > branch + tol) return fail({ trapIn: trap, drainIn: branch });
  return PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (EZD-616 Settled "Reminder triggers"; EZD-627's rows "Reminders about one object" and "about
// plumbing work as a whole"; vault/build/assumptions/EZD-629.md).

// A reminder on each New object `pred` picks.
const each = (appliesTo: CodeRule['appliesTo'], pred: (o: ModelObject, ctx: RuleContext) => boolean): RuleBody => ({
  appliesTo,
  when: pred,
});
const PLUMBING_TYPES: CodeRule['appliesTo'] = ['fixture', 'tile_shower', 'utility_point'];
const FIXTURE_TYPES: CodeRule['appliesTo'] = ['fixture', 'tile_shower'];
const onDrainWork = (id: string) => once(id, PLUMBING_TYPES, newDrainWork);
const onWaterWork = (id: string) => once(id, PLUMBING_TYPES, newWaterWork);
const onDischarging = (id: string) => once(id, FIXTURE_TYPES, (o) => isNew(o) && isDischarging(o));
const onTrapped = (id: string) => once(id, FIXTURE_TYPES, newTrapped);

// P-128: a New toilet with a live toilet back to back with it on its floor.
const backToBackToilet = (o: ModelObject, ctx: RuleContext) =>
  newFixture('toilet')(o) &&
  ctx.model.objects.some(
    (x) =>
      lower(x.id) !== lower(o.id) && isFixture(x, 'toilet') && live(x) && sameLevel(x, o) && backToBack(o as Fixture, x),
  );
// P-155: a New lavatory with another live lavatory in its room (a double or back-to-back lavatory).
const sharedLavatory = (o: ModelObject, ctx: RuleContext) =>
  newFixture('lavatory')(o) && roommates(o, ix(ctx), (x) => isFixture(x, 'lavatory')).length > 0;
// P-162: a New sink in an island or peninsula: its back edge away from every live wall on its floor.
// With no wall drawn on its floor, nothing says where the sink stands, so it gives none.
const islandSink = (o: ModelObject, ctx: RuleContext) => {
  if (!newFixture('sink')(o)) return false;
  const walls = ctx.model.objects.filter((w): w is Wall => w.type === 'wall' && live(w) && sameLevel(w, o));
  return walls.length > 0 && awayFromWalls(o as Fixture, walls);
};
// P-156 to P-158: a room holding a bathroom group (a toilet, a lavatory and a tub or shower), one of them New.
const bathroomGroup = (o: ModelObject, ctx: RuleContext) => {
  if (o.type !== 'room') return false;
  const inside = fixturesIn(o, ix(ctx));
  const group = inside.filter((x) => isFixture(x, 'toilet', 'lavatory', 'tub', 'shower_prefab') || x.type === 'tile_shower');
  return (
    group.some((x) => isFixture(x, 'toilet')) &&
    group.some((x) => isFixture(x, 'lavatory')) &&
    group.some((x) => isFixture(x, 'tub', 'shower_prefab') || x.type === 'tile_shower') &&
    group.some(isNew)
  );
};
// P-173: a room holding two lavatories or two sinks (like fixtures that may share a trap), one of them New.
const likeFixtures = (o: ModelObject, ctx: RuleContext) => {
  if (o.type !== 'room') return false;
  const inside = fixturesIn(o, ix(ctx));
  return ['lavatory', 'sink'].some((kind) => {
    const like = inside.filter((x) => isFixture(x, kind));
    return like.length >= 2 && like.some(isNew);
  });
};
// P-111: a New fixture or plumbing appliance with a supply stop (the check text's list, tubs and showers left out).
const STOPPED = ['toilet', 'lavatory', 'sink', 'dishwasher', 'washer', 'water_heater'];

const BODIES: Readonly<Record<string, RuleBody>> = {
  // PEX manifolds are not in the model: not checked.
  'P-109': NEVER,
  'P-110': onWaterWork('P-110'),
  'P-111': each(['fixture'], newFixture(...STOPPED)),
  'P-112': onWaterWork('P-112'),
  // The water service and its grounding are not in the model: not checked.
  'P-113': NEVER,
  'P-114': { appliesTo: FIXTURE_TYPES, when: newHot, test: hotWaterRun },
  'P-115': onWaterWork('P-115'),
  'P-116': located('P-116', [...PLUMBING_TYPES, 'room'], firstMatch('P-116', newWaterWork), pipeMaterial),
  'P-117': each(['fixture'], newFixture('refrigerator')),
  'P-118': onWaterWork('P-118'),
  // CPVC or PVC water piping: the project's Water pipe material, with water work.
  'P-119': {
    appliesTo: PLUMBING_TYPES,
    when: (o, ctx) =>
      ['cpvc', 'pvc'].includes(projectText(ctx, 'water_pipe_material') ?? '') && firstMatch('P-119', newWaterWork)(o, ctx),
  },
  'P-120': once('P-120', PLUMBING_TYPES, newPlumbingWork),
  // Water treatment units are not in the model: not checked.
  'P-121': NEVER,
  'P-122': located('P-122', ['room'], (o, ctx) => wallsMoved(ctx) && isAnchorRoom(o, ctx), sprinklers),
  'P-123': onDrainWork('P-123'),
  'P-124': onDrainWork('P-124'),
  'P-125': onDrainWork('P-125'),
  'P-126': { appliesTo: FIXTURE_TYPES, when: firstMatch('P-126', addsDfu), test: addedLoad },
  'P-127': onDrainWork('P-127'),
  'P-128': each(['fixture'], backToBackToilet),
  'P-129': each(['fixture'], newFixture('toilet')),
  // Capped rough-ins are not in the model: not checked.
  'P-130': NEVER,
  'P-131': onDrainWork('P-131'),
  'P-132': onDrainWork('P-132'),
  'P-133': onDrainWork('P-133'),
  'P-134': onDrainWork('P-134'),
  // Cleanouts are not drawn (RULE_NEEDS P-136 NOT_DRAWN): not checked.
  'P-135': NEVER,
  'P-136': NEVER_TESTED,
  'P-137': NEVER,
  'P-138': NEVER,
  'P-139': { appliesTo: FIXTURE_TYPES, when: newDrained, test: drainSlope },
  'P-140': { appliesTo: FIXTURE_TYPES, when: newDrained, test: branchCapacity },
  'P-141': located('P-141', [...FIXTURE_TYPES, 'room'], firstMatch('P-141', (o) => isNew(o) && isDischarging(o)), buildingDrain),
  // Sewage ejectors, pipe bursting and relining are not in the model: not checked.
  'P-142': NEVER,
  // EZD-662 (Q-0789; AC-EZD-662-2): a Reminder on each New backwater valve.
  'P-143': each(['valve'], newValve('backwater')),
  'P-144': NEVER,
  'P-145': NEVER,
  'P-146': onDischarging('P-146'),
  'P-147': onDrainWork('P-147'),
  // Vent terminals are not drawn (RULE_NEEDS P-150 NOT_DRAWN): not checked.
  'P-148': NEVER,
  'P-149': NEVER,
  'P-150': NEVER_TESTED,
  'P-151': onDischarging('P-151'),
  'P-152': { appliesTo: FIXTURE_TYPES, when: (o) => newDrained(o) && !isFixture(o, 'toilet'), test: trapArm },
  'P-153': onTrapped('P-153'),
  'P-154': onTrapped('P-154'),
  'P-155': each(['fixture'], sharedLavatory),
  'P-156': each(['room'], bathroomGroup),
  'P-157': each(['room'], bathroomGroup),
  'P-158': each(['room'], bathroomGroup),
  // Waste stack, circuit and combination waste and vent systems: the vent method the model holds is conventional or
  // air admittance valve only: not checked.
  'P-159': NEVER,
  'P-160': NEVER,
  'P-161': NEVER,
  'P-162': each(['fixture'], islandSink),
  'P-163': onDrainWork('P-163'),
  'P-164': { appliesTo: FIXTURE_TYPES, when: newDrained, test: ventMethod },
  // EZD-662 (Q-0789; AC-EZD-662-2): on each New air admittance valve; P-167 once for the dwelling, on the first air
  // admittance valve that is not Demo (whole dwelling: shown when any work is in the model).
  'P-165': each(['valve'], newValve('aav')),
  'P-166': each(['valve'], newValve('aav')),
  'P-167': once('P-167', ['valve'], liveAav),
  'P-168': onTrapped('P-168'),
  'P-169': onTrapped('P-169'),
  // EZD-661 (Q-0789; AC-EZD-661-2): trap seal protection, a reminder on each New floor drain.
  'P-170': each(['fixture'], newFixture('floor_drain')),
  'P-171': onTrapped('P-171'),
  'P-172': onDischarging('P-172'),
  'P-173': each(['room'], likeFixtures),
  'P-174': {
    appliesTo: FIXTURE_TYPES,
    when: (o) => newDrained(o) && !isFixture(o, 'toilet'),
    test: trapSize,
  },
};

export const FBC_P3_RULES: readonly CodeRule[] = Object.entries(FBC_P3_META).map(([id, meta]) => {
  const sections: Record<string, string> = {};
  if (meta.now !== null) sections[FBC8] = meta.now;
  if (meta.next !== null) sections[FBC9] = meta.next;
  return {
    id,
    code: CODE,
    type: FBC_P3_AS_REMINDER.includes(id) ? R : meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as RuleBody),
    ...(FBC_P3_NOTES.includes(id) ? { severity: 'note' as const } : {}),
  };
});

export const slot = defineRuleSetSlot({
  ticket: 'EZD-629',
  code: 'Plumbing',
  part: '(3 of 3)',
  // Per edition, so a rule with no section in an edition (P-113 in the 8th) is left out of it.
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    editions.flatMap((edition) =>
      slotRuleSets(
        [edition],
        [...GEOMETRY_RULES, ...FBC_P3_RULES].filter((r) => r.sections[edition] !== undefined),
      ),
    ),
});
