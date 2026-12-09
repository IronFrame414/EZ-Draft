// EZD-1212 (W10 step 4; 08 Exports "Selections PDF"; AC-EZD-1212-1; vault/build/assumptions/EZD-1212.md Settled "How
// and when the PDF is made"): the writer alone. Letter pages (612 x 792 pt) in the settled order: cover, one page per
// render, Products (with Still open), Signature. A long product list runs onto more Products pages. "$" and digits
// print as text in both fonts, so the no-"$" check of the job's test (handlers/selections-pdf.db.test.ts) reads every
// character the PDF could hold, not an outline it cannot see.
import sharp from 'sharp';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { textRuns } from './scope-text';
import {
  approvedLine,
  licenseLine,
  PRODUCTS_HEADING,
  SELECTIONS_HEADING,
  SIGNATURE_HEADING,
  STILL_OPEN_HEADING,
  writeSelectionsPdf,
  type SelectionsPdfInput,
} from './selections-pdf';

async function img(type: 'png' | 'jpeg'): Promise<Uint8Array> {
  const s = sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 120, g: 90, b: 60 } } });
  return new Uint8Array(type === 'png' ? await s.png().toBuffer() : await s.jpeg().toBuffer());
}

async function read(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
  const pages: string[] = [];
  const sizes: number[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    sizes.push(page.view.slice(2));
    pages.push(
      ((await page.getTextContent()).items as { str?: string }[]).map((i) => i.str ?? '').join(' ').replace(/\s+/g, ' '),
    );
  }
  return { pages, sizes };
}

async function input(over: Partial<SelectionsPdfInput> = {}): Promise<SelectionsPdfInput> {
  return {
    title: 'Golfview Kitchen Selections Version 2',
    company: { name: 'Worth Properties', licenseNo: 'CGC1530001', logo: await img('png') },
    projectName: 'Golfview Kitchen',
    versionLabel: 'Version 2',
    renders: [
      { label: 'Island view', image: await img('jpeg') },
      { label: 'Range wall', image: await img('jpeg') },
    ],
    products: [
      { label: 'Cabinet doors', name: 'Shaker Door', detail: 'Northline', image: await img('png') },
      { label: 'Countertop edge', name: 'Ogee', detail: null, image: null },
    ],
    open: ['Sink'],
    signature: { printedName: 'Jo Hendricks', image: await img('png'), date: 'Dec 9, 2026', time: '3:42 PM' },
    ...over,
  };
}

describe('EZD-1212 Selections PDF writer', () => {
  it('"$" and digits are written as text in both fonts', () => {
    for (const font of ['dm-mono-400', 'instrument-sans-600'] as const) {
      expect(textRuns(font, '$1,234.56')).toEqual([{ text: '$1,234.56', outline: false }]);
    }
  });

  it('writes letter pages: cover, one per render, Products with Still open, Signature', async () => {
    const { pages, sizes } = await read(await writeSelectionsPdf(await input()));
    expect(sizes).toEqual(Array.from({ length: 5 }, () => [612, 792]));
    const [cover, r1, r2, products, signature] = pages as [string, string, string, string, string];
    for (const s of ['Worth Properties', licenseLine('CGC1530001'), SELECTIONS_HEADING, 'Golfview Kitchen', 'Version 2'])
      expect(cover).toContain(s);
    expect(r1).toContain('Island view');
    expect(r2).toContain('Range wall');
    for (const s of [PRODUCTS_HEADING, 'Cabinet doors', 'Shaker Door', 'Northline', 'Countertop edge', 'Ogee'])
      expect(products).toContain(s);
    expect(products.indexOf(STILL_OPEN_HEADING)).toBeGreaterThan(products.indexOf('Ogee'));
    expect(products.slice(products.indexOf(STILL_OPEN_HEADING))).toContain('Sink');
    expect(signature).toContain(SIGNATURE_HEADING);
    expect(signature).toContain(approvedLine('Jo Hendricks', 'Dec 9, 2026', '3:42 PM'));
  });

  it('prints no license line without one, no Still open without open items, and no render pages without renders', async () => {
    const { pages } = await read(
      await writeSelectionsPdf(
        await input({ company: { name: 'Worth Properties', licenseNo: null, logo: null }, renders: [], open: [] }),
      ),
    );
    expect(pages).toHaveLength(3);
    expect(pages[0]).not.toContain('License');
    expect(pages[1]).not.toContain(STILL_OPEN_HEADING);
  });

  it('runs a long product list onto more Products pages', async () => {
    const products = Array.from({ length: 12 }, (_, i) => ({
      label: `Offer ${i + 1}`,
      name: `Item ${i + 1}`,
      detail: null,
      image: null,
    }));
    // Rows of 1.3 in from 1.65 in to the 10.25 in bottom: six a page, so twelve fill two pages.
    const { pages } = await read(await writeSelectionsPdf(await input({ renders: [], products, open: [] })));
    const productPages = pages.filter((p) => p.startsWith(PRODUCTS_HEADING));
    expect(productPages.length).toBe(2);
    expect(productPages.join(' ')).toContain('Item 12');
    expect(pages.at(-1)).toContain(SIGNATURE_HEADING);
  });
});
