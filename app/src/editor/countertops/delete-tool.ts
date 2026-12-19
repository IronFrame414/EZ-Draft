// EZD-2113 (S04b Controls "Delete / Backspace | Global | Deletes selected piece, seam or cutout"; AC-EZD-2113-1, -2,
// -3; vault/build/assumptions/EZD-2113.md): Delete as model changes. Pure: no React, no DOM. Each delete is one list
// of changes for one `applyEdit`, so one undo step brings it back.
// - A cutout: its top without it.
// - A seam: the two pieces either side become one again (the piece with the earlier label keeps its id, the other is
//   removed) and the floor is lettered again A, B, C … in label order, as after a seam.
// - A piece: it is removed with its edges, a neighbour's side that was the seam between them becomes an exposed end,
//   and the floor is lettered again.
import {
  countertopLabelRank,
  joinCountertopPieces,
  relabelCountertops,
  withCountertopSupport,
  type CountertopEdge,
  type CountertopPieceData,
  type CountertopSupportSettings,
  type ModelObject,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';
import { sameId } from '../shared/ids';
import { countertopChange, countertopPieces, type CountertopPiece } from './trace-tool';

const findPiece = (objects: readonly ModelObject[], id: string): CountertopPiece | null =>
  (objects.find((o) => o.type === 'countertop_piece' && sameId(o.id, id)) as CountertopPiece | undefined) ?? null;

// The changes that letter the pieces left on the floor A, B, C … in label order (model order between equal labels),
// with `updated` holding the new data of the pieces the delete changed. Only pieces whose data or label changed get
// a change.
function relabelled(
  floor: readonly CountertopPiece[],
  removed: ReadonlySet<string>,
  updated: ReadonlyMap<string, CountertopPieceData>,
): Change[] {
  const ranked = floor
    .map((p, i) => ({ p, i, r: countertopLabelRank(p.data.attributes.label) }))
    .filter(({ p }) => !removed.has(p.id))
    .sort((x, y) => x.r - y.r || x.i - y.i);
  const labels = relabelCountertops(ranked.map(({ p }) => p.id));
  const changes: Change[] = [];
  for (const { p } of ranked) {
    const d = updated.get(p.id) ?? p.data;
    const label = labels.get(p.id)!;
    if (updated.has(p.id) || d.attributes.label !== label)
      changes.push(countertopChange(p.id, { ...d, attributes: { ...d.attributes, label } }));
  }
  return changes;
}

const supported = (d: CountertopPieceData, support?: CountertopSupportSettings) =>
  support === undefined ? d : withCountertopSupport(d, support);

// A selected cutout deleted: its top without it. No changes when the top or the cutout is not there.
export function countertopCutoutDeleteChanges(
  objects: readonly ModelObject[],
  pieceId: string,
  cutoutId: string,
): Change[] {
  const piece = findPiece(objects, pieceId);
  const cutouts = piece?.data.attributes.cutouts ?? [];
  if (piece === null || !cutouts.some((c) => sameId(c.id, cutoutId))) return [];
  return [
    countertopChange(piece.id, {
      ...piece.data,
      attributes: { ...piece.data.attributes, cutouts: cutouts.filter((c) => !sameId(c.id, cutoutId)) },
    }),
  ];
}

// The seam a selected edge is, when it is one: its id; else null.
export function countertopSeamOfEdge(
  objects: readonly ModelObject[],
  pieceId: string | null,
  edge: number | null,
): string | null {
  if (pieceId === null || edge === null) return null;
  return findPiece(objects, pieceId)?.data.attributes.edges[edge]?.seamId ?? null;
}

// A selected seam deleted: the two pieces it joins become one. `id` is the piece that stays. No changes when the
// seam is not held by two pieces on the floor or they no longer join (a corner was dragged off the seam).
export function countertopSeamDeleteChanges(
  objects: readonly ModelObject[],
  level: string | null,
  seamId: string,
  support?: CountertopSupportSettings,
): { changes: Change[]; id: string | null } {
  const none = { changes: [], id: null };
  if (level === null) return none;
  const floor = countertopPieces(objects, level);
  const holders = floor
    .map((p, i) => ({ p, i, r: countertopLabelRank(p.data.attributes.label) }))
    .filter(({ p }) => p.data.attributes.edges.some((e) => e.seamId !== undefined && sameId(e.seamId, seamId)))
    .sort((x, y) => x.r - y.r || x.i - y.i);
  if (holders.length !== 2) return none;
  const keep = holders[0]!.p;
  const other = holders[1]!.p;
  const joined = joinCountertopPieces(keep.data, other.data, seamId);
  if (joined === null) return none;
  const changes = relabelled(floor, new Set([other.id]), new Map([[keep.id, supported(joined, support)]]));
  return { changes: [...changes, { id: other.id, value: null }], id: keep.id };
}

// The exposed end a seam edge becomes when the piece on its other side is deleted (vault/build/assumptions/
// EZD-2113.md): no overhang, no splash, no profile yet.
const OPEN_END: CountertopEdge = { kind: 'exposed', overhang: 0, backsplashHeight: null, profileId: null };

// A selected piece deleted with its edges. No changes when the piece is not there.
export function countertopPieceDeleteChanges(
  objects: readonly ModelObject[],
  level: string | null,
  pieceId: string,
  support?: CountertopSupportSettings,
): Change[] {
  const piece = findPiece(objects, pieceId);
  if (piece === null) return [];
  const floor = level === null ? [] : countertopPieces(objects, level);
  const seams = piece.data.attributes.edges.flatMap((e) => (e.seamId === undefined ? [] : [e.seamId]));
  const updated = new Map<string, CountertopPieceData>();
  for (const p of floor) {
    if (p.id === piece.id) continue;
    const edges = p.data.attributes.edges;
    if (!edges.some((e) => e.seamId !== undefined && seams.some((s) => sameId(s, e.seamId!)))) continue;
    const opened = edges.map((e) =>
      e.seamId !== undefined && seams.some((s) => sameId(s, e.seamId!)) ? { ...OPEN_END } : e,
    );
    updated.set(p.id, supported({ ...p.data, attributes: { ...p.data.attributes, edges: opened } }, support));
  }
  const onFloor = floor.some((p) => p.id === piece.id);
  const changes = onFloor ? relabelled(floor, new Set([piece.id]), updated) : [];
  return [...changes, { id: piece.id, value: null }];
}

// EZD-2169 (AC-EZD-2169-2): whether the tablet bar's Delete has something to delete: the screen may edit, no outline
// is drawn, no chip typed into and no corner dragged (as for the Delete key), and a cutout, a seam edge or a piece is
// picked.
export function countertopCanDelete(s: {
  editing: boolean;
  busy: boolean;
  cutout: boolean;
  seam: boolean;
  piece: boolean;
}): boolean {
  return s.editing && !s.busy && (s.cutout || s.seam || s.piece);
}
