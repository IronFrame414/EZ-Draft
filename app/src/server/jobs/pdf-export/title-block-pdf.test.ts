// EZD-2109 AC-EZD-2109-1, -3 (S13 Data shown "Title block", Decisions 5, 6, 10; S15b; 09h Sheet set rules "Title
// block"): every page of the PDF prints the title block values the Sheets preview shows, read back per page with
// pdf.js from the field tags (/EZ_tb_<field>): company name (upper case, as the block prints it), license, contact,
// project (upper case), address, code edition and scope of work under the address, owner, parcel, date, drawn by,
// sheet x of y, and the revisions table (one row per issued revision, oldest first); the company block is left out when
// switched off; the seal box and the department stamp area hold no text.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { titleBlockLayout, type TitleBlockValues } from '@ezdraft/geometry';
import { paperInches, sheetFrame } from '../../../lib/sheets/sheet-set';
import { writePdf, type PdfSheet } from './write-pdf';

const VALUES: TitleBlockValues = {
  company: {
    name: 'Worth Properties LLC',
    license: 'CGC1530000',
    contact: ['(561) 555-0100', 'office@worth.test'],
    logoUrl: 'logo.png',
  },
  projectName: 'Golfview kitchen',
  address: '336 Golfview Rd, North Palm Beach, FL 33408',
  codeEdition: 'FBC 8th ed. · NEC 2020',
  scopeOfWork: 'Kitchen remodel',
  owner: 'Jane Smith',
  parcel: '68-43-42-04-00-000-0010',
  revisions: [
    { no: '0', date: '10/01/26', description: 'Permit set' },
    { no: '1', date: '11/02/26', description: 'Revision 1' },
  ],
  stampAreas: true,
  drawn: 'JB',
  checked: '',
  date: '11/02/26',
  scale: 'AS NOTED',
  sheetTitle: 'Cover',
  sheetNumber: 'A0.0',
  revision: 'REV 1',
  sheetOf: '1 OF 2',
};

async function png(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width: 40, height: 10, channels: 3, background: '#336699' } }).png().toBuffer(),
  );
}

function sheet(n: 1 | 2, values: TitleBlockValues, logo: Uint8Array | null): PdfSheet {
  const number = n === 1 ? 'A0.0' : 'A1.0';
  const title = n === 1 ? 'Cover' : 'Existing';
  return {
    number,
    title,
    scaleLabel: 'AS NOTED',
    stampAreas: values.stampAreas,
    viewports: [],
    titleBlock: { values: { ...values, sheetNumber: number, sheetTitle: title, sheetOf: `${n} OF 2` }, logo },
  };
}

const load = (bytes: Uint8Array) =>
  getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;

type TextItem = { type?: string; tag?: string; str?: string; transform?: number[] };

// Each text run under its innermost marked-content tag, in draw order.
function textsByTag(items: TextItem[]): Map<string, string[]> {
  const stack: string[] = [];
  const out = new Map<string, string[]>();
  for (const item of items) {
    if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
    else if (item.type === 'endMarkedContent') stack.pop();
    // pdf.js adds its own spaces between runs; whitespace is collapsed.
    else if (typeof item.str === 'string' && item.str.trim() !== '') {
      const tag = stack[stack.length - 1] ?? '';
      out.set(tag, [...(out.get(tag) ?? []), item.str.replace(/\s+/g, ' ').trim()]);
    }
  }
  return out;
}

async function pages(sheets: PdfSheet[]) {
  const pdf = await load(await writePdf({ size: '24x36', title: 'Golfview', bookmarks: true, sheets }));
  const out: { texts: Map<string, string[]>; items: TextItem[]; images: string[]; fills: string[] }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent({ includeMarkedContent: true });
    const ops = await page.getOperatorList();
    const tags: (string | null)[] = [];
    const images: string[] = [];
    const fills: string[] = [];
    ops.fnArray.forEach((fn, k) => {
      const args = ops.argsArray[k] as unknown[];
      if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps)
        tags.push(typeof args[0] === 'string' ? args[0] : ((args[0] as { name?: string } | null)?.name ?? null));
      else if (fn === OPS.endMarkedContent) tags.pop();
      else if (fn === OPS.paintImageXObject) images.push(tags[tags.length - 1] ?? '');
      else if (fn === OPS.constructPath && (args[0] === OPS.fill || args[0] === OPS.eoFill))
        fills.push(tags[tags.length - 1] ?? '');
    });
    out.push({ texts: textsByTag(content.items as TextItem[]), items: content.items as TextItem[], images, fills });
  }
  return out;
}

