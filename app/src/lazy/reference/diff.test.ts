// EZD-909b (S11 Change summary, Changes list, Chip; vault/build/assumptions/EZD-909b.md Settled "Selects and default
// pair", "Change summary", "Change rows and sort", "Canvas tags and chip"): the diff view's rules without React.
// Expected text comes from the board (S11: "14 changes · 2 touch your markups · 1 touches a cabinet", "5 added",
// "3 removed", "6 changed", "MOVED 2"") and the Settled patterns, with the EZD-901a fixture pair's changes
// (fixtures/synthetic/architect-plan-rev.dxf.expected.json: wall 108 LWPOLYLINE on A-WALL moved 6" east, LINE 200
// added on A-GLAZ, INSERT LAV removed from A-FURN, DIMENSION 118 from 15'-0" to 15'-6").
import { describe, expect, it } from 'vitest';
import { createT } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import {
  changeBox,
  changeOf,
  createDiffStore,
  defaultPair,
  diffReadOf,
  directionOf,
  objectTag,
  rowParts,
  rowsOf,
  summaryOf,
  tagAt,
  tagText,
  type DiffChange,
  type DiffT,
  type ObjectInfo,
} from './diff';
import type { ReferenceVersionRow } from './versions';

const t = createT('en', catalogFor('office', 'en') as never) as unknown as DiffT;

const change = (
  id: string,
  kind: DiffChange['kind'],
  extra: Partial<DiffChange> = {},
): DiffChange => ({
  id,
  kind,
  space: 0,
  layer: 'A-WALL',
  type: 'LINE',
  label: null,
  distance: null,
  direction: null,
  oldValue: null,
  newValue: null,
  markupIds: [],
  objectIds: [],
  oldBox: null,
  newBox: null,
  ...extra,
});

// The fixture pair, as the diff job stores it (EZD-909b adds label and boxes).
const MOVED = change('m', 'moved', {
  type: 'LWPOLYLINE',
  distance: 6,
  direction: { x: 1, y: 0 },
  oldBox: [0, 0, 120, 4],
  newBox: [6, 0, 126, 4],
  markupIds: ['k1'],
  objectIds: ['w1'],
});
const ADDED = change('a', 'added', { layer: 'A-GLAZ', type: 'LINE', newBox: [10, 20, 46, 20] });
const REMOVED = change('r', 'removed', {
  layer: 'A-FURN',
  type: 'INSERT',
  label: 'LAV',
  oldBox: [50, 50, 50, 50],
});
const DIM = change('d', 'changed', {
  layer: 'A-ANNO-DIMS',
  type: 'DIMENSION',
  label: `15'-6"`,
  oldValue: `15'-0"`,
  newValue: `15'-6"`,
});

const version = (
  id: string,
  versionNo: number,
  extra: Partial<ReferenceVersionRow> = {},
): ReferenceVersionRow => ({
  id,
  referenceId: 'b',
  versionNo,
  isCurrent: false,
  status: 'ready',
  revLabel: null,
  sourceName: null,
  decision: null,
  receivedAt: null,
  ...extra,
});

describe('EZD-909b default pair (Settled "Selects and default pair")', () => {
  it('Current is the newest; Compared is the accepted current one', () => {
    expect(
      defaultPair([version('b', 1, { isCurrent: true }), version('c', 2), version('d', 3)]),
    ).toEqual({
      current: 'd',
      compared: 'b',
    });
  });

  it('when the newest is the current one, Compared is the version before it', () => {
    expect(defaultPair([version('b', 1), version('c', 2, { isCurrent: true })])).toEqual({
      current: 'c',
      compared: 'b',
    });
  });

  it('failed versions are not offered; one ready version makes no pair', () => {
    expect(
      defaultPair([version('b', 1, { isCurrent: true }), version('c', 2, { status: 'failed' })]),
    ).toBeNull();
  });
});

