// EZD-654 (Q-0789; phase-57 EZD-654 "Turns on, against the fireplace object: RC-083 to RC-108, RC-051 (masonry veneer
// surround), EN-014 (new wood-burning fireplace), G-050, G-059, G-070, G-071, G-072"; AC-EZD-654-1 to -4;
// vault/build/assumptions/EZD-654.md): the fireplace code rules, read off the fireplace object of EZD-644 and EZD-653.
// The construction chapters file (./fbc-construction-2-rules.ts), the construction file (./fbc-construction-rules.ts,
// RC-051), Fuel gas (./rule-sets/fbc-fuel-gas.ts) and Energy (./rule-sets/fbc-energy.ts) take their triggers and tests
// from here; this file imports no rule file.
//
// Triggers (Settled "Reminder triggers and RC-051", read with each id's applies_to text): every rule reads a New
// fireplace. A masonry fireplace brings RC-083 to RC-095, RC-097 to RC-099, RC-107 and RC-108; a factory-built one
// RC-100 to RC-106 and RC-107 ("New factory-built or masonry fireplace"); a masonry heater RC-096. Gas logs bring G-050,
// G-059, G-070 and G-071; vented gas G-072; wood EN-014; a masonry veneer surround RC-051.
//
// A value not set is never a pass and is named in the inspector's own words (office.inspector.fireplace.*). The throat
// (RC-084) and combustible flooring in the hearth extension zone (RC-089) are not in the model (Settled rows).
import type { ModelObject, RuleContext, RuleOutcome } from '@ezdraft/geometry';
import { isNew } from './model-index';

export type FireplaceObject = Extract<ModelObject, { type: 'fireplace' }>;

const PASS: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const missing = (need: string): RuleOutcome => ({ status: 'missing', need });
const tol = 1e-6;
const SQ_IN_PER_SQ_FT = 144;
const r2 = (n: number) => Math.round(n * 100) / 100;

// The inspector's own field words (en office.inspector.fireplace.*; EZD-653 wording row).
export const FIREPLACE_NEED = {
  fireboxDepth: 'Firebox depth',
  rumford: 'Rumford',
  hearthThickness: 'Hearth thickness',
  extensionThickness: 'Extension thickness',
  fireboxFloorAbove: 'Firebox floor above extension',
  mantelHeight: 'Mantel height',
  mantelProjection: 'Mantel projection',
  nearestTrim: 'Nearest combustible trim',
  manufacturerModel: 'Manufacturer and model',
} as const;
const NEED = FIREPLACE_NEED;

// Numbers from the catalog's check text (inches; square feet for the opening).
export const FIREPLACE_NUMBERS = {
  fireboxDepth: 20, // RC-084: firebox depth at least 20 in.
  rumfordDepth: 12, // RC-084: Rumford fireplaces at least 12 in. deep ...
  rumfordShare: 1 / 3, // ... and at least 1/3 of the opening width
  hearth: 4, // RC-087: hearth at least 4 in. thick
  extension: 2, // RC-088: hearth extension at least 2 in. thick ...
  raisedFloor: 8, // ... or, with the firebox floor at least 8 in. above the extension, ...
  raisedExtension: 0.375, // ... 3/8 in. of noncombustible material
  largeOpening: 6, // RC-089 and RC-092 (9th Edition): an opening of 6 sq ft or more
  front: 16, // RC-089: at least 16 in. in front of the opening ...
  sides: 8, // ... and 8 in. beyond each side
  frontLarge: 20, // RC-089, opening of 6 sq ft or more: 20 in. in front ...
  sidesLarge: 12, // ... and 12 in. beyond each side
  trim: 12, // RC-092: trim and edges at least 12 in. from the firebox lining (8th Edition; 9th at 6 sq ft or more)
  trimSmall9: 8, // RC-092, 9th Edition: 8 in. for openings under 6 sq ft
  mantelClear: 6, // RC-093: no combustible material within 6 in. of the opening
  mantelReach: 12, // RC-093: within 12 in., ...
  mantelShare: 1 / 8, // ... no more than 1/8 in. of projection for each 1 in. from the opening
} as const;
const N = FIREPLACE_NUMBERS;

// ---------------------------------------------------------------------------------------------------------------
// What the rules read off the fireplace.

export const isFireplace = (o: ModelObject): o is FireplaceObject => o.type === 'fireplace';
const attrs = (o: ModelObject) => (o as FireplaceObject).data.attributes;
/** A New fireplace (the work the remodel draws). */
export const isNewFireplace = (o: ModelObject): o is FireplaceObject => isFireplace(o) && isNew(o);
export const newMasonryFireplace = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.construction === 'masonry';
export const newFactoryBuiltFireplace = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.construction === 'factory_built';
export const newMasonryHeater = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.construction === 'masonry_heater';
/** RC-107: a New factory-built or masonry fireplace. */
export const newMasonryOrFactoryBuilt = (o: ModelObject): o is FireplaceObject =>
  newMasonryFireplace(o) || newFactoryBuiltFireplace(o);
