// EZD-648 (Q-0789; phase-57 EZD-648; AC-EZD-648-1 to -4; vault/build/assumptions/EZD-648.md): the Florida Residential
// and Existing Building rules switched on against the guard, ramp and loft objects (EZD-644, EZD-647): glass in guards
// (R3-069), ladders to a loft (R3-110), ramps (R3-111), guards required at open sides (R3-112), guard height (R3-113)
// and openings (R3-114), lofts (R3-146), and guards in an existing house (EB-039, EB-042). The rule files of EZD-611c,
// EZD-616, EZD-617 and EZD-618 take these bodies in place of their never-run ones. This file imports no rule file, so
// each of them may import it.
//
// Numbers come from each rule's catalog check text (vault/spec/code-rules.json). A value at the limit passes. A code
// value the object may lack (largest opening, drop height, existing guard sound, ramp handrail height) is null until
// set, never a pass, and is named in the inspector's own words (EZD-647 Settled wording row).
import {
  GUARD_DROP_IN,
  guardDrop,
  guardOnStair,
  isGuardedObject,
  outlineAreaSqIn,
  unguardedDrop,
  type CodeRule,
  type ModelObject,
  type RuleContext,
  type RuleOutcome,
} from '@ezdraft/geometry';
import { firstMatch, isNew, modelIndex, statusOf, type RoomObject } from './model-index';

type Body = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;
type Guard = Extract<ModelObject, { type: 'guard' }>;
type Loft = Extract<ModelObject, { type: 'loft' }>;
type Ramp = Extract<ModelObject, { type: 'ramp' }>;

const PASS: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const missing = (need: string): RuleOutcome => ({ status: 'missing', need });
const tol = 1e-6;
const lower = (s: string) => s.toLowerCase();
const FBC9 = 'fbc9_nec2023';

// The catalog's numbers, in inches unless named otherwise.
export const GUARD_RAMP_LOFT_NUMBERS = {
  guardDrop: GUARD_DROP_IN, // R3-112: walking surface more than 30 in. above the floor or grade below
  guardHeight: 36, // R3-113: at least 36 in. above the walking surface ...
  stairGuardHeight: 34, // ... on the open side of stairs at least 34 in. above the nosing line
  guardSphere: 4, // R3-114: no opening that passes a 4 in. sphere ...
  stairGuardSphere: 4.375, // ... 4-3/8 in. on the open side of stairs
  egressRampSlope: 1 / 12, // R3-111: ramp serving the required egress door 1:12 max ...
  rampSlope: 1 / 8, // ... other ramps 1:8 max
  rampLanding: 36, // ... landings at top and bottom at least 36 in.
  handrailMin: 34, // ... handrail 34 to 38 in. high where steeper than 1:12
  handrailMax: 38,
  loftClearHeight: 84, // R3-146: clear height above and below at least 7 ft
  loftShare: 1 / 3, // ... total area not more than one-third of the room's floor area
  sleepingLoftArea: 70, // R3-146 9th (R331): sleeping loft under 70 sq ft, ...
  sleepingLoftAbove: 36, // ... at least 3 ft headroom in the loft, ...
  sleepingLoftBelow: 84, // ... 7 ft clear below
} as const;
const N = GUARD_RAMP_LOFT_NUMBERS;

// The inspectors' own field words (EZD-647 Settled wording row; en catalog office.inspector.*).
export const GUARD_RAMP_LOFT_NEED = {
  largestOpening: 'Largest opening',
  dropHeight: 'Drop height',
  existingGuardSound: 'Existing guard sound',
  roomBelow: 'Room below',
  handrailHeight: 'Handrail height',
} as const;
const NEED = GUARD_RAMP_LOFT_NEED;

const atLeast = (measured: number, required: number, measure: string): RuleOutcome =>
  measured >= required - tol ? PASS : fail({ measure, measured, required });
const atMost = (measured: number, required: number, measure: string): RuleOutcome =>
  measured <= required + tol ? PASS : fail({ measure, measured, required });
const firstFail = (...outcomes: (() => RuleOutcome)[]): RuleOutcome => {
  for (const o of outcomes) {
    const r = o();
    if (r.status !== 'pass') return r;
  }
  return PASS;
};

const isGuard = (o: ModelObject): o is Guard => o.type === 'guard';
const isLoft = (o: ModelObject): o is Loft => o.type === 'loft';
const isRamp = (o: ModelObject): o is Ramp => o.type === 'ramp';
const isExisting = (o: ModelObject) => statusOf(o) === 'existing';

