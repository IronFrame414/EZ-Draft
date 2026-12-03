// EZD-1603 (AC-EZD-1603-1 "A recorded product page ... fills the fields with confidence dots"; S09 Controls "Product
// page URL ... Status line shows 'Reading page... done', fields filled count, elapsed time", "Confidence dot: Hover
// shows reason (e.g. 'Check: depth read as spout reach', 'Low confidence: from banner, not spec table'). Green = read
// from spec table, amber = check, red = guess. Legend below the fields", "Image found on page ... 'Used as the catalog
// thumbnail. 3D uses a generic [type] at these dimensions.'"; States "Read error / blocked site: fallback chips";
// Permissions "Cost visible only with See company costs"; board S09Catalog). Server markup of the card view. Expected
// values: the recording's read (server/ai/test-harness/recordings/product-page.ts): 8 fields filled, 2,400 ms shown as
// "2.4 s", W x D x H 2 1/4 × 9 3/4 × 17 1/2 (03g fractions) marked check, Lead time a guess, the rest high.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CatalogRead } from '../../lib/catalog/catalog-read';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { AddProductCardView, type ReadState } from './AddProductCard';

const PREFIXES = ['office.add_product.', 'office.catalog.category.', 'office.catalog_drawer.sub.'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

const URL_OK = 'https://www.larkspur.example/kitchen/faucets/pull-down-kitchen-faucet-7594-mb';

const READ: CatalogRead = {
  id: 'r1',
  mode: 'link',
  sourceUrl: URL_OK,
  fields: {
    name: 'Pull-down kitchen faucet, 1 handle',
    brand: 'Larkspur',
    model: '7594-MB',
    width: 2.25,
    depth: 9.75,
    height: 17.5,
    finish: 'Matte black',
    leadTime: 'Ships in 2–4 days',
    category: 'plumbing_fixtures',
    subcategory: 'faucet',
  },
  confidence: {
    name: { level: 'high', reason: null },
    brand: { level: 'high', reason: null },
    model: { level: 'high', reason: null },
    size: { level: 'check', reason: 'Depth read as spout reach' },
    finish: { level: 'high', reason: null },
    price: { level: 'high', reason: null },
    leadTime: { level: 'guess', reason: 'From banner, not spec table' },
    category: { level: 'high', reason: null },
  },
  thumbUrl: 'http://127.0.0.1:54321/storage/v1/object/sign/media/t/thumb.webp?token=x',
  pageCost: 289,
};

// The unit project has no DOM: a small reader of the server markup. An element is found by its data-testid (or the
// first of a tag), with its attributes and its text.
type El = { tag: string; attrs: string; inner: string; textContent: string; getAttribute(name: string): string | null };

const decode = (s: string) =>
  s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function elementAt(html: string, start: number): El {
  const open = /^<([a-z0-9]+)([^>]*)>/i.exec(html.slice(start))!;
  const tag = open[1]!;
  const attrs = open[2]!;
  let depth = 1;
  const i = start + open[0].length;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'gi');
  re.lastIndex = i;
  let end = html.length;
  if (/\/$/.test(attrs) || ['img', 'input', 'br'].includes(tag)) end = i;
  else {
    for (let m = re.exec(html); m !== null; m = re.exec(html)) {
      if (m[2] === '/') continue;
      depth += m[1] === '/' ? -1 : 1;
      if (depth === 0) {
        end = m.index;
        break;
      }
    }
  }
  const inner = html.slice(i, end);
  return {
    tag,
    attrs,
    inner,
    textContent: decode(inner.replace(/<[^>]*>/g, '')),
    getAttribute: (name) => {
      const a = new RegExp(`\\s${name}="([^"]*)"`).exec(attrs);
      return a ? decode(a[1]!) : null;
    },
  };
}

type Root = { html: string };

function render(state: ReadState): Root {
  return {
    html: renderToStaticMarkup(
      <MessagesProvider language="en" messages={messages}>
        <AddProductCardView url={URL_OK} state={state} onUrl={() => {}} onRead={() => {}} onClose={() => {}} />
      </MessagesProvider>,
    ),
  };
}

function tid(root: Root, id: string): El | null {
  const at = root.html.search(new RegExp(`<[a-z0-9]+[^>]*\\sdata-testid="${id}"`, 'i'));
  return at < 0 ? null : elementAt(root.html, at);
}

function first(root: Root, tag: string): El | null {
  const at = root.html.search(new RegExp(`<${tag}[\\s>]`, 'i'));
  return at < 0 ? null : elementAt(root.html, at);
}

function allPrefixed(root: Root, prefix: string): El[] {
  const out: El[] = [];
  const re = new RegExp(`<[a-z0-9]+[^>]*\\sdata-testid="${prefix}[^"]*"`, 'gi');
  for (let m = re.exec(root.html); m !== null; m = re.exec(root.html)) out.push(elementAt(root.html, m.index));
  return out;
}
const done = (read: CatalogRead = READ): ReadState => ({
  phase: 'done',
  url: URL_OK,
  output: { readId: 'r1', filled: 8, elapsedMs: 2400 },
  read,
});

