// EZD-3085 (2.5D build spec "Sheets and export > Every sheet carries": "Note on sheets with offset symbols: "Symbols at
// the same spot are offset, with a leader to the true location.""; "Stacked symbols on flattened sheets" rules 1 to 4;
// behavior test 6; AC-EZD-3085-1, -2, -4). Expected values: the sample kitchen (packages/geometry/src/fixtures/
// sample-kitchen.ts) puts a switch at 48" and a receptacle at 16" on the west wall at offset 79 3/4"; the wall runs
// south to north along x 0 with the room on its right face, which is the wall's line, so offset s is plan point
// (0, s) and elevation x s (not mirrored). The spec's 10" rule draws the one with the larger id (EZD-3084 tie order) at
// 89 3/4" on E-1 with a leader from (0, 79 3/4"); the elevation keeps both at 79 3/4".
import { describe, expect, it } from 'vitest';
import {
  STACKED_SYMBOLS_NOTE,
  parseStoredObject,
  type DrawingItem,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { elevationFaces, faceDevices } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { electricalViewportDrawingList } from '../../lazy/electrical-sheet';
import { plumbingViewportDrawingList } from '../../lazy/plumbing-sheet';
import { createSheetRenderer, type SheetRenderRequest } from '../../lazy/sheets/renderer';
import type { Objects } from '../../editor/model/patches';
import { runSheetJob, viewportDrawingList } from '../../workers/sheet-job';
import { EC_NOTE_TEXT, ecNoteFor, sheetGeneralNotesFor } from './electrical-kinds';

type Device = Extract<ModelObject, { type: 'device' }>;

function kitchen() {
  const stored = sampleKitchenModel();
  const parsed = stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error('parse');
    return r.object;
  });
  const level = parsed.find((o) => o.type === 'floor')!.id;
  const west = parsed.find(
    (o) => o.type === 'wall' && o.data.geometry.start.x === 0 && o.data.geometry.end.x === 0,
  )!;
  const at79 = (kind: string) =>
    parsed.find(
      (o): o is Device =>
        o.type === 'device' &&
        o.data.attributes.kind === kind &&
        o.data.geometry.host?.kind === 'wall' &&
        o.data.geometry.host.wallId === west.id &&
        o.data.geometry.host.offset === 79.75,
    )!;
  const sw = at79('switch_single');
  const rec = at79('receptacle_duplex');
  const [stays, moves] = sw.id < rec.id ? [sw, rec] : [rec, sw];
  return { stored, parsed, level, west, sw, rec, stays, moves };
}

const objectsMap = (stored: readonly StoredObject[]): Objects =>
  new Map(
    stored.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]),
  );

describe('EZD-3085 stacked symbols on E-1 (behavior test 6)', () => {
  it('AC-EZD-3085-1: the switch and receptacle draw 10" apart with a leader from the moved one to the true place', () => {
    const { stored, level, stays, moves } = kitchen();
    const list = electricalViewportDrawingList(stored, level);
    expect(list.stackedSymbols).toEqual([{ id: moves.id, at: { x: 0, y: 89.75 }, trueAt: { x: 0, y: 79.75 } }]);
    const leader = list.items.filter(
      (i) => i.objectId === moves.id && i.kind === 'line' && i.from.x === 0 && i.to.x === 0 && i.from.y === 79.75,
    );
    expect(leader).toHaveLength(1);
    expect(leader[0]).toMatchObject({ from: { x: 0, y: 79.75 }, to: { x: 0, y: 89.75 } });
    // E-1 prints the electrical layer dark, so the leader is not given the gray pen.
    expect(leader[0]!.pen).toBeUndefined();
    // Every other mark of the moved device is its own drawing 10" up the wall: drawn alone (the other device left
    // out, so nothing moves) and shifted by (0, 10) it is the same.
    const alone = electricalViewportDrawingList(
      stored.filter((o) => o.id !== stays.id),
      level,
    );
    expect(alone.stackedSymbols).toBeUndefined();
    const shift = (i: DrawingItem): DrawingItem => {
      const up = (p: Point) => ({ x: p.x, y: p.y + 10 });
      if (i.kind === 'line') return { ...i, from: up(i.from), to: up(i.to) };
      if (i.kind === 'arc') return { ...i, center: up(i.center) };
      if (i.kind === 'text') return { ...i, at: up(i.at) };
      if (i.kind === 'fill') return { ...i, points: i.points.map(up) };
      return i;
    };
    const marks = list.items.filter((i) => i.objectId === moves.id && !leader.includes(i));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks).toEqual(alone.items.filter((i) => i.objectId === moves.id).map(shift));
    // The device that stays draws at its true place, as it does alone.
    const stayAlone = electricalViewportDrawingList(
      stored.filter((o) => o.id !== moves.id),
      level,
    );
    expect(list.items.filter((i) => i.objectId === stays.id)).toEqual(
      stayAlone.items.filter((i) => i.objectId === stays.id),
    );
  });

  it('AC-EZD-3085-1: the west wall elevation draws both at the true offset, the switch at 48" and the receptacle at 16"', () => {
    const { parsed, level, west, sw, rec } = kitchen();
    const face = elevationFaces(parsed, level).find((f) => f.wallId === west.id)!;
    const centers = new Map(faceDevices(parsed, face).map((d) => [d.objectId, d.center]));
    expect(centers.get(sw.id)).toEqual({ x: 79.75, y: 48 });
    expect(centers.get(rec.id)).toEqual({ x: 79.75, y: 16 });
  });

  it('AC-EZD-3085-4: the stored offsets are unchanged after E-1, P-1, A-1 and A-2 are drawn', () => {
    const { stored, level } = kitchen();
    const before = structuredClone(stored);
    electricalViewportDrawingList(stored, level);
    plumbingViewportDrawingList(stored, level);
    viewportDrawingList(stored, level, undefined, 'existing_layout');
    viewportDrawingList(stored, level, undefined, 'floor_plan');
    expect(stored).toEqual(before);
  });

  it('A-1 and P-1 do not show the two devices, so nothing on them is stacked', () => {
    const { stored, level } = kitchen();
    expect(viewportDrawingList(stored, level, undefined, 'existing_layout').stackedSymbols).toBeUndefined();
    expect(plumbingViewportDrawingList(stored, level).stackedSymbols).toBeUndefined();
  });
});

