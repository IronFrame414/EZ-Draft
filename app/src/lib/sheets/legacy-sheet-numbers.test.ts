// EZD-3075b (AC-EZD-3075b-1; spec "Sheets and export" changed by audit decision 2; ticket record: "Today's default set
// is A0.0 Cover, A1.0 Existing, A2.0 Demo, A3.0 Proposed, A4.0 Elevations, A5.0 Details, A6.0 RCP, E1.0, E2.0, R1.0
// ... plus P, M and A7.0 sheets"; "A-1 draws today's Existing view, A-2 today's Proposed view and D-1 today's Demo
// view"; vault/build/assumptions/EZD-3075a.md rows for A-6, M-1, A-8 / A-9 and the continuation sheets): a sheet set
// saved with the old numbers opens with the new ones and keeps its viewports, notes and revision clouds on the
// matching sheets. Expected numbers are the ticket's old → new list, not the code's output.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  newDetailData,
  newSheetNumber,
  parseStoredObject,
  withNewSheetNumbers,
  type SheetSetData,
} from '@ezdraft/geometry';

const OLD_TO_NEW: readonly [string, string][] = [
  ['A0.0', 'A-0'],
  ['A1.0', 'A-1'],
  ['A2.0', 'D-1'],
  ['A3.0', 'A-2'],
  ['A4.0', 'A-3'],
  ['A5.0', 'A-4'],
  ['A6.0', 'A-6'],
  ['A7.0', 'A-5'],
  ['A8.0', 'A-8'],
  ['A9.0', 'A-9'],
  ['E1.0', 'E-1'],
  ['E2.0', 'E-2'],
  ['E3.0', 'E-3'],
  ['P1.0', 'P-1'],
  ['P2.0', 'P-2'],
  ['M1.0', 'M-1'],
  ['M3.0', 'M-3'],
  ['R1.0', 'R-1'],
  // Floor copies and continuation sheets keep their point.
  ['A1.1', 'A-1.1'],
  ['A2.1', 'D-1.1'],
  ['A3.2', 'A-2.2'],
  ['A4.1', 'A-3.1'],
  ['A5.1', 'A-4.1'],
  ['A6.1', 'A-6.1'],
  ['A7.1', 'A-5.1'],
  ['R1.1', 'R-1.1'],
];

const SET = '11111111-1111-4111-8111-111111111111';
const FLOOR_2 = '22222222-2222-4222-8222-222222222222';
const vp = (id: string, sheet: string, view: 'existing' | 'demo' | 'proposed', level: string | null = null) => ({
  id: `aaaaaaaa-0000-4000-8000-00000000000${id}`,
  sheet,
  kind: 'plan' as const,
  level,
  view,
  scale: '1/4' as const,
});
const note = (n: string) => `bbbbbbbb-0000-4000-8000-00000000000${n}`;

// A permit set as it was saved before the renumbering.
const oldSet = (): SheetSetData => ({
  kind: 'permit',
  sheetIds: [],
  size: '24x36',
  keyPlacement: 'every_sheet',
  submittalProfileId: null,
  lastIssuedVersionId: null,
  viewports: [
    vp('1', 'A1.0', 'existing'),
    vp('2', 'A2.0', 'demo'),
    vp('3', 'A3.0', 'proposed'),
    vp('4', 'A3.1', 'proposed', FLOOR_2),
    vp('5', 'E2.0', 'proposed', FLOOR_2),
  ],
  viewportSheets: ['A1.0', 'A2.0', 'A3.0', 'A3.1', 'E2.0', 'A5.0'],
  annotations: [
    { id: note('1'), sheet: 'A3.0', kind: 'text', at: { x: 2, y: 3 }, text: 'Verify in field' },
    { id: note('2'), sheet: 'A2.0', kind: 'keynote', at: { x: 4, y: 5 }, number: 1, text: 'Remove wall' },
    {
      id: note('3'),
      sheet: 'A3.0',
      kind: 'callout',
      at: { x: 6, y: 7 },
      callout: 'detail',
      label: '1',
      target: 'A5.0',
    },
    {
      id: note('4'),
      sheet: 'E1.0',
      kind: 'cloud',
      boundary: [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: 2 },
      ],
      rev: 1,
    },
  ],
  hiddenClouds: [{ rev: 1, id: note('9') }],
  revisionNote: { rev: 1, text: 'Moved the range' },
});

