// EZD-1207 (AC-EZD-1207-1 "Choosing B swaps the render to B's"; S18 Option card, Compare; vault/build/assumptions/
// EZD-1207.md Settled rows "Swaps to that option's render", "Compare", AC added -3 and -4): the render card's slides
// with option renders, the slide a choice moves to, and the Compare columns. Expected values come from those rows.
import { describe, expect, it } from 'vitest';
import {
  compareColumns,
  compareGroup,
  firstSlideOf,
  gallerySlides,
  toClientOptionGroups,
  type ClientOptionGroup,
  type ClientRenderView,
} from './client-page-model';

const G = '70000000-0000-4000-8000-000000000001';
const OFFER = '90000000-0000-4000-8000-000000000001';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const C = '80000000-0000-4000-8000-00000000000c';
const VIEW1 = 'c0000000-0000-4000-8000-000000000001';
const VIEW2 = 'c0000000-0000-4000-8000-000000000002';

const opt = (optionId: string, label: string, name: string) => ({
  optionId,
  label,
  name,
  spec: null,
  thumb: `https://x.test/${label}-400.jpg`,
  src: `https://x.test/${label}-1600.jpg`,
});
const group = (chosen: string | null = null): ClientOptionGroup => ({
  groupId: G,
  offerId: OFFER,
  name: 'Ceiling beams',
  chosen,
  options: [opt(A, 'A', 'Box beams'), opt(B, 'B', 'Solid beams'), opt(C, 'C', 'Faux beams')],
});
const render = (id: string, designOptionId: string | null, cameraViewId: string | null): ClientRenderView => ({
  id,
  code: null,
  name: null,
  src: `https://x.test/${id}.jpg`,
  thumb: `https://x.test/${id}-t.jpg`,
  before: null,
  designOptionId,
  cameraViewId,
  sitePhotoId: null,
});

// K01 (a plain render), then A, B and C from view 1, then B from view 2.
const PLAIN = render('r-plain', null, null);
const RA1 = render('r-a1', A, VIEW1);
const RB1 = render('r-b1', B, VIEW1);
const RC1 = render('r-c1', C, VIEW1);
const RB2 = render('r-b2', B, VIEW2);
const RENDERS = [PLAIN, RA1, RB1, RC1, RB2];

const shown = (s: ReturnType<typeof gallerySlides>[number]) =>
  s.kind === 'render' ? s.render.id : `${s.option.label}:${s.render?.id ?? 'snapshot'}`;

describe('EZD-1207 gallery slides with option renders', () => {
  it('groups option renders by angle; before a choice each angle shows option A, else the first option with one', () => {
    const slides = gallerySlides(RENDERS, [group()], {});
    expect(slides.map(shown)).toEqual(['r-plain', 'A:r-a1', 'B:r-b2']);
  });

  it('AC-EZD-1207-1: choosing B swaps the render to B’s', () => {
    const before = gallerySlides(RENDERS, [group()], {});
    expect(shown(before[1]!)).toBe('A:r-a1');
    const after = gallerySlides(RENDERS, [group()], { [G]: B });
    expect(after.map(shown)).toEqual(['r-plain', 'B:r-b1', 'B:r-b2']);
    // Choosing B moves the gallery to the group's first slide, which now shows B.
    expect(firstSlideOf(after, G)).toBe(1);
  });

  it('AC-EZD-1207-3: an option with no render at an angle shows its snapshot there', () => {
    const slides = gallerySlides(RENDERS, [group()], { [G]: C });
    expect(slides.map(shown)).toEqual(['r-plain', 'C:r-c1', 'C:snapshot']);
    const s = slides[2]!;
    expect(s.kind === 'option' && s.option.thumb).toBe('https://x.test/C-400.jpg');
  });

  it('a group with no render gets one snapshot slide once an option is chosen, none before', () => {
    expect(gallerySlides([PLAIN], [group()], {}).map(shown)).toEqual(['r-plain']);
    const slides = gallerySlides([PLAIN], [group()], { [G]: B });
    expect(slides.map(shown)).toEqual(['r-plain', 'B:snapshot']);
    expect(firstSlideOf(slides, G)).toBe(1);
    expect(firstSlideOf(gallerySlides([PLAIN], [], {}), G)).toBe(-1);
  });

  it('a render of an option that is not on the send stays its own slide', () => {
    const stray = render('r-x', '80000000-0000-4000-8000-0000000000ff', VIEW1);
    expect(gallerySlides([stray], [group()], {}).map(shown)).toEqual(['r-x']);
  });
});

describe('EZD-1207 Compare', () => {
  it('AC-EZD-1207-4: shows the A, B and C renders sharing one camera view', () => {
    const slides = gallerySlides(RENDERS, [group()], {});
    // From the plain render's slide: the angle with the most option renders (view 1, three).
    const g = compareGroup([group()], slides[0]);
    expect(g?.groupId).toBe(G);
    const view = compareColumns(RENDERS, g!, slides[0]);
    expect(view.angle).toBe(VIEW1);
    expect(view.columns.map((c) => [c.option.label, c.render?.id ?? null])).toEqual([
      ['A', 'r-a1'],
      ['B', 'r-b1'],
      ['C', 'r-c1'],
    ]);
  });

  it('uses the current slide’s angle when it is an option render; a missing option shows its snapshot', () => {
    const slides = gallerySlides(RENDERS, [group()], {});
    const view = compareColumns(RENDERS, group(), slides[2]);
    expect(view.angle).toBe(VIEW2);
    expect(view.columns.map((c) => [c.option.label, c.render?.id ?? null])).toEqual([
      ['A', null],
      ['B', 'r-b2'],
      ['C', null],
    ]);
  });

  it('with no option render every column is a snapshot; no Compare for a group of one option', () => {
    expect(compareColumns([PLAIN], group(), undefined).columns.map((c) => c.render)).toEqual([null, null, null]);
    const one: ClientOptionGroup = { ...group(), options: [opt(A, 'A', 'Box beams')] };
    expect(compareGroup([one], undefined)).toBeNull();
    expect(compareGroup([], undefined)).toBeNull();
  });
});

describe('EZD-1207 option groups carry their offer id', () => {
  it('keeps the offer id and drops a group without one', () => {
    const raw = (offerId: unknown) => ({
      groups: [{ groupId: G, offerId, groupName: 'Ceiling beams', chosen: null, options: [{ optionId: A, label: 'A', name: 'Box beams' }] }],
    });
    expect(toClientOptionGroups(raw(OFFER))[0]?.offerId).toBe(OFFER);
    expect(toClientOptionGroups(raw(undefined))).toEqual([]);
    expect(toClientOptionGroups(raw('x'))).toEqual([]);
  });
});
