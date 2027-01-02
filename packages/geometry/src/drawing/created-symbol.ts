// EZD-2244 (spec readiness audit 2027-01-02 R5; AC-EZD-2244-2): which created objects an appliance's sheet symbol
// stands for, moved here from app/src/lib/sheets/catalog-symbols.ts so the sheet drawing and the sheet's legend
// (app/src/lazy/sheets-screen/sheet-key.ts) read one rule without the legend loading the sheet layer table. Types only.
import type { ModelObject } from '../schema';
import type { SheetKind } from './sheet-layers';

/**
 * Whether an object is one an appliance's created symbol on a sheet of kind `kind` stands for (its sourceCabinetId
 * names the appliance): a circuit or dedicated receptacle on E-1 (the dedicated-circuit symbol), a water or drain point
 * on P-1 (the supply and drain tag).
 */
export function createsSymbol(o: ModelObject, kind: SheetKind): boolean {
  if (kind === 'electrical')
    return o.type === 'circuit' || (o.type === 'device' && o.data.attributes.kind === 'receptacle_dedicated');
  if (kind === 'plumbing')
    return o.type === 'utility_point' && (o.data.attributes.kind === 'water' || o.data.attributes.kind === 'drain');
  return false;
}
