// EZD-1216 (Q-0782 "simple pen is all they need": freehand strokes in one colour and width with Undo and Clear, no
// shapes, colours or eraser; AC-EZD-1216-3, AC-EZD-1216-4; vault/build/assumptions/EZD-1216.md Settled "where it is
// stored" (at most 50 strokes of 2,000 points, fractions 0-1, one colour --ez-red, 3 px), "The pen on the phone"
// (Mark up beside Comment, disabled offline and after approval, "Connect to mark up")): the pen's rules and its first
// draw. Drawing with a pointer, Undo, Clear and Post in a browser: app/e2e/client-markup.spec.ts.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ClientCommentsProvider, CommentPins, MarkupButton } from './ClientComments';
import { PenStrokes } from './PenStrokes';
import {
  PEN_COLOR,
  PEN_WIDTH_PX,
  STROKE_MAX,
  STROKE_POINTS_MAX,
  penClear,
  penExtend,
  penStart,
  penUndo,
  strokePath,
  strokePoint,
  strokesValid,
  type ClientComment,
  type PenDraft,
  type Stroke,
} from './client-page-model';

const html = (node: ReactElement, o: { online?: boolean; approved?: boolean; initial?: ClientComment[] } = {}) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <ClientCommentsProvider
        token="t"
        online={o.online ?? true}
        approved={o.approved ?? false}
        initial={o.initial ?? []}
      >
        {node}
      </ClientCommentsProvider>
    </MessagesProvider>,
  );

const count = (markup: string, testId: string) => markup.split(`data-testid="${testId}"`).length - 1;

const line = (n: number): Stroke => Array.from({ length: n }, (_, i) => [i / Math.max(1, n), 0.5]);

describe('EZD-1216 client pen markup', () => {
  it('AC-EZD-1216-3: Undo removes only the last stroke; Clear removes all', () => {
    let d: PenDraft = { strokes: [] };
    d = penStart(d, [0.1, 0.1]);
    d = penExtend(d, [0.2, 0.2]);
    d = penStart(d, [0.5, 0.5]);
    d = penExtend(d, [0.6, 0.7]);
    expect(d.strokes).toEqual([
      [
        [0.1, 0.1],
        [0.2, 0.2],
      ],
      [
        [0.5, 0.5],
        [0.6, 0.7],
      ],
    ]);
    const undone = penUndo(d);
    expect(undone.strokes).toEqual([
      [
        [0.1, 0.1],
        [0.2, 0.2],
      ],
    ]);
    expect(penUndo(penUndo(undone)).strokes).toEqual([]);
    expect(penClear().strokes).toEqual([]);
  });

  it('the pen stops at 50 strokes and a stroke at 2,000 points (Settled limits)', () => {
    let d: PenDraft = { strokes: [] };
    for (let i = 0; i < 51; i++) d = penStart(d, [0, 0]);
    expect(d.strokes).toHaveLength(50);
    let e: PenDraft = penStart({ strokes: [] }, [0, 0]);
    for (let i = 0; i < 2100; i++) e = penExtend(e, [0.5, 0.5]);
    expect(e.strokes[0]).toHaveLength(2000);
    expect(STROKE_MAX).toBe(50);
    expect(STROKE_POINTS_MAX).toBe(2000);
  });

  it('AC-EZD-1216-4: a payload over the limit is not a valid stroke list', () => {
    expect(strokesValid([line(2)])).toBe(true);
    expect(strokesValid(Array.from({ length: 50 }, () => line(2000)))).toBe(true);
    expect(strokesValid(Array.from({ length: 51 }, () => line(2)))).toBe(false);
    expect(strokesValid([line(2001)])).toBe(false);
    expect(strokesValid([])).toBe(false);
    expect(strokesValid([[]])).toBe(false);
    expect(strokesValid([[[1.1, 0.5]]])).toBe(false);
    expect(strokesValid([[[-0.1, 0.5]]])).toBe(false);
    expect(strokesValid([[[0.5]]])).toBe(false);
    expect(strokesValid([[[0.5, '0.5']]])).toBe(false);
    expect(strokesValid('x')).toBe(false);
  });

  it('a pointer becomes a point in fractions of the image box, clamped and kept to 4 decimals', () => {
    expect(strokePoint({ x: 150, y: 80 }, { left: 100, top: 40, width: 200, height: 160 })).toEqual([0.25, 0.25]);
    expect(strokePoint({ x: 900, y: -5 }, { left: 100, top: 40, width: 200, height: 160 })).toEqual([1, 0]);
    expect(strokePoint({ x: 100 + 200 / 3, y: 40 }, { left: 100, top: 40, width: 200, height: 160 })).toEqual([
      0.3333, 0,
    ]);
    expect(strokePoint({ x: 1, y: 1 }, { left: 0, top: 0, width: 0, height: 10 })).toBeNull();
  });

  it('a stroke is drawn as a line through its points in the box (a single point as a dot)', () => {
    expect(
      strokePath(
        [
          [0, 0],
          [0.5, 0.25],
        ],
        200,
        100,
      ),
    ).toBe('0,0 100,25');
    expect(strokePath([[0.5, 0.5]], 200, 100)).toBe('100,50 100,50');
  });

  it('AC-EZD-1216-3: the pen has one colour and one width', () => {
    expect(PEN_COLOR).toBe('var(--ez-red)');
    expect(PEN_WIDTH_PX).toBe(3);
    const markup = renderToStaticMarkup(
      <PenStrokes
        strokes={[line(3), line(4)]}
        color={PEN_COLOR}
        testId="s"
      />,
    );
    expect(count(markup, 's-stroke')).toBe(2);
    expect(markup.match(/stroke="var\(--ez-red\)"/g)).toHaveLength(2);
    expect(markup.match(/stroke-width="3"/g)).toHaveLength(2);
  });

  it('Mark up sits beside Comment and is on when online and not approved', () => {
    const on = html(<MarkupButton />);
    expect(on).toContain('>Mark up<');
    expect(on).toContain('aria-pressed="false"');
    expect(on).not.toContain('disabled');
  });

  it('AC-EZD-1216-4: Mark up is disabled offline ("Connect to mark up") and once the send is approved', () => {
    const offline = html(<MarkupButton />, { online: false });
    expect(offline).toContain('disabled');
    expect(offline).toContain('>Connect to mark up<');
    const approved = html(<MarkupButton />, { approved: true });
    expect(approved).toContain('disabled');
    expect(approved).toContain('>Mark up<');
  });

  it('posted strokes are drawn on their image in the pen colour; the pen surface is not shown until Mark up', () => {
    const markup = html(<CommentPins target={{ renderId: 'r1' }} />, {
      initial: [
        {
          id: 'm',
          parentId: null,
          renderId: 'r1',
          sheet: null,
          x: 0.1,
          y: 0.2,
          text: '',
          strokes: [line(3), line(2)],
          byClient: true,
          name: 'Pat Hendricks',
          resolved: false,
          createdAt: '2026-12-01T10:00:00Z',
        },
      ],
    });
    expect(count(markup, 'client-comment-strokes')).toBe(1);
    expect(count(markup, 'client-comment-strokes-stroke')).toBe(2);
    expect(count(markup, 'client-comment-pin')).toBe(1);
    expect(markup).not.toContain('data-testid="client-pen"');
  });
});
