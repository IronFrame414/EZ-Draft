// EZD-1119 (AC-EZD-1119-1 "A client-ready render appears on R1.0"; vault/build/assumptions/EZD-1119.md Settled
// "Which renders print": one per render code, its highest client-ready render_no, ordered by code, caption
// "{code} · {name}" plus the option name, "For illustration; drawings govern" under each image; "R1.0 layout": table at
// left, renders grid at right, renders that don't fit at a minimum image width continue on R1.1, R1.2 ...; "Scale bar
// and check dimension": R1.0 has neither). 24x36 drawing area (lib/sheets/sheet-set.ts): margin 24/48 = 0.5", title
// block 36/8 = 4.5", notes column 0.3 x 36 = 10.8" at x = 36 - 0.5 - 4.5 - 0.5 - 10.8 = 19.7", so the area is
// 19.7 - 1 = 18.7" wide and 24 - 1 = 23" high.
import { describe, expect, it } from 'vitest';
import { sheetDrawingArea } from './sheet-set';
import {
  FINISH_RENDERS_SHEET,
  FINISH_RENDERS_TITLE_CONTINUED,
  MIN_IMAGE_IN,
  NO_FINISHES,
  NO_RENDERS,
  RENDER_NOTE,
  finishRendersPage,
  finishRendersPlan,
  finishRendersSheetFor,
  renderCaption,
  renderCodeText,
  sheetRenders,
  withFinishRendersSheets,
  type SheetRender,
} from './renders-sheet';

const render = (n: number, code: string | null, extra: Partial<SheetRender> = {}): SheetRender => ({
  id: `r${n}`,
  code,
  name: 'Kitchen',
  renderNo: n,
  option: null,
  previewPath: `t/p/r${n}/1600.jpg`,
  ...extra,
});

const texts = (parts: NonNullable<ReturnType<typeof finishRendersSheetFor>>) =>
  parts.drawings.flatMap((d) => d.list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : [])));

describe('EZD-1119 which renders print', () => {
  it('one per code, its highest render_no, ordered by code; a render with no code after them', () => {
    const out = sheetRenders([
      render(5, 'K01'),
      render(2, 'B01'),
      render(7, 'K01'),
      render(3, null),
      render(1, 'K01'),
    ]);
    expect(out.map((r) => r.id)).toEqual(['r2', 'r7', 'r3']);
  });

  it('caption: code with its hyphen and name, plus the option name', () => {
    expect(renderCodeText('K01')).toBe('K-01');
    expect(renderCaption(render(1, 'K01'))).toBe('K-01 · Kitchen');
    expect(renderCaption(render(1, 'K01', { option: 'Blue' }))).toBe('K-01 · Kitchen · Option Blue');
    expect(renderCaption(render(4, null, { name: null }))).toBe('Render 4');
  });
});

