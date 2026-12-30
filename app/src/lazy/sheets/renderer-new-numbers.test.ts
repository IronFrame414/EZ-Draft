// EZD-3075b (AC-EZD-3075b-2; spec "Sheets and export" changed by audit decision 2; ticket record: the code that
// recognizes sheets by number includes "the renderer"): the Sheets screen's renderer sends each sheet's jobs under its
// new number: the electrical plan and EC note on E-1, the plumbing layout on P-1, the reflected ceiling plan on A-6,
// and a detail saved on the old A5.0 on A-4 with "A-4" in its bubble. The old numbers (E1.0, P1.0, A6.0) name no
// sheet of the set any more, so they send none of those jobs.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, newDetailData } from '@ezdraft/geometry';
import { boardPiecesModel, CT_FLOOR } from '../../editor/countertops/test-fixture';
import { sheetJob } from '../../workers/sheet-job';
import {
  createSheetRenderer,
  sheetDetailsJobInput,
  sheetEcNoteJobInput,
  sheetJobInputs,
  type SheetRenderRequest,
} from './renderer';

const PLAN = [{ kind: 'plan' as const, level: CT_FLOOR, view: 'proposed' as const, scale: '1/4' as const }];
const req = (sheet: string, over: Partial<SheetRenderRequest> = {}): SheetRenderRequest => ({
  objects: boardPiecesModel(),
  size: '24x36',
  viewports: PLAN,
  sheet,
  ...over,
});

describe('EZD-3075b renderer on the new numbers', () => {
  it('E-1 draws the electrical plan with its EC note; P-1 the plumbing layout; A-6 the reflected ceiling plan', () => {
    const [e1] = sheetJobInputs(req('E-1'));
    expect(e1?.electrical).toBe(true);
    expect(sheetEcNoteJobInput(req('E-1'))?.ecNote.sheet).toBe('E-1');
    expect(sheetJobInputs(req('P-1'))[0]?.plumbing).toBe(true);
    expect(sheetJobInputs(req('A-6'))[0]?.rcp).toBe(true);
    for (const sheet of ['A-1', 'A-2', 'D-1']) {
      const [job] = sheetJobInputs(req(sheet));
      expect([sheet, job?.electrical === true, job?.plumbing === true, job?.rcp === true]).toEqual([sheet, false, false, false]);
    }
  });

  it('the old numbers send no electrical, plumbing or ceiling job', () => {
    for (const sheet of ['E1.0', 'P1.0', 'A6.0']) {
      const [job] = sheetJobInputs(req(sheet));
      expect([sheet, job?.electrical === true, job?.plumbing === true, job?.rcp === true]).toEqual([sheet, false, false, false]);
      expect(sheetEcNoteJobInput(req(sheet))).toBeNull();
    }
  });

  it('a detail saved on the old A5.0 draws on A-4 with A-4 in its bubble', async () => {
    const D = 'd0000000-0000-4000-8000-000000003075';
    const L = 'd0000000-0000-4000-8000-0000000030aa';
    const data = {
      ...newDetailData({ number: 2, title: 'Curb', scale: '3', start: 'blank', layerId: L, layerName: 'Layer 1' }),
      shapes: [{ id: 'd0000000-0000-4000-8000-0000000030bb', kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 12, y: 6 } }],
      sheet: 'A5.0',
      placement: { sheet: 'A5.0', position: { x: 0.5, y: 0.5 } },
    };
    const objects = new Map([...boardPiecesModel(), [D, { type: 'detail', schemaVersion: CURRENT_SCHEMA_VERSION, data }]]);
    expect(sheetDetailsJobInput(req('A-4', { objects, viewports: [] }))?.details.details.map((o) => o.id)).toEqual([D]);
    expect(sheetDetailsJobInput(req('A-3', { objects, viewports: [] }))).toBeNull();
    const svg = await createSheetRenderer(async (input) => sheetJob(input)).render(req('A-4', { objects, viewports: [] }));
    expect(svg?.markup).toContain(`data-detail-id="${D}"`);
    const texts = [...(svg?.markup ?? '').matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts).toContain('A-4');
    expect(texts).not.toContain('A5.0');
  });
});
