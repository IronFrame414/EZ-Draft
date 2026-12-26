// EZD-3135b (2.5D build spec "Selections and materials"; AC-EZD-3135b-1, AC-EZD-3135b-3; vault/build/assumptions/
// EZD-3135b.md): the Surfaces card's server render, its grouping by room and its two calls, in the real client
// catalog, English. Tapping Approve in a real browser: app/e2e/client-surface-approval.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SurfaceApprovals, fetchClientSurfaces, postSurfaceApproval } from './SurfaceApprovals';
import { surfacesByRoom, toClientSurfaces, type ClientSurface } from './client-page-model';

const ROOM = '10000000-0000-4000-8000-000000000001';
const CAB = '10000000-0000-4000-8000-000000000002';
const WALL = '10000000-0000-4000-8000-000000000003';
const BATH = '10000000-0000-4000-8000-000000000004';

const s = (o: Partial<ClientSurface> & Pick<ClientSurface, 'objectId' | 'slotKey' | 'name'>): ClientSurface => ({
  room: 'Kitchen',
  label: 'Floor',
  kind: 'color',
  swatch: null,
  thumb: null,
  approvedAt: null,
  ...o,
});

const FLOOR = s({ objectId: ROOM, slotKey: 'floor', name: 'Alabaster', swatch: '#EDEAE0' });
const FRONTS = s({
  objectId: CAB,
  slotKey: 'fronts',
  label: 'Cabinet B24, Fronts',
  name: 'Shaker door, white',
  kind: 'product_image',
  thumb: 'https://storage.test/door.webp?token=x',
});
const BAND = s({ objectId: WALL, slotKey: 'faces.left.b1', room: null, label: 'Wall, Left face, band 1', name: 'Subway 3x6' });
const BATH_FLOOR = s({ objectId: BATH, slotKey: 'floor', room: 'Bath', name: 'Hex white' });

const render = (initial?: ClientSurface[], online = true) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <SurfaceApprovals token="t" initial={initial} online={online} />
    </MessagesProvider>,
  );

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('EZD-3135b Surfaces card', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws nothing while it is read and nothing when the send froze no surface', () => {
    expect(render()).not.toContain('data-testid="client-surfaces"');
    expect(render([])).not.toContain('data-testid="client-surfaces"');
  });

  it('AC-EZD-3135b-1 lists the surfaces by room with name, swatch or image and an Approve button on each', () => {
    const html = render([FLOOR, BAND, FRONTS, BATH_FLOOR]);
    expect(html).toContain('>Surfaces</h2>');
    // Kitchen (first seen), then Bath, then the surfaces with no room under "Other".
    const rooms = [...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((m) => m[1]);
    expect(rooms).toEqual(['Kitchen', 'Bath', 'Other']);
    const names = [...html.matchAll(/data-testid="client-surface-name">([^<]+)</g)].map((m) => m[1]);
    expect(names).toEqual(['Alabaster', 'Shaker door, white', 'Hex white', 'Subway 3x6']);
    expect(html).toContain('Cabinet B24, Fronts');
    expect(html).toContain('background:#EDEAE0');
    expect(html).toContain('src="https://storage.test/door.webp?token=x"');
    expect(html).toContain('alt="Shaker door, white"');
    expect(count(html, 'data-testid="client-surface-approve"')).toBe(4);
    expect(html).toContain('aria-label="Approve Cabinet B24, Fronts: Shaker door, white"');
    expect(html).not.toContain('data-testid="client-surface-approved"');
  });

  it('AC-EZD-3135b-1 an approved surface shows Approved with the date; the others keep Approve', () => {
    const html = render([FLOOR, { ...FRONTS, approvedAt: '2026-12-24T15:00:00Z' }, BAND]);
    expect(count(html, 'data-testid="client-surface-approved"')).toBe(1);
    expect(html).toContain('Approved Dec 24, 2026');
    expect(count(html, 'data-testid="client-surface-approve"')).toBe(2);
    const front = html.slice(html.indexOf(`data-object-id="${CAB}"`), html.indexOf(`data-object-id="${WALL}"`));
    expect(front).toContain('Approved Dec 24, 2026');
    expect(front).not.toContain('client-surface-approve"');
  });

  it('Approve is disabled offline', () => {
    const html = render([FLOOR], false);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="client-surface-approve"|data-testid="client-surface-approve"[^>]*disabled=""/);
  });

  it('surfacesByRoom keeps the frozen order inside a room and puts the no-room group last', () => {
    expect(surfacesByRoom([BAND, FLOOR, BATH_FLOOR, FRONTS])).toEqual([
      { room: 'Kitchen', surfaces: [FLOOR, FRONTS] },
      { room: 'Bath', surfaces: [BATH_FLOOR] },
      { room: null, surfaces: [BAND] },
    ]);
  });

  it('AC-EZD-3135b-3 the read keeps only the card fields, never a price or supplier field', () => {
    const [one] = toClientSurfaces([
      { ...FLOOR, price: 12.5, cost: 4, supplier: 'Shop', link: 'https://shop.test', selectionId: 'x' },
    ]);
    expect(Object.keys(one!).sort()).toEqual(
      ['approvedAt', 'kind', 'label', 'name', 'objectId', 'room', 'slotKey', 'swatch', 'thumb'].sort(),
    );
    expect(toClientSurfaces([{ objectId: ROOM }, null, 'x'])).toEqual([]);
  });

  it('reads GET /api/c/<token>/surfaces and posts one approval with the surface only', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (init?.method === 'POST')
        return Response.json({ approval: { objectId: CAB, slotKey: 'fronts', approvedAt: '2026-12-24T15:00:00Z' } });
      return Response.json({ surfaces: [FLOOR] });
    });
    expect(await fetchClientSurfaces('tok')).toEqual([FLOOR]);
    expect(await postSurfaceApproval('tok', FRONTS)).toBe('2026-12-24T15:00:00Z');
    expect(calls[0]!.url).toBe('/api/c/tok/surfaces');
    expect(calls[0]!.init?.credentials).toBe('omit');
    expect(calls[1]!.url).toBe('/api/c/tok/surfaces');
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({ objectId: CAB, slotKey: 'fronts' });
  });

  it('a failed read or approval answers null', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: { code: 'invalid_input' } }, { status: 400 }));
    expect(await fetchClientSurfaces('tok')).toBeNull();
    expect(await postSurfaceApproval('tok', FRONTS)).toBeNull();
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    expect(await fetchClientSurfaces('tok')).toBeNull();
    expect(await postSurfaceApproval('tok', FRONTS)).toBeNull();
  });
});