describe('EZD-1119 R1.0 layout', () => {
  it('R1.0 shows the table at left and each render image with its caption and the note under it', () => {
    const parts = finishRendersSheetFor(
      FINISH_RENDERS_SHEET,
      '24x36',
      [{ room: 'Kitchen', item: 'Sink base - SB36', finish: '—' }],
      [render(7, 'K01')],
    )!;
    expect(parts.images.map((i) => [i.id, i.path])).toEqual([['r7', 't/p/r7/1600.jpg']]);
    const t = texts(parts);
    expect(t).toEqual(
      expect.arrayContaining(['Finish schedule', 'Room', 'Item', 'Finish', 'Kitchen', 'Sink base - SB36', 'K-01', '·', RENDER_NOTE]),
    );
    // The caption's middle dot is set in Instrument Sans (DM Mono's PDF subset has none); its parts in DM Mono.
    const items = parts.drawings.flatMap((d) => d.list.items);
    expect(items.find((i) => i.kind === 'text' && i.text === '·')).toMatchObject({ font: 'instrument-sans-600' });
    expect(items.find((i) => i.kind === 'text' && i.text === 'K-01')).toMatchObject({ font: 'dm-mono-400' });
    const area = sheetDrawingArea('24x36');
    const table = parts.drawings[0]!.area;
    const image = parts.images[0]!.box;
    // Table at left of the drawing area, images to its right, all inside the area.
    expect(table.x).toBeCloseTo(area.x, 9);
    expect(image.x).toBeGreaterThan(table.x + table.width);
    expect(image.x + image.width).toBeLessThanOrEqual(area.x + area.width + 1e-9);
    expect(image.width).toBeGreaterThanOrEqual(MIN_IMAGE_IN);
    // The caption and the note stand under the image.
    const below = parts.drawings.filter((d) => d.area.y >= image.y + image.height - 1e-9);
    expect(below).toHaveLength(2);
  });

  it('with nothing to print, R1.0 says so in both places', () => {
    const t = texts(finishRendersSheetFor(FINISH_RENDERS_SHEET, '24x36', [], [])!);
    expect(t).toContain(NO_FINISHES);
    expect(t).toContain(NO_RENDERS);
  });

  it('renders that do not fit at the minimum image width continue on R1.1', () => {
    // Grid: 18.7 - 7.0 (table) - 0.5 (gap) = 11.2" wide: 2 columns of 5.45" (>= 5"), each 5.45 x 3/4 + 0.42 =
    // 4.5075" high with 0.3" gaps: 4 rows in 23". So 8 renders a page.
    expect(finishRendersPlan('24x36', 0, 8)).toHaveLength(1);
    const plan = finishRendersPlan('24x36', 0, 9);
    expect(plan).toHaveLength(2);
    expect(plan.map((p) => p.renders)).toEqual([
      { from: 0, to: 8 },
      { from: 8, to: 9 },
    ]);
    const nine = Array.from({ length: 9 }, (_, i) => render(i + 1, `K${String(i + 1).padStart(2, '0')}`));
    expect(finishRendersSheetFor('R1.1', '24x36', [], nine)!.images.map((i) => i.id)).toEqual(['r9']);
    expect(finishRendersSheetFor('R1.2', '24x36', [], nine)).toBeNull();
    const sheets = withFinishRendersSheets(
      [
        { number: 'E2.0', title: 'Panel + load calc', group: 'electrical', viewports: [] },
        { number: 'R1.0', title: 'Finish schedule + renders', group: 'renderings', viewports: [] },
      ],
      '24x36',
      0,
      9,
    );
    expect(sheets.map((s) => [s.number, s.title])).toEqual([
      ['E2.0', 'Panel + load calc'],
      ['R1.0', 'Finish schedule + renders'],
      ['R1.1', FINISH_RENDERS_TITLE_CONTINUED],
    ]);
    // Applying it again gives the same list.
    expect(withFinishRendersSheets(sheets, '24x36', 0, 9)).toEqual(sheets);
  });

  it('only R1 sheets', () => {
    expect(finishRendersPage('R1.0')).toBe(0);
    expect(finishRendersPage('R1.3')).toBe(3);
    expect(finishRendersPage('A1.0')).toBeNull();
    expect(finishRendersSheetFor('A3.0', '24x36', [], [render(1, 'K01')])).toBeNull();
  });
});

describe('EZD-1119 printable text', () => {
  it('typed names fold the characters the PDF font cannot embed (assumptions EZD-720 finding)', async () => {
    const { monoSafe } = await import('./renders-sheet');
    expect(monoSafe('Café · Crème; “Brûlée”')).toBe('Cafe - Creme, "Brulee"');
  });

  it('the note keeps its semicolon (set in Instrument Sans)', () => {
    const parts = finishRendersSheetFor(FINISH_RENDERS_SHEET, '24x36', [], [render(1, 'K01')])!;
    const note = parts.drawings.flatMap((d) => d.list.items).find((i) => i.kind === 'text' && i.text === RENDER_NOTE);
    expect(note).toMatchObject({ font: 'instrument-sans-600' });
  });
});
