// EZD-646 (Q-0789; phase-57 EZD-646; AC-EZD-646-1 to -5; vault/build/assumptions/EZD-646.md): the Florida Residential
// rules switched on against the stair object (EZD-645): stair geometry R3-096 to R3-109, the space under it (R3-025),
// its lighting (R3-045) and the Reminders a New stair brings (R3-030, R3-046, R3-104, R3-107). The rule files of
// EZD-611b (R3-001 to R3-045), EZD-611c (R3-046 to R3-078) and EZD-616 (R3-079 to R3-112) take these bodies in place
// of their never-run ones. This file imports no rule file, so each of them may import it.
//
// Numbers come from each rule's catalog check text (vault/spec/code-rules.json). A value at the limit passes. The
// stair's values are its own attributes (schema/stair.ts), entered in the stair inspector; a code value it may lack
// (nosing projection, handrail height and profile, space under the stair) is null until set, never a pass, and is
// named in the inspector's own words. R3-096 to R3-109 apply to New stairs ("Stairs (new or rebuilt)"; an Existing
// stair not altered may remain, R3-096 note); an Existing stair is EB-041's.
import {
  inStairArea,
  isInteriorStair,
  isLiveStair,
  isNewStair,
  type CodeRule,
  type ModelObject,
  type RuleContext,
  type RuleOutcome,
  type StairObject,
} from '@ezdraft/geometry';
import { isNewGuardOrLoft } from './guard-ramp-loft-rules';
import { firstMatch, isDemo, kindOf, modelIndex } from './model-index';

type Body = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;

const PASS: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const missing = (need: string): RuleOutcome => ({ status: 'missing', need });
const tol = 1e-6;

// The catalog's numbers, in inches.
export const STAIR_NUMBERS = {
  width: 36, // R3-096: clear width at least 36 in. above handrail height (Settled "R3-096 width below the handrail")
  headroom: 80, // R3-097: at least 6 ft 8 in. ...
  spiralHeadroom: 78, // ... spiral stairs 6 ft 6 in. (R3-109 the same)
  flightRise: 151, // R3-098: a flight may not rise more than 12 ft 7 in. (151 in.)
  riser: 7.75, // R3-099: riser not more than 7-3/4 in.
  tread: 10, // R3-100: tread depth at least 10 in.; R3-101: winders at least 10 in. at the walkline
  nosingMin: 0.75, // R3-102: nosing projection 3/4 in. ...
  nosingMax: 1.25, // ... to 1-1/4 in.
  noNosingTread: 11, // ... no nosing needed where treads are 11 in. or deeper
  landing: 36, // R3-103: landing at least 36 in. deep in the direction of travel
  handrailRisers: 4, // R3-105: each flight with four or more risers has a handrail
  handrailMin: 34, // R3-106: 34 to 38 in. above the nosings
  handrailMax: 38,
  spiralWidth: 26, // R3-109: clear width at least 26 in.; ...
  spiralTread: 6.75, // ... tread at least 6-3/4 in. at the walkline; ...
  spiralRiser: 9.5, // ... rise 9-1/2 in. max
  switchRisers: 6, // R3-045, NE2-124: six or more risers: a wall switch at each floor level
} as const;
const N = STAIR_NUMBERS;

// The stair inspector's own field words (en catalog office.inspector.stair.*).
export const STAIR_NEED = {
  nosingProjection: 'Nosing projection',
  handrailHeight: 'Handrail height',
  handrailProfile: 'Handrail profile',
  underStairEnclosed: 'Space under stair enclosed',
  existingHandrailSound: 'Existing handrail sound',
} as const;

const attrs = (o: ModelObject) => (o as StairObject).data.attributes;
const shapeIs =
  (...shapes: string[]) =>
  (o: ModelObject): boolean =>
    isNewStair(o) && shapes.includes(o.data.attributes.shape);
const NOT_SPIRAL = shapeIs('straight', 'winder');

