'use client';
// EZD-647 (Q-0789; Q-0705; AC-EZD-647-3): one ramp alone shows its inspector (RampPanel.tsx).
import { RampInspector } from './RampPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <RampInspector key={id} store={ctx.store} rampId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'ramp',
  order: 58.5,
  match: (ctx) => aloneOfType(ctx, 'ramp'),
  Panel,
};