// ---------------------------------------------------------------------------------------------------------------
// R3-112: a New stair, loft or ramp whose open sides drop more than 30 in. has a guard along them.
function guardRequired(o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (!isGuardedObject(o)) return PASS;
  const drop = unguardedDrop(ctx.model, o);
  return drop > N.guardDrop + tol ? fail({ measure: 'guard', drop, required: N.guardDrop }) : PASS;
}

// R3-113 and R3-114 test a required guard: a New guard, unless its drop is known to be 30 in. or less (Open row
// "Required guards"). On the open side of a stair the stair's numbers apply.
const requiredGuard = (o: ModelObject, ctx: RuleContext): boolean => {
  if (!isGuard(o) || !isNew(o)) return false;
  const drop = guardDrop(ctx.model, o);
  return drop === null || drop > N.guardDrop + tol;
};
function guardHeight(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const g = o as Guard;
  const required = guardOnStair(ctx.model, g) ? N.stairGuardHeight : N.guardHeight;
  return atLeast(g.data.attributes.height, required, 'guard_height');
}
// R3-114 (Settled "R3-114 opening equal to the sphere"): an opening equal to the sphere passes, larger warns. Solid and
// glass infill have no openings: not asked (Open row "R3-114 solid and glass infill").
function guardOpenings(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const g = o as Guard;
  const { infill, largestOpening } = g.data.attributes;
  if (largestOpening === null)
    return infill === 'balusters' || infill === 'cable' ? missing(NEED.largestOpening) : PASS;
  const sphere = guardOnStair(ctx.model, g) ? N.stairGuardSphere : N.guardSphere;
  return atMost(largestOpening, sphere, 'largest_opening');
}

// R3-069: all glazing in guards is a hazardous location: a New guard with glass infill warns, naming the safety
// glazing it needs (glazing is not guard data; the user accepts it with a note once specified).
const glassGuard = (o: ModelObject) => isGuard(o) && isNew(o) && o.data.attributes.infill === 'glass';

