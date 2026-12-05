// EZD-649 (Q-0789; phase-57 EZD-649; AC-EZD-649-2, -3; vault/build/assumptions/EZD-649.md): the rules switched on
// against the skylight object (EZD-644): skylights and sloped glazing (R3-074) and replacement skylight ratings
// (EN-058), and the skylight's part of the rules widened to it: wind pressure (R3-002, EB-031), debris protection
// (R3-003, RC-042), NFRC labels (EN-006), truss cuts (RC-071) and roof flashing (RC-082). The rule files of EZD-611b,
// EZD-611c, EZD-618, EZD-621, EZD-622 and EZD-623 take these pieces. This file imports no rule file, so each of them
// may import it.
//
// Numbers come from each rule's catalog check text (vault/spec/code-rules.json). A value at the limit passes. A code
// value the skylight may lack is null until set, never a pass, and is named in the inspector's own words (Settled
// wording row; en catalog office.inspector.skylight.*).
import type { CodeRule, ModelObject, RuleOutcome } from '@ezdraft/geometry';
import { isNew } from './model-index';

type Body = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;
export type SkylightObject = Extract<ModelObject, { type: 'skylight' }>;

const PASS: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const missing = (need: string): RuleOutcome => ({ status: 'missing', need });
const tol = 1e-6;
const FBC9 = 'fbc9_nec2023';

// The catalog's numbers.
export const SKYLIGHT_NUMBERS = {
  lowSlope: 3, // R3-074: unit skylights on roofs flatter than 3:12 (rise in 12) ...
  curb: 4, // ... need a curb at least 4 in. high
  uZone1: 0.75, // EN-058 8th: skylight U-factor at most 0.75 in Zone 1 ...
  uZone2: 0.65, // ... and 0.65 in Zone 2
  shgcExcused: 0.3, // ... excused from the 0.25 SHGC limit if their SHGC is 0.30 or less
  shgcLimit: 0.25, // EN-057's limit, which a skylight over 0.30 is held to
  uNinth: 0.6, // EN-058 9th: U-factor at most 0.60 in Zones 1 and 2 ...
  shgcNinth: 0.28, // ... and a separate skylight SHGC limit of 0.28
  trussClear: 22.5, // RC-071: clear space between trusses at 24 in. on center, about 22-1/2 in.
} as const;
const N = SKYLIGHT_NUMBERS;

// The inspector's own field words (Settled wording row; en catalog office.inspector.skylight.*,
// office.code_object.field.*).
export const SKYLIGHT_NEED = {
  glazing: 'Glazing',
  productApproval: 'Product approval',
  roofSlope: 'Roof slope (in 12)',
  curbHeight: 'Curb height',
  uFactor: 'U-factor',
  shgc: 'SHGC',
  designPressure: 'Rated design pressure',
  // Open row "Skylight required design pressure": the roof's component pressure is not in the catalog and the skylight
  // has no field for it.
  requiredDesignPressure: 'Required design pressure',
} as const;
const NEED = SKYLIGHT_NEED;

export const isSkylight = (o: ModelObject): o is SkylightObject => o.type === 'skylight';
/** A New skylight or tubular skylight: the "new or replaced" skylight the rules name. */
export const isNewSkylight = (o: ModelObject): o is SkylightObject => isSkylight(o) && isNew(o);
const attrs = (o: ModelObject) => (o as SkylightObject).data.attributes;

// R3-074: the glazing is one the rule allows (the inspector offers only those), and a unit skylight on a roof flatter
// than 3:12 has a curb at least 4 in. high. A curb already known to be short warns whatever else is not set; then each
// value the needs column names is asked for: glazing type, roof slope (and curb height on a low slope), product
// approval. The interlayer thickness and retention screens are not modeled (Open row "R3-074 interlayer and screens").
// The curb applies to a unit skylight, not a tubular one (Open row "R3-074 curb on a tubular skylight").
function skylightGlazing(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  const unit = a.kind === 'skylight';
  const lowSlope = unit && a.roofSlope !== null && a.roofSlope < N.lowSlope - tol;
  if (lowSlope && a.curbHeight !== null && a.curbHeight < N.curb - tol)
    return fail({ measure: 'curb', roofSlope: a.roofSlope!, measured: a.curbHeight, required: N.curb });
  if (a.glazing === null) return missing(NEED.glazing);
  if (unit && a.roofSlope === null) return missing(NEED.roofSlope);
  if (lowSlope && a.curbHeight === null) return missing(NEED.curbHeight);
  if (a.productApproval === null) return missing(NEED.productApproval);
  return PASS;
}

export const SKYLIGHT_R3_074: Body = {
  appliesTo: ['skylight'],
  when: (o) => isNewSkylight(o),
  test: (o) => skylightGlazing(o),
};

// EN-058: a New skylight's U-factor and SHGC in the project's climate zone (1 or 2) and edition. 8th Edition: U at most
// 0.75 in Zone 1 and 0.65 in Zone 2; an SHGC over 0.30 is held to the 0.25 limit, so it warns. 9th Edition: U at most
// 0.60 and SHGC at most 0.28 in both zones. A value known to fail warns whatever else is not set. The values are named
// as EN-056's and EN-057's (uFactor, maxUFactor, shgc, maxShgc): `measured` and `required` print as inches.
export function skylightRatings(o: ModelObject, edition: string, zone: 1 | 2): RuleOutcome {
  const a = attrs(o);
  const ninth = edition === FBC9;
  const maxU = ninth ? N.uNinth : zone === 1 ? N.uZone1 : N.uZone2;
  const maxShgc = ninth ? N.shgcNinth : N.shgcExcused;
  if (a.uFactor !== null && a.uFactor > maxU + tol)
    return fail({ zone, uFactor: a.uFactor, maxUFactor: maxU });
  if (a.shgc !== null && a.shgc > maxShgc + tol)
    return fail({ zone, shgc: a.shgc, maxShgc: ninth ? N.shgcNinth : N.shgcLimit });
  if (a.uFactor === null) return missing(NEED.uFactor);
  if (a.shgc === null) return missing(NEED.shgc);
  return PASS;
}

// R3-002 and EB-031 (Settled "Skylight wind and debris widening", "R3-002's required pressure"): the skylight's rated
// design pressure and product approval are asked for. Its required pressure (the roof's component and cladding
// pressure) is not in the catalog and has no field, so it stays cannot-check, named (Open row "Skylight required design
// pressure").
export function skylightWindLoad(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.designPressure === null) return missing(NEED.designPressure);
  if (a.productApproval === null) return missing(NEED.productApproval);
  return missing(NEED.requiredDesignPressure);
}

// EN-006 (Settled "Skylight wind and debris widening"): a New skylight carries its NFRC U-factor and SHGC.
export function skylightNfrc(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.uFactor === null) return missing(NEED.uFactor);
  if (a.shgc === null) return missing(NEED.shgc);
  return PASS;
}

// RC-071 (Settled "RC-071 about 22-1/2 in."): a New skylight's rough opening wider than about 22-1/2 in. between
// trusses warns, measured as the attic hatch is, by its narrower side.
export function skylightTrussCut(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  const narrow = Math.min(a.width, a.depth);
  return narrow > N.trussClear + tol ? fail({ widthIn: narrow, maxIn: N.trussClear }) : PASS;
}
