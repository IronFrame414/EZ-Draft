'use client';
// EZD-2114 (AC-EZD-2114-1): one duct run alone shows its inspector (DuctRunPanel.tsx), after the valve.
import { DuctRunInspector } from './DuctRunPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <DuctRunInspector key={id} store={ctx.store} runId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'duct_run',
  order: 59.9,
  match: (ctx) => aloneOfType(ctx, 'duct_run'),
  Panel,
};