describe('EZD-2109 title block in the PDF', () => {
  it('AC-EZD-2109-1 every page prints the company, project, address, code edition, scope, owner, parcel, date, drawn and sheet x of y', async () => {
    const logo = await png();
    const read = await pages([sheet(1, VALUES, logo), sheet(2, VALUES, logo)]);
    expect(read).toHaveLength(2);
    for (const [i, p] of read.entries()) {
      const t = (field: string) => (p.texts.get(`EZ_tb_${field}`) ?? []).join(' ');
      expect(t('company')).toBe('WORTH PROPERTIES LLC');
      expect(t('license')).toBe('CGC1530000');
      expect(p.texts.get('EZ_tb_contact')).toEqual(['(561) 555-0100', 'office@worth.test']);
      expect(t('project')).toBe('GOLFVIEW KITCHEN');
      expect(t('address')).toBe('336 Golfview Rd, North Palm Beach, FL 33408');
      // The middle dot is drawn as its glyph outline (DM Mono's does not embed, scope-text.ts), so the text reads
      // without it and the code edition holds one filled outline.
      expect(t('code_edition')).toBe('FBC 8th ed. NEC 2020');
      expect(p.fills.filter((f) => f === 'EZ_tb_code_edition')).toHaveLength(1);
      expect(t('scope_of_work')).toBe('Kitchen remodel');
      expect(t('owner')).toBe('Jane Smith');
      expect(t('parcel')).toBe('68-43-42-04-00-000-0010');
      expect(t('date')).toBe('11/02/26');
      expect(t('drawn')).toBe('JB');
      expect(t('revision')).toBe('REV 1');
      expect(t('sheet_of')).toBe(`${i + 1} OF 2`);
      expect(p.texts.get('EZ_sheet_number')).toEqual([i === 0 ? 'A0.0' : 'A1.0']);
      expect(p.texts.get('EZ_sheet_title')).toEqual([i === 0 ? 'COVER' : 'EXISTING']);
      expect(p.texts.get('EZ_sheet_scale')).toEqual(['AS NOTED']);
      // The logo prints in the company block.
      expect(p.images).toContain('EZ_tb_logo');
    }
  });

  it('AC-EZD-2109-1 with the company block switched off, no company, license, contact or logo prints', async () => {
    const [p] = await pages([sheet(1, { ...VALUES, company: null }, null)]);
    for (const f of ['company', 'license', 'contact']) expect(p!.texts.has(`EZ_tb_${f}`)).toBe(false);
    expect(p!.images).toEqual([]);
    expect((p!.texts.get('EZ_tb_project') ?? []).join(' ')).toBe('GOLFVIEW KITCHEN');
  });

  it('AC-EZD-2109-3 every page lists the revisions oldest first (NO, DATE, DESCRIPTION) and the seal and stamp boxes stay blank', async () => {
    const read = await pages([sheet(1, VALUES, null), sheet(2, VALUES, null)]);
    const { width, height } = paperInches('24x36');
    const { margin, titleBlock } = sheetFrame('24x36');
    const L = titleBlockLayout(
      { x: width - margin - titleBlock, y: margin, width: titleBlock, height: height - 2 * margin },
      true,
    );
    for (const p of read) {
      expect(p.texts.get('EZ_tb_revision_no')).toEqual(['0', '1']);
      expect(p.texts.get('EZ_tb_revision_date')).toEqual(['10/01/26', '11/02/26']);
      expect(p.texts.get('EZ_tb_revision_description')).toEqual(['Permit set', 'Revision 1']);
      const labels = p.texts.get('EZ_tb_label') ?? [];
      for (const h of ['NO', 'DATE', 'DESCRIPTION', 'SEAL', 'DEPT. APPROVAL']) expect(labels).toContain(h);
      // No text starts inside the seal box or the stamp area (PDF y is up from the bottom of the page).
      for (const box of [L.seal!, L.stamp!]) {
        const inside = p.items.filter((it) => {
          if (typeof it.str !== 'string' || it.str === '' || it.transform === undefined) return false;
          const x = it.transform[4]! / 72;
          const y = height - it.transform[5]! / 72;
          return x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
        });
        expect(inside).toEqual([]);
      }
    }
  });

  it('a set without stamp areas (the client set) prints no seal box or stamp area', async () => {
    const [p] = await pages([sheet(1, { ...VALUES, stampAreas: false, revisions: [] }, null)]);
    const labels = p!.texts.get('EZ_tb_label') ?? [];
    expect(labels).not.toContain('SEAL');
    expect(labels).not.toContain('DEPT. APPROVAL');
    expect(p!.texts.has('EZ_tb_revision_no')).toBe(false);
  });
});
