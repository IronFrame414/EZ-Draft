// EZD-3130 AC-EZD-3130-1, -2, -3 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and
// size are pulled from the product page where the page allows it, else entered by hand"; vault/build/assumptions/
// EZD-3130.md). The browser reader (link-read-client.ts) with a stub fetch and a stub project channel, so no test
// reaches a supplier site or a model; the fill (link-read-fill.ts); and the forms' Read markup through
// renderToStaticMarkup in the real office catalog (English). Expected values come from the product page recording
// (server/ai/test-harness/recordings/product-page.ts): "Pull-down kitchen faucet, 1 handle", 2.25 in. wide, 17.5 in.
// high, which are 2 1/4" and 1' 5 1/2" (17.5 = 12 + 5.5) as packages/geometry/src/length.ts writes them.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { parseSelectionInput } from '../../lib/selections/material-selection';
import { catalogFor } from '../../server/messages/catalog';
import { createLinkReader, type LinkReadFill } from './link-read-client';
import { readFillText, readLinkError, savedLinkError } from './link-read-fill';
import { EMPTY_PRODUCT_IMAGE_FORM } from './product-image-form';
import { ProductImageFormView } from './ProductImageForm';
import {
  EMPTY_STONE_SLAB_FORM,
  stoneSlabFormErrors,
  stoneSlabFormOf,
  stoneSlabInputOf,
} from './stone-slab-form';
import { StoneSlabFormView } from './StoneSlabForm';
import { EMPTY_TILE_PLANK_FORM, tilePlankFormErrors, tilePlankInputOf } from './tile-plank-form';
import { TilePlankFormView } from './TilePlankForm';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const JOB = '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d';
const READ = '8b7c6d5e-4f3a-4b2c-9d0e-1f2a3b4c5d6e';
const PAGE = 'https://shop.example.com/kitchen/faucets/pull-down-kitchen-faucet-7594-mb';
const BASE = `/api/projects/${PROJECT}/material-selections`;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Listener = (p: { jobId: string; status: string; progress: number; attempts: number }) => void;

function stubChannel() {
  const listeners: Listener[] = [];
  let released = 0;
  const handle = {
    on: (_event: string, fn: Listener) => {
      listeners.push(fn);
      return () => listeners.splice(listeners.indexOf(fn), 1);
    },
    onResync: () => () => {},
    ready: Promise.resolve(),
  };
  return {
    channel: async () => ({ handle: handle as never, release: () => void released++ }),
    emit: (p: Parameters<Listener>[0]) => [...listeners].forEach((l) => l(p)),
    released: () => released,
    listening: () => listeners.length,
  };
}

/** A stub server: the read start, the job (running until `finish`), and the read's answer. */
function stubServer(opts: {
  start?: Response;
  job?: 'done' | 'failed';
  read?: Record<string, unknown>;
}) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  let finished = false;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (url === `${BASE}/read-link` && init?.method === 'POST')
      return opts.start ?? json(202, { jobId: JOB });
    if (url === `/api/jobs/${JOB}`) {
      if (!finished) return json(200, { job: { status: 'running', result: null } });
      if (opts.job === 'failed')
        return json(200, { job: { status: 'failed', error: 'page_blocked', result: null } });
      return json(200, {
        job: { status: 'done', result: { output: { readId: READ, filled: 8, elapsedMs: 900 } } },
      });
    }
    if (url === `${BASE}/read-link?id=${READ}`) return json(200, { read: opts.read });
    return json(404, {});
  };
  return { fetchImpl, calls, finish: () => void (finished = true) };
}

