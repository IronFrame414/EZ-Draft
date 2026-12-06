// EZD-919 (S12 Controls "Update plan to match | Inspector (primary) | Replaces plan box(es) with the supplier code and
// size | Requires edit lock. Recompute run total vs wall length"; AC-EZD-919-1; vault/build/assumptions/EZD-919.md
// Settled "Update plan to match", "A report line pair"): the model changes that make a tag's linked box match its order
// line. Pure: the route reads the objects and their seqs and saves the changes through saveObjects (save_objects, the
// patch store's server write).
// - The linked box keeps its id (so the tag stays linked to it) and takes the line's code, the parser's type, depth and
//   height for the code (EZD-915; the box's own when the code does not parse), the line's width (else the code's
//   width, else the box's), the mapped face (else the box's) and the line's finish text (else the box's).
// - A filler line that directly follows the tag's line adds a filler right after the box in its row: the filler's code
//   and width, the box's new depth and height, scribe 0, the same finish. When the member right after the box is
//   already a filler with that code, that filler is updated in place (it keeps its id, scribe and catalog item) and
//   the run is not changed, so a repeated update never adds a second filler.
import {
  CURRENT_SCHEMA_VERSION,
  insertAfterInCabinetRun,
  type CabinetRun,
  type ModelObject,
} from '@ezdraft/geometry';
import { faceLayoutOf, fillerWidth, type OrderLine } from '../../lib/supplier/compare';
import { parseCabinetCode } from '../jobs/supplier-pdf/codes';
import type { ObjectChange } from '../model/model';

// cabinet.ts CABINET_CODE_MAX and CABINET_FINISH_MAX.
const CODE_MAX = 32;
const FINISH_MAX = 120;

export type PlanUpdate = { changes: ObjectChange[]; boxId: string; fillerId: string | null };
export type PlanUpdateError = 'box_not_found' | 'invalid_line' | 'run_full';

type CabinetBox = Extract<ModelObject, { type: 'cabinet_box' }>;
type CabinetFiller = Extract<ModelObject, { type: 'cabinet_filler' }>;

export function planUpdateFor(input: {
  objects: readonly ModelObject[];
  // updated_seq of the stored objects, by id in lower case.
  seqs: ReadonlyMap<string, number>;
  boxId: string;
  line: OrderLine;
  filler: OrderLine | null;
  newId: () => string;
}): { ok: true; update: PlanUpdate } | { ok: false; code: PlanUpdateError } {
  const key = input.boxId.toLowerCase();
  const box = input.objects.find(
    (o): o is CabinetBox => o.type === 'cabinet_box' && o.id.toLowerCase() === key,
  );
  if (box === undefined) return { ok: false, code: 'box_not_found' };
  const run = input.objects.find(
    (o): o is CabinetRun =>
      o.type === 'cabinet_run' &&
      [...o.data.attributes.base, ...o.data.attributes.upper].some((id) => id.toLowerCase() === key),
  );
  const code = input.line.code.trim().toUpperCase();
  if (code.length === 0 || code.length > CODE_MAX) return { ok: false, code: 'invalid_line' };
  const parsed = parseCabinetCode(code);
  const a = box.data.attributes;
  const width = input.line.width ?? parsed?.width ?? a.width;
  const depth = parsed?.depth ?? a.depth;
  const height = parsed?.height ?? a.height;
  const finish = input.line.finish === null ? a.finish : input.line.finish.trim().slice(0, FINISH_MAX) || a.finish;
  const changes: ObjectChange[] = [
    {
      id: box.id,
      baseSeq: input.seqs.get(key) ?? 0,
      deleted: false,
      type: 'cabinet_box',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        ...box.data,
        attributes: {
          ...a,
          code,
          boxType: parsed?.boxType ?? a.boxType,
          width,
          depth,
          height,
          faceLayout: faceLayoutOf(input.line.face) ?? a.faceLayout,
          finish,
        },
      },
    },
  ];
  let fillerId: string | null = null;
  if (input.filler !== null) {
    if (run === undefined) return { ok: false, code: 'box_not_found' };
    const fillerCode = input.filler.code.trim().toUpperCase();
    const fw = fillerWidth(input.filler);
    if (fillerCode.length > CODE_MAX || !(fw > 0)) return { ok: false, code: 'invalid_line' };
    const existing = fillerAfter(input.objects, run, key, fillerCode);
    if (existing !== null) {
      // The box is already followed by the line's filler (an earlier update, or drawn so): that filler is the plan
      // side of the pair (compare.ts planFiller), so it is updated in place and the run's members do not change.
      fillerId = existing.id;
      changes.push({
        id: existing.id,
        baseSeq: input.seqs.get(existing.id.toLowerCase()) ?? 0,
        deleted: false,
        type: 'cabinet_filler',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          ...existing.data,
          attributes: { ...existing.data.attributes, code: fillerCode, width: fw, depth, height, finish },
        },
      });
      return { ok: true, update: { changes, boxId: box.id, fillerId } };
    }
    fillerId = input.newId();
    const moved = insertAfterInCabinetRun(run, box.id, fillerId);
    if (moved === null) return { ok: false, code: 'run_full' };
    changes.push(
      {
        id: fillerId,
        baseSeq: 0,
        deleted: false,
        type: 'cabinet_filler',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          status: box.data.status,
          level: box.data.level,
          attributes: {
            code: fillerCode,
            width: fw,
            depth,
            height,
            scribe: 0,
            catalogItemId: null,
            finish,
          },
        },
      },
      {
        id: run.id,
        baseSeq: input.seqs.get(run.id.toLowerCase()) ?? 0,
        deleted: false,
        type: 'cabinet_run',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: moved.data as unknown as Record<string, unknown>,
      },
    );
  }
  return { ok: true, update: { changes, boxId: box.id, fillerId } };
}

/**
 * The filler right after the box in its row (base or upper) that carries the filler line's code, or null. The same
 * pairing as compare.ts compareTag's planFiller, so a box + filler pair the comparison reads is the pair updated.
 */
function fillerAfter(
  objects: readonly ModelObject[],
  run: CabinetRun,
  boxKey: string,
  fillerCode: string,
): CabinetFiller | null {
  for (const row of [run.data.attributes.base, run.data.attributes.upper]) {
    const i = row.findIndex((id) => id.toLowerCase() === boxKey);
    if (i < 0) continue;
    const nextId = row[i + 1]?.toLowerCase();
    if (nextId === undefined) return null;
    const next = objects.find(
      (o): o is CabinetFiller => o.type === 'cabinet_filler' && o.id.toLowerCase() === nextId,
    );
    return next !== undefined && next.data.attributes.code.trim().toUpperCase() === fillerCode ? next : null;
  }
  return null;
}

/** The objects after the update, as the plan card reads them (tests and the route's answer). */
export function applyPlanUpdate(objects: readonly ModelObject[], update: PlanUpdate): ModelObject[] {
  const byId = new Map(objects.map((o) => [o.id.toLowerCase(), o]));
  for (const c of update.changes) {
    if (c.deleted) byId.delete(c.id.toLowerCase());
    else byId.set(c.id.toLowerCase(), { id: c.id, type: c.type, data: c.data } as unknown as ModelObject);
  }
  return [...byId.values()];
}
