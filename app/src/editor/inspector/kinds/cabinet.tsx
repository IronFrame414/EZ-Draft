'use client';
// EZD-3064 (2.5D build spec "Inspector fields" Cabinet row; AC-EZD-3064-1..4): one cabinet box alone shows its
// cabinet panel (CabinetPanel.tsx), after the device and before the engineer note (editor plan 2.5 order).
import { CabinetPanel } from './CabinetPanel';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

function Panel({ ctx, id }: InspectorKindProps) {
  return (
    <CabinetPanel
      key={id}
      store={ctx.store}
      objects={ctx.objects}
      cabinetId={id}
      canEdit={ctx.canEdit}
      {...(ctx.islandBaseHeight === undefined ? {} : { islandBaseHeight: ctx.islandBaseHeight })}
    />
  );
}

export const kind: InspectorKind = {
  id: 'cabinet',
  order: 65,
  match: (ctx) => aloneOfType(ctx, 'cabinet_box'),
  Panel,
};
