'use client';
// EZD-647 (Q-0789; Q-0705; AC-EZD-647-3): one guard alone shows its inspector (GuardPanel.tsx).
import { GuardInspector } from './GuardPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <GuardInspector key={id} store={ctx.store} guardId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'guard',
  order: 58,
  match: (ctx) => aloneOfType(ctx, 'guard'),
  Panel,
};