const atLeast = (measured: number, required: number, measure: string): RuleOutcome =>
  measured >= required - tol ? PASS : fail({ measure, measured, required });
const atMost = (measured: number, required: number, measure: string): RuleOutcome =>
  measured <= required + tol ? PASS : fail({ measure, measured, required });

const stairRule = (when: (o: ModelObject) => boolean, test: (o: ModelObject) => RuleOutcome): Body => ({
  appliesTo: ['stair'],
  when: (o) => when(o),
  test: (o) => test(o),
});

// A Reminder that appears once, on the first stair that meets its trigger.
const onceOnStair = (id: string, trigger: (o: ModelObject) => boolean): Body => ({
  appliesTo: ['stair'],
  when: firstMatch(id, (o) => trigger(o)),
});

// R3-102: stairs with solid risers; no nosing needed where treads are 11 in. or deeper.
function nosing(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.treadDepth >= N.noNosingTread - tol) return PASS;
  if (a.nosingProjection === null) return missing(STAIR_NEED.nosingProjection);
  const low = atLeast(a.nosingProjection, N.nosingMin, 'nosing');
  return low.status === 'pass' ? atMost(a.nosingProjection, N.nosingMax, 'nosing') : low;
}

// R3-103 (Open row "R3-103 top landing"): a bottom landing always; a top landing on an exterior stair (an interior
// flight needs none at its top when no door swings over the stairs, and doors are not linked to stairs).
function landings(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  const bottom = atLeast(a.bottomLanding, N.landing, 'bottom_landing');
  if (bottom.status !== 'pass' || a.location === 'interior') return bottom;
  return atLeast(a.topLanding, N.landing, 'top_landing');
}

// R3-106: the handrail's height; R3-108: its profile (Type I round, Type I non-round, Type II graspable; Not graspable
// fails). Only a stair with a handrail is asked.
const hasHandrail = (o: ModelObject) => isNewStair(o) && o.data.attributes.handrails !== 'none';
function handrailHeight(o: ModelObject): RuleOutcome {
  const h = attrs(o).handrailHeight;
  if (h === null) return missing(STAIR_NEED.handrailHeight);
  const low = atLeast(h, N.handrailMin, 'handrail_height');
  return low.status === 'pass' ? atMost(h, N.handrailMax, 'handrail_height') : low;
}
function handrailProfile(o: ModelObject): RuleOutcome {
  const p = attrs(o).handrailProfile;
  if (p === null) return missing(STAIR_NEED.handrailProfile);
  return p === 'other' ? fail({ measure: 'handrail_profile', profile: p }) : PASS;
}

// R3-109: a spiral stair's width, tread at the walkline, rise and headroom (the walkline radius is not stair data).
function spiral(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  for (const r of [
    atLeast(a.width, N.spiralWidth, 'width'),
    atLeast(a.treadDepth, N.spiralTread, 'tread'),
    atMost(a.riserHeight, N.spiralRiser, 'riser'),
    atLeast(a.headroom, N.spiralHeadroom, 'headroom'),
  ])
    if (r.status !== 'pass') return r;
  return PASS;
}

