// EZD-1203 (AC-EZD-1203-5 "a camera-view render answers before = null, and the page draws no slider";
// vault/build/assumptions/EZD-1203.md Settled rows "Order, swipe and dots", "Before/after slider", "The AI label on
// client images", "Image sizes and links"; board S18Client "Before", "After"; wording rows in the same file): the render
// card's server render and its read of /api/c/<token>/renders. Swiping, dots and dragging in a real browser:
// app/e2e/client-renders.spec.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { RenderGallery, fetchClientRenders } from './RenderGallery';
import type { ClientRenderView } from './client-page-model';

const render = (initial?: ClientRenderView[]) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <RenderGallery token="t" initial={initial} />
    </MessagesProvider>,
  );

const slide = (id: string, o: Partial<ClientRenderView> = {}): ClientRenderView => ({
  id,
  code: 'K01',
  name: null,
  src: `https://storage.test/${id}/1600.jpg?token=x`,
  thumb: `https://storage.test/${id}/400.jpg?token=x`,
  before: null,
  designOptionId: null,
  cameraViewId: 'view-1',
  sitePhotoId: null,
  ...o,
});

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('EZD-1203 client render card', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws nothing while it is read and nothing when the send has no client-ready render', () => {
    expect(render()).not.toContain('data-testid="client-renders"');
    expect(render([])).not.toContain('data-testid="client-renders"');
    expect(render([slide('a')])).toContain('data-testid="client-renders"');
  });

  it('AC-EZD-1203-5 a camera-view render shows the image with no slider', () => {
    const html = render([slide('a')]);
    expect(html).toContain('src="https://storage.test/a/1600.jpg?token=x"');
    expect(html).not.toContain('role="slider"');
    expect(html).not.toContain('Before');
    expect(html).not.toContain('After');
  });

  it('a site-photo render shows the before/after slider, labelled "Before" and "After", starting at the middle', () => {
    const html = render([
      slide('p', { before: 'https://storage.test/photo.jpg?token=x', cameraViewId: null, sitePhotoId: 'ph' }),
    ]);
    expect(html).toContain('role="slider"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('aria-label="Before and after"');
    expect(html).toContain('>Before<');
    expect(html).toContain('>After<');
    expect(html).toContain('src="https://storage.test/photo.jpg?token=x"');
    expect(html).toContain('src="https://storage.test/p/1600.jpg?token=x"');
  });

  it('labels every slide "AI rendering · For illustration; drawings govern" over the clean preview', () => {
    const html = render([slide('a'), slide('b', { code: 'K02' })]);
    expect(count(html, 'AI rendering · For illustration; drawings govern')).toBe(2);
  });

  it('one slide has no dots; three slides have three dots, the first current', () => {
    expect(render([slide('a')])).not.toContain('Show rendering');
    const html = render([slide('a'), slide('b', { code: 'K02' }), slide('c', { code: 'K03' })]);
    expect(count(html, 'aria-label="Show rendering ')).toBe(3);
    expect(html).toContain('aria-label="Show rendering 1" aria-current="true"');
    expect(html).toContain('aria-label="Rendering 2 of 3"');
  });

  it('loads the first slide at once and the others lazily from the 1600 px preview; each dot is the 400 px thumb', () => {
    const html = render([slide('a'), slide('b', { code: 'K02' })]);
    expect(html).toMatch(/src="https:\/\/storage\.test\/a\/1600\.jpg\?token=x"[^>]*loading="eager"/);
    expect(html).toMatch(/src="https:\/\/storage\.test\/b\/1600\.jpg\?token=x"[^>]*loading="lazy"/);
    expect(html).toMatch(/aria-label="Show rendering 1"[^>]*><img[^>]*src="https:\/\/storage\.test\/a\/400\.jpg\?token=x"/);
    expect(html).toMatch(/aria-label="Show rendering 2"[^>]*><img[^>]*src="https:\/\/storage\.test\/b\/400\.jpg\?token=x"/);
  });

  it('only the shown slide can take focus (the others are inert)', () => {
    const html = render([slide('a'), slide('b', { code: 'K02' })]);
    expect(count(html, 'inert=""')).toBe(1);
  });

  it('uses the name, else the code, as the picture text', () => {
    expect(render([slide('a', { name: 'Kitchen island' })])).toContain('alt="Kitchen island"');
    expect(render([slide('a')])).toContain('alt="K-01"');
  });

  it('reads GET /api/c/<token>/renders with no cookies and no cache; any other answer is a failed read', async () => {
    const list = [slide('a')];
    const ok = vi.fn(async () => new Response(JSON.stringify({ renders: list }), { status: 200 }));
    vi.stubGlobal('fetch', ok);
    expect(await fetchClientRenders('a/b')).toEqual(list);
    expect(ok).toHaveBeenCalledWith('/api/c/a%2Fb/renders', { cache: 'no-store', credentials: 'omit' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    expect(await fetchClientRenders('t')).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    expect(await fetchClientRenders('t')).toBeNull();
  });

  // EZD-3146 (2.5D build spec "Image rules"; AC-EZD-3146-3): the gallery shows the same mark as the office.
  it('EZD-3146 an out-of-date slide shows "Out of date"; a current one does not', () => {
    const html = render([slide('a', { outOfDate: true }), slide('b', { code: 'K02', outOfDate: false })]);
    expect(count(html, 'data-testid="client-render-out-of-date"')).toBe(1);
    expect(html).toMatch(/data-render-id="a"[\s\S]*data-testid="client-render-out-of-date"[^>]*>Out of date<[\s\S]*data-render-id="b"/);
    expect(render([slide('c')])).not.toContain('Out of date');
  });
});
