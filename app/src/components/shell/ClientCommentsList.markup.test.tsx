// EZD-1216 (AC-EZD-1216-1 "the office Client comments list shows that sheet with both strokes and the note"; Q-0782;
// vault/build/assumptions/EZD-1216.md Settled "What the office sees"): a sheet row's client strokes drawn over the
// sheet's page, with the note, on first draw.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { OpenClientComment } from '../../server/sends/client-comments';
import { ClientCommentsList } from './ClientCommentsList';

const row = (over: Partial<OpenClientComment>): OpenClientComment => ({
  id: 'b',
  renderCode: null,
  renderId: null,
  href: null,
  sheet: 'A2.0',
  n: 1,
  x: 0.4,
  y: 0.6,
  clientName: 'Pat Hendricks',
  text: 'Move the door here',
  strokes: [
    [
      [0.4, 0.6],
      [0.5, 0.6],
    ],
    [
      [0.1, 0.2],
      [0.15, 0.25],
    ],
  ],
  createdAt: '2026-12-08T16:00:00Z',
  image: { src: 'https://storage.test/02.webp', width: 2400, height: 1600 },
  ...over,
});

const html = (rows: OpenClientComment[]) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <ClientCommentsList
        url="/api/projects/p1/client-comments"
        onBack={() => {}}
        fetchImpl={vi.fn(() => new Promise<Response>(() => {})) as never}
        initial={{ comments: rows, canResolve: true }}
      />
    </MessagesProvider>,
  );

describe('EZD-1216 client markup in the Client comments list', () => {
  it('AC-EZD-1216-1: a sheet row shows the page with both strokes, the pin and the note', () => {
    const out = html([row({})]);
    expect(out).toContain('Sheet A2.0 · pin 1');
    expect(out).toContain('Move the door here');
    expect(out).toContain('src="https://storage.test/02.webp"');
    const svg = out.match(/<svg[^>]*data-testid="client-comments-strokes"[^>]*>/)![0];
    expect(svg).toContain('aria-label="Pat Hendricks"');
    expect(svg).toContain('data-stroke-count="2"');
    expect(out.split('data-testid="client-comments-strokes-stroke"').length - 1).toBe(2);
    expect(out).toContain('stroke="var(--ez-amber)"');
    expect(out).toContain('left:40%;top:60%');
  });

  it('a markup with no note shows no empty text line', () => {
    const out = html([row({ text: '' })]);
    expect(out).toContain('client-comments-strokes');
    expect(out).not.toMatch(/class="[^"]*text[^"]*"><\/span>/);
  });
});
