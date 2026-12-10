// EZD-1112 (S08b Controls "Add comment pin: Top right overlay ... Next click on the image drops a numbered pin and opens
// a comment box. Pins numbered in order", "Comment pin: Click opens popover: author, time, text. Client pins from the
// share link show in a second color with the client's name", "Comment list item: Click highlights and scrolls to the
// pin", "Resolve / delete comment: Author or Edit model"; S08b Permissions "Add comment pin: View projects"; board
// S08bRenderView (Add comment pin in the tools bar, pins at 46% / 63% and 71% / 27%, "Comments" in the inspector);
// AC-EZD-1112-1; vault/build/assumptions/EZD-1112.md Settled "Pins": "pin_xy as fractions 0-1 of the image"). The pin
// rules and the markup on first draw; placing a pin in the browser is driven in app/e2e/render-comments.spec.ts.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../../../../../lib/messages';
import { catalogFor } from '../../../../../../server/messages/catalog';
import type { RenderComment } from '../../../../../../server/renders/comments';
import type { RenderView } from '../../../../../../server/renders/view';
import { CommentsSection, PinLayer } from './Comments';
import { panToPin, pinAt } from './render-view';
import { RenderViewScreen } from './RenderViewScreen';

const html = (node: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const tag = (markup: string, testId: string): string => {
  const m = markup.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  if (m === null) throw new Error(`no ${testId}`);
  return m[0];
};
const count = (markup: string, testId: string) =>
  markup.split(`data-testid="${testId}"`).length - 1;

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';

const pin = (over: Partial<RenderComment>): RenderComment => ({
  id: 'c1',
  n: 1,
  x: 0.46,
  y: 0.63,
  text: 'Island reads too long. Plan top is 76 1/2", check camera lens before sending.',
  kind: 'internal',
  author: 'Josh Bishop',
  createdAt: '2026-12-08T15:59:00Z',
  resolved: false,
  canModerate: false,
  ...over,
});

const PINS = [
  pin({ canModerate: true }),
  pin({
    id: 'c2',
    n: 2,
    x: 0.71,
    y: 0.27,
    text: 'Hood should be plaster, not tile. Matches spec.',
  }),
];

const view = (comments: RenderComment[], over: Partial<RenderView> = {}): RenderView => ({
  id: R,
  projectId: P,
  code: 'K01',
  name: 'Kitchen from family room',
  renderNo: 7,
  version: 3,
  versionCount: 3,
  tier: 'photoreal',
  status: 'needs_review',
  modelChanged: false,
  errorText: null,
  style: null,
  instructions: null,
  modelLabel: null,
  option: null,
  createdAt: '2026-10-08T15:58:00Z',
  createdBy: null,
  previewUrl: 'https://s/1600.jpg',
  hasFull: true,
  hasSitePhoto: false,
  beforeUrl: null,
  modelUrl: null,
  filmstrip: [],
  selections: [],
  comments,
  ...over,
});

const screen = (v: RenderView) =>
  html(
    <RenderViewScreen
      view={v}
      project={null}
      canEdit={false}
      canRender={false}
      fetchImpl={vi.fn() as never}
    />,
  );

const layer = (o: Partial<Parameters<typeof PinLayer>[0]> = {}) =>
  html(
    <PinLayer
      box={{ left: 100, top: 50, width: 800, height: 400 }}
      transform="translate(0px, 0px) scale(1)"
      zoom={100}
      comments={PINS}
      activeId={null}
      onSelect={() => {}}
      draft={null}
      draftN={3}
      online
      commentsUrl={`/api/projects/${P}/renders/${R}/comments`}
      fetchImpl={vi.fn() as never}
      onSaved={() => {}}
      onCancel={() => {}}
      {...o}
    />,
  );

describe('EZD-1112 comment pins', () => {
  it('Settled "Pins": a click lands on the image as fractions 0-1 of it, zoom and pan included; outside is no pin', () => {
    // An 800 x 400 image drawn at (100, 50): a click at (468, 302) is 46% across, 63% down.
    const rect = { left: 100, top: 50, width: 800, height: 400 };
    const at = pinAt(rect, 468, 302);
    expect(at?.x).toBeCloseTo(0.46, 10);
    expect(at?.y).toBeCloseTo(0.63, 10);
    expect(pinAt(rect, 100, 50)).toEqual({ x: 0, y: 0 });
    expect(pinAt(rect, 900, 450)).toEqual({ x: 1, y: 1 });
    expect(pinAt(rect, 99, 200)).toBeNull();
    expect(pinAt(rect, 500, 451)).toBeNull();
    // Zoomed to 200% and panned: the drawn image is 1600 x 800 starting at (-300, -150); its middle is still 0.5, 0.5.
    expect(pinAt({ left: -300, top: -150, width: 1600, height: 800 }, 500, 250)).toEqual({
      x: 0.5,
      y: 0.5,
    });
    expect(pinAt({ left: 0, top: 0, width: 0, height: 0 }, 0, 0)).toBeNull();
  });

  it('S08b Comment list item "scrolls to the pin": the pan that centres a pin; none at 100% and below', () => {
    // 800 x 400 box at 200%: the pin at 75% / 25% is 200 px right and 100 px up of the middle, doubled.
    expect(panToPin({ width: 800, height: 400 }, 200, { x: 0.75, y: 0.25 })).toEqual({
      x: -400,
      y: 200,
    });
    expect(panToPin({ width: 800, height: 400 }, 200, { x: 0.5, y: 0.5 })).toEqual({ x: 0, y: 0 });
    expect(panToPin({ width: 800, height: 400 }, 100, { x: 0.9, y: 0.1 })).toEqual({ x: 0, y: 0 });
  });

  it('S08b Add comment pin: in the top right tools bar, labelled as on the board; off for an unfinished render', () => {
    const out = screen(view(PINS));
    const button = tag(out, 'render-add-pin');
    expect(button).toContain('aria-label="Add comment pin"');
    expect(button).toContain('aria-pressed="false"');
    expect(button).not.toContain('disabled');
    expect(out.indexOf('data-testid="render-add-pin"')).toBeGreaterThan(
      out.indexOf('data-testid="render-tools"'),
    );
    expect(tag(screen(view(PINS, { status: 'running' })), 'render-add-pin')).toContain('disabled');
  });

  it('S08b Comment pin: numbered pins at their place on the image; the open one shows author, time and text', () => {
    const out = layer({ activeId: 'c1' });
    expect(tag(out, 'render-pins')).toContain('left:100px;top:50px;width:800px;height:400px');
    expect(count(out, 'render-pin')).toBe(2);
    expect(out).toContain('left:46%;top:63%');
    expect(out).toContain('left:71%;top:27%');
    expect(out).toMatch(/aria-label="Comment 1"[^>]*>1<\/button>/);
    expect(out).toMatch(/aria-label="Comment 2"[^>]*>2<\/button>/);
    expect(count(out, 'render-pin-popover')).toBe(1);
    const pop = out.slice(out.indexOf('data-testid="render-pin-popover"'));
    expect(pop).toContain('Josh Bishop');
    expect(pop).toContain('Island reads too long.');
    expect(pop).toMatch(/Dec 8, \d{1,2}:59 (AM|PM)/);
    expect(layer({ activeId: null })).not.toContain('render-pin-popover');
  });

  it("S08b Comment pin: client pins in a second colour with the client's name; pins keep their size when zoomed", () => {
    const out = layer({
      comments: [pin({ kind: 'client', author: 'Pat Hendricks', text: 'Love the island' })],
      activeId: 'c1',
      zoom: 200,
    });
    expect(tag(out, 'render-pin')).toContain('data-kind="client"');
    expect(out).toContain('Pat Hendricks');
    expect(out).toContain('scale(0.5)');
  });

  it('S08b Add comment pin "opens a comment box": the new pin takes the next number and a comment box', () => {
    const out = layer({ draft: { x: 0.2, y: 0.8 }, draftN: 3 });
    expect(tag(out, 'render-pin-draft')).toContain('aria-label="Comment 3"');
    expect(out).toContain('left:20%;top:80%');
    expect(tag(out, 'render-comment-input')).toContain('placeholder="Add a comment"');
    // Save waits for text.
    expect(tag(out, 'render-comment-save')).toContain('disabled');
  });

  it('S08b Comments: the inspector lists each pin with its number; Resolve and Delete only for the author or Edit model', () => {
    const out = html(
      <CommentsSection
        comments={PINS}
        activeId="c2"
        online
        commentsUrl="/x"
        fetchImpl={vi.fn() as never}
        onSelect={() => {}}
        onChanged={() => {}}
      />,
    );
    expect(out).toContain('>Comments</h2>');
    expect(count(out, 'render-comment')).toBe(2);
    expect(out).toContain('Hood should be plaster, not tile. Matches spec.');
    expect(count(out, 'render-comment-resolve')).toBe(1);
    expect(count(out, 'render-comment-delete')).toBe(1);
    expect(out).toMatch(/data-active=""[^>]*data-testid="render-comment"/);
    const resolved = html(
      <CommentsSection
        comments={[pin({ resolved: true, canModerate: true })]}
        activeId={null}
        online={false}
        commentsUrl="/x"
        fetchImpl={vi.fn() as never}
        onSelect={() => {}}
        onChanged={() => {}}
      />,
    );
    expect(resolved).toContain('>Resolved<');
    expect(tag(resolved, 'render-comment-resolve')).toContain('disabled');
    expect(resolved).toContain('>Reopen<');
  });

  it('S08b Comments with no pins yet', () => {
    expect(screen(view([]))).toContain('No comments yet.');
  });
});

// EZD-1204 (AC-EZD-1204-1 "A client pin appears on the render in S08b"; S08b Comment pin "Client pins from the share
// link show in a second color with the client's name", Decision 4; Q-0783; vault/build/assumptions/EZD-1204.md Settled
// "Client pins in S08b": --ez-amber, the client's name, a "Client" tag, the thread and Reply on a client pin only).
describe('EZD-1204 client pins in S08b', () => {
  const CLIENT = pin({
    id: 'c3',
    n: 3,
    x: 0.25,
    y: 0.75,
    kind: 'client',
    author: 'Pat Hendricks',
    text: 'Can the island be 6" longer?',
    replies: [
      {
        id: 'r1',
        text: 'Yes, to match the floor.',
        kind: 'internal',
        author: 'Josh Bishop',
        createdAt: '2026-12-08T16:10:00Z',
        canModerate: true,
      },
    ],
  });

  it('AC-EZD-1204-1: the client pin is drawn on the render in the client colour with its number', () => {
    const out = html(
      <PinLayer
        box={{ left: 0, top: 0, width: 800, height: 600 }}
        transform="none"
        zoom={1}
        comments={[...PINS, CLIENT]}
        activeId="c3"
        onSelect={() => {}}
        draft={null}
        draftN={4}
        online
        commentsUrl="/x"
        fetchImpl={vi.fn() as never}
        onSaved={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(count(out, 'render-pin')).toBe(3);
    const pins = out.match(/<button[^>]*data-testid="render-pin"[^>]*>\d+</g) ?? [];
    expect(pins.find((p) => p.endsWith('>3<'))).toContain('data-kind="client"');
    expect(out).toContain('left:25%;top:75%');
    // The popover names the client in the client colour.
    expect(out).toMatch(/data-kind="client"[^>]*>Pat Hendricks</);
  });

  it('the list item shows the client name with a Client tag, the thread, and Reply; a staff pin has no Reply', () => {
    const out = html(
      <CommentsSection
        comments={[...PINS, CLIENT]}
        activeId={null}
        online
        commentsUrl="/x"
        fetchImpl={vi.fn() as never}
        onSelect={() => {}}
        onChanged={() => {}}
      />,
    );
    expect(count(out, 'render-comment')).toBe(3);
    expect(out).toContain('Pat Hendricks');
    expect(out).toContain('data-testid="render-comment-client-tag">Client<');
    expect(count(out, 'render-comment-reply')).toBe(1);
    expect(out).toContain('Yes, to match the floor.');
    expect(count(out, 'render-comment-reply-open')).toBe(1);
    expect(out).toContain('>Reply<');
  });
});
