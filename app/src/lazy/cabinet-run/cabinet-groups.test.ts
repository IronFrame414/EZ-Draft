// EZD-2178 (AC-EZD-2178-1 "A cabinet box (or selection of boxes) has Save as group, using the existing saved-groups
// library, and the Cabinet library's Saved tab lists those groups and places them"; AC-EZD-2178-2 "Tests save a group
// and place it from the Saved tab"; S04 Controls "Tab: Saved | ... drag to place a copy | Copy is independent of the
// library version"). Expected values: board S04's back wall run (test-utils/board-run.ts): base F3 3", B15 15", DW24
// 24", SB36 36", B18 18", B21 21" (middles at 1.5, 10.5, 30, 60, 87, 106.5" along the run), uppers W1530 and W3030.
// A drop at 50" is after every base member whose middle is left of it (S04 "drop position sets order in the run").
import { CABINET_RUN_ROW_MAX, CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { cabinetView, modelObjects, type CabinetView } from '../../editor/cabinets/cabinet-view';
import { cabinetStartRunAt } from '../../editor/cabinets/cabinet-start';
import {
  CAB_FLOOR,
  CAB_RUN,
  CAB_WALL,
  boardModel,
  cabId,
  emptyRunModel,
} from '../../editor/cabinets/test-utils/board-run';
import type { Change } from '../../editor/model/patches';
import {
  CABINET_GROUP_DRAG_TYPE,
  cabinetGroupPayload,
  cabinetGroupPlaceChanges,
  cabinetGroupRows,
  cabinetGroupWidth,
  readCabinetDrag,
} from './cabinet-groups';

const F3 = cabId(1);
const B15 = cabId(2);
const DW24 = cabId(3);
const SB36 = cabId(4);
const B18 = cabId(5);
const B21 = cabId(6);
const W1530 = cabId(7);
const W3030 = cabId(8);

const board = () => {
  const objects = modelObjects(boardModel());
  return { objects, view: cabinetView(objects, CAB_FLOOR)! };
};
const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}-0000-4000-8000-${String(++n).padStart(12, '0')}`;
};
const runOf = (changes: Change[], runId: string) => {
  const c = changes.find((x) => x.id === runId);
  return c?.value?.data.attributes as { base: string[]; upper: string[] } | undefined;
};
const codeOf = (changes: Change[], id: string) =>
  (changes.find((c) => c.id === id)?.value?.data.attributes as { code: string } | undefined)?.code;

describe('EZD-2178 Save as group: what a cabinet group stores', () => {
  it('stores the chosen boxes as they are and their run listing only them, each in its row and in run order', () => {
    const { objects, view } = board();
    // Chosen out of order, with an id that is not in the run: run order wins and the stranger is left out.
    const p = cabinetGroupPayload(view, objects, [W1530, SB36, B15, 'not-a-member'])!;
    expect(p.items.map((i) => i.id)).toEqual([B15, SB36, W1530, CAB_RUN]);
    expect(p.items.map((i) => i.type)).toEqual(['cabinet_box', 'cabinet_box', 'cabinet_box', 'cabinet_run']);
    expect(p.items.every((i) => i.schemaVersion === CURRENT_SCHEMA_VERSION)).toBe(true);
    expect((p.items[0]!.data.attributes as { code: string; width: number })).toMatchObject({
      code: 'B15',
      width: 15,
    });
    expect(p.items[3]!.data.attributes).toEqual({
      name: 'Back wall run',
      base: [B15, SB36],
      upper: [W1530],
    });
  });

  it('a single box is a group; nothing in the run is no group', () => {
    const { objects, view } = board();
    expect(cabinetGroupPayload(view, objects, [B18])!.items.map((i) => i.id)).toEqual([B18, CAB_RUN]);
    expect(cabinetGroupPayload(view, objects, [])).toBeNull();
    expect(cabinetGroupPayload(view, objects, ['not-a-member'])).toBeNull();
  });

  it('reads the rows back, and a group takes the wall of its longer row', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15, SB36, W1530])!;
    const rows = cabinetGroupRows(p);
    expect(rows.base.map((m) => m.id)).toEqual([B15, SB36]);
    expect(rows.upper.map((m) => m.id)).toEqual([W1530]);
    // Base 15 + 36 = 51", upper 15".
    expect(cabinetGroupWidth(p)).toBe(51);
  });
});

describe('EZD-2178 placing a saved cabinet group', () => {
  it('a drop at 50" puts copies of B15 and SB36 after DW24, with new ids, as one edit', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15, SB36])!;
    const r = cabinetGroupPlaceChanges(view, p, 50, counter('d0000000'));
    const [n1, n2] = r.ids;
    expect(r.ids).toHaveLength(2);
    expect(runOf(r.changes, CAB_RUN)!.base).toEqual([F3, B15, DW24, n1, n2, SB36, B18, B21]);
    expect(runOf(r.changes, CAB_RUN)!.upper).toEqual([W1530, W3030]);
    expect(codeOf(r.changes, n1!)).toBe('B15');
    expect(codeOf(r.changes, n2!)).toBe('SB36');
    // Two copies and the run: nothing else changes, the originals stay as they are.
    expect(r.changes.map((c) => c.id)).toEqual([n1, n2, CAB_RUN]);
  });

  it('upper members go to the upper row; a drop past the end adds every row at its end', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B21, W3030])!;
    const r = cabinetGroupPlaceChanges(view, p, Number.POSITIVE_INFINITY, counter('d0000000'));
    const [base, upper] = r.ids;
    const run = runOf(r.changes, CAB_RUN)!;
    expect(run.base).toEqual([F3, B15, DW24, SB36, B18, B21, base]);
    expect(run.upper).toEqual([W1530, W3030, upper]);
  });

  it('places a copy into another run, on that run’s floor, independent of the saved objects', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15])!;
    const empty = cabinetView(modelObjects(emptyRunModel()), null)!;
    const r = cabinetGroupPlaceChanges(empty, p, 0, counter('d0000000'));
    expect(runOf(r.changes, empty.run.id)).toEqual(
      expect.objectContaining({ base: r.ids, upper: [] }),
    );
    const copy = r.changes.find((c) => c.id === r.ids[0])!.value!;
    expect(copy.data.level).toBe(empty.run.data.level);
    expect(copy.type).toBe('cabinet_box');
    // A later edit of the copy leaves the saved group untouched.
    (copy.data.attributes as { width: number }).width = 99;
    expect((p.items[0]!.data.attributes as { width: number }).width).toBe(15);
  });

  it('is placed whole or not at all: a run with no room for every member takes none', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15, SB36])!;
    // The run one member short of its most (CABINET_RUN_ROW_MAX across both rows).
    const filler = Array.from({ length: CABINET_RUN_ROW_MAX - 9 }, (_, i) =>
      `e0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    );
    const full: CabinetView = {
      ...view,
      run: {
        ...view.run,
        data: {
          ...view.run.data,
          attributes: { ...view.run.data.attributes, base: [...view.run.data.attributes.base, ...filler] },
        },
      },
    };
    expect(cabinetGroupPlaceChanges(full, p, 50, counter('d0000000'))).toEqual({ changes: [], ids: [] });
    expect(cabinetGroupPlaceChanges(view, { items: [] }, 50, counter('d0000000')).ids).toEqual([]);
  });
});

