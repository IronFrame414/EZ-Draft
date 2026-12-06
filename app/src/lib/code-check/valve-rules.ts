// EZD-662 (Q-0789; AC-EZD-662-1, -2; vault/build/assumptions/EZD-662.md Settled "Which ids are valves" and "P-106
// closed system"): what the valve rules read. P-076 (mixing valve), P-098 (irrigation backflow), P-099 (backflow
// preventer), P-143 (backwater valve), P-165 and P-166 (air admittance valve) and G-052 (gas pressure regulator) are
// Reminders on each New valve of their kind; P-167 (a dwelling using AAVs) appears once for the dwelling when any air
// admittance valve that is not Demo is in the model; P-009 (testable assemblies) lives in the geometry package
// (rules/plumbing-1.ts). P-106 reads its closed system yes from a potable RPZ, double check or PVB that is not Demo.
import { isBackflowValveKind, type ModelObject, type ValveKind } from '@ezdraft/geometry';
import { isDemo, isNew } from './model-index';

type Valve = Extract<ModelObject, { type: 'valve' }>;

export const isValve = (o: ModelObject, ...kinds: ValveKind[]): o is Valve =>
  o.type === 'valve' && (kinds.length === 0 || kinds.includes(o.data.attributes.kind));

/** A New valve of one of `kinds`. */
export const newValve =
  (...kinds: ValveKind[]) =>
  (o: ModelObject): boolean =>
    isNew(o) && isValve(o, ...kinds);

/** P-099: a New backflow preventer of any kind. */
export const newBackflow = (o: ModelObject): boolean => isNew(o) && isValve(o) && isBackflowValveKind(o.data.attributes.kind);

/** P-098: a New backflow preventer set to serve irrigation. */
export const newIrrigationBackflow = (o: ModelObject): boolean =>
  newBackflow(o) && isValve(o) && o.data.attributes.serves === 'irrigation';

/** P-167: an air admittance valve that is not Demo (the dwelling uses AAVs). */
export const liveAav = (o: ModelObject): boolean => !isDemo(o) && isValve(o, 'aav');

// P-106 (Settled "P-106 closed system"): the testable potable assemblies, not the atmospheric vacuum breaker.
const CLOSING: readonly ValveKind[] = ['rpz', 'double_check', 'pvb'];

/** P-106: the model holds a potable RPZ, double check or PVB that is not Demo, so the water system is closed. */
export const holdsPotableBackflow = (objects: readonly ModelObject[]): boolean =>
  objects.some((o) => !isDemo(o) && isValve(o, ...CLOSING) && o.data.attributes.serves === 'potable');
