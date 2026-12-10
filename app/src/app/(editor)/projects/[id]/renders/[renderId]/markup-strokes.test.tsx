// EZD-1216 (AC-EZD-1216-2 "Strokes drawn on a rendering appear on that render in S08b in the client colour with the
// client's name"; S08b Decision 4 (client pins in a second colour with the client's name); vault/build/assumptions/
// EZD-1204.md Settled "Client pins in S08b" (--ez-amber); EZD-1216.md Settled "What the office sees"): a client pin's
// pen strokes over the render, on first draw.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../../../../../lib/messages';
import { catalogFor } from '../../../../../../server/messages/catalog';
import type { RenderComment } from '../../../../../../server/renders/comments';
import { CommentsSection, PinLayer } from './Comments';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';

const pin = (over: Partial<RenderComment>): RenderComment => ({
  id: 'c1',
  n: 1,
  x: 0.46,
  y: 0.63,
  text: 'Staff note',
  kind: 'internal',
  author: 'Josh Bishop',
  createdAt: '2026-12-08T15:59:00Z',
  resolved: false,
  canModerate: false,
  ...over,
});

const MARKUP = pin({
  id: 'm1',
  n: 2,
  x: 0.25,
  y: 0.5,
  kind: 'client',
  author: 'Pat Hendricks',
  text: '',
  strokes: [
    [
      [0.25, 0.5],
      [0.5, 0.5],
    ],
    [
      [0.1, 0.1],
      [0.2, 0.3],
      [0.3, 0.1],
    ],
  ],
});

const html = (comments: RenderComment[], activeId: string | null = null) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <PinLayer
        box={{ left: 100, top: 50, width: 800, height: 400 }}
        transform="translate(0px, 0px) scale(1)"
        zoom={100}
        comments={comments}
        activeId={activeId}
        onSelect={() => {}}
        draft={null}
        draftN={3}
        online
        commentsUrl={`/api/projects/${P}/renders/${R}/comments`}
        fetchImpl={vi.fn() as never}
        onSaved={() => {}}
        onCancel={() => {}}
      />
    </MessagesProvider>,
  );

describe('EZD-1216 client strokes in S08b', () => {
  it('AC-EZD-1216-2: draws the client pin\'s strokes on the render in the client colour, named by the client', () => {
    const out = html([pin({}), MARKUP]);
    expect(out.split('data-testid="render-pin-strokes"').length - 1).toBe(1);
    const svg = out.match(/<svg[^>]*data-testid="render-pin-strokes"[^>]*>/)![0];
    expect(svg).toContain('aria-label="Pat Hendricks"');
    expect(svg).toContain('viewBox="0 0 800 400"');
    const lines = out.match(/<polyline[^>]*>/g) ?? [];
    expect(lines).toHaveLength(2);
    for (const l of lines) {
      expect(l).toContain('stroke="var(--ez-amber)"');
      expect(l).toContain('stroke-width="3"');
    }
    // The points in the 800 x 400 box: (0.25, 0.5) to (0.5, 0.5).
    expect(lines[0]).toContain('points="200,200 400,200"');
    // The pin at the first point, in the client colour.
    expect(out).toMatch(/left:25%;top:50%/);
    expect(out).toMatch(/data-kind="client"[^>]*>2</);
  });

  it('a staff pin has no strokes', () => {
    expect(html([pin({})])).not.toContain('render-pin-strokes');
  });

  it('a markup with no note shows the client name and no empty text in the popover', () => {
    const out = html([MARKUP], 'm1');
    expect(out).toContain('Pat Hendricks');
    expect(out).not.toContain('popoverText');
  });

  it('lists the markup with the client name and Client tag', () => {
    const out = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <CommentsSection
          comments={[MARKUP]}
          activeId={null}
          onSelect={() => {}}
          online
          commentsUrl={`/api/projects/${P}/renders/${R}/comments`}
          fetchImpl={vi.fn() as never}
          onChanged={() => {}}
        />
      </MessagesProvider>,
    );
    expect(out).toContain('Pat Hendricks');
    expect(out).toContain('render-comment-client-tag');
  });
});
