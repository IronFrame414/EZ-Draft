// EZD-3075b (AC-EZD-3075b-1, -2; spec "Sheets and export" changed by audit decision 2): the sheet worker draws a
// sheet under its new number from stored objects saved with the old ones. A details job for A-4.1 draws a detail
// stored as placed on A5.1 (its old default sheet A5.0), with "A-4.1" in its title bubble; the same detail is not
// drawn on A-4, and a job naming the old A5.1 draws nothing, since the detail now reads as placed on A-4.1.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, newDetailData, type StoredObject } from '@ezdraft/geometry';
import { sheetJob } from './sheet-job';

const D = 'd0000000-0000-4000-8000-000000030751';
const L = 'd0000000-0000-4000-8000-0000000307aa';
const stored: StoredObject = {
  id: D,
  type: 'detail',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    ...newDetailData({ number: 4, title: 'Niche', scale: '3', start: 'blank', layerId: L, layerName: 'Layer 1' }),
    shapes: [{ id: 'd0000000-0000-4000-8000-0000000307bb', kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 12, y: 6 } }],
    sheet: 'A5.0',
    placement: { sheet: 'A5.1', position: { x: 1, y: 1 } },
  },
};
const job = (sheet: string) => sheetJob({ details: { sheet, size: '24x36', details: [stored] } });
const texts = (markup: string) => [...markup.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

describe('EZD-3075b sheet worker on the new numbers', () => {
  it('draws a detail stored on A5.1 on A-4.1 with A-4.1 in its bubble', () => {
    const svg = job('A-4.1');
    expect(svg.shown).toEqual([D]);
    expect(texts(svg.markup)).toEqual(expect.arrayContaining(['4', 'A-4.1', 'NICHE']));
    expect(texts(svg.markup)).not.toContain('A5.1');
  });

  it('draws it on no other sheet, the old number included', () => {
    for (const sheet of ['A-4', 'A5.1']) expect([sheet, job(sheet).shown]).toEqual([sheet, []]);
  });
});