describe('EZD-3085 the sheet note', () => {
  const text = (lines: ReturnType<typeof sheetGeneralNotesFor>) =>
    (lines ?? []).map((l) => l.list.items.map((i) => (i.kind === 'text' ? i.text : '')).join('')).join(' ');
  const count = (hay: string, needle: string) => hay.split(needle).length - 1;

  it('AC-EZD-3085-2: a sheet with a moved symbol carries the note once, after the EC note on an electrical sheet', () => {
    const e1 = text(sheetGeneralNotesFor('E-1', '24x36', true));
    expect(count(e1, STACKED_SYMBOLS_NOTE)).toBe(1);
    expect(e1.indexOf(EC_NOTE_TEXT)).toBeLessThan(e1.indexOf(STACKED_SYMBOLS_NOTE));
    expect(count(text(sheetGeneralNotesFor('P-1', '24x36', true)), STACKED_SYMBOLS_NOTE)).toBe(1);
  });

  it('AC-EZD-3085-2: a sheet with no moved symbol does not print it', () => {
    expect(text(sheetGeneralNotesFor('E-1', '24x36', false))).not.toContain(STACKED_SYMBOLS_NOTE);
    expect(sheetGeneralNotesFor('A-1', '24x36', false)).toBeNull();
    // The EC note alone is unchanged.
    expect(sheetGeneralNotesFor('E-1', '24x36', false)).toEqual(ecNoteFor('E-1', '24x36'));
  });

  const request = (sheet: string): SheetRenderRequest => {
    const { stored, level } = kitchen();
    return {
      objects: objectsMap(stored),
      size: '24x36',
      sheet,
      viewports: [{ kind: 'plan', level, view: 'proposed', scale: '1/4' }],
    };
  };
  const lines = (sheet: string, stacked: boolean) =>
    (sheetGeneralNotesFor(sheet, '24x36', stacked) ?? []).map((l) =>
      l.list.items.map((i) => (i.kind === 'text' ? i.text : '')).join(''),
    );

  it('AC-EZD-3085-2: the E-1 preview prints the note once', async () => {
    const svg = await createSheetRenderer((input) => runSheetJob(input)).render(request('E-1'));
    const markup = svg?.markup ?? '';
    const noteLines = lines('E-1', true).filter((l) => !lines('E-1', false).includes(l));
    expect(noteLines.length).toBeGreaterThan(0);
    for (const l of noteLines) expect(count(markup, `>${l}</text>`)).toBe(1);
    expect(count(markup, `>${lines('E-1', false)[1]}</text>`)).toBe(1);
  });

  it('AC-EZD-3085-2: the A-1 preview, with no moved symbol, does not print it', async () => {
    const svg = await createSheetRenderer((input) => runSheetJob(input)).render(request('A-1'));
    const noteLines = lines('A-1', true).slice(1);
    for (const l of noteLines) expect(svg?.markup ?? '').not.toContain(`>${l}</text>`);
  });
});

describe('EZD-3085 D-1 draws no device symbols, so nothing on it is stacked', () => {
  it('a Demo switch and a Demo receptacle at one wall offset give D-1 no stackedSymbols, no leader and no note', async () => {
    const { stored, level, sw, rec } = kitchen();
    const demo = stored.map((o) =>
      o.id === sw.id || o.id === rec.id ? { ...o, data: { ...(o.data as object), status: 'demo' } } : o,
    );
    const list = viewportDrawingList(demo, level, undefined, 'demolition');
    expect(list.stackedSymbols).toBeUndefined();
    expect(list.items.filter((i) => i.objectId === sw.id || i.objectId === rec.id)).toEqual([]);
    const svg = await createSheetRenderer((input) => runSheetJob(input)).render({
      objects: objectsMap(demo),
      size: '24x36',
      sheet: 'D-1',
      viewports: [{ kind: 'plan', level, view: 'demo', scale: '1/4' }],
    });
    for (const l of (sheetGeneralNotesFor('D-1', '24x36', true) ?? []).slice(1).map((x) =>
      x.list.items.map((i) => (i.kind === 'text' ? i.text : '')).join(''),
    ))
      expect(svg?.markup ?? '').not.toContain(`>${l}</text>`);
  });
});
