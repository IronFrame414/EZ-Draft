'use client';
// EZD-650 (Q-0789; Q-0705): one garage door alone shows the opening inspector (OpeningPanel.tsx: size, offset, rough
// opening, impact rating, status) and, under it, its own Code fields (GarageDoorPanel.tsx).
import { idKey } from '../../shared/ids';
import { GarageDoorCode } from './GarageDoorPanel';
import { InspectorContent } from './objects';
import type { InspectorKind, InspectorKindContext, InspectorKindProps } from './types';

/** The one selected object (rooms left out) when it is a garage door, else null. */
export function aloneGarageDoor(ctx: InspectorKindContext): string | null {
  if (ctx.ids.length !== 1) return null;
  const key = idKey(ctx.ids[0]!);
  for (const [k, v] of ctx.objects) {
    if (idKey(k) !== key) continue;
    const kind = (v.data as { attributes?: { kind?: unknown } }).attributes?.kind;
    return v.type === 'opening' && kind === 'garage_door' ? ctx.ids[0]! : null;
  }
  return null;
}

function Panel({ ctx, id, content }: InspectorKindProps) {
  return (
    <>
      <InspectorContent key={ctx.idsKey} {...content} />
      <GarageDoorCode key={`garage-${id}`} store={ctx.store} openingId={id} canEdit={ctx.canEdit} />
    </>
  );
}

export const kind: InspectorKind = {
  id: 'garage_door',
  // Just before the wall / opening / bulk kind it extends.
  order: 79,
  match: aloneGarageDoor,
  Panel,
};
