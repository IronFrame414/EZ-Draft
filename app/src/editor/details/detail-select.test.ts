// EZD-2115 (AC-EZD-2115-1, -2; S10 Controls Canvas click "Selects the smallest object; repeat clicks cycle outward",
// Canvas drag "Moves selection; attached leaders follow", Keynote bubble click "Selects the keynote", Keyboard Delete;
// geometry Settled "Keynotes number 1…n and renumber after a delete"). Worked by hand on a 1 1/2" = 1'-0" detail, where
// a 1/8" label is 1/8 × 12 ÷ 1.5 = 1" tall in detail inches, so a keynote bubble has a 1" radius:
// - text "SEALANT" at (40, 10); a leader from (1.5, 2) on stud 1 to (8, 10); a dimension from (0, -5) to (16, -5);
// - keynote 1's bubble at (20, 20) on a leader from stud 2 at (17.5, 2); keynote 2's at (25, 30) from (30, 10) on the
//   cleat; keynote 3's at (10, 40) on a free leader from (5, 30).
import { describe, expect, it } from 'vitest';
import { newDetailData, type DetailData, type DetailShape } from '@ezdraft/geometry';
import {
  annotationsAt,
  deleteSelection,
  kindOf,
  moveSelection,
  pickAt,
  selectionOutline,
  shiftPickAt,
} from './detail-select';
import { detailEdit } from './detail-model';

const L = '00000000-0000-4000-8000-0000000000aa';
const LOCKED = '00000000-0000-4000-8000-0000000000ab';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (x: number, y: number) => ({ x, y });
const rect = (n: number, a: [number, number], b: [number, number]): DetailShape => ({
  id: id(n),
  role: 'cut',
  layer: L,
  kind: 'rectangle',
  a: P(...a),
  b: P(...b),
});
const STUD1 = id(1);
const STUD2 = id(2);
const CLEAT = id(3);
const TEXT = id(20);
const LEADER = id(21);
const DIM = id(22);
const K1 = id(31);
const K2 = id(32);
const K3 = id(33);
const KL1 = id(41);
const KL2 = id(42);
const KL3 = id(43);
const REF_TEXT = id(50);
const leader = (
  lid: string,
  points: { x: number; y: number }[],
  attachedTo: string | null,
  keynoteId: string | null,
  text = '',
) => ({ id: lid, points, attachedTo, text, partId: null, keynoteId, layer: L });

function detail(): DetailData {
  const base = newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  });
  return {
    ...base,
    layers: [
      ...base.layers,
      { id: LOCKED, name: 'Architect reference', visible: true, locked: true },
    ],
    shapes: [
      rect(1, [0, 0], [1.5, 3.5]),
      rect(2, [16, 0], [17.5, 3.5]),
      rect(3, [30, 0], [30.5, 48]),
    ],
    texts: [
      { id: TEXT, position: P(40, 10), text: 'SEALANT', paperSize: '3/32', layer: L },
      { id: REF_TEXT, position: P(60, 10), text: 'BY OTHERS', paperSize: '3/32', layer: LOCKED },
    ],
    dimensions: [
      {
        id: DIM,
        kind: 'linear',
        points: [P(0, -5), P(16, -5)],
        offset: 0,
        override: null,
        layer: L,
      },
    ],
    keynotes: [
      { id: K1, number: 1, text: 'Steel angle', bubble: P(20, 20) },
      { id: K2, number: 2, text: 'Cleat', bubble: P(25, 30) },
      { id: K3, number: 3, text: 'Sealant joint', bubble: P(10, 40) },
    ],
    leaders: [
      leader(LEADER, [P(1.5, 2), P(8, 10)], STUD1, null, 'Blocking'),
      leader(KL1, [P(17.5, 2), P(20, 20)], STUD2, K1),
      leader(KL2, [P(30, 10), P(25, 30)], CLEAT, K2),
      leader(KL3, [P(5, 30), P(10, 40)], null, K3),
    ],
  };
}

const TOL = 0.1;

