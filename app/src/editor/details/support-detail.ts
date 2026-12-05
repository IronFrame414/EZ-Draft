// EZD-814 (S04b Support notice "Open detail | Opens the detail (e.g. D-3) in the detail editor"; S04b Validation
// "Seating overhang past company limit: brackets added to a detail and notice shown"; S04b Entry points "Support notice
// links back from the detail."; vault/build/assumptions/EZD-814.md Settled "Which detail the support brackets go to"):
// the countertop support link. Pure; no React.
// - When a top first gets a support requirement with brackets (EZD-415 `support.brackets`), the same edit makes a
//   project detail "Seating overhang support" (Parts start) with one "Steel bracket" part, qty = the bracket count and
//   size "{spacing} o.c.", and links it from the top (supportDetailId). One edit, one undo step.
// - Later count or spacing changes update that row's qty and size. When support is no longer needed the bracket row is
//   removed and the detail kept (still linked, so support needed again fills the same detail).
// - A link to a detail no longer in the model makes a new detail.
import {
  CURRENT_SCHEMA_VERSION,
  detailDataSchema,
  newDetailData,
  parseStoredObject,
  type CountertopPieceData,
  type DetailData,
  type DetailPart,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';
import { countertopChange } from '../countertops/trace-tool';
import { inchText } from '../shared/inch-text';

// The detail model's own helpers (detail-model.ts) are not imported: they bring the sheet lists into the countertop
// screen's bundle. These three do the same for the one detail this needs.
function detailOf(objects: Objects, id: string): DetailData | null {
  const v = objects.get(id);
  if (v === undefined || v.type !== 'detail') return null;
  const parsed = parseStoredObject({
    id,
    type: v.type,
    schema_version: v.schemaVersion,
    data: v.data,
  });
  return parsed.ok && parsed.object.type === 'detail' ? parsed.object.data : null;
}

/** Past the server's next number and every detail number in the model (detail-model.ts nextDetailNumber). */
function nextDetailNumber(serverNext: number, objects: Objects): number {
  let next = Math.max(1, serverNext);
  for (const v of objects.values()) {
    if (v.type !== 'detail') continue;
    const n = (v.data as { number?: unknown }).number;
    if (typeof n === 'number' && Number.isSafeInteger(n)) next = Math.max(next, n + 1);
  }
  return next;
}

function detailEdit(id: string, data: DetailData): Change | null {
  return detailDataSchema.safeParse(data).success
    ? {
        id,
        value: {
          type: 'detail',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: data as unknown as Record<string, unknown>,
        },
      }
    : null;
}

export type SupportDetailContext = {
  /** The project's next detail number as the server last gave it (deleted numbers are never reused); 1 if not read. */
  serverNext: number;
  /** The company's "Steel bracket" library part, when known. */
  bracketPartId: string | null;
  /** The detail's title, its first layer's name and the bracket row's name, in the company's words. */
  title: string;
  layerName: string;
  partName: string;
  newId: () => string;
};

/** The bracket row's size: the spacing on centre ("24\" o.c."). */
export const bracketSize = (spacing: number): string => `${inchText(spacing)} o.c.`;

function pieceOf(c: Change): CountertopPieceData | null {
  if (c.value === null || c.value.type !== 'countertop_piece') return null;
  const parsed = parseStoredObject({
    id: c.id,
    type: c.value.type,
    schema_version: c.value.schemaVersion,
    data: c.value.data,
  });
  return parsed.ok && parsed.object.type === 'countertop_piece' ? parsed.object.data : null;
}

const isBracket = (p: DetailPart, ctx: SupportDetailContext) =>
  p.name === ctx.partName || (ctx.bracketPartId !== null && p.libraryPartId === ctx.bracketPartId);

/** The detail with its bracket row set to `qty` at `size`, or removed when `qty` is null; null when unchanged. */
function withBrackets(
  d: DetailData,
  qty: number | null,
  size: string,
  ctx: SupportDetailContext,
): DetailData | null {
  const at = d.parts.findIndex((p) => isBracket(p, ctx));
  if (qty === null) {
    if (at < 0) return null;
    return { ...d, parts: d.parts.filter((_, i) => i !== at) };
  }
  if (at < 0) {
    const row: DetailPart = {
      id: ctx.newId(),
      name: ctx.partName,
      size,
      qty,
      existing: false,
      libraryPartId: ctx.bracketPartId,
      shapeIds: [],
    };
    return { ...d, parts: [...d.parts, row] };
  }
  const old = d.parts[at]!;
  if (old.qty === qty && old.size === size) return null;
  return { ...d, parts: d.parts.map((p, i) => (i === at ? { ...p, qty, size } : p)) };
}

/**
 * `changes` (countertop edits about to be applied to `objects`) with the support detail changes added: a new detail
 * and the top's link for a top that first needs brackets, the bracket row updated or removed for a linked top.
 */
export function withSupportDetails(
  objects: Objects,
  changes: readonly Change[],
  ctx: SupportDetailContext,
): Change[] {
  const out: Change[] = [];
  const extra: Change[] = [];
  const made = new Map<string, { data: DetailData }>();
  let next = nextDetailNumber(ctx.serverNext, objects);
  for (const c of changes) {
    const piece = pieceOf(c);
    if (piece === null) {
      out.push(c);
      continue;
    }
    const s = piece.attributes.support ?? null;
    const qty = s !== null && s.brackets !== null && s.spacing !== null ? s.brackets : null;
    const size = s !== null && s.spacing !== null ? bracketSize(s.spacing) : '';
    const linked = piece.attributes.supportDetailId ?? null;
    const current = linked === null ? null : (made.get(linked)?.data ?? detailOf(objects, linked));
    if (current === null) {
      if (qty === null) {
        out.push(c);
        continue;
      }
      const id = ctx.newId();
      const base = newDetailData({
        number: next,
        title: ctx.title,
        scale: 'nts',
        start: 'parts',
        layerId: ctx.newId(),
        layerName: ctx.layerName,
      });
      const filled = withBrackets(base, qty, size, ctx);
      const change = filled === null ? null : detailEdit(id, filled);
      if (change === null) {
        out.push(c);
        continue;
      }
      next += 1;
      made.set(id, { data: filled! });
      extra.push(change);
      out.push(
        countertopChange(c.id, {
          ...piece,
          attributes: { ...piece.attributes, supportDetailId: id },
        }),
      );
      continue;
    }
    out.push(c);
    const updated = withBrackets(current, qty, size, ctx);
    if (updated === null || linked === null) continue;
    const change = detailEdit(linked, updated);
    if (change !== null) {
      made.set(linked, { data: updated });
      const i = extra.findIndex((e) => e.id === linked);
      if (i >= 0) extra[i] = change;
      else extra.push(change);
    }
  }
  return [...out, ...extra];
}

/** The support notice's detail: its id and number, when the top is linked to a detail in the model. */
export function supportDetailOf(
  objects: Objects,
  piece: CountertopPieceData,
): { id: string; number: number } | null {
  const id = piece.attributes.supportDetailId ?? null;
  if (id === null) return null;
  const d = detailOf(objects, id);
  return d === null ? null : { id, number: d.number };
}
