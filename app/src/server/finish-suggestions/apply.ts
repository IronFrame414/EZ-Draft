// EZD-920 (Q-0785 "Confirm and apply also sets it on the cabinets linked to that rendering (needs Edit model and the
// edit lock)"; vault/build/assumptions/EZD-920.md Settled "Confirm and apply": "Door style and colour set catalogItemId
// on the boxes linked to tags on that rendering (EZD-917); counter sets materialItemId on the countertop pieces over
// those boxes; hardware has no model field ... saved through the patch store as one undo step"; assumptions EZD-1001c
// "Cabinets catalogItemId; countertops materialItemId"): the model changes of Confirm and apply. Pure: the caller reads
// the objects and their seqs and saves every change in one save_objects call (one save, one undo step).
// A countertop piece is over a box when the centre of the box's plan footprint (cabinetFootprints, as Trace cabinets
// reads the boxes) lies inside the piece's outline on the same floor. An object that already carries the item is not
// changed but still counts.
import {
  CURRENT_SCHEMA_VERSION,
  cabinetFootprints,
  isCabinetRunMember,
  pointInRing,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { FinishKind } from '../../lib/supplier/finishes';
import type { ObjectChange } from '../model/model';

export type FinishApply = {
  changes: ObjectChange[];
  // "Applied to {n} cabinets": the linked cabinets that carry the item (door style, colour) or stand under a top that
  // carries it (counter).
  cabinets: number;
};

type WithAttributes = { attributes: Record<string, unknown>; level?: unknown };

const attrs = (o: ModelObject): Record<string, unknown> | null => {
  const d = o.data as unknown as Partial<WithAttributes>;
  return d.attributes !== null && typeof d.attributes === 'object' ? d.attributes : null;
};

const change = (o: ModelObject, seqs: ReadonlyMap<string, number>, attributes: Record<string, unknown>): ObjectChange => ({
  id: o.id,
  baseSeq: seqs.get(o.id.toLowerCase()) ?? 0,
  deleted: false,
  type: o.type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { ...(o.data as unknown as Record<string, unknown>), attributes },
});

const centre = (outline: readonly Point[]): Point => ({
  x: outline.reduce((s, p) => s + p.x, 0) / outline.length,
  y: outline.reduce((s, p) => s + p.y, 0) / outline.length,
});

export function finishApplyFor(input: {
  objects: readonly ModelObject[];
  // updated_seq of the stored objects, by id in lower case.
  seqs: ReadonlyMap<string, number>;
  // The objects linked to tags of the rendering (markup.linked_object_id).
  linkedIds: readonly string[];
  kind: FinishKind;
  itemId: string;
}): FinishApply {
  const linked = new Set(input.linkedIds.map((id) => id.toLowerCase()));
  const boxes = input.objects.filter(
    (o) => isCabinetRunMember(o) && linked.has(o.id.toLowerCase()) && attrs(o) !== null,
  );
  if (input.kind === 'hardware') return { changes: [], cabinets: 0 };
  if (input.kind === 'door_style' || input.kind === 'color') {
    const changes: ObjectChange[] = [];
    let cabinets = 0;
    for (const box of boxes) {
      const a = attrs(box)!;
      if (!('catalogItemId' in a)) continue;
      cabinets += 1;
      if (a.catalogItemId !== input.itemId) changes.push(change(box, input.seqs, { ...a, catalogItemId: input.itemId }));
    }
    return { changes, cabinets };
  }
  // counter: the pieces over the linked boxes, floor by floor.
  const levels = new Set(
    boxes.map((b) => (b.data as unknown as WithAttributes).level).filter((l): l is string => typeof l === 'string'),
  );
  const footprints = [...levels].flatMap((level) =>
    cabinetFootprints(input.objects, level)
      .filter((f) => linked.has(f.id.toLowerCase()))
      .map((f) => ({ level: level.toLowerCase(), at: centre(f.outline), id: f.id.toLowerCase() })),
  );
  const changes: ObjectChange[] = [];
  const under = new Set<string>();
  for (const o of input.objects) {
    if (o.type !== 'countertop_piece') continue;
    const level = o.data.level.toLowerCase();
    const over = footprints.filter((f) => f.level === level && pointInRing(f.at, o.data.geometry.outline));
    if (over.length === 0) continue;
    for (const f of over) under.add(f.id);
    const a = o.data.attributes as unknown as Record<string, unknown>;
    if (a.materialItemId !== input.itemId) changes.push(change(o, input.seqs, { ...a, materialItemId: input.itemId }));
  }
  return { changes, cabinets: under.size };
}
