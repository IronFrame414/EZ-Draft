// EZD-633 (vault/build/assumptions/EZD-633.md "Where NE2-127, 128 and 157 work out the load calc"): a panel's load calc
// read from the model for the code check, line for line as E2.0 and the load calc inspector read it
// (app/src/editor/electrical/existing-panel.ts panelLoadCalc, EZD-607, 614, 615). Editor code may not enter the check's
// bundle (import boundaries), so the reading is repeated here; app/src/lib/code-check/rule-sets/nec-100-230-4.test.ts
// pins the two together. Pure.
//
// - Floor area: the typed one, else the sum of the drawn rooms (demolished and Porch or lanai rooms left out, EZD-673);
//   null with neither.
// - Loads: the drawn fixtures and EV chargers (not demolished) that make lines (EZD-673); the panel's existing large appliances whose kind has
//   no drawn fixture; the typed loads (an AI-read load only once confirmed), a typed load naming a fixture replacing
//   it, and a typed load marked existing: false being new (220.83(B)).
// - Service amps: the panel's service size. Method: the calc's toggle, or the standard method when asked.
// EZD-673: the drawn fixtures, EV chargers and floor area are read by electrical/drawn-loads.ts, shared with the editor.
import {
  PANEL_APPLIANCE_FIXTURES,
  PANEL_APPLIANCE_LOADS,
  drawnFloorAreaSqFt,
  drawnLoads,
  loadCalcBy,
  type LoadCalcLoad,
  type LoadCalcResult,
  type NecEdition,
} from '../../../electrical';
import type { ModelDocument, ModelObject } from '../../../schema';

type Panel = Extract<ModelObject, { type: 'panel' }>;

const lower = (s: string) => s.toLowerCase();

function loadsOf(model: ModelDocument, p: Panel): LoadCalcLoad[] {
  const calc = p.data.attributes.loadCalc;
  const entries = (calc?.loads ?? []).filter((l) => l.confirmed !== false);
  const replaced = new Set(entries.flatMap((l) => (l.sourceObjectId === undefined ? [] : [lower(l.sourceObjectId)])));
  const { loads: out, drawnKinds: drawn } = drawnLoads(model.objects, replaced);
  for (const a of p.data.attributes.appliances ?? []) {
    const map = PANEL_APPLIANCE_LOADS[a.kind];
    if (map === undefined || (PANEL_APPLIANCE_FIXTURES[a.kind] ?? []).some((k) => drawn.has(k))) continue;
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
      floorAreaSqFt: calc.floorAreaSqFt ?? drawnFloorAreaSqFt(model.objects),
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
