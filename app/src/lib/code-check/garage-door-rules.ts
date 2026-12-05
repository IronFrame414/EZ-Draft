// EZD-650 (Q-0789; phase-57 EZD-650 "Turns on R3-004, R3-078, RC-040; widens R3-002 to garage doors"; AC-EZD-650-2,
// -3; vault/build/assumptions/EZD-650.md): the rules switched on against the garage door (an opening of kind
// garage_door, EZD-644) and the garage door's part of the rules widened to it: glazing protection (R3-004), the
// opener (R3-078), the door's rating and label (RC-040), and wind pressure (R3-002, EB-031). The rule files of
// EZD-611b, EZD-611c, EZD-618 and EZD-616 take these pieces. This file imports no rule file, so each of them may import
// it.
//
// A garage door's code values are its own attributes (schema/opening.ts `glazed`, `designPressure`, `productApproval`,
// `opener`), null until set, never a pass, and named in the inspector's own words (Settled wording row; en catalog
// office.inspector.garage_door.*).
import type { CodeRule, ModelObject, RuleOutcome } from '@ezdraft/geometry';
import { isNew } from './model-index';

type Body = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;
type OpeningObject = Extract<ModelObject, { type: 'opening' }>;

const PASS: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const missing = (need: string): RuleOutcome => ({ status: 'missing', need });

// The inspector's own field words (Settled wording row "Code: Glazed, Design pressure, Product approval number,
// Automatic opener").
export const GARAGE_DOOR_NEED = {
  glazed: 'Glazed',
  designPressure: 'Design pressure',
  productApproval: 'Product approval number',
  // RC-040 with neither set names both (AC-EZD-650-3).
  both: 'Design pressure and product approval number',
} as const;
const NEED = GARAGE_DOOR_NEED;

export const isGarageDoor = (o: ModelObject): o is OpeningObject =>
  o.type === 'opening' && o.data.attributes.kind === 'garage_door';
/** A New garage door: the "new or replaced" garage door the rules name (a replaced one is drawn New). */
export const isNewGarageDoor = (o: ModelObject): o is OpeningObject => isGarageDoor(o) && isNew(o);
const attrs = (o: ModelObject) => (o as OpeningObject).data.attributes;

// R3-004 (after the project's wind-borne debris region, which the rule file asks for): glazing in a garage door has
// impact protection. Glazed not set cannot be checked; an unglazed door passes; a glazed door with impact rating Not
// rated warns, and one impact rated or with a shutter passes (AC-EZD-650-2). The product approval is RC-040's to ask
// for (Open row "R3-004 product approval").
export function garageDoorGlazing(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.glazed === null || a.glazed === undefined) return missing(NEED.glazed);
  if (!a.glazed) return PASS;
  return a.impactRating === 'not_rated' ? fail({ impactRating: a.impactRating }) : PASS;
}

// RC-040: a New garage door carries its tested design pressure and its product approval number. Each one not set is
// named; with neither, both (AC-EZD-650-3). The required pressure and the label are not in the model, so a door with
// both values passes.
export function garageDoorRating(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  const pressure = a.designPressure ?? null;
  const approval = a.productApproval ?? null;
  if (pressure === null && approval === null) return missing(NEED.both);
  if (pressure === null) return missing(NEED.designPressure);
  if (approval === null) return missing(NEED.productApproval);
  return PASS;
}

export const GARAGE_DOOR_RC_040: Body = {
  appliesTo: ['opening'],
  when: (o) => isNewGarageDoor(o),
  test: (o) => garageDoorRating(o),
};

// R3-078: a Reminder on each New garage door with an automatic opener (AC-EZD-650-3); none without one.
export const GARAGE_DOOR_R3_078: Body = {
  appliesTo: ['opening'],
  when: (o) => isNewGarageDoor(o) && attrs(o).opener === true,
};

/**
 * R3-002 and EB-031 widened (phase-57 EZD-650; Settled "Other rules that name garage doors"): a garage door's rated
 * design pressure and product approval are its own values, with its inspector's words; any other opening's are its
 * Code fields (read by the caller).
 */
export function garageDoorWindValues(o: ModelObject): {
  rating: number | undefined;
  approval: string | undefined;
  ratingNeed: string;
  approvalNeed: string;
} {
  const a = attrs(o);
  return {
    rating: a.designPressure ?? undefined,
    approval: a.productApproval ?? undefined,
    ratingNeed: NEED.designPressure,
    approvalNeed: NEED.productApproval,
  };
}
