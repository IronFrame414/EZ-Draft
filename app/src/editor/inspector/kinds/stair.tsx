'use client';
// EZD-645 (Q-0789; Q-0705; AC-EZD-645-2): one stair alone shows its inspector (StairPanel.tsx).
import { StairInspector } from './StairPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <StairInspector key={id} store={ctx.store} stairId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'stair',
  order: 56,
  match: (ctx) => aloneOfType(ctx, 'stair'),
  Panel,
};