/** G-050, G-059, G-070, G-071: a New fireplace burning gas logs. */
export const newGasLogsFireplace = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.fuel === 'gas_logs';
/** G-072: a New vented gas fireplace. */
export const newVentedGasFireplace = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.fuel === 'vented_gas';
/** EN-014: a New wood-burning fireplace. */
export const newWoodFireplace = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.fuel === 'wood';
/** RC-051: a New fireplace with a masonry veneer surround. */
export const newVeneerSurround = (o: ModelObject): o is FireplaceObject =>
  isNewFireplace(o) && o.data.attributes.surround === 'masonry_veneer';

/** The firebox opening in square feet (width times height). */
export const openingSqFt = (o: FireplaceObject): number =>
  (o.data.attributes.openingWidth * o.data.attributes.openingHeight) / SQ_IN_PER_SQ_FT;
const isLarge = (o: FireplaceObject) => openingSqFt(o) >= N.largeOpening - tol;

// ---------------------------------------------------------------------------------------------------------------
// Tests.

// RC-084: firebox depth at least 20 in.; a Rumford firebox at least 12 in. and at least 1/3 of the opening width. A
// Rumford not set is read as a standard firebox (its 20 in. is the greater depth).
export function fireboxDepth(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.fireboxDepth === null) return missing(NEED.fireboxDepth);
  if (a.rumford === true) {
    const required = Math.max(N.rumfordDepth, a.openingWidth * N.rumfordShare);
    return a.fireboxDepth < required - tol ? fail({ measured: a.fireboxDepth, required: r2(required) }) : PASS;
  }
  return a.fireboxDepth < N.fireboxDepth - tol ? fail({ measured: a.fireboxDepth, required: N.fireboxDepth }) : PASS;
}

// RC-087: the hearth (floor of the firebox) at least 4 in. thick.
export function hearthThickness(o: ModelObject): RuleOutcome {
  const t = attrs(o).hearthThickness;
  if (t === null) return missing(NEED.hearthThickness);
  return t < N.hearth - tol ? fail({ measured: t, required: N.hearth }) : PASS;
}

// RC-088: the hearth extension at least 2 in. thick, or 3/8 in. where the firebox floor is at least 8 in. above it.
export function extensionThickness(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.extensionThickness === null) return missing(NEED.extensionThickness);
  if (a.extensionThickness >= N.extension - tol) return PASS;
  if (a.fireboxFloorAbove === null) return missing(NEED.fireboxFloorAbove);
  const required = a.fireboxFloorAbove >= N.raisedFloor - tol ? N.raisedExtension : N.extension;
  return a.extensionThickness < required - tol ? fail({ measured: a.extensionThickness, required }) : PASS;
}

// RC-089: the hearth extension at least 16 in. in front and 8 in. beyond each side; 20 in. and 12 in. for an opening of
// 6 sq ft or more.
export function hearthExtension(o: ModelObject): RuleOutcome {
  const f = o as FireplaceObject;
  const { hearthFront, hearthSides } = f.data.attributes;
  const large = isLarge(f);
  const front = large ? N.frontLarge : N.front;
  const sides = large ? N.sidesLarge : N.sides;
  if (hearthFront < front - tol) return fail({ measured: hearthFront, required: front, openingSqFt: r2(openingSqFt(f)) });
  if (hearthSides < sides - tol) return fail({ measured: hearthSides, required: sides, openingSqFt: r2(openingSqFt(f)) });
  return PASS;
}

// RC-092 (Settled "RC-084 throat and RC-092 by edition"): the nearest combustible trim at least 12 in. from the firebox
// lining in the 8th Edition; in the 9th, 8 in. for an opening under 6 sq ft and 12 in. at 6 sq ft or more.
export function trimClearance(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as FireplaceObject;
  const trim = f.data.attributes.nearestTrim;
  if (trim === null) return missing(NEED.nearestTrim);
  const required = ctx.edition === 'fbc9_nec2023' && !isLarge(f) ? N.trimSmall9 : N.trim;
  return trim < required - tol ? fail({ measured: trim, required }) : PASS;
}

// RC-093: no combustible material within 6 in. of the opening; within 12 in., a projection of no more than 1/8 in. for
// each 1 in. from the opening. Read on the mantel (its height above the opening and its projection).
export function mantelClearance(o: ModelObject): RuleOutcome {
  const a = attrs(o);
  if (a.mantelHeight === null) return missing(NEED.mantelHeight);
  if (a.mantelHeight < N.mantelClear - tol) return fail({ measured: a.mantelHeight, required: N.mantelClear });
  if (a.mantelHeight >= N.mantelReach - tol) return PASS;
  if (a.mantelProjection === null) return missing(NEED.mantelProjection);
  const allowed = a.mantelHeight * N.mantelShare;
  return a.mantelProjection > allowed + tol
    ? fail({ projection: a.mantelProjection, allowed: r2(allowed), height: a.mantelHeight })
    : PASS;
}

// RC-100: a factory-built fireplace installed per its listing: the manufacturer and model name the listing.
export function listedUnit(o: ModelObject): RuleOutcome {
  return attrs(o).manufacturerModel === null ? missing(NEED.manufacturerModel) : PASS;
}
