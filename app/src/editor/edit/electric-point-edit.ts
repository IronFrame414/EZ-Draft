// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on": an appliance is
// on the circuit its electric utility point is assigned to; EZD-630 adds an optional circuit and protection to electric
// points, as EZD-601 did for devices; wording row: Electric point "Circuit"): what one selected electric utility point's
// inspector shows, and the change a new circuit or GFCI/AFCI makes. Each is one change, so one undo step. Pure.
import { parseStoredObject, type CircuitProtection } from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';
import { circuitRows, panelRows } from '../electrical/electrical';
import { sameId } from '../shared/ids';

export type ElectricPointCircuit = { id: string; panel: string; number: string; name: string };

export type ElectricPointView = {
  id: string;
  circuit: string | null;
  protection: CircuitProtection | null;
  /** Every circuit of every panel, main panels first, each in its panel's order. */
  circuits: ElectricPointCircuit[];
  /** More than one panel: each circuit is named with its panel. */
  manyPanels: boolean;
};

export const ELECTRIC_POINT_PROTECTIONS: readonly (CircuitProtection | null)[] = [null, 'gfci', 'afci', 'dual'];

function stored(objects: Objects, id: string) {
  for (const [k, v] of objects) if (sameId(k, id)) return v.type === 'utility_point' ? ([k, v] as const) : null;
  return null;
}

/** The electric point's view, or null when the id is not an electric utility point. */
export function electricPointView(objects: Objects, id: string): ElectricPointView | null {
  const s = stored(objects, id);
  if (s === null) return null;
  const a = (s[1].data as { attributes: Record<string, unknown> }).attributes;
  if (a.kind !== 'electric') return null;
  const panels = panelRows(objects);
  return {
    id: s[0],
    circuit: typeof a.circuit === 'string' ? a.circuit : null,
    protection: (a.protection as CircuitProtection | null | undefined) ?? null,
    circuits: panels.flatMap((p) =>
      circuitRows(objects, p.id).map((c) => ({ id: c.id, panel: p.name, number: c.number, name: c.name })),
    ),
    manyPanels: panels.length > 1,
  };
}

/** Sets the electric point's circuit (null: none) and GFCI/AFCI; null when nothing valid changes. */
export function electricPointChange(
  objects: Objects,
  id: string,
  patch: { circuit?: string | null; protection?: CircuitProtection | null },
): Change | null {
  const view = electricPointView(objects, id);
  if (view === null) return null;
  if (patch.circuit != null && !view.circuits.some((c) => sameId(c.id, patch.circuit!))) return null;
  const [key, value] = stored(objects, id)!;
  const data = value.data as { attributes: Record<string, unknown> };
  const next = { ...value.data, attributes: { ...data.attributes, ...patch } };
  const ok = parseStoredObject({ id: key, type: 'utility_point', schema_version: value.schemaVersion, data: next });
  if (!ok.ok) return null;
  return { id: key, value: { ...value, data: next } };
}
