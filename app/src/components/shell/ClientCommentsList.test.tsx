// EZD-1204 (assumptions EZD-1204 Settled "Where the contractor reads sheet comments": rows "{render code} · pin {n}",
// "Sheet {number} · pin {n}", "{client name} · {time}", Resolve; Open "Who may Resolve" (hidden without Edit model)):
// the Client comments list on first draw.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { OpenClientComment } from '../../server/sends/client-comments';
import { ClientCommentsList } from './ClientCommentsList';

const ROWS: OpenClientComment[] = [
  {
    id: 'a',
    renderCode: 'K-01',
    renderId: 'r1',
    href: '/projects/p1/renders/r1',
    sheet: null,
    n: 2,
    x: 0.25,
    y: 0.75,
    clientName: 'Pat Hendricks',
    text: 'Can the island be 6" longer?',
    createdAt: '2026-12-08T15:59:00Z',
    image: null,
  },
  {
    id: 'b',
    renderCode: null,
    renderId: null,
    href: null,
    sheet: 'A2.0',
    n: 1,
    x: 0.4,
    y: 0.6,
    clientName: 'Pat Hendricks',
    text: 'Move the door?',
    createdAt: '2026-12-08T16:00:00Z',
    image: { src: 'https://storage.test/02.webp', width: 2400, height: 1600 },
  },
];

const html = (canResolve: boolean) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <ClientCommentsList
        url="/api/projects/p1/client-comments"
        onBack={() => {}}
        fetchImpl={vi.fn(() => new Promise<Response>(() => {})) as never}
        initial={{ comments: ROWS, canResolve }}
      />
    </MessagesProvider>,
  );

describe('EZD-1204 Client comments list', () => {
  it('lists render and sheet rows; a render row opens S08b, a sheet row shows the page with the pin', () => {
    const out = html(true);
    expect(out).toContain('>Client comments<');
    expect(out).toContain('href="/projects/p1/renders/r1">K-01 · pin 2</a>');
    expect(out).toContain('Sheet A2.0 · pin 1');
    expect(out).toContain('Pat Hendricks · ');
    expect(out).toContain('data-testid="client-comments-sheet"');
    expect(out).toContain('src="https://storage.test/02.webp"');
    expect(out).toContain('left:40%;top:60%');
    expect(out.split('data-testid="client-comments-resolve"').length - 1).toBe(2);
  });

  it('hides Resolve from a member without Edit model', () => {
    expect(html(false)).not.toContain('client-comments-resolve');
  });
});
