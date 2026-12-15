// EZD-2109 AC-EZD-2109-4: the client sheet images draw a page through the same calls as the PDF (write-pdf.ts
// drawSheet on the SVG document of client-sheet-images/svg-doc.ts), so a page carrying a title block draws the block in
// the image too: its texts as glyph outlines (the middle dot of the code edition included), its logo as a PNG image,
// and the page still makes a 2400 x 1600 image (24x36 is 3:2; vault/build/assumptions/EZD-1205.md "Image size").
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { TitleBlockValues } from '@ezdraft/geometry';
import { sheetImages } from '../client-sheet-images/raster';
import { sheetPageSvg } from '../client-sheet-images/svg-doc';
import type { PdfSheet } from './write-pdf';

const VALUES: TitleBlockValues = {
  company: { name: 'Worth Properties LLC', license: 'CGC1530000', contact: ['(561) 555-0100'], logoUrl: 'logo.png' },
  projectName: 'Golfview kitchen',
  address: '336 Golfview Rd, North Palm Beach, FL 33408',
  codeEdition: 'FBC 9th ed. · NEC 2023',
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

const bare: PdfSheet = { number: 'A0.0', title: 'Cover', scaleLabel: 'AS NOTED', stampAreas: true, viewports: [] };
const paths = (svg: string) => (svg.match(/<path /g) ?? []).length;

describe('EZD-2109 title block in the client sheet image', () => {
  it('AC-EZD-2109-4 draws the block (texts, logo) and makes the 2400 x 1600 image', async () => {
    const logo = new Uint8Array(
      await sharp({ create: { width: 80, height: 20, channels: 3, background: '#336699' } }).png().toBuffer(),
    );
    const sheet: PdfSheet = { ...bare, titleBlock: { values: VALUES, logo } };
    const withBlock = sheetPageSvg('24x36', sheet, 2400);
    expect(withBlock).toContain('data:image/png;base64');
    // Each text is one outline path at least, so the 17 texts the bare page lacks (company, LICENSE and the license,
    // contact, project, address, code edition, scope, owner, parcel, the revision row's no, date and description,
    // drawn, date, REV 0, 1 OF 9) add at least 17 paths.
    expect(paths(withBlock)).toBeGreaterThanOrEqual(paths(sheetPageSvg('24x36', bare, 2400)) + 17);
    const { full } = await sheetImages('24x36', sheet);
    expect([full.width, full.height]).toEqual([2400, 1600]);
  });
});
