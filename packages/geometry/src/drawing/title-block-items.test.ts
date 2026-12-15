// EZD-2109 (R7: one drawing feeds the sheet preview and the PDF): titleBlockSvg is written from titleBlockItems, so
// every text, rule and box the preview shows is an item the PDF writer draws, in the same order.
import { describe, expect, it } from 'vitest';
import { titleBlockItems, titleBlockSvg, type TitleBlockValues } from './title-block';

const VALUES: TitleBlockValues = {
  company: { name: 'Worth Properties LLC', license: 'CGC1530000', contact: ['(561) 555-0100'], logoUrl: 'l.png' },
  projectName: 'Golfview kitchen',
  address: '336 Golfview Rd',
  codeEdition: 'FBC 8th ed. · NEC 2020',
  scopeOfWork: 'Kitchen remodel',
  owner: 'Jane Smith',
  parcel: '68-43-42-04-00-000-0010',
  revisions: [{ no: '0', date: '10/01/26', description: 'Permit set' }],
  stampAreas: true,
  drawn: 'JB',
  checked: '',
  date: '10/01/26',
  scale: 'AS NOTED',
  sheetTitle: 'Cover',
  sheetNumber: 'A0.0',
  revision: 'REV 0',
  sheetOf: '1 OF 9',
};
const COL = { x: 31, y: 0.5, width: 4.5, height: 23 };
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

describe('EZD-2109 titleBlockItems', () => {
  it('holds the same texts, rules, boxes and logo as the SVG, in order', () => {
    const items = titleBlockItems(VALUES, COL);
    const svg = titleBlockSvg(VALUES, COL);
    const svgTexts = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => unescape(m[1]!));
    expect(items.filter((i) => i.kind === 'text').map((i) => i.text)).toEqual(svgTexts);
    expect(items.filter((i) => i.kind === 'line')).toHaveLength((svg.match(/<line /g) ?? []).length);
    expect(items.filter((i) => i.kind === 'rect').map((i) => i.part)).toEqual(['seal', 'stamp', 'column']);
    expect(items.filter((i) => i.kind === 'image')).toHaveLength(1);
  });

  it('marks the value of each field and leaves the seal box and stamp area without a value', () => {
    const items = titleBlockItems(VALUES, COL);
    const field = (f: string) => items.flatMap((i) => (i.kind === 'text' && i.field === f ? [i.text] : []));
    expect(field('code_edition')).toEqual(['FBC 8th ed. · NEC 2020']);
    expect(field('revision_description')).toEqual(['Permit set']);
    expect(field('sheet_of')).toEqual(['1 OF 9']);
    const boxes = items.filter((i) => i.kind === 'rect' && (i.part === 'seal' || i.part === 'stamp'));
    for (const b of boxes) {
      if (b.kind !== 'rect') continue;
      const inside = items.filter(
        (i) => i.kind === 'text' && i.x > b.x && i.x < b.x + b.width && i.y > b.y && i.y < b.y + b.height,
      );
      expect(inside).toEqual([]);
    }
  });
});