const RECORDED = {
  readId: READ,
  sourceUrl: PAGE,
  name: 'Pull-down kitchen faucet, 1 handle',
  width: 2.25,
  height: 17.5,
  imageUrl: 'http://127.0.0.1:54321/storage/v1/object/sign/media/t/thumb.webp?token=x',
};

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-3130 the browser reader', () => {
  it('AC-EZD-3130-1 starts the read, waits for the job on the channel, and answers the name, size and image only', async () => {
    const ch = stubChannel();
    const srv = stubServer({ job: 'done', read: { ...RECORDED, pageCost: 289 } });
    const read = createLinkReader(PROJECT, {
      fetchImpl: srv.fetchImpl,
      channel: ch.channel,
      quietSchedule: [],
    });
    const answer = read(PAGE);
    await flush();
    await flush();
    // Still running when the channel was ready: no answer until the job's finish arrives.
    expect(srv.calls.filter((c) => c.url === `/api/jobs/${JOB}`)).toHaveLength(1);
    srv.finish();
    ch.emit({ jobId: 'another', status: 'done', progress: 1, attempts: 1 });
    ch.emit({ jobId: JOB, status: 'done', progress: 1, attempts: 1 });
    const got = await answer;
    expect(got).toEqual({
      status: 'done',
      read: {
        readId: READ,
        name: 'Pull-down kitchen faucet, 1 handle',
        width: 2.25,
        height: 17.5,
        imageUrl: RECORDED.imageUrl,
      } satisfies LinkReadFill,
    });
    // Only the named keys are kept: a price the server might send never reaches the form.
    expect(JSON.stringify(got)).not.toContain('289');
    expect(srv.calls[0]).toEqual({ url: `${BASE}/read-link`, method: 'POST', body: { url: PAGE } });
    expect(ch.released()).toBe(1);
    expect(ch.listening()).toBe(0);
  });

  it('AC-EZD-3130-2 a read that fails, a page that cannot be read and a refused link each answer failed', async () => {
    const ch = stubChannel();
    const failed = stubServer({ job: 'failed' });
    failed.finish();
    expect(
      await createLinkReader(PROJECT, {
        fetchImpl: failed.fetchImpl,
        channel: ch.channel,
        quietSchedule: [],
      })(PAGE),
    ).toEqual({
      status: 'failed',
      reason: 'failed',
    });
    const gone = stubServer({ job: 'done', read: undefined });
    gone.finish();
    expect(
      await createLinkReader(PROJECT, {
        fetchImpl: gone.fetchImpl,
        channel: ch.channel,
        quietSchedule: [],
      })(PAGE),
    ).toEqual({
      status: 'failed',
      reason: 'failed',
    });
    const refused = stubServer({ start: json(400, { error: { code: 'invalid_url' } }) });
    expect(
      await createLinkReader(PROJECT, { fetchImpl: refused.fetchImpl, channel: ch.channel })(
        'ftp://x',
      ),
    ).toEqual({
      status: 'failed',
      reason: 'invalid_url',
    });
    expect(refused.calls).toHaveLength(1);
    const denied = stubServer({ start: json(403, { error: { code: 'permission_denied' } }) });
    expect(
      await createLinkReader(PROJECT, { fetchImpl: denied.fetchImpl, channel: ch.channel })(PAGE),
    ).toEqual({
      status: 'failed',
      reason: 'denied',
    });
  });
});

describe('EZD-3130 what a read fills', () => {
  it('AC-EZD-3130-1 the name, and the width and height as feet and inches', () => {
    expect(readFillText(RECORDED)).toEqual({
      name: 'Pull-down kitchen faucet, 1 handle',
      width: '2 1/4"',
      height: `1' 5 1/2"`,
    });
  });

  it('AC-EZD-3130-2 a read with no size fills only the name, so width and height stay as they were', () => {
    expect(readFillText({ ...RECORDED, width: null, height: null })).toEqual({
      name: 'Pull-down kitchen faucet, 1 handle',
    });
    expect(
      readFillText({ ...RECORDED, name: null, width: null, height: null, imageUrl: null }),
    ).toEqual({});
  });

  it('AC-EZD-3130-3 a link that is not http or https is refused before any read; an empty link may be saved', () => {
    for (const bad of [
      'ftp://shop.example.com/p',
      'javascript:alert(1)',
      'shop example',
      'mailto:a@b.c',
    ])
      expect(readLinkError(bad)).toBe('office.inspector.selections.product_image.error.link');
    expect(readLinkError('  ')).toBe('office.inspector.selections.link_read.link_required');
    expect(readLinkError(PAGE)).toBeNull();
    expect(savedLinkError('')).toBeNull();
    expect(savedLinkError('ftp://x')).toBe('office.inspector.selections.product_image.error.link');
  });

  it('AC-EZD-3130-1 a tile or plank and a stone or slab keep the link on their record', () => {
    const tile = tilePlankInputOf({
      ...EMPTY_TILE_PLANK_FORM,
      name: 'Oak',
      width: '7"',
      length: `4'`,
      link: PAGE,
    });
    expect(tile?.data).toMatchObject({ width: 7, length: 48, link: PAGE });
    expect(parseSelectionInput(tile)).toEqual(tile);
    const slab = stoneSlabInputOf({
      ...EMPTY_STONE_SLAB_FORM,
      name: 'Calacatta',
      width: `10' 6"`,
      height: `5' 3"`,
      link: PAGE,
    });
    expect(slab?.data).toEqual({
      imagePath: null,
      width: 126,
      height: 63,
      vein: 'horizontal',
      link: PAGE,
    });
    expect(parseSelectionInput(slab)).toEqual(slab);
    // No link typed: the record is as before, with no link key.
    expect(
      tilePlankInputOf({ ...EMPTY_TILE_PLANK_FORM, name: 'Oak', width: '7"', length: `4'` })?.data,
    ).not.toHaveProperty('link');
    // A refused link is refused beside its field and the record is not made.
    expect(
      tilePlankFormErrors(
        { ...EMPTY_TILE_PLANK_FORM, name: 'Oak', width: '7"', length: `4'`, link: 'ftp://x' },
        null,
        'edit',
      ),
    ).toEqual({
      link: 'office.inspector.selections.product_image.error.link',
    });
    expect(
      stoneSlabInputOf({
        ...EMPTY_STONE_SLAB_FORM,
        name: 'C',
        width: '1',
        height: '1',
        link: 'ftp://x',
      }),
    ).toBeNull();
    expect(
      stoneSlabFormErrors(
        { ...EMPTY_STONE_SLAB_FORM, name: 'C', width: '1', height: '1', link: 'ftp://x' },
        null,
        'edit',
      ),
    ).toEqual({
      link: 'office.inspector.selections.product_image.error.link',
    });
    // Editing a stored slab with a link shows it.
    expect(
      stoneSlabFormOf({
        id: READ,
        projectId: PROJECT,
        sourceSelectionId: null,
        createdAt: '',
        updatedAt: '',
        kind: 'stone_slab',
        name: 'Calacatta',
        data: { imagePath: null, width: 126, height: 63, vein: 'vertical', link: PAGE },
      }).link,
    ).toBe(PAGE);
  });
});

