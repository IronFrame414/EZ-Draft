// EZD-1119 (AC-EZD-1119-1 "A client-ready render appears on R-1"; vault/build/assumptions/EZD-1119.md Settled "Finish
// schedule rows", "Which renders print", "The drawing list has no image item": "On screen: the 1600 px copy through a
// signed link", "R-1 layout": renders that don't fit continue on R-1.1 ..., AC added "A linked cabinet lists on R-1
// with room, item and finish and no price"). On the Sheets screen R-1 is drawn from the live model's finishes and the
// answer of GET /api/projects/[id]/finish-renders (stubbed here: the server test proves only client-ready renders come
// back). The model is board S04's back wall run (editor/cabinets/test-utils/board-run.ts) with a Kitchen room in front
// of it. EZD-3136 (AC-EZD-3136-1, -2): R-1's schedule reads the filled slots and the project's selections; the run's
// counter slot holds a slab selection, and SB36 (box 4) still links a catalog item, which R-1 no longer lists.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { defaultSheetSet, sheetsForSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { createModelStore } from '../../editor/model/model-store';
import { boardModel, CAB_FLOOR, CAB_RUN, cabId } from '../../editor/cabinets/test-utils/board-run';
import { roomValue } from '../../editor/tools/test-utils/fixtures';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createSheetRenderer, type SheetRenderRequest } from '../sheets/renderer';
import { sheetJob } from '../../workers/sheet-job';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const KITCHEN = 'e0000000-0000-4000-8000-000000000001';
const SEED_SB36 = 'a0000000-0000-4000-8000-000000000036';
const SLAB = 'b0000000-0000-4000-8000-000000000004';
const SETS: SheetSetSummary[] = [
  { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
  { id: null, kind: 'client', size: '11x17', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: sheetsForSet('client', []) },
];
// EZD-2186: the finish schedule rules are loaded on first use (import()), then the read is made, then the sheet is
// drawn. How many turns of the loop that takes depends on how busy the machine is, so each step waits for the thing it
// checks next (vi.waitFor tries the check again until it holds), never for a count of turns.
const until = (check: () => void) => vi.waitFor(check, { interval: 5 });
// The two modules the screen loads on first use are read from disk here, so that time is not part of any wait below.
// The screen still loads them itself, through its own import().
beforeAll(async () => {
  await Promise.all([import('../../lib/sheets/finish-schedule'), import('../../lib/sheets/renders-sheet')]);
});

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
  const run = m.get(CAB_RUN)!;
  m.set(CAB_RUN, {
    ...run,
    data: {
      ...(run.data as object),
      attributes: { ...(run.data as { attributes: object }).attributes, materials: { counter: { selectionId: SLAB } } },
    },
  });
  return m;
}

function setup(renders: ReturnType<typeof render>[], now?: () => number) {
  const store = createModelStore({ objects: model() });
  const asked: SheetRenderRequest[] = [];
  const markups: string[] = [];
  // The R-1 drawings finished so far that carry a finish read's answer.
  let finished = 0;
  // The real worker job, run in this thread.
  const real = createSheetRenderer(async (input) => sheetJob(input));
  const renderer = {
    render: vi.fn(async (req: SheetRenderRequest) => {
      asked.push(req);
      const svg = await real.render(req);
      if (svg !== null) markups.push(svg.markup);
      if (svg !== null && req.sheet === 'R-1' && req.finish !== undefined) finished += 1;
      return svg;
    }),
    dispose: vi.fn(),
  };
  const fetchFn = vi.fn(async (url: string) => {
    if (url.endsWith('/sheet-sets')) return new Response(JSON.stringify({ sets: SETS }), { status: 200 });
    if (url.includes('/finish-renders'))
      return new Response(
        JSON.stringify({
          // A link in the answer would still not print (the server never sends one).
          items: [
            {
              id: SLAB,
              kind: 'stone_slab',
              name: 'Calacatta',
              data: { width: 126, height: 63, link: 'https://stone.acme-supply.example/c' },
            },
          ],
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
  const reads = () => fetchFn.mock.calls.filter(([u]) => String(u).includes('/finish-renders')).length;
  const drawn = () => finished;
  return { store, screen, asked, markups, fetchFn, reads, drawn };
}

describe('EZD-1119 R-1 on the Sheets screen', () => {
  it('AC-EZD-1119-1, AC-EZD-3136-1: R-1 draws the filled slot row and the client-ready render through its signed link', async () => {
    const { store, screen, asked, markups, fetchFn } = setup([render(7, 'K01')]);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    // The selections the model's filled slots name are asked for.
    await until(() =>
      expect(
        fetchFn.mock.calls.some(([u]) => u === `/api/projects/${PROJECT}/finish-renders?items=${SLAB}`),
      ).toBe(true),
    );
    screen.open('R-1');
    // R-1 is drawn with the read's answer, and the drawing is shown.
    await until(() => {
      expect(asked.findLast((r) => r.sheet === 'R-1')?.finish?.rows).toHaveLength(1);
      expect(screen.get().drawing?.sheet).toBe('R-1');
    });
    const req = asked.findLast((r) => r.sheet === 'R-1');
    expect(req?.finish?.rows).toEqual([{ room: 'Kitchen', surface: 'Counter', material: 'Calacatta, 126" x 63"' }]);
    const markup = markups.at(-1) ?? '';
    expect(markup).toContain('<image href="https://storage.example/r7/1600.jpg?token=x"');
    expect(markup).toContain('>K-01<');
    expect(markup).toContain('>·<');
    expect(markup).toContain('>For illustration; drawings govern<');
    expect(markup).toContain('>Counter<');
    expect(markup).toContain('Calacatta, 126');
    expect(markup).not.toContain('Sink base');
    expect(markup).not.toMatch(/\$|price|cost|acme-supply/i);
    // R-1 has no viewport: no scale bar and no check dimension.
    expect(markup).not.toContain('data-print-mark');
  });

  it('renders past one page continue on R-1.1 in the same set', async () => {
    // 24x36: 8 renders a page (lib/sheets/renders-sheet.test.ts).
    const nine = Array.from({ length: 9 }, (_, i) => render(i + 1, `K${String(i + 1).padStart(2, '0')}`));
    const { store, screen } = setup(nine);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    await until(() => {
      const permit = screen.get().sets.find((s) => s.kind === 'permit')!;
      expect(permit.sheets.map((s) => s.number).slice(-3)).toEqual(['R-1', 'R-1.1', 'X-1']);
    });
  });

  // Settled "What an issue freezes": "R-1 in the editor always shows today's client-ready renders"; the signed links
  // last 900 s (server/storage/objects.ts).
  it('R1 data is read again on each return to Sheets, and before the signed links run out', async () => {
    let t = 0;
    const { store, screen, reads, drawn } = setup([render(7, 'K01')], () => t);
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    await until(() => expect(reads()).toBe(1));
    screen.setShown(false);
    screen.setShown(true);
    await until(() => expect(reads()).toBe(2));
    screen.open('R-1');
    // R-1 is drawn from the read already made: no new read.
    await until(() => expect(drawn()).toBeGreaterThan(0));
    expect(reads()).toBe(2);
    // 14 minutes later the open R-1 reads fresh links at its next draw.
    t = 14 * 60_000 + 1;
    const before = drawn();
    screen.open('A-1');
    screen.open('R-1');
    await until(() => expect(reads()).toBe(3));
    // R-1 is drawn again, and no further read is asked for.
    await until(() => expect(drawn()).toBeGreaterThan(before));
    expect(reads()).toBe(3);
  });
});
