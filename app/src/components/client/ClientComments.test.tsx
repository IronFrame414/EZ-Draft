// EZD-1204 (S18 Comment pin (numbered), Comment list item "Pin number, author ("You", "Josh"), text; Reply", Comment
// "Enters comment mode", States offline; board S18Client (pins 1 and 2 on the render; "You Can the island be 6"
// longer?", "Josh Beams stained to match the floor."; the footer Comment button); vault/build/assumptions/EZD-1204.md
// Settled "What the client sees", "Pin numbers on the client page", "Comment mode", "Offline"): the client page's pins,
// list and Comment button on first draw, and the numbering rule. Posting through the link in a browser:
// app/e2e/client-comments.spec.ts.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ClientCommentsProvider, CommentButton, CommentList, CommentPins } from './ClientComments';
import { pinAt, threadsFor, type ClientComment } from './client-page-model';

const R = 'render-1';

const c = (o: Partial<ClientComment> & { id: string; createdAt: string }): ClientComment => ({
  parentId: null,
  renderId: R,
  sheet: null,
  x: 0.5,
  y: 0.5,
  text: 'text',
  byClient: true,
  name: 'Pat Hendricks',
  resolved: false,
  ...o,
});

// The board's two comments, and a staff reply in the first thread.
const BOARD: ClientComment[] = [
  c({ id: 'b', createdAt: '2026-10-11T10:05:00Z', x: 0.72, y: 0.1, text: 'Beams stained to match the floor.' }),
  c({ id: 'a', createdAt: '2026-10-11T10:00:00Z', x: 0.65, y: 0.9, text: 'Can the island be 6" longer?' }),
  c({
    id: 'r',
    createdAt: '2026-10-11T11:00:00Z',
    parentId: 'a',
    x: null,
    y: null,
    byClient: false,
    name: 'Josh',
    text: 'Yes, we can.',
  }),
  c({ id: 'other', createdAt: '2026-10-11T09:00:00Z', renderId: 'render-2', text: 'Other render' }),
  c({ id: 'sheet', createdAt: '2026-10-11T09:30:00Z', renderId: null, sheet: 'A1.0', text: 'On the plan' }),
];

const html = (node: ReactElement, o: { online?: boolean; initial?: ClientComment[] } = {}) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <ClientCommentsProvider token="t" online={o.online ?? true} initial={o.initial ?? BOARD}>
        {node}
      </ClientCommentsProvider>
    </MessagesProvider>,
  );

const count = (markup: string, testId: string) => markup.split(`data-testid="${testId}"`).length - 1;

describe('EZD-1204 client comments', () => {
  it('numbers a target\'s top-level pins 1..n in creation order and hangs replies under their pin', () => {
    const threads = threadsFor(BOARD, { renderId: R });
    expect(threads.map((t) => [t.n, t.pin.id])).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    expect(threads[0]!.replies.map((r) => r.id)).toEqual(['r']);
    expect(threadsFor(BOARD, { sheet: 'A1.0' }).map((t) => t.pin.id)).toEqual(['sheet']);
    expect(threadsFor(BOARD, { renderId: 'render-3' })).toEqual([]);
  });

  it('a tap becomes fractions of the image box, clamped to it', () => {
    expect(pinAt({ x: 150, y: 80 }, { left: 100, top: 40, width: 200, height: 160 })).toEqual({ x: 0.25, y: 0.25 });
    expect(pinAt({ x: 900, y: 0 }, { left: 100, top: 40, width: 200, height: 160 })).toEqual({ x: 1, y: 0 });
    expect(pinAt({ x: 1, y: 1 }, { left: 0, top: 0, width: 0, height: 10 })).toBeNull();
  });

  it('draws the render\'s numbered pins where they were placed', () => {
    const markup = html(<CommentPins target={{ renderId: R }} />);
    expect(count(markup, 'client-comment-pin')).toBe(2);
    expect(markup).toContain('aria-label="Comment 1"');
    expect(markup).toContain('left:65%;top:90%');
    expect(markup).toContain('aria-label="Comment 2"');
    expect(markup).toContain('left:72%;top:10%');
  });

  it('lists each pin with its number, "You" for the client, the staff member\'s first name on a reply, and Reply', () => {
    const markup = html(<CommentList target={{ renderId: R }} />);
    expect(count(markup, 'client-comment-item')).toBe(2);
    expect(markup).toMatch(/>1<\/span>.*You<\/span> Can the island be 6&quot; longer\?/);
    expect(markup).toMatch(/>2<\/span>.*You<\/span> Beams stained to match the floor\./);
    expect(markup).toContain('Josh</span> Yes, we can.');
    expect(count(markup, 'client-comment-reply-open')).toBe(2);
    expect(markup).toContain('>Reply<');
    expect(markup).not.toContain('Other render');
  });

  it('shows no list for a target with no comments', () => {
    expect(html(<CommentList target={{ renderId: 'render-3' }} />)).not.toContain('client-comment-list');
  });

  it('Comment is in the footer, and Comment and Reply are disabled offline', () => {
    const on = html(<CommentButton />);
    expect(on).toContain('>Comment<');
    expect(on).toContain('aria-pressed="false"');
    expect(on).not.toContain('disabled');
    expect(html(<CommentButton />, { online: false })).toContain('disabled');
    const list = html(<CommentList target={{ renderId: R }} />, { online: false });
    const replies = list.match(/<button[^>]*data-testid="client-comment-reply-open"[^>]*>/g) ?? [];
    expect(replies).toHaveLength(2);
    for (const b of replies) expect(b).toContain('disabled=""');
  });
});