describe('EZD-2178 status and the empty screen', () => {
  it('a copy is placed New whatever the saved member was, as a library row places', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15])!;
    p.items[0]!.data.status = 'existing';
    const r = cabinetGroupPlaceChanges(view, p, 50, counter('d0000000'));
    expect(r.changes.find((c) => c.id === r.ids[0])!.value!.data.status).toBe('new');
  });

  it('a group let go by a wall with no run starts a run on that wall holding the copies in their rows', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15, SB36, W1530])!;
    // The board's wall with its run and members taken away.
    const bare = objects.filter((o) => o.type === 'wall' || o.type === 'floor');
    const run = cabinetStartRunAt(bare, {
      wallId: CAB_WALL,
      at: { x: 60, y: 6 },
      width: cabinetGroupWidth(p),
      runId: 'f0000000-0000-4000-8000-000000000001',
      name: 'Run 1',
    })!;
    expect(run.data.geometry.hostWallId).toBe(CAB_WALL);
    expect(run.data.level).toBe(CAB_FLOOR);
    const v = cabinetView([...bare, run], run.data.level, run.id)!;
    const r = cabinetGroupPlaceChanges(v, p, 0, counter('d0000000'));
    const [b1, b2, u1] = r.ids;
    expect(runOf(r.changes, run.id)).toEqual(
      expect.objectContaining({ name: 'Run 1', base: [b1, b2], upper: [u1] }),
    );
    expect([b1, b2, u1].map((id) => codeOf(r.changes, id!))).toEqual(['B15', 'SB36', 'W1530']);
    expect(cabinetStartRunAt(bare, { wallId: 'missing', at: { x: 0, y: 0 }, width: 51, runId: run.id, name: 'Run 1' })).toBeNull();
  });
});

describe('EZD-2178 the Saved tab drag', () => {
  const transfer = (data: Record<string, string>) => ({
    types: Object.keys(data),
    getData: (t: string) => data[t] ?? '',
  });

  it('reads a saved group dragged from the Saved tab, and refuses one with no member', () => {
    const { objects, view } = board();
    const p = cabinetGroupPayload(view, objects, [B15])!;
    expect(readCabinetDrag(transfer({ [CABINET_GROUP_DRAG_TYPE]: JSON.stringify(p) }))).toEqual({
      kind: 'group',
      payload: p,
    });
    expect(readCabinetDrag(transfer({ [CABINET_GROUP_DRAG_TYPE]: '{' }))).toBeNull();
    expect(
      readCabinetDrag(transfer({ [CABINET_GROUP_DRAG_TYPE]: JSON.stringify({ items: [p.items[1]] }) })),
    ).toBeNull();
  });

  it('still reads a library row', () => {
    const d = { kind: 'trim', trim: 'crown' };
    expect(readCabinetDrag(transfer({ 'application/x-ezdraft-cabinet': JSON.stringify(d) }))).toEqual(d);
  });
});