/** The stair rules of R3-094 to R3-109 (EZD-616's range); R3-094 is the rooms' and lives with the egress path. */
export const STAIR_BODIES: Readonly<Record<string, Body>> = {
  'R3-096': stairRule(NOT_SPIRAL, (o) => atLeast(attrs(o).width, N.width, 'width')),
  'R3-097': stairRule(isNewStair, (o) => {
    const a = attrs(o);
    return atLeast(a.headroom, a.shape === 'spiral' ? N.spiralHeadroom : N.headroom, 'headroom');
  }),
  'R3-098': stairRule(isNewStair, (o) => {
    const a = attrs(o);
    return atMost(a.riserCount * a.riserHeight, N.flightRise, 'rise');
  }),
  'R3-099': stairRule(NOT_SPIRAL, (o) => atMost(attrs(o).riserHeight, N.riser, 'riser')),
  'R3-100': stairRule(NOT_SPIRAL, (o) => atLeast(attrs(o).treadDepth, N.tread, 'tread')),
  'R3-101': stairRule(shapeIs('winder'), (o) => atLeast(attrs(o).treadDepth, N.tread, 'tread')),
  'R3-102': stairRule((o) => isNewStair(o) && o.data.attributes.solidRisers, nosing),
  'R3-103': stairRule(isNewStair, landings),
  'R3-104': onceOnStair('R3-104', isNewStair),
  'R3-105': stairRule(isNewStair, (o) => {
    const a = attrs(o);
    return a.riserCount >= N.handrailRisers && a.handrails === 'none'
      ? fail({ measure: 'handrail', risers: a.riserCount })
      : PASS;
  }),
  'R3-106': stairRule(hasHandrail, handrailHeight),
  'R3-107': onceOnStair('R3-107', isNewStair),
  'R3-108': stairRule(hasHandrail, handrailProfile),
  'R3-109': stairRule(shapeIs('spiral'), spiral),
};

// R3-025 (Open row "R3-025 finish on the enclosed side"): an enclosed space under a New stair warns, naming the 1/2 in.
// gypsum board its enclosed side needs (the finish is not stair data); not set, it is asked for.
export const UNDER_STAIR_BODY: Body = stairRule(isNewStair, (o) => {
  const enclosed = attrs(o).underStairEnclosed;
  if (enclosed === null) return missing(STAIR_NEED.underStairEnclosed);
  return enclosed ? fail({ measure: 'under_stair_enclosed' }) : PASS;
});

// R3-030: fireblocking at the top and bottom of a New stair's stringers.
export const FIREBLOCKING_BODY: Body = onceOnStair('R3-030', isNewStair);
// R3-046: a light at the top landing of a New exterior stair.
export const EXTERIOR_LIGHT_BODY: Body = onceOnStair(
  'R3-046',
  (o) => isNewStair(o) && o.data.attributes.location === 'exterior',
);

// R3-045 (Settled "R3-045 and NE2-124 switches at top and bottom"): an interior stair that is New or in the work area
// has a light inside its outline or in the room holding it and, with 6 or more risers, a switch in that room (the
// bottom). The top is on the floor above: named in the result text, not tested.
const LIGHT_KINDS = ['recessed_light', 'ceiling_fan'];
const SWITCH_KINDS = ['switch_single', 'switch_3way', 'switch_dimmer'];
const deviceOf = (kinds: readonly string[]) => (o: ModelObject) =>
  o.type === 'device' && !isDemo(o) && kinds.includes(kindOf(o) ?? '');
function stairLighting(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const stair = o as StairObject;
  const here = (pred: (x: ModelObject) => boolean) =>
    ctx.model.objects.some((x) => pred(x) && inStairArea(ctx.model, stair, x));
  if (!here(deviceOf(LIGHT_KINDS))) return fail({ measure: 'light' });
  if (stair.data.attributes.riserCount < N.switchRisers) return PASS;
  return here(deviceOf(SWITCH_KINDS)) ? PASS : fail({ measure: 'switch', risers: stair.data.attributes.riserCount });
}
export const STAIR_LIGHTING_BODY: Body = {
  appliesTo: ['stair'],
  when: (o, ctx) => isInteriorStair(o) && modelIndex(ctx.model).scope.isAltered(o),
  test: stairLighting,
};

/**
 * R3-009's stair trigger (Settled "Other rules that name stairs"): the first New stair. EZD-648 (Settled "R3-009"): or
 * New guard or loft.
 */
export const firstNewStair = firstMatch('R3-009', (o) => isNewStair(o) || isNewGuardOrLoft(o));

/** A live stair is drawn (R3-094: a level is served by a stairway). */
export const anyLiveStair = (ctx: RuleContext): boolean => ctx.model.objects.some(isLiveStair);
