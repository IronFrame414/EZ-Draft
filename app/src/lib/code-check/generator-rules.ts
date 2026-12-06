// EZD-658 (Q-0789; phase-57 EZD-658; AC-EZD-658-1 to -3; vault/build/assumptions/EZD-658.md): the code rules on the
// Standby generator kind of EZD-655 (an hvac of kind `generator`, with Fuel natural gas, LP or diesel, Outdoor, and
// under Code Generator kW and Transfer). This file holds what the rules read and NE4-076's body. The slots register
// them: R3-149 (rule-sets via fbc-residential-ch3d-rules.ts), M-103 (rule-sets/fbc-mechanical-2.ts), G-002, G-010,
// G-023 and the widened G-030 (rule-sets/fbc-fuel-gas.ts), and NE4-074 to NE4-078 and NE4-081 (GENERATOR_NEC_RULES
// below, which rule-sets/nec-422-820-2.ts puts in place of the geometry range's not-checked entries). NE4-079 and
// NE4-080 (portable generator inlet) have no object and stay not checked (Settled "NE4-078").
import type { CodeRule, ModelObject } from '@ezdraft/geometry';
import { nec422820Part2Rule } from '@ezdraft/geometry/code-check/rules/nec-422-820-2';
import { fail, missing, type Outcome } from './fbc-residential-ch3-rules';
import { firstMatch, isDemo, isNew, kindOf, type ModelIndex } from './model-index';

type Hvac = Extract<ModelObject, { type: 'hvac' }>;

// The values NE4-076 names when it cannot check: the generator inspector's own words (en catalog
// office.inspector.fuel.kw and office.inspector.fuel.transfer).
export const GENERATOR_NEED = {
  kw: 'Generator kW',
  transfer: 'Transfer',
} as const;

const lower = (id: string) => id.toLowerCase();
const GAS_FUELS: readonly string[] = ['natural_gas', 'lp'];

/** A live standby generator. */
export const isGenerator = (o: ModelObject): o is Hvac => o.type === 'hvac' && !isDemo(o) && kindOf(o) === 'generator';
/** A New standby generator (R3-149, M-103, NE4-074 to NE4-078, NE4-081). */
export const newGenerator = (o: ModelObject): o is Hvac => isGenerator(o) && isNew(o);

// A gas utility point serving the generator (the EZD-616 "Gas-fired appliance" reading, as gas-hvac-rules.ts).
const gasPointServes = (o: ModelObject, index: ModelIndex) =>
  index.model.objects.some(
    (p) =>
      p.type === 'utility_point' &&
      !isDemo(p) &&
      p.data.attributes.kind === 'gas' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );

/** Gas-fuelled: Fuel natural gas or LP; with no Fuel set, a gas utility point serves it. Diesel is not gas. */
export const isGasGenerator = (o: ModelObject, index: ModelIndex): o is Hvac => {
  if (!isGenerator(o)) return false;
  const fuel = o.data.attributes.fuel ?? null;
  return fuel === null ? gasPointServes(o, index) : GAS_FUELS.includes(fuel);
};
/** A New gas standby generator (G-030, widened: Settled "G-030"). */
export const newGasGenerator = (o: ModelObject, index: ModelIndex) => isGasGenerator(o, index) && isNew(o);

/** Outdoors: Outdoor set to yes; with Outdoor not set, placed outside every drawn room. Outdoor no is indoors. */
export const isOutdoorGenerator = (o: ModelObject, index: ModelIndex): boolean => {
  if (!isGenerator(o)) return false;
  const outdoor = o.data.attributes.outdoor ?? null;
  return outdoor === null ? index.roomsOf(o).length === 0 : outdoor;
};
/** A New gas-fuelled outdoor standby generator (G-002, G-010, G-023). */
export const newGasOutdoorGenerator = (o: ModelObject, index: ModelIndex) =>
  newGasGenerator(o, index) && isOutdoorGenerator(o, index);

// ---------------------------------------------------------------------------------------------------------------
// NE4-076 (702.4, Needs data; Settled "NE4-076 once kW and transfer are typed"): cannot check while Generator kW or
// Transfer is not set, naming what is missing. With both typed it is a Checklist item that carries its numbers (the
// NE2-019 and NE3-056 precedent: a result with values and its own line, office.check_detail.ne4_076.fail): size the
// generator for the loads run at once (manual transfer) or the full transferred load (automatic). There is no
// transferred-load field, so the size itself is not compared.
export function standbyCapacity(o: ModelObject): Outcome {
  const a = (o as Hvac).data.attributes;
  const kw = a.kw ?? null;
  const transfer = a.transfer ?? null;
  if (kw === null && transfer === null) return missing(`${GENERATOR_NEED.kw} and ${GENERATOR_NEED.transfer}`);
  if (kw === null) return missing(GENERATOR_NEED.kw);
  if (transfer === null) return missing(GENERATOR_NEED.transfer);
  return fail({ kw, transfer });
}

const HVAC: CodeRule['appliesTo'] = ['hvac'];
// A Reminder on the first New standby generator in model order (the NEC Reminder trigger pattern: once per dwelling).
const reminder = (id: string): CodeRule =>
  nec422820Part2Rule({ id, appliesTo: HVAC, when: firstMatch(id, (o) => newGenerator(o)) });

/** NE4-074 to NE4-078 and NE4-081, on the Standby generator. */
export const GENERATOR_NEC_RULES: readonly CodeRule[] = [
  reminder('NE4-074'),
  reminder('NE4-075'),
  nec422820Part2Rule({
    id: 'NE4-076',
    appliesTo: HVAC,
    when: (o: ModelObject) => newGenerator(o),
    test: standbyCapacity,
  }),
  reminder('NE4-077'),
  reminder('NE4-078'),
  reminder('NE4-081'),
];
export const GENERATOR_NEC_IDS: readonly string[] = GENERATOR_NEC_RULES.map((r) => r.id);
