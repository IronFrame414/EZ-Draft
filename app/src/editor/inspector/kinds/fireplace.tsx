'use client';
// EZD-653 (Q-0789; Q-0705; AC-EZD-653-2): one fireplace alone shows its inspector (../FireplaceSection.tsx).
import { FireplaceInspector } from '../FireplaceSection';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return <FireplaceInspector key={id} store={ctx.store} fireplaceId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'fireplace',
  order: 57,
  match: (ctx) => aloneOfType(ctx, 'fireplace'),
  Panel,
};
