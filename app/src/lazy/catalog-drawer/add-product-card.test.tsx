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
import { AddProductCardView, type AddProductCardViewProps, type ReadState } from './AddProductCard';
import { confirmRow, editField, initialDraft } from '../../components/catalog-drawer/add-product-fields';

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
// The text of a select's chosen option.
function selectedText(select: El): string | null {
  const m = /<option[^>]*\sselected=""[^>]*>([^<]*)<\/option>/.exec(select.inner);
  return m ? decode(m[1]!) : null;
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

    // EZD-1605: each value is an input (S09 "editable inline"); its value is the read value.
    const value = (row: string) => tid(root, `add-product-value-${row}`)?.getAttribute('value');
    const dot = (row: string) => tid(root, `add-product-dot-${row}`);
    expect(value('name')).toBe('Pull-down kitchen faucet, 1 handle');
    expect(value('brand')).toBe('Larkspur');
    expect(value('model')).toBe('7594-MB');
    expect(value('size')).toBe('2 1/4 × 9 3/4 × 17 1/2');
    expect(value('finish')).toBe('Matte black');
    expect(value('price')).toBe('$289.00');
    expect(value('leadTime')).toBe('Ships in 2–4 days');
    expect(selectedText(tid(root, 'add-product-value-category')!)).toBe('Plumbing fixtures');
    expect(selectedText(tid(root, 'add-product-value-subcategory')!)).toBe('Faucets');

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
    expect(tid(root, 'add-product-value-finish')?.getAttribute('value')).toBe('');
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

// EZD-1604 (S09 Controls "Mode toggle: Paste text: Shows a text area for pasted page text", "Mode toggle: Screenshot:
// Shows upload / paste-image target", "Chip: Paste text", "Chip: Upload screenshot"; Decision 2 "Three add modes:
// Link, Paste text, Screenshot. Screenshot accepts a file upload or a clipboard paste"; vault/build/assumptions/
// EZD-1604.md). Server markup only (no clicks here; the e2e spec clicks).
function renderWith(props: Partial<AddProductCardViewProps> & { state: ReadState }): Root {
  return {
    html: renderToStaticMarkup(
      <MessagesProvider language="en" messages={messages}>
        <AddProductCardView url={URL_OK} onUrl={() => {}} onRead={() => {}} onClose={() => {}} {...props} />
      </MessagesProvider>,
    ),
  };
}

describe('EZD-1604 Add product card: Paste text and Screenshot', () => {
  it('the three modes are buttons that take clicks; the pressed one is the open mode', () => {
    for (const mode of ['link', 'text', 'screenshot'] as const) {
      const root = renderWith({ state: { phase: 'idle' }, mode });
      for (const m of ['link', 'text', 'screenshot']) {
        const b = tid(root, `add-product-mode-${m}`)!;
        expect(b.getAttribute('disabled')).toBeNull();
        expect(b.getAttribute('aria-pressed')).toBe(m === mode ? 'true' : 'false');
      }
    }
    const root = renderWith({ state: { phase: 'idle' } });
    expect(['link', 'text', 'screenshot'].map((m) => tid(root, `add-product-mode-${m}`)?.textContent)).toEqual([
      'Link',
      'Paste text',
      'Screenshot',
    ]);
  });

  it('Paste text mode shows the text area and Read text, not the link field', () => {
    const empty = renderWith({ state: { phase: 'idle' }, mode: 'text', text: '' });
    expect(tid(empty, 'add-product-url')).toBeNull();
    const area = tid(empty, 'add-product-text')!;
    expect(area.tag).toBe('textarea');
    expect(area.getAttribute('maxLength')).toBe('100000');
    expect(area.getAttribute('placeholder')).toBe('Paste the text of the product page here.');
    expect(first(empty, 'label')?.textContent).toBe('Page text');
    // Nothing to read yet.
    expect(tid(empty, 'add-product-read-text')?.getAttribute('disabled')).toBe('');
    const filled = renderWith({ state: { phase: 'idle' }, mode: 'text', text: 'Larkspur 7594-MB' });
    expect(tid(filled, 'add-product-read-text')?.textContent).toBe('Read text');
    expect(tid(filled, 'add-product-read-text')?.getAttribute('disabled')).toBeNull();
    // While a read runs, a second one cannot start.
    const reading = renderWith({ state: { phase: 'reading', url: '' }, mode: 'text', text: 'Larkspur 7594-MB' });
    expect(tid(reading, 'add-product-read-text')?.getAttribute('disabled')).toBe('');
  });

  it('Screenshot mode shows the paste target and a file choice for PNG, JPEG, WebP or HEIC', () => {
    const root = renderWith({ state: { phase: 'idle' }, mode: 'screenshot' });
    expect(tid(root, 'add-product-url')).toBeNull();
    const target = tid(root, 'add-product-screenshot-target')!;
    expect(target.getAttribute('tabindex')).toBe('0');
    expect(target.textContent).toContain('Paste a screenshot here (Ctrl+V), or choose a file.');
    expect(tid(root, 'add-product-screenshot-choose')?.textContent).toBe('Choose file');
    const file = tid(root, 'add-product-screenshot-file')!;
    expect(file.getAttribute('type')).toBe('file');
    expect(file.getAttribute('accept')).toContain('image/png');
    expect(file.getAttribute('accept')).toContain('image/heic');
  });

  it('the link kept as source is shown in Paste text and Screenshot modes, not in Link mode', () => {
    for (const mode of ['text', 'screenshot'] as const) {
      const root = renderWith({ state: { phase: 'idle' }, mode, source: URL_OK });
      expect(tid(root, 'add-product-source')?.textContent).toBe(`Source: ${URL_OK}`);
    }
    expect(tid(renderWith({ state: { phase: 'idle' }, mode: 'text' }), 'add-product-source')).toBeNull();
    expect(tid(renderWith({ state: { phase: 'idle' }, source: URL_OK }), 'add-product-source')).toBeNull();
  });

  it('after a failed link read the chips are live', () => {
    const root = renderWith({ state: { phase: 'failed', url: URL_OK, code: 'page_blocked' } });
    expect(tid(root, 'add-product-fallback-text')?.getAttribute('disabled')).toBeNull();
    expect(tid(root, 'add-product-fallback-screenshot')?.getAttribute('disabled')).toBeNull();
  });

  it('a screenshot that cannot be used says why', () => {
    const say = (code: string) =>
      tid(renderWith({ state: { phase: 'failed', url: '', code }, mode: 'screenshot' }), 'add-product-error')?.textContent;
    expect(say('photo_type')).toBe('Use a PNG, JPEG, WebP or HEIC image.');
    expect(say('photo_size')).toBe('That image is over 20 MB.');
    expect(say('photo_unreadable')).toBe("That image can't be read.");
    expect(say('screenshot_unreadable')).toBe("That image can't be read.");
    expect(say('page_failed')).toBe("Couldn't read this page.");
  });

  it('a text read that is done shows the same rows as a link read', () => {
    const root = renderWith({ state: done({ ...READ, mode: 'text', thumbUrl: null }), mode: 'text', text: 'x' });
    expect(tid(root, 'add-product-status')?.getAttribute('data-state')).toBe('done');
    expect(tid(root, 'add-product-value-name')?.getAttribute('value')).toBe('Pull-down kitchen faucet, 1 handle');
    expect(allPrefixed(root, 'add-product-row-').length).toBe(8);
  });
});

// EZD-1605 (AC-EZD-1605-1 "Add to catalog stays disabled until each amber and red field is confirmed"; S09 Decision 3;
// Controls "Field rows: SKU, Cost, Sell price, Markup, Supplier, Rough-in, Cutout size, Spec sheet PDF, Allowance
// category, Texture/photo for rendering, Source URL", "Field rows for appliances"; Permissions; vault/build/
// assumptions/EZD-1605.md Settled rows). The recording's read has W × D × H amber and Lead time red; server markup of
// a given draft (the clicks are in app/e2e/catalog-add-product-confirm.spec.ts).
describe('EZD-1605 field confirmation', () => {
  const base = initialDraft(READ);
  const disabled = (root: Root, id: string) => tid(root, id)?.getAttribute('disabled') === '';

  it('AC-EZD-1605-1: Add to catalog and Add and place stay disabled until the amber and red rows are confirmed', () => {
    const before = renderWith({ state: done(), draft: base, canPlace: true });
    expect(tid(before, 'add-product-add')?.textContent).toBe('Add to catalog');
    expect(tid(before, 'add-product-add-place')?.textContent).toBe('Add and place');
    expect(disabled(before, 'add-product-add')).toBe(true);
    expect(disabled(before, 'add-product-add-place')).toBe(true);
    expect(tid(before, 'add-product-note')?.textContent).toBe(
      'Confirm 2 fields to add. Tap the dot or edit the field.',
    );
    // The amber and red dots are buttons; green is not.
    expect(tid(before, 'add-product-dot-size')?.tag).toBe('button');
    expect(tid(before, 'add-product-dot-size')?.getAttribute('aria-pressed')).toBe('false');
    expect(tid(before, 'add-product-dot-leadTime')?.tag).toBe('button');
    expect(tid(before, 'add-product-dot-name')?.tag).toBe('span');

    const half = renderWith({ state: done(), draft: confirmRow(base, 'size'), canPlace: true });
    expect(disabled(half, 'add-product-add')).toBe(true);
    expect(tid(half, 'add-product-dot-size')?.getAttribute('aria-pressed')).toBe('true');
    expect(tid(half, 'add-product-row-size')?.getAttribute('data-confirmed')).toBe('true');
    expect(tid(half, 'add-product-note')?.textContent).toBe('Confirm 1 field to add. Tap the dot or edit the field.');

    const all = renderWith({ state: done(), draft: editField(confirmRow(base, 'size'), 'leadTime', 'In stock'), canPlace: true });
    expect(disabled(all, 'add-product-add')).toBe(false);
    // EZD-1606 Settled "Add and place": a faucet's card does not drag onto the plan, so Add and place stays off for it
    // (add-product-save.test.tsx has a sink, which places).
    expect(disabled(all, 'add-product-add-place')).toBe(true);
    expect(tid(all, 'add-product-note')).toBeNull();
  });

  it('Add and place keeps its own gate (EZD-1606: Edit model and the lock)', () => {
    const ready = confirmRow(confirmRow(base, 'size'), 'leadTime');
    const root = renderWith({ state: done(), draft: ready });
    expect(disabled(root, 'add-product-add')).toBe(false);
    expect(disabled(root, 'add-product-add-place')).toBe(true);
  });

  it('before a read the buttons are there and disabled', () => {
    const root = renderWith({ state: { phase: 'idle' } });
    expect(disabled(root, 'add-product-add')).toBe(true);
    expect(disabled(root, 'add-product-add-place')).toBe(true);
  });

  it('Name and Category are required; a value that cannot be read says so', () => {
    const ready = confirmRow(confirmRow(base, 'size'), 'leadTime');
    const noName = renderWith({ state: done(), draft: editField(ready, 'name', '') });
    expect(disabled(noName, 'add-product-add')).toBe(true);
    expect(tid(noName, 'add-product-note')?.textContent).toBe('Name and Category are needed.');
    const bad = renderWith({ state: done(), draft: editField(ready, 'size', '2 1/4 × 9') });
    expect(disabled(bad, 'add-product-add')).toBe(true);
    expect(tid(bad, 'add-product-problem-size')?.textContent).toBe(
      'Use lengths like 30, 2 1/4 or 2\'6", with × between them.',
    );
  });

  it('Price reads "· list" until edited', () => {
    expect(tid(renderWith({ state: done(), draft: base }), 'add-product-price-list')?.textContent).toBe('· list');
    expect(tid(renderWith({ state: done(), draft: editField(base, 'price', '300') }), 'add-product-price-list')).toBeNull();
  });

  it('the other rows, in the S09 order; Sell and Markup only with See sell prices', () => {
    const keys = (root: Root) =>
      allPrefixed(root, 'add-product-extra-').map((r) => first({ html: r.inner }, 'dt')?.textContent);
    expect(keys(renderWith({ state: done(), draft: base, seeSellPrices: true }))).toEqual([
      'SKU',
      'Sell price',
      'Markup',
      'Supplier',
      'Rough-in',
      'Cutout size',
      'Spec sheet PDF',
      'Allowance category',
      'Texture/photo',
      'Source URL',
    ]);
    const noSell = renderWith({ state: done(), draft: base });
    expect(keys(noSell)).not.toContain('Sell price');
    expect(keys(noSell)).not.toContain('Markup');
    expect(tid(noSell, 'add-product-input-sourceUrl')?.getAttribute('value')).toBe(URL_OK);
  });

  it('Sell = cost × (1 + markup): 100.00 at 35% shows $135.00; no markup shows —', () => {
    const cost = editField(base, 'price', '100.00');
    expect(tid(renderWith({ state: done(), draft: cost, seeSellPrices: true }), 'add-product-sell')?.textContent).toBe('—');
    const sell = renderWith({ state: done(), draft: editField(cost, 'markup', '35'), seeSellPrices: true });
    expect(tid(sell, 'add-product-sell')?.textContent).toBe('$135.00');
  });

  it('appliance rows show for a disposal, not for a faucet', () => {
    expect(tid(renderWith({ state: done(), draft: base }), 'add-product-extra-volts')).toBeNull();
    const disposal = renderWith({ state: done(), draft: editField(base, 'subcategory', 'disposal') });
    const labels = allPrefixed(disposal, 'add-product-extra-').map((r) => first({ html: r.inner }, 'dt')?.textContent);
    expect(labels.slice(-5)).toEqual(['Volts', 'Amps', 'Gas', 'Water', 'Drain']);
    const volts = tid(disposal, 'add-product-input-volts')!;
    expect(volts.textContent).toBe('—120 V240 V');
  });
});
