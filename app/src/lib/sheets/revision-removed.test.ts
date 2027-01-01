// EZD-718 (vault/build/assumptions/EZD-718.md Settled "Which objects count as changed": "A removed object is clouded
// at its outline in the last sent version"; 09h Revision rules "Changed objects clouded with delta tag
// automatically"): a wall removed after Rev 0 is clouded on the Sheets screen where it stood in the last sent revision,
// with the draft's number, and its sheets carry the Δ. The screen runs the real sheet job (no worker) behind the
// store, with the issue answer stubbed. Expected places are worked by hand: the two walls are 8'-0" (96") apart, so
// at 1/4" = 1'-0" (1/48) their clouds are 2" apart on the paper, one above the other.
// EZD-3089: the sheet's default plan now prints at the largest standard scale that fits; this 12'-0" plan fits at
// 1/2" = 1'-0" (1/24), so the clouds are 4" apart.
import { CURRENT_SCHEMA_VERSION, createWallData, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../outbox/model-api';
import { createSheetRenderer, sheetJobInputs } from '../../lazy/sheets/renderer';
import { createSheetsScreen } from '../../lazy/sheets-screen/sheets-screen-store';
import { runSheetJob } from '../../workers/sheet-job';
import { defaultSheetSet, type SheetSetSummary } from './sheet-set';
import { defaultViewports } from './viewport';

const PROJECT = '00000000-0000-4000-8000-000000000719';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const KEPT = '22222222-2222-4222-8222-222222222222';
const GONE = '33333333-3333-4333-8333-333333333333';
const wallData = (y: number, status: 'existing' | 'new') => {
  const w = createWallData({ start: { x: 0, y }, end: { x: 144, y }, level: FLOOR, status });
  if (!w.ok) throw new Error(w.reason);
  return w.data as unknown as Record<string, unknown>;
};
const floor: ObjectValue = { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } };
const kept: ObjectValue = { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: wallData(0, 'existing') };
// The wall Rev 0 had 8'-0" above the kept one, removed since.
const gone: StoredObject = { id: GONE, type: 'wall', schema_version: CURRENT_SCHEMA_VERSION, data: wallData(96, 'new') };
const REV0 = {
  id: 'r0',
  revNo: 0,
  issuedAt: '2026-09-29T14:00:00Z',
  description: null,
  modelVersionId: 'v0',
  exportJobId: null,
  sentTo: 'department',
  deltaObjectIds: [],
};
const summary = (): SheetSetSummary => ({
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
});
const flush = () => new Promise((r) => setTimeout(r, 0));

async function ready(removed: StoredObject[]) {
  const store = createModelStore({
    objects: new Map<string, ObjectValue>([
      [FLOOR, floor],
      [KEPT, kept],
    ]),
  });
  const answer = { revisions: [REV0], nextRev: 1, canIssue: true, draft: [GONE], versions: [], removed };
  const fetchFn = vi.fn(async (url: string) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (url.endsWith('/sheet-sets')) return json({ sets: [summary()] });
    if (url.endsWith('/issue')) return json(answer);
    return new Response('{}', { status: 404 });
  });
  const screen = createSheetsScreen(PROJECT, fetchFn, {
    loadRenderer: async () => createSheetRenderer((input) => runSheetJob(input)),
  });
  await screen.load();
  screen.setModel(store);
  screen.setShown(true);
  screen.open('A-2');
  for (let i = 0; i < 20; i++) await flush();
  return screen;
}

const centre = (pts: readonly { x: number; y: number }[]) => ({
  x: (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2,
  y: (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2,
});

describe('EZD-718 a removed object is clouded where it was', () => {
  it('clouds the removed wall on the proposed plan with the draft number, 4" above the wall that is left', async () => {
    const screen = await ready([gone]);
    const s = screen.get();
    expect(s.drawing?.markup).toContain(`data-removed="" data-object-id="${GONE}"`);
    expect(s.revision.clouds.map((c) => [c.id, c.source, c.rev])).toEqual([[GONE, 'auto', 1]]);
    // The kept wall as drawn: its own markup elements.
    const keptYs = [...s.drawing!.markup.matchAll(/<line x1="([^"]*)" y1="([^"]*)"[^>]*data-object-id="([^"]*)"/g)]
      .filter((m) => m[3] === KEPT)
      .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    const cloud = centre(s.revision.clouds[0]!.boundary);
    const wall = centre(keptYs);
    expect(wall.y - cloud.y).toBeCloseTo(4, 2);
    // Its cloud is placed only in plain plan viewports, so of the sheets showing a new wall (the proposed plan, the
    // elevations, the electrical plan) only the proposed plan carries the Δ.
    expect(s.revision.sheets).toEqual(['A-2']);
  });

  it('without the removed wall as it was there is nothing to place its cloud by', async () => {
    const screen = await ready([]);
    expect(screen.get().revision.clouds).toEqual([]);
  });

  it('only a plain plan viewport is asked to place removed objects', () => {
    const objects = new Map<string, ObjectValue>([
      [FLOOR, floor],
      [KEPT, kept],
    ]);
    const inputs = sheetJobInputs({
      objects,
      size: '24x36',
      viewports: defaultViewports('A-2'),
      sheet: 'A-2',
      removed: [gone],
    });
    expect(inputs.filter((i) => i.elevation === undefined).every((i) => i.removed?.[0]?.id === GONE)).toBe(true);
    const rcp = sheetJobInputs({
      objects,
      size: '24x36',
      viewports: defaultViewports('A-6'),
      sheet: 'A-6',
      removed: [gone],
    });
    expect(rcp.every((i) => i.removed === undefined)).toBe(true);
  });
});
