// EZD-1411 (vault/build/assumptions/EZD-1411.md Settled "Pages and size": "11x17 landscape, 1224 × 792 pt. One page per
// room: the room plan from the drawing list (EZD-238) at a fit scale with dimensions, then its tasks by phase";
// "Test numbers": page size 1224 × 792 pt, page count = rooms). Expected values by hand from the layout in
// field-pack-pdf.ts (paper inches, 14 pt lines = 14/72"): the column's first line sits 1.5 lines under the heading at
// 1.8", so at 1.8 + 21/72 = 2.0917"; a phase name adds 0.12" first, so it prints at 2.2117" and each task line follows
// 14/72" lower while the baseline is at most 10.5" (11" less the 0.5" margin): the heading and
// floor((10.5 - 2.2117) / (14/72)) = 42 one-line tasks fit on a page, so 42 tasks take one page and 43 take two.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import type { DrawingItem, DrawingList } from '@ezdraft/geometry';
import { PLAN_AREA, TASKS_WIDTH, TASKS_X, writeFieldPackPdf, type FieldPackPdfInput } from './field-pack-pdf';

const line = (objectId: string, x0: number, y0: number, x1: number, y1: number): DrawingItem => ({
  kind: 'line',
  layer: 'new',
  objectId,
  role: 'cut',
  from: { x: x0, y: y0 },
  to: { x: x1, y: y1 },
});

// A 12'-0" x 10'-0" room outline.
const plan: DrawingList = {
  level: 'f1',
  items: [line('w1', 0, 0, 144, 0), line('w2', 144, 0, 144, 120), line('w3', 144, 120, 0, 120), line('w4', 0, 120, 0, 0)],
  omitted: [],
};

const input = (over: Partial<FieldPackPdfInput> = {}): FieldPackPdfInput => ({
  title: 'Kitchen remodel field pack Version 3',
  heading: 'Kitchen remodel · Hendricks',
  subtitle: 'Field pack · issued Oct 8 · Version 3',
  tasksHeading: 'Tasks',
  rooms: [
    {
      name: 'Kitchen',
      plan,
      tasks: [
        { phase: 'Demo', text: 'Remove the upper cabinets', done: false },
        { phase: 'Rough-in', text: 'Move the sink drain 6 inches left', done: true },
      ],
    },
    { name: 'Pantry', plan, tasks: [{ phase: 'Finish', text: 'Paint the pantry shelves', done: false }] },
  ],
  ...over,
});

const open = async (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

const pageText = async (pdf: Awaited<ReturnType<typeof open>>, n: number) =>
  ((await (await pdf.getPage(n)).getTextContent()).items as { str?: string }[])
    .map((i) => i.str ?? '')
    .join(' ')
    .replace(/\s+/g, ' ');

describe('EZD-1411 field pack PDF writer', () => {
  it('lays the plan left and the tasks right on the 17 x 11 page', () => {
    expect(PLAN_AREA).toEqual({ x: 0.5, y: 1.6, width: 10.5, height: 8.9 });
    expect(TASKS_X).toBe(11.5);
    expect(TASKS_WIDTH).toBe(5);
  });

  it('writes one 11x17 landscape page (1224 x 792 pt) per room', async () => {
    const pdf = await open(await writeFieldPackPdf(input()));
    expect(pdf.numPages).toBe(2);
    for (const n of [1, 2]) {
      const [, , w, h] = (await pdf.getPage(n)).view;
      expect([w, h]).toEqual([1224, 792]);
    }
  });

  it('heads each page with the project, the room and the subtitle, then its tasks by phase', async () => {
    const pdf = await open(await writeFieldPackPdf(input()));
    const first = await pageText(pdf, 1);
    expect(first).toContain('Kitchen remodel');
    expect(first).toContain('Kitchen');
    expect(first).toContain('Field pack');
    expect(first).toContain('Version 3');
    expect(first).toContain('Tasks');
    expect(first).toContain('Demo');
    expect(first).toContain('Remove the upper cabinets');
    expect(first).toContain('Rough-in');
    expect(first).toContain('Move the sink drain 6 inches left');
    expect(first).not.toContain('Paint the pantry shelves');
    const second = await pageText(pdf, 2);
    expect(second).toContain('Pantry');
    expect(second).toContain('Paint the pantry shelves');
    expect(second).not.toContain('Remove the upper cabinets');
  });

  it('keeps 42 one-line tasks on the room page and continues the 43rd on a page of its own', async () => {
    const tasks = (n: number) => Array.from({ length: n }, (_, i) => ({ phase: 'Demo', text: `Task ${i + 1}`, done: false }));
    const fits = await open(await writeFieldPackPdf(input({ rooms: [{ name: 'Kitchen', plan, tasks: tasks(42) }] })));
    expect(fits.numPages).toBe(1);
    const over = await open(await writeFieldPackPdf(input({ rooms: [{ name: 'Kitchen', plan, tasks: tasks(43) }] })));
    expect(over.numPages).toBe(2);
    expect(await pageText(over, 2)).toContain('Task 43');
    expect(await pageText(over, 2)).toContain('Kitchen');
  });

  it('writes one page for a pack with no room', async () => {
    const pdf = await open(
      await writeFieldPackPdf(input({ rooms: [{ name: null, plan, tasks: [{ phase: 'Demo', text: 'Haul away', done: false }] }] })),
    );
    expect(pdf.numPages).toBe(1);
    expect(await pageText(pdf, 1)).toContain('Haul away');
  });
});
