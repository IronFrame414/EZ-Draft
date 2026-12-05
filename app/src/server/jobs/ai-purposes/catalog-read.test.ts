// EZD-1603 (vault/build/assumptions/EZD-1603.md Settled "Model and purposes", "AI output per field", "Image found on
// page"): the Add product read purposes outside the database. Expected values: the settled confidence levels (high /
// check / guess), og:image first, only png, jpeg or webp by their first bytes (never SVG). The run-twice and the full
// read are in server/catalog/catalog-read.db.test.ts (they write catalog_read).
import { describe, expect, it } from 'vitest';
import { CATALOG_CATEGORIES } from '../../../lib/catalog/catalog';
import { READ_CATEGORIES, catalogReplySchema, ogImage, rasterKind } from './catalog-read';
import { getAiPurposes } from './index';

describe('EZD-1603 Add product read purposes', () => {
  it('are registered for production too', () => {
    const before = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'production';
    try {
      expect(Object.keys(getAiPurposes())).toEqual(expect.arrayContaining(['catalog.read_page', 'catalog.read_text', 'catalog.read_screenshot']));
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = before;
    }
  });

  it('reads the catalog categories, the same list as the catalog', () => {
    expect([...READ_CATEGORIES]).toEqual([...CATALOG_CATEGORIES]);
  });

  it('reads og:image from the page head', () => {
    expect(ogImage('<meta property="og:image" content="/img/a.png?x=1&amp;y=2">')).toBe('/img/a.png?x=1&y=2');
    expect(ogImage('<meta content="https://cdn.example.com/b.jpg" property="og:image:secure_url" />')).toBe(
      'https://cdn.example.com/b.jpg',
    );
    expect(ogImage('<meta name="description" content="x">')).toBeNull();
  });

  it('takes png, jpeg and webp images only, by their bytes', () => {
    expect(rasterKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe('png');
    expect(rasterKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(rasterKind(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(rasterKind(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });

  it('keeps what Claude reads within the field rules', () => {
    const r = catalogReplySchema.parse({
      name: { value: '  Faucet  ', confidence: 'high', reason: 'ignored' },
      brand: { value: '', confidence: 'high' },
      size: { value: { width: -1, depth: 'x', height: 17.5 }, confidence: 'certain', reason: 'Odd' },
      price: { value: '$1,289.50', confidence: 'check', reason: 'Sale price' },
      category: { value: { category: 'rockets', subcategory: 'big' }, confidence: 'high' },
      imageUrl: 42,
    });
    expect(r.name).toEqual({ value: 'Faucet', confidence: 'high', reason: 'ignored' });
    expect(r.brand.value).toBeNull();
    expect(r.model).toEqual({ value: null, confidence: 'guess', reason: null });
    expect(r.size.value).toEqual({ width: null, depth: null, height: 17.5 });
    expect(r.size.confidence).toBe('guess');
    expect(r.price.value).toBe(1289.5);
    expect(r.category.value).toEqual({ category: null, subcategory: null });
    expect(r.imageUrl).toBeNull();
  });
});

// EZD-1604: the browser keeps as source exactly the links the server takes, so a kept source is never refused.
describe('EZD-1604 kept source matches the server link rules', async () => {
  const { sourceLink, SOURCE_URL_MAX } = await import('../../../lib/catalog/catalog-read');
  const { pageUrl, PAGE_URL_MAX } = await import('../../net/page-reader');
  it('agrees with pageUrl', () => {
    expect(SOURCE_URL_MAX).toBe(PAGE_URL_MAX);
    for (const raw of [
      'https://shop.example.com/p#x',
      'shop.example.com/p',
      'http://127.0.0.1:4100/p',
      'kohler faucet',
      'ftp://x.example/p',
      'https://user:pw@shop.example.com/p',
      'javascript:alert(1)',
      '',
    ]) {
      expect(sourceLink(raw)).toBe(pageUrl(raw)?.toString() ?? null);
    }
  });
});
