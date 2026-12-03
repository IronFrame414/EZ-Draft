// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; S13 Validation "Numbering: ...
// Rev 0 at permit issue; changes after that are gathered and numbered Rev 1, 2..."; Q-0200 "clouds can also be added or
// removed by hand"; board S13Sheets "Δ1"; vault/build/assumptions/EZD-718.md Settled "Which objects count as changed",
// "Which clouds a sheet shows", "Clouds added or removed by hand"). Expected paper places are worked by hand from the
// sheet drawing's rule (packages/geometry drawing/sheet-svg.ts: the drawing's centre at the area's centre, model y up to
// paper y down, `scale` paper inches per model inch) and the cloud rule (CLOUD_OFFSET_IN off the object, at least
// CLOUD_MIN_SIDE_IN a side).
import { sheetSvg, type DrawingList, type SheetSetData } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import {
  cloudAround,
  cloudedSheets,
  CLOUD_MIN_SIDE_IN,
  CLOUD_OFFSET_IN,
  deltaTriangle,
  drawnObjectBounds,
  hiddenCloudIds,
  hideCloud,
  revisionNoteFor,
  sheetClouds,
  tagOf,
  withRevisionNote,
} from './revision-clouds';
import { defaultViewports } from './viewport';
import { defaultSheetSetData, sheetDrawingArea } from './sheet-set';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const NOTE = 'cccccccc-0000-4000-8000-000000000003';
const CLOUD = 'dddddddd-0000-4000-8000-000000000004';
const FLOOR = 'eeeeeeee-0000-4000-8000-000000000005';

// Two 10' walls, 5' apart: A along y = 0, B along y = 60 (model inches).
const list: DrawingList = {
  level: FLOOR,
  omitted: [],
  items: [
    {
      kind: 'line',
      layer: 'new',
      objectId: A,
      role: 'cut',
      from: { x: 0, y: 0 },
      to: { x: 120, y: 0 },
    },
    {
      kind: 'line',
      layer: 'existing',
      objectId: B,
      role: 'cut',
      from: { x: 0, y: 60 },
      to: { x: 120, y: 60 },
    },
  ],
};

describe('EZD-718 automatic clouds from the sheet drawing', () => {
  it('finds each object on the paper from the drawing markup', () => {
    // Area 20 x 10 at (1, 1): centre (11, 6); quarter inch scale 1/48; drawing centre (60, 30).
    const { markup } = sheetSvg(list, {
      scale: 1 / 48,
      area: { x: 1, y: 1, width: 20, height: 10 },
    });
    const found = drawnObjectBounds(markup, [{ x: 1, width: 20 }]);
    const a = found.find((f) => f.id === A)!;
    const b = found.find((f) => f.id === B)!;
    // A: x 11 - 60/48 = 9.75 to 11 + 60/48 = 12.25; y 6 + 30/48 = 6.625.
    expect(a.rect.x0).toBeCloseTo(9.75, 5);
    expect(a.rect.x1).toBeCloseTo(12.25, 5);
    expect(a.rect.y0).toBeCloseTo(6.625, 5);
    expect(a.rect.y1).toBeCloseTo(6.625, 5);
    // B: y 6 - 30/48 = 5.375.
    expect(b.rect.y0).toBeCloseTo(5.375, 5);
    expect(a.column).toBe(0);
  });

  it('keeps one entry per viewport column an object is drawn in', () => {
    const left = sheetSvg(list, {
      scale: 1 / 48,
      area: { x: 0, y: 0, width: 10, height: 10 },
    }).markup;
    const right = sheetSvg(list, {
      scale: 1 / 48,
      area: { x: 10, y: 0, width: 10, height: 10 },
    }).markup;
    const found = drawnObjectBounds(left + right, [
      { x: 0, width: 10 },
      { x: 10, width: 10 },
    ]);
    expect(found.filter((f) => f.id === A).map((f) => f.column)).toEqual([0, 1]);
  });

  it('a cloud stands CLOUD_OFFSET_IN off the object and is at least CLOUD_MIN_SIDE_IN a side', () => {
    expect(CLOUD_OFFSET_IN).toBe(0.25);
    expect(CLOUD_MIN_SIDE_IN).toBe(0.75);
    // A 2.5" long line: 3" wide; no height, so 0.75" high.
    expect(cloudAround({ x0: 9.75, y0: 6.625, x1: 12.25, y1: 6.625 })).toEqual([
      { x: 9.5, y: 6.25 },
      { x: 12.5, y: 6.25 },
      { x: 12.5, y: 7 },
      { x: 9.5, y: 7 },
    ]);
    expect(tagOf(cloudAround({ x0: 9.75, y0: 6.625, x1: 12.25, y1: 6.625 }))).toEqual({
      x: 12.5,
      y: 6.25,
    });
  });

  it('the delta tag is an equilateral triangle, point up on the paper', () => {
    const [top, right, left] = deltaTriangle({ x: 0, y: 0 }, 0.375);
    expect(top.y).toBeLessThan(right.y);
    expect(right.y).toBeCloseTo(left.y, 9);
    expect(Math.hypot(right.x - left.x, right.y - left.y)).toBeCloseTo(0.375, 9);
    expect(Math.hypot(top.x - left.x, top.y - left.y)).toBeCloseTo(0.375, 9);
  });

  const area = sheetDrawingArea('24x36');
  const markup = sheetSvg(list, { scale: 1 / 48, area }).markup;
  const note = {
    id: NOTE,
    sheet: 'A3.0',
    kind: 'text' as const,
    at: { x: 3, y: 3 },
    text: 'Verify',
  };
  const manual = {
    id: CLOUD,
    sheet: 'A3.0',
    kind: 'cloud' as const,
    boundary: [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ],
  };

  it('clouds exactly the changed objects and notes, with the draft number; none before Rev 0', () => {
    const base = {
      markup,
      size: '24x36' as const,
      viewportCount: 1,
      annotations: [note],
      hidden: new Set<string>(),
    };
    const clouds = sheetClouds({ ...base, draft: [A, NOTE], rev: 1 });
    expect(clouds.map((c) => [c.id, c.source, c.rev])).toEqual([
      [A, 'auto', 1],
      [NOTE, 'auto', 1],
    ]);
    expect(sheetClouds({ ...base, draft: [A, NOTE], rev: null })).toEqual([]);
    expect(sheetClouds({ ...base, draft: [], rev: 1 })).toEqual([]);
  });

  it('a cloud removed by hand is hidden for its revision only', () => {
    const data: SheetSetData = { ...defaultSheetSetData('permit') };
    const hid = hideCloud(data, 2, A.toUpperCase())!;
    expect(hid.hiddenClouds).toEqual([{ rev: 2, id: A }]);
    expect(hideCloud(hid, 2, A)).toBeNull();
    expect([...hiddenCloudIds(hid, 2)]).toEqual([A]);
    expect([...hiddenCloudIds(hid, 3)]).toEqual([]);
    const base = {
      markup,
      size: '24x36' as const,
      viewportCount: 1,
      annotations: [],
      draft: [A, B],
    };
    expect(
      sheetClouds({ ...base, hidden: hiddenCloudIds(hid, 2), rev: 2 }).map((c) => c.id),
    ).toEqual([B]);
    expect(
      sheetClouds({ ...base, hidden: hiddenCloudIds(hid, 3), rev: 3 }).map((c) => c.id),
    ).toEqual([A, B]);
    // A later revision's hide drops the earlier ones.
    expect(hideCloud(hid, 3, B)!.hiddenClouds).toEqual([{ rev: 3, id: B }]);
  });

  it('a manual cloud shows the revision it was drawn in, or the draft when it carries none', () => {
    const base = {
      markup: null,
      size: '24x36' as const,
      viewportCount: 1,
      draft: [],
      hidden: new Set<string>(),
    };
    expect(sheetClouds({ ...base, annotations: [{ ...manual, rev: 1 }], rev: 3 })[0]).toMatchObject(
      {
        id: CLOUD,
        source: 'manual',
        rev: 1,
      },
    );
    expect(sheetClouds({ ...base, annotations: [manual], rev: 2 })[0]!.rev).toBe(2);
    // Before Rev 0 a manual cloud has no delta.
    expect(sheetClouds({ ...base, annotations: [manual], rev: null })[0]!.rev).toBeNull();
  });
});

