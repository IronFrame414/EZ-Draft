// EZD-911 (vault/build/assumptions/EZD-911.md Settled "Revision legend"; Open rows "File names", "Reference labels in
// the PDF"): the markup run's words and text clean-up, without the database.
import { describe, expect, it } from 'vitest';
import { markupFileName, markupLegend, plainMText } from './run';
import type { ExportMarkup } from './write-markup-dxf';

const m = (kind: ExportMarkup['kind'], extra: Partial<ExportMarkup> = {}): ExportMarkup => ({
  kind,
  geometry: {},
  text: null,
  number: null,
  authorName: null,
  ...extra,
});

describe('EZD-911 markup run', () => {
  it('names the file after the architect file', () => {
    expect(markupFileName('A-101_FloorPlan_RevC.dxf', 'pdf')).toBe('A-101_FloorPlan_RevC markup.pdf');
    expect(markupFileName('A-101_FloorPlan_RevC.DXF', 'dxf')).toBe('A-101_FloorPlan_RevC markup.dxf');
    expect(markupFileName('plans/a.dxf', 'dxf')).toBe('plans-a markup.dxf');
  });

  it('writes the board legend: revision and file, company and date, counts, then each comment in number order', () => {
    const markups = [
      m('cloud'),
      m('cloud'),
      m('comment', { number: 3, text: 'Check swing', authorName: 'Ana Ruiz' }),
      m('comment', { number: 1, text: 'Hold 42 aisle', authorName: 'Josh Bishop' }),
      m('comment', { number: 2, text: 'Verify', authorName: null }),
      m('arrow'),
    ];
    expect(
      markupLegend({
        revLabel: 'C',
        fileName: 'A-101_FloorPlan_RevC.dxf',
        company: 'Worth Properties',
        date: '2026-12-05',
        markups,
      }),
    ).toEqual([
      'Markup on Arch rev C · A-101_FloorPlan_RevC.dxf',
      'Worth Properties · 2026-12-05',
      '2 clouds · 3 comments',
      '1 Josh Bishop: Hold 42 aisle',
      '2 Verify',
      '3 Ana Ruiz: Check swing',
    ]);
    expect(
      markupLegend({ revLabel: null, fileName: 'a.dxf', company: 'W', date: '2026-12-05', markups: [m('cloud')] }),
    ).toEqual(['Markup on a.dxf', 'W · 2026-12-05', '1 cloud · 0 comments']);
  });

  it('reads MTEXT without its formatting codes', () => {
    expect(plainMText('MASTER\\PSUITE')).toBe('MASTER SUITE');
    expect(plainMText('{\\fArial|b1|i0;HALL}')).toBe('HALL');
    expect(plainMText('\\LUNDERLINED\\l')).toBe('UNDERLINED');
  });
});
