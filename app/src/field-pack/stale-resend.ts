// EZD-1412 (vault/build/assumptions/EZD-1412.md Settled "Resend and Discard": "Resend re-applies the action against the
// current version (a measurement's drawing value is re-read from the current model)"): the ops a Resend sends, pure.
// Loaded with the stale-actions sheet only, so the field pack's first download holds no measure code (CLAUDE.md
// rule 11).
import type { FieldAction } from '../lib/outbox/field-action';
import { drawingSpan, snapPoint } from './measure';
import type { FieldPack, MeasureTarget } from './types';

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pt = (v: unknown): { x: number; y: number } | null => {
  const p = v as { x?: unknown; y?: unknown } | null | undefined;
  return p != null && num(p.x) && num(p.y) ? { x: p.x, y: p.y } : null;
};
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * The ops a Resend sends against the current pack (Settled "Resend and Discard": "a measurement's drawing value is
 * re-read from the current model"). An issueId names the current pack. A measurement or conflict flag on an object
 * the current pack still has is re-placed on that object's nearest corners there, and its drawing value is the span
 * between them; any other is sent as it was made.
 */
export function resendOps(action: FieldAction, pack: FieldPack | null): Record<string, unknown> {
  const ops: Record<string, unknown> = { ...action.ops };
  if (pack === null) return ops;
  if ('issueId' in ops) ops.issueId = pack.issueId;
  if (action.kind !== 'measurement' && action.kind !== 'conflict_flag') return ops;
  const objectId = typeof ops.objectId === 'string' ? ops.objectId.toLowerCase() : null;
  const a = pt(ops.a);
  const b = pt(ops.b);
  if (objectId === null || a === null || b === null) return ops;
  const targets: MeasureTarget[] = Object.values(pack.model?.measure ?? {})
    .flat()
    .filter((t) => t.id.toLowerCase() === objectId);
  if (targets.length === 0) return ops;
  const na = snapPoint(targets, a, Number.POSITIVE_INFINITY);
  const nb = snapPoint(targets, b, Number.POSITIVE_INFINITY);
  const span = drawingSpan({ a: na, b: nb });
  if (span === null) return ops;
  ops.a = { x: round(na.at.x), y: round(na.at.y) };
  ops.b = { x: round(nb.at.x), y: round(nb.at.y) };
  ops.drawing = round(span);
  return ops;
}
