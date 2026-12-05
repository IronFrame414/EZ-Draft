// EZD-633 (vault/build/assumptions/EZD-633.md "Where NE2-127, 128 and 157 work out the load calc"): a panel's load calc
// read from the model for the code check, line for line as E2.0 and the load calc inspector read it
// (app/src/editor/electrical/existing-panel.ts panelLoadCalc, EZD-607, 614, 615). Editor code may not enter the check's
// bundle (import boundaries), so the reading is repeated here; app/src/lib/code-check/rule-sets/nec-100-230-4.test.ts
// pins the two together. Pure.
//
// - Floor area: the typed one, else the sum of the drawn rooms (demolished rooms left out); null with neither.
// - Loads: the drawn fixtures (not demolished) that make lines; the panel's existing large appliances whose kind has
//   no drawn fixture; the typed loads (an AI-read load only once confirmed), a typed load naming a fixture replacing
//   it, and a typed load marked existing: false being new (220.83(B)).
// - Service amps: the panel's service size. Method: the calc's toggle, or the standard method when asked.
import { loadCalcBy, type LoadCalcKind, type LoadCalcLoad, type LoadCalcResult, type NecEdition } from '../../../electrical';
import { roomAreaSqFt } from '../../../rooms/area';
import type { ModelDocument, ModelObject } from '../../../schema';

type Panel = Extract<ModelObject, { type: 'panel' }>;

const FIXTURE_LOAD: Readonly<Record<string, { kind: LoadCalcKind; motor?: boolean }>> = {
  dishwasher: { kind: 'fixed_appliance' },
  disposal: { kind: 'fixed_appliance', motor: true },
  water_heater: { kind: 'fixed_appliance' },
  dryer: { kind: 'dryer' },
  range: { kind: 'range' },
  cooktop: { kind: 'range' },
};
const APPLIANCE_LOAD: Readonly<Record<string, { kind: LoadCalcKind; motor?: boolean }>> = {
  range: { kind: 'range' },
  dryer: { kind: 'dryer' },
  ac: { kind: 'cooling', motor: true },
  water_heater: { kind: 'fixed_appliance' },
};
const APPLIANCE_FIXTURES: Readonly<Record<string, readonly string[]>> = {
  range: ['range', 'cooktop'],
  dryer: ['dryer'],
  ac: [],
  water_heater: ['water_heater'],
};

const lower = (s: string) => s.toLowerCase();
const statusOf = (o: ModelObject) => (o.data as { status?: string }).status;

function roomsArea(model: ModelDocument): number | null {
  let sum = 0;
  let any = false;
  for (const o of model.objects) {
    if (o.type !== 'room' || statusOf(o) === 'demo') continue;
    sum += roomAreaSqFt(o.data.geometry.boundary);
    any = true;
  }
  return any ? sum : null;
}

function loadsOf(model: ModelDocument, p: Panel): LoadCalcLoad[] {
  const calc = p.data.attributes.loadCalc;
  const entries = (calc?.loads ?? []).filter((l) => l.confirmed !== false);
  const replaced = new Set(entries.flatMap((l) => (l.sourceObjectId === undefined ? [] : [lower(l.sourceObjectId)])));
  const out: LoadCalcLoad[] = [];
  const drawn = new Set<string>();
  for (const o of model.objects) {
    if (o.type !== 'fixture' || statusOf(o) === 'demo') continue;
    const kind = o.data.attributes.kind;
    const map = FIXTURE_LOAD[kind];
    if (map === undefined) continue;
    drawn.add(kind);
    if (replaced.has(lower(o.id))) continue;
    out.push({ id: o.id, name: kind, kind: map.kind, applianceType: kind, va: null, ...(map.motor ? { motor: true } : {}) });
  }
  for (const a of p.data.attributes.appliances ?? []) {
    const map = APPLIANCE_LOAD[a.kind];
    if (map === undefined || (APPLIANCE_FIXTURES[a.kind] ?? []).some((k) => drawn.has(k))) continue;
    out.push({ id: `panel:${a.kind}`, name: a.kind, kind: map.kind, applianceType: a.kind, va: a.va, ...(map.motor ? { motor: true } : {}) });
  }
  return [...out, ...entries.map((e) => (e.existing === false ? { ...e, newLoad: true } : e))];
}

/** The panel's load calc; null when the panel has none. `standard` forces the standard method (NE2-127's feeder). */
export function panelCalcForCheck(
  model: ModelDocument,
  p: Panel,
  defaults: Readonly<Record<string, number>>,
  edition: NecEdition,
  standard = false,
): LoadCalcResult | null {
  const calc = p.data.attributes.loadCalc;
  if (calc === undefined) return null;
  return loadCalcBy(
    {
      floorAreaSqFt: calc.floorAreaSqFt ?? roomsArea(model),
      smallApplianceCircuits: calc.smallApplianceCircuits,
      laundryCircuits: calc.laundryCircuits,
      loads: loadsOf(model, p),
      overrides: calc.overrides,
      defaults,
      ...(calc.largestMotorId === undefined ? {} : { largestMotorId: calc.largestMotorId }),
      serviceAmps: p.data.attributes.serviceSize,
      edition,
    },
    standard ? 'standard' : calc.method,
  );
}
