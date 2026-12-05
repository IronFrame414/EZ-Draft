// EZD-911 (S11 Send markup back toggle, Export markup; board S11 inspector footer "Send markup back", "PDF overlay",
// "DXF layer", "2 clouds and 3 comments over Rev C, red, with a revision legend. DXF exports to layer Z-MARKUP-WP.",
// "Export markup"; Q-0209; vault/build/assumptions/EZD-911.md Settled "Flow", "Wording for Josh to confirm"): the
// section rendered with the reference screen's messages, and its export run against a stubbed fetch.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { Markup } from './markup';
import { createMarkupStore } from './markup-store';
import { runMarkupExport, SendMarkupBack } from './SendMarkupBack';

const SENTENCE =
  'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.';
const P = 'proj-1';
const V = '33333333-3333-4333-8333-333333333333';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const row = (id: string, kind: Markup['kind'], extra: Partial<Markup> = {}): Markup => ({
  id,
  kind,
  geometry: { at: { x: 0, y: 0 } },
  text: null,
  number: null,
  authorId: 'u1',
  authorName: 'Josh Bishop',
  createdAt: '2026-12-03T10:00:00Z',
  ...extra,
});

// The board's markup: 2 clouds and 3 comments.
async function boardStore() {
  const markups = [
    row('c1', 'cloud', { geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } } }),
    row('c2', 'cloud', { geometry: { a: { x: 10, y: 0 }, b: { x: 14, y: 4 } } }),
    row('p1', 'comment', { number: 1, text: 'Hold 42 aisle' }),
    row('p2', 'comment', { number: 2 }),
    row('p3', 'comment', { number: 3 }),
    row('a1', 'arrow', { geometry: { from: { x: 0, y: 0 }, to: { x: 1, y: 0 } } }),
  ];
  const fetchImpl = vi.fn(async () =>
    Response.json({ markups, canAdd: true, canEditModel: true, me: 'u1' }, { status: 200 }),
  ) as unknown as typeof fetch;
  const store = createMarkupStore(P, fetchImpl);
  await store.load('r1');
  store.setUnits(1);
  return store;
}

describe('EZD-911 Send markup back', () => {
  it('shows the board: heading, PDF overlay chosen, the counts line, the tick box and Export markup off', async () => {
    const out = render(
      <SendMarkupBack projectId={P} versionId={V} revLabel="C" markup={await boardStore()} />,
    );
    const section = elements(out, 'send-markup-back')[0]!;
    expect(attr(section.attrs, 'data-format')).toBe('pdf');
    expect(out).toContain('>Send markup back</h3>');
    expect(textOf(elements(out, 'send-markup-pdf')[0]!.inner)).toBe('PDF overlay');
    expect(attr(elements(out, 'send-markup-pdf')[0]!.attrs, 'aria-pressed')).toBe('true');
    expect(textOf(elements(out, 'send-markup-dxf')[0]!.inner)).toBe('DXF layer');
    expect(attr(elements(out, 'send-markup-dxf')[0]!.attrs, 'aria-pressed')).toBe('false');
    expect(textOf(elements(out, 'send-markup-info')[0]!.inner)).toBe(
      '2 clouds and 3 comments over Arch rev C, red, with a revision legend. DXF exports to layer Z-MARKUP-WP.',
    );
    // Q-0209: the PDF overlay's tick box, unticked, and Export markup waits for it.
    const box = elements(out, 'send-markup-acknowledge')[0]!;
    expect(textOf(box.inner)).toBe(SENTENCE);
    expect(box.inner).not.toContain('checked=""');
    const button = elements(out, 'export-markup')[0]!;
    expect(textOf(button.inner)).toContain('Export markup');
    expect(attr(button.attrs, 'disabled')).toBe('');
  });

  it('says one cloud and one comment, and leaves the letter out for a version with none', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json(
        {
          markups: [
            row('c1', 'cloud', { geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } } }),
            row('p1', 'comment', { number: 1 }),
          ],
          canAdd: true,
          canEditModel: true,
          me: 'u1',
        },
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const store = createMarkupStore(P, fetchImpl);
    await store.load('r1');
    store.setUnits(1);
    const out = render(<SendMarkupBack projectId={P} versionId={V} revLabel={null} markup={store} />);
    expect(textOf(elements(out, 'send-markup-info')[0]!.inner)).toBe(
      '1 cloud and 1 comment over the reference, red, with a revision legend. DXF exports to layer Z-MARKUP-WP.',
    );
  });

  it('runs the PDF overlay with the tick, waits for the job and answers its file', async () => {
    const calls: { url: string; body?: unknown }[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (url === `/api/projects/${P}/exports` && init?.method === 'POST')
        return Response.json({ jobId: 'job-1' }, { status: 202 });
      if (url === '/api/jobs/job-1') return Response.json({ job: { status: calls.length < 3 ? 'running' : 'done' } });
      if (url === `/api/projects/${P}/exports?job=job-1`)
        return Response.json({ files: [{ name: 'A-101 markup.pdf', url: 'https://s/markup.pdf' }] });
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;
    const files = await runMarkupExport(P, { versionId: V, format: 'pdf' }, { fetch: fetchImpl, wait: async () => {} });
    expect(files).toEqual([{ name: 'A-101 markup.pdf', url: 'https://s/markup.pdf' }]);
    expect(calls[0]).toEqual({
      url: `/api/projects/${P}/exports`,
      body: { acknowledged: true, markup: { versionId: V, format: 'pdf' } },
    });
    expect(calls.at(-1)!.url).toBe(`/api/projects/${P}/exports?job=job-1`);
  });

  it('runs the DXF layer without the tick, and answers null when the job fails or the start is refused', async () => {
    const bodies: unknown[] = [];
    const failing = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)));
        return Response.json({ jobId: 'job-2' }, { status: 202 });
      }
      if (url === '/api/jobs/job-2') return Response.json({ job: { status: 'failed' } });
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;
    expect(await runMarkupExport(P, { versionId: V, format: 'dxf' }, { fetch: failing, wait: async () => {} })).toBeNull();
    expect(bodies).toEqual([{ markup: { versionId: V, format: 'dxf' } }]);

    const refused = vi.fn(async () => Response.json({ error: { code: 'permission_denied' } }, { status: 403 }));
    expect(
      await runMarkupExport(P, { versionId: V, format: 'dxf' }, { fetch: refused as never, wait: async () => {} }),
    ).toBeNull();
  });
});