describe('EZD-718 which sheets carry a cloud (board S13Sheets "Δ1")', () => {
  const objects = new Map([
    [FLOOR, { type: 'floor', schemaVersion: 1, data: { name: 'First floor', order: 0 } }],
    [A, { type: 'wall', schemaVersion: 1, data: { level: FLOOR, status: 'new' } }],
    [B, { type: 'wall', schemaVersion: 1, data: { level: FLOOR, status: 'existing' } }],
  ]);
  const base = {
    sheets: ['A1.0', 'A2.0', 'A3.0', 'A4.0'],
    viewportsOf: (s: string) => defaultViewports(s),
    objects,
    lowest: FLOOR,
    annotations: [],
    hidden: new Set<string>(),
    rev: 1,
  };

  it('a new wall is on the proposed plan and elevations; an existing one on every view', () => {
    // A1.0 Existing and A2.0 Demo show existing and demo; A3.0 Proposed shows existing and new (lib/sheets/viewport.ts).
    expect(cloudedSheets({ ...base, draft: [A] })).toEqual(['A3.0', 'A4.0']);
    expect(cloudedSheets({ ...base, draft: [B] })).toEqual(['A1.0', 'A2.0', 'A3.0', 'A4.0']);
  });

  it('a changed note marks its own sheet; hidden clouds and Rev 0 mark none', () => {
    const n = {
      ...{ id: NOTE, sheet: 'A2.0', kind: 'text' as const, at: { x: 1, y: 1 }, text: 'x' },
    };
    expect(cloudedSheets({ ...base, annotations: [n], draft: [NOTE] })).toEqual(['A2.0']);
    expect(cloudedSheets({ ...base, draft: [A], hidden: new Set([A]) })).toEqual([]);
    expect(cloudedSheets({ ...base, draft: [A], rev: null })).toEqual([]);
  });
});

describe('EZD-718 the draft row note (S13 Controls "Note line under draft rev")', () => {
  it('is kept for its revision number; an empty note removes it', () => {
    const data: SheetSetData = { ...defaultSheetSetData('permit') };
    const noted = withRevisionNote(data, 1, '  Moved the sink wall ')!;
    expect(noted.revisionNote).toEqual({ rev: 1, text: 'Moved the sink wall' });
    expect(revisionNoteFor(noted, 1)).toBe('Moved the sink wall');
    expect(revisionNoteFor(noted, 2)).toBe('');
    expect(withRevisionNote(noted, 1, 'Moved the sink wall')).toBeNull();
    expect(withRevisionNote(noted, 1, '')!.revisionNote).toBeUndefined();
  });
});