describe('EZD-909b change summary (Settled "Change summary")', () => {
  const cabinet: ObjectInfo = { type: 'cabinet_box', data: { attributes: {} } };
  const wall: ObjectInfo = { type: 'wall', data: { attributes: { number: 3 } } };
  const objects = new Map<string, ObjectInfo>([
    ['cab', cabinet],
    ['w1', wall],
    ['w2', wall],
  ]);

  it('the board: 14 changes · 2 touch your markups · 1 touches a cabinet; 5 added, 3 removed, 6 changed', () => {
    const list = [
      ...Array.from({ length: 5 }, (_, i) => change(`a${i}`, 'added')),
      ...Array.from({ length: 3 }, (_, i) => change(`r${i}`, 'removed')),
      change('m0', 'moved', { objectIds: ['cab'] }),
      change('m1', 'moved', { markupIds: ['k1'] }),
      change('m2', 'moved'),
      change('c0', 'changed', { markupIds: ['k2'] }),
      change('c1', 'changed'),
      change('c2', 'changed'),
    ];
    const s = summaryOf(list, (id) => objects.get(id));
    expect(s).toEqual({
      total: 14,
      markups: 2,
      kinds: [{ kind: 'cabinet', count: 1 }],
      added: 5,
      removed: 3,
      changed: 6,
    });
    expect(
      [
        t('office.reference.diff_changes', { count: s.total }),
        t('office.reference.diff_touch_markups', { count: s.markups }),
        t('office.reference.diff_touch_cabinet', { count: 1 }),
      ].join(' · '),
    ).toBe('14 changes · 2 touch your markups · 1 touches a cabinet');
    expect(t('office.reference.diff_added', { count: 5 })).toBe('5 added');
    expect(t('office.reference.diff_removed', { count: 3 })).toBe('3 removed');
    expect(t('office.reference.diff_changed', { count: 6 })).toBe('6 changed');
  });

  it('one clause per kind, singular or plural; a 0 clause is dropped', () => {
    const s = summaryOf(
      [
        change('1', 'moved', { objectIds: ['w1'] }),
        change('2', 'added', { objectIds: ['w1', 'w2'] }),
        change('3', 'removed'),
      ],
      (id) => objects.get(id),
    );
    expect(s.markups).toBe(0);
    expect(s.kinds).toEqual([{ kind: 'wall', count: 2 }]);
    expect(t('office.reference.diff_touch_wall', { count: 2 })).toBe('2 touch walls');
    expect(t('office.reference.diff_touch_wall', { count: 1 })).toBe('1 touches a wall');
  });
});

