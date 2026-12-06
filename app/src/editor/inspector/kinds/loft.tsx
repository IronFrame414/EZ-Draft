'use client';
// EZD-647 (Q-0789; Q-0705; AC-EZD-647-3): one loft alone shows its inspector (LoftPanel.tsx).
import { LoftInspector } from './LoftPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <LoftInspector key={id} store={ctx.store} loftId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'loft',
  order: 59,
  match: (ctx) => aloneOfType(ctx, 'loft'),
  Panel,
};