describe('EZD-3075b old sheet numbers', () => {
  it('reads each old number as its new one', () => {
    for (const [old, now] of OLD_TO_NEW) expect([old, newSheetNumber(old)]).toEqual([old, now]);
  });

  it('leaves the new numbers, custom numbers and anything that is not an old number as they are', () => {
    for (const n of ['A-0', 'A-1', 'A-1.1', 'D-1', 'D-1.1', 'E-2', 'P-2', 'K-1', 'K-2', 'X-1', 'R-1.1', 'A-4.1'])
      expect(newSheetNumber(n)).toBe(n);
    for (const n of ['A10.0', 'E0.0', 'E1.1', 'S1.0', 'A1', 'Cover', 'A1.0x']) expect(newSheetNumber(n)).toBe(n);
  });

  it('is the same when applied twice', () => {
    for (const [old] of OLD_TO_NEW) expect(newSheetNumber(newSheetNumber(old))).toBe(newSheetNumber(old));
  });

  it('a set saved with the old numbers keeps its viewports, notes and clouds on the matching sheets', () => {
    const set = withNewSheetNumbers(oldSet());
    // A2.0 Demo is D-1 and A3.0 Proposed is A-2: each viewport keeps its view on its sheet's new number.
    expect(set.viewports?.map((v) => [v.sheet, v.view, v.level])).toEqual([
      ['A-1', 'existing', null],
      ['D-1', 'demo', null],
      ['A-2', 'proposed', null],
      ['A-2.1', 'proposed', FLOOR_2],
      ['E-2', 'proposed', FLOOR_2],
    ]);
    expect(set.viewportSheets).toEqual(['A-1', 'D-1', 'A-2', 'A-2.1', 'E-2', 'A-4']);
    expect(set.annotations?.map((a) => [a.id, a.kind, a.sheet])).toEqual([
      [note('1'), 'text', 'A-2'],
      [note('2'), 'keynote', 'D-1'],
      [note('3'), 'callout', 'A-2'],
      [note('4'), 'cloud', 'E-1'],
    ]);
    const callout = set.annotations?.find((a) => a.kind === 'callout');
    expect(callout?.kind === 'callout' ? callout.target : null).toBe('A-4');
    // Everything else the set holds is kept as it was.
    const before = oldSet();
    expect(set.annotations?.[0]).toEqual({ ...before.annotations![0], sheet: 'A-2' });
    expect(set.annotations?.[3]).toEqual({ ...before.annotations![3], sheet: 'E-1' });
    expect(set.hiddenClouds).toEqual(before.hiddenClouds);
    expect(set.revisionNote).toEqual(before.revisionNote);
    expect([set.kind, set.size, set.keyPlacement]).toEqual(['permit', '24x36', 'every_sheet']);
  });

  it('a set already on the new numbers is returned as it is', () => {
    const once = withNewSheetNumbers(oldSet());
    expect(withNewSheetNumbers(once)).toBe(once);
  });

  it('a set holding both A1.0 and A-1 keeps the sheet once and its keynotes stay one number each', () => {
    const mixed: SheetSetData = {
      ...oldSet(),
      viewportSheets: ['A1.0', 'A-1'],
      annotations: [
        { id: note('5'), sheet: 'A-1', kind: 'keynote', at: { x: 1, y: 1 }, number: 1, text: 'New' },
        { id: note('6'), sheet: 'A1.0', kind: 'keynote', at: { x: 2, y: 2 }, number: 1, text: 'Old' },
      ],
    };
    const set = withNewSheetNumbers(mixed);
    expect(set.viewportSheets).toEqual(['A-1']);
    expect(set.annotations?.map((a) => (a.kind === 'keynote' ? [a.sheet, a.number, a.text] : null))).toEqual([
      ['A-1', 1, 'New'],
      ['A-1', 2, 'Old'],
    ]);
  });

  it('a stored sheet_set read through parseStoredObject comes back on the new numbers', () => {
    const r = parseStoredObject({ id: SET, type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data: oldSet() });
    expect(r.ok).toBe(true);
    if (!r.ok || r.object.type !== 'sheet_set') return;
    expect(r.object.data.viewports?.map((v) => v.sheet)).toEqual(['A-1', 'D-1', 'A-2', 'A-2.1', 'E-2']);
    expect(r.object.data.annotations?.map((a) => a.sheet)).toEqual(['A-2', 'D-1', 'A-2', 'E-1']);
  });

  it('a detail placed on A5.1 with the old default sheet A5.0 reads as placed on A-4.1, sheet A-4', () => {
    const data = {
      ...newDetailData({ number: 3, title: 'Shower curb', scale: '1-1/2', start: 'blank', layerId: note('7'), layerName: 'Detail' }),
      sheet: 'A5.0',
      placement: { sheet: 'A5.1', position: { x: 3, y: 4 } },
    };
    const r = parseStoredObject({ id: note('8'), type: 'detail', schema_version: CURRENT_SCHEMA_VERSION, data });
    expect(r.ok).toBe(true);
    if (!r.ok || r.object.type !== 'detail') return;
    expect(r.object.data.sheet).toBe('A-4');
    expect(r.object.data.placement).toEqual({ sheet: 'A-4.1', position: { x: 3, y: 4 } });
  });
});