describe('EZD-2115 pick: a click selects a text, leader, dimension or keynote bubble', () => {
  it('a click on each annotation picks it', () => {
    const d = detail();
    expect(pickAt(d, P(40, 10), TOL, [])).toBe(TEXT);
    // Halfway along the leader from (1.5, 2) to (8, 10).
    expect(pickAt(d, P(4.75, 6), TOL, [])).toBe(LEADER);
    expect(pickAt(d, P(8, -5), TOL, [])).toBe(DIM);
    // Inside keynote 1's 1" bubble, off its leader.
    expect(pickAt(d, P(20.6, 19.4), TOL, [])).toBe(K1);
    expect(kindOf(d, K1)).toBe('keynote');
  });

  it('a click on the bubble picks the keynote first; repeat clicks cycle to its leader and back', () => {
    const d = detail();
    expect(pickAt(d, P(20, 20), TOL, [])).toBe(K1);
    expect(pickAt(d, P(20, 20), TOL, [K1])).toBe(KL1);
    expect(pickAt(d, P(20, 20), TOL, [KL1])).toBe(K1);
  });

  it('on a leader end on a stud, the leader comes first, then the stud, then back', () => {
    const d = detail();
    expect(pickAt(d, P(1.5, 2), TOL, [])).toBe(LEADER);
    expect(pickAt(d, P(1.5, 2), TOL, [LEADER])).toBe(STUD1);
    expect(pickAt(d, P(1.5, 2), TOL, [STUD1])).toBe(LEADER);
  });

  it('text on a locked layer is not picked; empty space picks nothing', () => {
    const d = detail();
    expect(annotationsAt(d, P(60, 10), TOL)).toEqual([]);
    expect(pickAt(d, P(60, 10), TOL, [])).toBeNull();
    expect(pickAt(d, P(-20, -20), TOL, [])).toBeNull();
  });

  it('a hidden layer hides its annotations from the click', () => {
    const d = detail();
    const hidden = {
      ...d,
      layers: d.layers.map((l) => (l.id === L ? { ...l, visible: false } : l)),
    };
    expect(pickAt(hidden, P(40, 10), TOL, [])).toBeNull();
    expect(pickAt(hidden, P(20, 20), TOL, [])).toBeNull();
  });

  it('Shift+click adds an annotation to the selection and takes it out again', () => {
    const d = detail();
    expect(shiftPickAt(d, P(40, 10), TOL, [STUD1])).toEqual([STUD1, TEXT]);
    expect(shiftPickAt(d, P(40, 10), TOL, [STUD1, TEXT])).toEqual([STUD1]);
  });

  it('a selected keynote shows its 1" bubble as the selection outline', () => {
    const out = selectionOutline(detail(), [K1]);
    expect(out).toEqual([
      expect.objectContaining({ kind: 'circle', center: P(20, 20), radius: 1 }),
    ]);
  });
});

