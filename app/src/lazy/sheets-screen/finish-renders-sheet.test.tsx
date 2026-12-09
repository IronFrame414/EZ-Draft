// EZD-1119 (AC-EZD-1119-1 "A client-ready render appears on R1.0"; vault/build/assumptions/EZD-1119.md Settled "Finish
// schedule rows", "Which renders print", "The drawing list has no image item": "On screen: the 1600 px copy through a
// signed link", "R1.0 layout": renders that don't fit continue on R1.1 ..., AC added "A linked cabinet lists on R1.0
// with room, item and finish and no price"). On the Sheets screen R1.0 is drawn from the live model's finishes and the
// answer of GET /api/projects/[id]/finish-renders (stubbed here: the server test proves only client-ready renders come
// back). The model is board S04's back wall run (editor/cabinets/test-utils/board-run.ts) with a Kitchen room in front
// of it and SB36 (box 4) linked to the R23 seed item "Sink base", model SB36.
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { defaultSheetSet, sheetsForSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { createModelStore } from '../../editor/model/model-store';
import { boardModel, CAB_FLOOR, cabId } from '../../editor/cabinets/test-utils/board-run';
import { roomValue } from '../../editor/tools/test-utils/fixtures';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createSheetRenderer, type SheetRenderRequest } from '../sheets/renderer';
import { sheetJob } from '../../workers/sheet-job';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const KITCHEN = 'e0000000-0000-4000-8000-000000000001';
const SEED_SB36 = 'a0000000-0000-4000-8000-000000000036';
const SETS: SheetSetSummary[] = [
  { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
  { id: null, kind: 'client', size: '11x17', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: sheetsForSet('client', []) },
];
// The finish schedule rules are loaded on first use (import()), then the read is made: a few turns of the loop.
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

const render = (n: number, code: string) => ({
  id: `r${n}`,
  code,
  name: 'Kitchen',
  renderNo: n,
  option: null,
  previewPath: `t/p/r${n}/1600.jpg`,
  url: `https://storage.example/r${n}/1600.jpg?token=x`,
});

function model(): Map<string, ObjectValue> {
  const m = boardModel() as Map<string, ObjectValue>;
  m.set(
    KITCHEN,
    roomValue(
      [
        { x: 0, y: 0 },
        { x: 117.5, y: 0 },
        { x: 117.5, y: 144 },
        { x: 0, y: 144 },
      ],
      'Kitchen',
      null,
      CAB_FLOOR,
    ),
  );
  const box = m.get(cabId(4))!;
  m.set(cabId(4), {
    ...box,
    schemaVersion: box.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    data: {
      ...(box.data as object),
      attributes: { ...(box.data as { attributes: object }).attributes, catalogItemId: SEED_SB36 },
    },
  });
  return m;
}

function setup(renders: ReturnType<typeof render>[], now?: () => number) {
  const store = createModelStore({ objects: model() });
  const asked: SheetRenderRequest[] = [];
  const markups: string[] = [];
  // The real worker job, run in this thread.
  const real = createSheetRenderer(async (input) => sheetJob(input));
  const renderer = {
    render: vi.fn(async (req: SheetRenderRequest) => {
      asked.push(req);
      const svg = await real.render(req);
      if (svg !== null) markups.push(svg.markup);
      return svg;
    }),
    dispose: vi.fn(),
  };
  const fetchFn = vi.fn(async (url: string) => {
    if (url.endsWith('/sheet-sets')) return new Response(JSON.stringify({ sets: SETS }), { status: 200 });
    if (url.includes('/finish-renders'))
      return new Response(
        JSON.stringify({
          items: [{ id: SEED_SB36, name: 'Sink base', brand: null, model: 'SB36', finish: null, category: 'cabinets' }],
          renders,
        }),
        { status: 200 },
      );
    return new Response('{}', { status: 404 });
  });
  const screen = createSheetsScreen(PROJECT, fetchFn, {
    loadRenderer: async () => renderer,
    ...(now === undefined ? {} : { now }),
  });
  return { store, screen, asked, markups, fetchFn };
}

describe('EZD-1119 R1.0 on the Sheets screen', () => {
  it('AC-EZD-1119-1: R1.0 draws the linked cabinet row and the client-ready render through its signed link', async () => {
    const { store, screen, asked, markups, fetchFn } = setup([render(7, 'K01')]);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    await flush();
    // The items the model's finishes name are asked for.
    expect(fetchFn.mock.calls.some(([u]) => u === `/api/projects/${PROJECT}/finish-renders?items=${SEED_SB36}`)).toBe(
      true,
    );
    screen.open('R1.0');
    await flush();
    await flush();
    const req = asked.findLast((r) => r.sheet === 'R1.0');
    expect(req?.finish?.rows).toEqual([{ room: 'Kitchen', item: 'Sink base - SB36', finish: '—' }]);
    const markup = markups.at(-1) ?? '';
    expect(markup).toContain('<image href="https://storage.example/r7/1600.jpg?token=x"');
    expect(markup).toContain('>K-01<');
    expect(markup).toContain('>·<');
    expect(markup).toContain('>For illustration; drawings govern<');
    expect(markup).toContain('>Sink base - SB36<');
    expect(markup).not.toMatch(/\$|price|cost/i);
    // R1.0 has no viewport: no scale bar and no check dimension.
    expect(markup).not.toContain('data-print-mark');
  });

  it('renders past one page continue on R1.1 in the same set', async () => {
    // 24x36: 8 renders a page (lib/sheets/renders-sheet.test.ts).
    const nine = Array.from({ length: 9 }, (_, i) => render(i + 1, `K${String(i + 1).padStart(2, '0')}`));
    const { store, screen } = setup(nine);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    await flush();
    await flush();
    const permit = screen.get().sets.find((s) => s.kind === 'permit')!;
    expect(permit.sheets.map((s) => s.number).slice(-2)).toEqual(['R1.0', 'R1.1']);
  });

  // Settled "What an issue freezes": "R1.0 in the editor always shows today's client-ready renders"; the signed links
  // last 900 s (server/storage/objects.ts).
  it('R1 data is read again on each return to Sheets, and before the signed links run out', async () => {
    let t = 0;
    const { store, screen, fetchFn } = setup([render(7, 'K01')], () => t);
    const reads = () => fetchFn.mock.calls.filter(([u]) => String(u).includes('/finish-renders')).length;
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    await flush();
    expect(reads()).toBe(1);
    screen.setShown(false);
    screen.setShown(true);
    await flush();
    expect(reads()).toBe(2);
    screen.open('R1.0');
    await flush();
    expect(reads()).toBe(2);
    // 14 minutes later the open R1.0 reads fresh links at its next draw.
    t = 14 * 60_000 + 1;
    screen.open('A1.0');
    screen.open('R1.0');
    await flush();
    expect(reads()).toBe(3);
  });
});
