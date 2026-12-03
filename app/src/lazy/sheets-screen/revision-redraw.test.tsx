// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; EZD-1975 AC-1 AC-2 "a save that
// changes nothing drawn draws nothing"): the draft is read again after each save that lands while Sheets is shown and
// on each re-show. A read whose removed objects are the ones already drawn must not draw the sheet again; a read whose
// removed objects changed draws it once more (their clouds stand where the objects were).
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import type { SheetRenderer } from '../sheets';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000718';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const WALL = '22222222-2222-4222-8222-222222222222';
const GONE = '44444444-4444-4444-8444-444444444444';
const summary = (): SheetSetSummary => ({
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
});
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
// A removed wall as the issue answer carries it: its stored row in the last sent version.
const goneWall = () => ({
  id: GONE,
  type: 'wall',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: { level: FLOOR, status: 'existing' },
});

const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush();
};

async function shownScreen(first: unknown[]) {
  let removed: unknown[] = first;
  const store = createModelStore({
    objects: new Map<string, ObjectValue>([
      [FLOOR, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } }],
      [WALL, { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: { level: FLOOR, status: 'new' } }],
    ]),
  });
  const render = vi.fn<SheetRenderer['render']>(async () => ({ markup: '<svg></svg>', shown: [] }));
  const renderer: SheetRenderer = { render, dispose: vi.fn() };
  const fetchFn = vi.fn(async (url: string) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (url.endsWith('/sheet-sets')) return json({ sets: [summary()] });
    // A new answer (new arrays) on every read, as the route gives.
    if (url.endsWith('/issue'))
      return json({
        revisions: [REV0],
        nextRev: 1,
        canIssue: true,
        draft: removed.length > 0 ? [GONE] : [],
        versions: [],
        removed: JSON.parse(JSON.stringify(removed)),
      });
    return new Response('{}', { status: 404 });
  });
  const screen = createSheetsScreen(PROJECT, fetchFn, { loadRenderer: async () => renderer });
  type S = { status: string };
  const listeners = new Set<(now: S, before: S) => void>();
  let status: S = { status: 'idle' };
  const save = () => {
    for (const next of ['saving', 'saved']) {
      const before = status;
      status = { status: next };
      for (const l of listeners) l(status, before);
    }
  };
  screen.setSync({
    flush: async () => {},
    getState: () => status,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  });
  await screen.load();
  screen.setModel(store);
  screen.setShown(true);
  screen.open('A3.0');
  await settle();
  const issueReads = () => fetchFn.mock.calls.filter(([url]) => url.endsWith('/issue')).length;
  return {
    screen,
    render,
    save,
    issueReads,
    setRemoved: (next: unknown[]) => {
      removed = next;
    },
  };
}

describe('EZD-718 the draft read and the sheet drawing', () => {
  it('a save that lands with the same issue answer draws nothing', async () => {
    const { screen, save, issueReads } = await shownScreen([]);
    expect(screen.get().renders).toBe(1);
    const reads = issueReads();
    save();
    await settle();
    expect(issueReads()).toBe(reads + 1);
    expect(screen.get().renders).toBe(1);
  });

  it('showing Sheets again with the same issue answer draws nothing', async () => {
    const { screen, issueReads } = await shownScreen([]);
    expect(screen.get().renders).toBe(1);
    const reads = issueReads();
    screen.setShown(false);
    screen.setShown(true);
    await settle();
    expect(issueReads()).toBe(reads + 1);
    expect(screen.get().renders).toBe(1);
  });

  it('the same removed objects read again draw nothing; a changed removed draws once', async () => {
    const { screen, render, save, setRemoved } = await shownScreen([goneWall()]);
    const first = screen.get().renders;
    // The removed wall reaches the renderer (its cloud stands where it was).
    expect(render.mock.calls.at(-1)?.[0]).toMatchObject({ removed: [{ id: GONE }] });
    save();
    await settle();
    screen.setShown(false);
    screen.setShown(true);
    await settle();
    expect(screen.get().renders).toBe(first);

    // The wall is put back (nothing removed any more): one more drawing, without it.
    setRemoved([]);
    save();
    await settle();
    expect(screen.get().renders).toBe(first + 1);
    expect(render.mock.calls.at(-1)?.[0]).not.toHaveProperty('removed');

    save();
    await settle();
    expect(screen.get().renders).toBe(first + 1);
  });
});