// ---------------------------------------------------------------------------------------------------------------
// R3-111: a New ramp's slope (1:12 serving the egress door, else 1:8), its landings, and its handrail where steeper
// than 1:12.
function ramp(o: ModelObject): RuleOutcome {
  const a = (o as Ramp).data.attributes;
  const slope = a.rise / a.run;
  const limit = a.servesEgressDoor ? N.egressRampSlope : N.rampSlope;
  return firstFail(
    () => (slope <= limit + tol ? PASS : fail({ measure: 'slope', rise: a.rise, run: a.run, required: a.rise / limit })),
    () => atLeast(a.bottomLanding, N.rampLanding, 'bottom_landing'),
    () => atLeast(a.topLanding, N.rampLanding, 'top_landing'),
    () => {
      if (a.handrails === 'none')
        return slope > N.egressRampSlope + tol ? fail({ measure: 'handrail', rise: a.rise, run: a.run }) : PASS;
      if (a.handrailHeight === null) return missing(NEED.handrailHeight);
      return firstFail(
        () => atLeast(a.handrailHeight as number, N.handrailMin, 'handrail_height'),
        () => atMost(a.handrailHeight as number, N.handrailMax, 'handrail_height'),
      );
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------
// R3-146 (Settled "Loft area and edition"): a New loft's clear heights and its share of its room's floor area; in a 9th
// Edition project a Sleeping loft under 70 sq ft with 3 ft above and 7 ft below passes by R331.
const loftAreaSqFt = (l: Loft) => outlineAreaSqIn(l.data.geometry.boundary) / 144;
function roomBelow(l: Loft, ctx: RuleContext): RoomObject | undefined {
  const id = l.data.attributes.roomId;
  if (id === null) return undefined;
  return modelIndex(ctx.model).rooms.find((r) => lower(r.id) === lower(id) && statusOf(r) !== 'demo');
}
function loft(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const l = o as Loft;
  const a = l.data.attributes;
  const area = loftAreaSqFt(l);
  if (
    ctx.edition === FBC9 &&
    a.sleepingLoft &&
    area < N.sleepingLoftArea - tol &&
    a.clearHeightAbove >= N.sleepingLoftAbove - tol &&
    a.clearHeightBelow >= N.sleepingLoftBelow - tol
  )
    return PASS;
  const room = roomBelow(l, ctx);
  if (room === undefined) return missing(NEED.roomBelow);
  // The total of the room's live lofts.
  const total = ctx.model.objects
    .filter((x): x is Loft => isLoft(x) && statusOf(x) !== 'demo' && lower(x.data.attributes.roomId ?? '') === lower(room.id))
    .reduce((s, x) => s + loftAreaSqFt(x), 0);
  const roomArea = outlineAreaSqIn(room.data.geometry.boundary) / 144;
  return firstFail(
    () => atLeast(a.clearHeightBelow, N.loftClearHeight, 'clear_height_below'),
    () => atLeast(a.clearHeightAbove, N.loftClearHeight, 'clear_height_above'),
    () => atMost(total, roomArea * N.loftShare, 'loft_area'),
  );
}

/** The rules of this ticket, by catalog id. */
export const GUARD_RAMP_LOFT_BODIES: Readonly<Record<string, Body>> = {
  'R3-069': { appliesTo: ['guard'], when: glassGuard, test: () => fail({ measure: 'glass_infill' }) },
  'R3-110': {
    appliesTo: ['loft'],
    when: firstMatch('R3-110', (o) => isLoft(o) && isNew(o) && o.data.attributes.access !== 'stair'),
  },
  'R3-111': { appliesTo: ['ramp'], when: (o) => isRamp(o) && isNew(o), test: ramp },
  'R3-112': {
    appliesTo: ['stair', 'loft', 'ramp'],
    when: (o) => isGuardedObject(o) && isNew(o),
    test: guardRequired,
  },
  'R3-113': { appliesTo: ['guard'], when: requiredGuard, test: guardHeight },
  'R3-114': { appliesTo: ['guard'], when: requiredGuard, test: guardOpenings },
  'R3-146': { appliesTo: ['loft'], when: (o) => isLoft(o) && isNew(o), test: loft },
};

// ---------------------------------------------------------------------------------------------------------------
// R3-123 (Settled "R3-123 widened to sleeping lofts"; 9th Edition only, the rule has no 8th section): the room a
// sleeping loft is open to (its room below) needs a smoke alarm, when the loft is New or the dwelling's alarms are
// brought up (Open row "R3-123 loft trigger").
export const hasNewSleepingLoft = (room: ModelObject, ctx: RuleContext): boolean =>
  room.type === 'room' &&
  ctx.model.objects.some(
    (o) => isLoft(o) && isNew(o) && o.data.attributes.sleepingLoft && lower(o.data.attributes.roomId ?? '') === lower(room.id),
  );
export const hasSleepingLoft = (room: ModelObject, ctx: RuleContext): boolean =>
  room.type === 'room' &&
  ctx.model.objects.some(
    (o) =>
      isLoft(o) &&
      statusOf(o) !== 'demo' &&
      o.data.attributes.sleepingLoft &&
      lower(o.data.attributes.roomId ?? '') === lower(room.id),
  );

// R3-009 (Settled "R3-009"): a New guard or loft is one of its triggers, with a New stair.
export const isNewGuardOrLoft = (o: ModelObject): boolean => (isGuard(o) || isLoft(o)) && isNew(o);

// ---------------------------------------------------------------------------------------------------------------
// EB-039 (Level 2 and 3) and EB-042 (Level 3, the open sides of stairs): in the work area, where there is no guard or
// the existing guard is not sound, a guard meeting current code is provided. An Existing guard whose drop is more than
// 30 in. is asked whether it is sound; an Existing loft (EB-039) or stair (EB-042) with an unguarded open side over
// 30 in. warns. The alteration level and the work area are the Existing Building rule file's (EZD-620).
function existingGuard(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const g = o as Guard;
  const drop = guardDrop(ctx.model, g);
  if (drop === null) return missing(NEED.dropHeight);
  if (drop <= N.guardDrop + tol) return PASS;
  const sound = g.data.attributes.existingSound;
  if (sound === null) return missing(NEED.existingGuardSound);
  return sound ? PASS : fail({ measure: 'guard_sound' });
}

export function existingGuardBodies(
  level: (ctx: RuleContext) => number,
  inWork: (o: ModelObject, ctx: RuleContext) => boolean,
): { 'EB-039': Body; 'EB-042': Body } {
  return {
    'EB-039': {
      appliesTo: ['guard', 'loft'],
      when: (o, ctx) =>
        isExisting(o) &&
        level(ctx) >= 2 &&
        inWork(o, ctx) &&
        ((isGuard(o) && !guardOnStair(ctx.model, o)) || isLoft(o)),
      test: (o, ctx) => (isGuard(o) ? existingGuard(o, ctx) : guardRequired(o, ctx)),
    },
    'EB-042': {
      appliesTo: ['guard', 'stair'],
      when: (o, ctx) =>
        isExisting(o) && level(ctx) >= 3 && ((isGuard(o) && guardOnStair(ctx.model, o)) || o.type === 'stair'),
      test: (o, ctx) => (isGuard(o) ? existingGuard(o, ctx) : guardRequired(o, ctx)),
    },
  };
}
