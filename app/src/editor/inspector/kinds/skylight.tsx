'use client';
// EZD-649 (Q-0789; Q-0705): one skylight or tubular skylight alone shows its inspector (SkylightPanel.tsx).
import { SkylightInspector } from './SkylightPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <SkylightInspector key={id} store={ctx.store} skylightId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'skylight',
  order: 59.5,
  match: (ctx) => aloneOfType(ctx, 'skylight'),
  Panel,
};