describe('EZD-1603 Add product card', () => {
  it('shows the board header and Link mode with the Product page URL field', () => {
    const root = render({ phase: 'idle' });
    expect(first(root, 'h2')?.textContent).toBe('Add product');
    expect(root.html).toContain('Paste a product page. We read the specs for you.');
    expect(tid(root, 'add-product-mode-link')?.getAttribute('aria-pressed')).toBe('true');
    expect(tid(root, 'add-product-mode-link')?.textContent).toBe('Link');
    expect(first(root, 'label')?.textContent).toBe('Product page URL');
    expect(tid(root, 'add-product-status')).toBeNull();
    expect(tid(root, 'add-product-fields')).toBeNull();
  });

  it('while reading, the status line says Reading page...', () => {
    const root = render({ phase: 'reading', url: URL_OK });
    expect(tid(root, 'add-product-status')?.textContent).toBe('Reading page...');
  });

  it('AC-EZD-1603-1: a done read shows the status line, the image and the eight rows with confidence dots', () => {
    const root = render(done());
    const status = tid(root, 'add-product-status')!;
    expect(status.getAttribute('data-state')).toBe('done');
    expect(status.textContent).toBe('Reading page... done8 fields filled2.4 s');
    expect(tid(root, 'add-product-thumb')?.getAttribute('src')).toBe(READ.thumbUrl);
    expect(tid(root, 'add-product-image')?.textContent).toContain(
      'Used as the catalog thumbnail. 3D uses a generic faucet at these dimensions.',
    );

    const value = (row: string) => tid(root, `add-product-value-${row}`)?.textContent;
    const dot = (row: string) => tid(root, `add-product-dot-${row}`);
    expect(value('name')).toBe('Pull-down kitchen faucet, 1 handle');
    expect(value('brand')).toBe('Larkspur');
    expect(value('model')).toBe('7594-MB');
    expect(value('size')).toBe('2 1/4 × 9 3/4 × 17 1/2');
    expect(value('finish')).toBe('Matte black');
    expect(value('price')).toBe('$289.00');
    expect(value('leadTime')).toBe('Ships in 2–4 days');
    expect(value('category')).toBe('Plumbing fixtures › Faucets');

    const rows = allPrefixed(root, 'add-product-row-').map((r) => first({ html: r.inner }, 'dt')?.textContent);
    expect(rows).toEqual(['Name', 'Brand', 'Model', 'W × D × H', 'Finish', 'Price', 'Lead time', 'Category']);
    for (const row of ['name', 'brand', 'model', 'finish', 'price', 'category']) {
      expect(dot(row)?.getAttribute('data-level')).toBe('high');
      expect(dot(row)?.getAttribute('title')).toBe('Read from spec table');
    }
    expect(dot('size')?.getAttribute('data-level')).toBe('check');
    expect(dot('size')?.getAttribute('title')).toBe('Check: Depth read as spout reach');
    expect(dot('leadTime')?.getAttribute('data-level')).toBe('guess');
    expect(dot('leadTime')?.getAttribute('title')).toBe('Low confidence: From banner, not spec table');
    expect(tid(root, 'add-product-legend')?.textContent).toBe('Read from spec tableCheckGuess');
    expect(tid(root, 'add-product-fallback')?.textContent).toContain("Page didn't read right?");
  });

  it('hides the Price row without See company costs (no pageCost sent)', () => {
    const { pageCost: _drop, ...noCost } = READ;
    const root = render(done(noCost));
    expect(tid(root, 'add-product-row-price')).toBeNull();
    expect(allPrefixed(root, 'add-product-row-').length).toBe(7);
  });

  it('no image found: no "Image found on page" block', () => {
    const root = render(done({ ...READ, thumbUrl: null }));
    expect(tid(root, 'add-product-image')).toBeNull();
    expect(root.html).not.toContain('Image found on page');
    expect(tid(root, 'add-product-fields')).not.toBeNull();
  });

  it('a row the read did not find has no dot', () => {
    const root = render(done({ ...READ, fields: { ...READ.fields, finish: null } }));
    expect(tid(root, 'add-product-value-finish')?.textContent).toBe('');
    expect(tid(root, 'add-product-dot-finish')).toBeNull();
    expect(tid(root, 'add-product-row-finish')?.getAttribute('data-level')).toBe('none');
  });

  it('a page that cannot be read shows the error and the fallback chips', () => {
    const root = render({ phase: 'failed', url: URL_OK, code: 'page_blocked' });
    expect(tid(root, 'add-product-error')?.textContent).toBe("Couldn't read this page.");
    expect(tid(root, 'add-product-fallback-text')?.textContent).toBe('Paste text');
    expect(tid(root, 'add-product-fallback-screenshot')?.textContent).toBe('Upload screenshot');
    expect(tid(root, 'add-product-fields')).toBeNull();
  });
});