describe('EZD-2115 move: a drag moves the selected annotation; attached leaders follow', () => {
  it('a text moves by the drag', () => {
    const next = moveSelection(detail(), [TEXT], 2, -1)!;
    expect(next.texts.find((t) => t.id === TEXT)!.position).toEqual(P(42, 9));
    expect(next.texts.find((t) => t.id === REF_TEXT)!.position).toEqual(P(60, 10));
  });

  it('a dimension moves all its points', () => {
    const next = moveSelection(detail(), [DIM], 0, -2)!;
    expect(next.dimensions[0]!.points).toEqual([P(0, -7), P(16, -7)]);
  });

  it('a keynote moves its bubble and its leader label end follows; the arrow end stays on the stud', () => {
    const next = moveSelection(detail(), [K1], 3, 1)!;
    expect(next.keynotes.find((k) => k.id === K1)!.bubble).toEqual(P(23, 21));
    expect(next.leaders.find((l) => l.id === KL1)!.points).toEqual([P(17.5, 2), P(23, 21)]);
    expect(next.leaders.find((l) => l.id === KL1)!.attachedTo).toBe(STUD2);
  });

  it('a moved stud carries the arrow end of the leader attached to it', () => {
    const next = moveSelection(detail(), [STUD1], 2, 0)!;
    expect(next.leaders.find((l) => l.id === LEADER)!.points).toEqual([P(3.5, 2), P(8, 10)]);
  });

  it('a leader moved alone moves whole and is a free arrow; moved with its stud it stays on it, moved once', () => {
    const alone = moveSelection(detail(), [LEADER], 1, 1)!;
    expect(alone.leaders.find((l) => l.id === LEADER)).toMatchObject({
      points: [P(2.5, 3), P(9, 11)],
      attachedTo: null,
    });
    const both = moveSelection(detail(), [STUD1, LEADER], 1, 1)!;
    expect(both.leaders.find((l) => l.id === LEADER)).toMatchObject({
      points: [P(2.5, 3), P(9, 11)],
      attachedTo: STUD1,
    });
  });

  // 41.05 is 656.8 sixteenths: the nearest grain point is 657/16 = 41 1/16.
  it('moves land on the 1/16" grain and the moved detail still saves', () => {
    const next = moveSelection(detail(), [TEXT], 1.05, 0)!;
    expect(next.texts.find((t) => t.id === TEXT)!.position).toEqual(P(41.0625, 10));
    expect(detailEdit(id(99), next)).not.toBeNull();
  });

  it('every keynote leader still ends on its bubble, whichever of the keynote and its leader moves', () => {
    for (const ids of [[K1], [KL1], [K1, KL1]]) {
      const next = moveSelection(detail(), ids, 3, 1)!;
      for (const k of next.keynotes)
        for (const l of next.leaders.filter((x) => x.keynoteId === k.id))
          expect(l.points[l.points.length - 1]).toEqual(k.bubble);
      expect(next.keynotes.find((k) => k.id === K1)!.bubble).toEqual(P(23, 21));
    }
  });

  it('nothing selected that moves gives no edit', () => {
    expect(moveSelection(detail(), [], 1, 1)).toBeNull();
    expect(moveSelection(detail(), [id(98)], 1, 1)).toBeNull();
  });
});

describe('EZD-2115 delete: Delete removes the selection; keynotes renumber', () => {
  it('deleting keynote 2 renumbers keynote 3 to 2 and takes its leader', () => {
    const next = deleteSelection(detail(), [K2])!;
    expect(next.keynotes.map((k) => [k.id, k.number, k.text])).toEqual([
      [K1, 1, 'Steel angle'],
      [K3, 2, 'Sealant joint'],
    ]);
    expect(next.leaders.map((l) => l.id)).toEqual([LEADER, KL1, KL3]);
    expect(detailEdit(id(99), next)).not.toBeNull();
  });

  it('a text, a dimension and a leader go together', () => {
    const next = deleteSelection(detail(), [TEXT, DIM, LEADER])!;
    expect(next.texts.map((t) => t.id)).toEqual([REF_TEXT]);
    expect(next.dimensions).toEqual([]);
    expect(next.leaders.map((l) => l.id)).toEqual([KL1, KL2, KL3]);
    expect(next.shapes).toHaveLength(3);
  });

  it('deleting the only leader to a keynote bubble keeps the row and drops the bubble', () => {
    const next = deleteSelection(detail(), [KL3])!;
    expect(next.keynotes.find((k) => k.id === K3)).toEqual({
      id: K3,
      number: 3,
      text: 'Sealant joint',
      bubble: null,
    });
  });

  it('a deleted stud frees the leader attached to it', () => {
    const next = deleteSelection(detail(), [STUD1])!;
    expect(next.shapes.map((s) => s.id)).toEqual([STUD2, CLEAT]);
    expect(next.leaders.find((l) => l.id === LEADER)!.attachedTo).toBeNull();
  });

  it('nothing in the detail selected gives no edit', () => {
    expect(deleteSelection(detail(), [])).toBeNull();
    expect(deleteSelection(detail(), [id(98)])).toBeNull();
  });
});