describe('EZD-3130 the Read markup', () => {
  const catalog = catalogFor('office', 'en');
  const render = (node: React.ReactElement) =>
    renderToStaticMarkup(<MessagesProvider language="en" messages={catalog as never}>{node}</MessagesProvider>);

  it('AC-EZD-3130-1 the filled product image form shows the values in editable fields and the read image', () => {
    const html = render(
      <ProductImageFormView
        mode="new"
        idBase="f"
        values={{
          productName: 'Pull-down kitchen faucet, 1 handle',
          width: '2 1/4"',
          height: `1' 5 1/2"`,
          link: PAGE,
        }}
        photoUrl={RECORDED.imageUrl}
        canRead
        linkStatus={{ kind: 'done' }}
      />,
    );
    for (const [testId, value] of [
      ['product-image-form-productName', 'Pull-down kitchen faucet, 1 handle'],
      ['product-image-form-width', '2 1/4&quot;'],
      ['product-image-form-height', '1&#x27; 5 1/2&quot;'],
      ['product-image-form-link', PAGE],
    ] as const) {
      const el = elements(html, testId)[0]!;
      expect(attr(el.attrs, 'value')).toBe(value);
      expect(el.attrs).not.toContain('disabled');
    }
    expect(attr(elements(html, 'product-image-form-photo')[0]!.attrs, 'src')).toContain(
      'http://127.0.0.1:54321/storage',
    );
    expect(textOf(elements(html, 'product-image-form-read')[0]!.inner)).toBe('Read');
    expect(textOf(elements(html, 'product-image-form-read-status')[0]!.inner)).toBe(
      'Filled from the page. Check the values and type what is missing.',
    );
    expect(html).not.toContain('289');
  });

  it('AC-EZD-3130-2 a failed read shows its message and leaves every field open; reading shows its status', () => {
    const failed = render(
      <TilePlankFormView
        mode="new"
        idBase="t"
        values={{ ...EMPTY_TILE_PLANK_FORM, link: PAGE }}
        canRead
        linkStatus={{ kind: 'failed', message: 'office.inspector.selections.link_read.failed' }}
      />,
    );
    expect(textOf(elements(failed, 'tile-plank-form-read-failure')[0]!.inner)).toBe(
      'That page couldn&#x27;t be read. Enter the details by hand.',
    );
    expect(failed).not.toContain('disabled');
    const reading = render(
      <StoneSlabFormView
        mode="new"
        idBase="s"
        values={EMPTY_STONE_SLAB_FORM}
        canRead
        linkStatus={{ kind: 'reading' }}
      />,
    );
    expect(textOf(elements(reading, 'stone-slab-form-read-status')[0]!.inner)).toBe(
      'Reading page...',
    );
    expect(elements(reading, 'stone-slab-form-read')[0]!.attrs).toContain('disabled');
    // Without a reader the link is a plain box with no Read button.
    const plain = render(
      <ProductImageFormView mode="new" idBase="p" values={EMPTY_PRODUCT_IMAGE_FORM} />,
    );
    expect(elements(plain, 'product-image-form-link')).toHaveLength(1);
    expect(elements(plain, 'product-image-form-read')).toHaveLength(0);
  });
});
