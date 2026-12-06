'use client';
// EZD-655 (Q-0789; Q-0705): one fuel-burning appliance, heater or standby generator alone shows its inspector
// (FuelAppliancePanel.tsx), after the skylight and before the device.
import { fuelApplianceOf } from '../../tools/vent-terminal';
import { FuelAppliancePanel } from './FuelAppliancePanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <FuelAppliancePanel key={id} store={ctx.store} id={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'fuel_appliance',
  order: 59.7,
  match: (ctx) => {
    const id = aloneOfType(ctx, 'hvac');
    return id !== null && fuelApplianceOf(ctx.objects, id) !== null ? id : null;
  },
  Panel,
};