describe('EZD-909b change rows (Settled "Change rows and sort")', () => {
  it('the fixture pair reads as the Settled patterns, with the board marks', () => {
    expect(rowParts(MOVED, null, t)).toEqual({ mark: '~', text: 'LWPOLYLINE moved 6" east' });
    expect(rowParts(ADDED, null, t)).toEqual({ mark: '+', text: 'LINE added on A-GLAZ' });
    expect(rowParts(REMOVED, null, t)).toEqual({ mark: '−', text: 'LAV removed from A-FURN' });
    expect(rowParts(DIM, null, t)).toEqual({
      mark: '~',
      text: `DIMENSION changed: 15'-6", was 15'-0"`,
    });
  });

  it('the board row: a 2" move north', () => {
    expect(
      rowParts(
        change('x', 'moved', { label: 'WALL', distance: 2, direction: { x: 0, y: 1 } }),
        null,
        t,
      ).text,
    ).toBe('WALL moved 2" north');
  });

  it('the direction is named on the plan: the alignment turns it (plan +y is north)', () => {
    const turned = {
      method: 'one_point' as const,
      offset_x: 0,
      offset_y: 0,
      rotation_deg: 90,
      residual_in: 0,
    };
    expect(rowParts(MOVED, turned, t).text).toBe('LWPOLYLINE moved 6" north');
    expect(directionOf({ x: -1, y: 0 })).toBe('west');
    expect(directionOf({ x: 0, y: -1 })).toBe('south');
    expect(directionOf({ x: 1, y: 1 })).toBe('northeast');
    expect(directionOf({ x: 1, y: -1 })).toBe('southeast');
    // Each word is 45° wide: 22° is still east, 23° is northeast.
    const at = (deg: number) => ({
      x: Math.cos((deg * Math.PI) / 180),
      y: Math.sin((deg * Math.PI) / 180),
    });
    expect(directionOf(at(22))).toBe('east');
    expect(directionOf(at(23))).toBe('northeast');
  });

  it('affected rows first; other text and dim rows fold behind Show more', () => {
    const { shown, folded } = rowsOf([ADDED, DIM, REMOVED, MOVED]);
    expect(shown.map((c) => c.id)).toEqual(['m', 'a', 'r']);
    expect(folded.map((c) => c.id)).toEqual(['d']);
    expect(t('office.reference.diff_more', { count: 1 })).toBe('Show 1 more (text and dims)');
    // A text or dim row that touches a markup is shown, first.
    const touched = { ...DIM, markupIds: ['k1'] };
    expect(rowsOf([ADDED, touched]).shown.map((c) => c.id)).toEqual(['d', 'a']);
  });

  it('row tags name the object by kind and number, a room by name', () => {
    expect(objectTag({ type: 'wall', data: { attributes: { number: 3 } } }, t)).toBe('Wall 3');
    expect(objectTag({ type: 'cabinet_run', data: { attributes: {} } }, t)).toBe('Cabinet');
    expect(objectTag({ type: 'room', data: { attributes: { name: 'Kitchen' } } }, t)).toBe(
      'Kitchen',
    );
    expect(objectTag(null, t)).toBe('Object');
    expect(t('office.reference.diff_markup', { number: 1 })).toBe('Markup 1');
  });
});

describe('EZD-909b canvas tags and chip (Settled "Canvas tags and chip")', () => {
  it('tags read as the board', () => {
    expect(tagText(change('x', 'moved', { distance: 2 }), t)).toBe('MOVED 2"');
    expect(tagText(MOVED, t)).toBe('MOVED 6"');
    expect(tagText(change('w', 'added', { label: 'W4' }), t)).toBe('+ W4 ADDED');
    expect(tagText(REMOVED, t)).toBe('− LAV');
    expect(t('office.reference.diff_chip', { rev: 'C' })).toBe('Show Arch rev C changes');
  });

  it('a tag sits at the middle of the new geometry, else the old; the zoom box covers both', () => {
    expect(tagAt(MOVED)).toEqual({ x: 66, y: 2 });
    expect(tagAt(REMOVED)).toEqual({ x: 50, y: 50 });
    expect(changeBox(MOVED)).toEqual([0, 0, 126, 4]);
  });

  it('the chip starts on (Q-0703: shown by default)', () => {
    const store = createDiffStore();
    expect(store.get().tags).toBe(true);
    let heard = 0;
    store.subscribe(() => heard++);
    store.set({ tags: false });
    expect(store.get().tags).toBe(false);
    expect(heard).toBe(1);
  });
});

describe('EZD-909b reading the route', () => {
  it('a row built before EZD-909b (no label, no boxes) still reads, with no tag place', () => {
    const c = changeOf({
      id: '1',
      kind: 'moved',
      space: 0,
      layer: 'A-WALL',
      type: 'LINE',
      distance: 6,
      direction: { x: 1, y: 0 },
    });
    expect(c).not.toBeNull();
    expect(c!.label).toBeNull();
    expect(tagAt(c!)).toBeNull();
    expect(rowParts(c!, null, t).text).toBe('LINE moved 6" east');
  });

  it('a body that is not a diff reads as none; bad changes are dropped', () => {
    expect(diffReadOf({ diff: null })).toBeNull();
    expect(diffReadOf({})).toBeNull();
    const read = diffReadOf({
      diff: {
        id: 'x',
        status: 'ready',
        changes: [{ id: '1' }, MOVED],
        jobId: null,
        toleranceSet: true,
      },
    });
    expect(read!.changes.map((c) => c.id)).toEqual(['m']);
  });
});
