// EZD-920 (S12 Decisions 5 "With no tag selected, the inspector shows Suggested finishes: AI-matched catalog items (door
// style, color, counter, hardware), each with Confirm or Skip"; Q-0785 Confirm and Confirm and apply; AC-EZD-920-1;
// vault/build/assumptions/EZD-920.md Settled "What is suggested" ("that kind shows No catalog matches"), "What Confirm
// saves" ("Listed as Confirmed"; "Skip writes nothing and drops it from the list"), "Confirm and apply" ("hardware ...
// offers Confirm only"), "Wording for Josh to confirm"). Rendered in the real office catalog, English. Clicks are the
// e2e's (supplier-finishes.spec.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { emptyKinds, type FinishesState, type FinishRow } from '../../lib/supplier/finishes';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { finishKey, SuggestedFinishes } from './SuggestedFinishes';

const row = (id: string, over: Partial<FinishRow['item']> = {}, confirmed = false): FinishRow => ({
  item: { id, name: `Item ${id}`, brand: null, finish: null, line: null, ...over },
  confidence: 80,
  confirmed,
  appliedAt: null,
});

// The stub's read (recordings/suggest-finishes.ts): 2 door styles and 1 counter; the first door style confirmed.
const done: FinishesState = {
  status: 'done',
  jobId: 'j1',
  kinds: {
    ...emptyKinds(),
    door_style: [
      row('a', { line: 'Avalon', finish: 'White', name: 'B15 Avalon base' }, true),
      row('s', { line: 'Shaker', finish: 'Dove', name: 'B15 Shaker base' }),
    ],
    counter: [row('q', { name: 'Quartz Calacatta', finish: 'Honed' })],
    hardware: [row('h', { name: 'Bar pull' })],
  },
};

const render = (state: FinishesState, opts: { skipped?: string[]; canConfirm?: boolean; canApply?: boolean } = {}) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <SuggestedFinishes
        state={state}
        skipped={new Set(opts.skipped ?? [])}
        canConfirm={opts.canConfirm ?? true}
        canApply={opts.canApply ?? true}
        busy={null}
        notice={null}
        onConfirm={() => {}}
        onSkip={() => {}}
      />
    </MessagesProvider>,
  );

const kind = (html: string, k: string) => elements(html, `supplier-finish-kind-${k}`)[0]!.inner;

describe('EZD-920 Suggested finishes', () => {
  it('lists the four kinds under "Suggested finishes", a kind with nothing says "No catalog matches"', () => {
    const html = render(done);
    expect(html).toContain('Suggested finishes');
    const titles = ['door_style', 'color', 'counter', 'hardware'].map((k) => textOf(kind(html, k)));
    expect(titles[0]!.startsWith('Door style')).toBe(true);
    expect(titles[1]!.startsWith('Color')).toBe(true);
    expect(titles[2]!.startsWith('Counter')).toBe(true);
    expect(titles[3]!.startsWith('Hardware')).toBe(true);
    expect(textOf(elements(kind(html, 'color'), 'supplier-finish-none')[0]!.inner)).toBe('No catalog matches');
    expect(html).toContain('Suggestions come from the rendering. Sizes never do.');
  });

  it('a confirmed finish shows Confirmed and no buttons; the others have Confirm, Confirm and apply and Skip', () => {
    const doors = elements(render(done), 'supplier-finish-row');
    expect(doors.map((r) => attr(r.attrs, 'data-confirmed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(textOf(elements(doors[0]!.inner, 'supplier-finish-confirmed')[0]!.inner)).toBe('Confirmed');
    expect(elements(doors[0]!.inner, 'supplier-finish-confirm')).toEqual([]);
    expect(textOf(doors[1]!.inner)).toContain('Shaker');
    expect(elements(doors[1]!.inner, 'supplier-finish-confirm').map((b) => textOf(b.inner))).toEqual(['Confirm']);
    expect(elements(doors[1]!.inner, 'supplier-finish-apply').map((b) => textOf(b.inner))).toEqual([
      'Confirm and apply',
    ]);
    expect(elements(doors[1]!.inner, 'supplier-finish-skip').map((b) => textOf(b.inner))).toEqual(['Skip']);
  });

  it('hardware offers Confirm only (no model field)', () => {
    const hw = kind(render(done), 'hardware');
    expect(elements(hw, 'supplier-finish-confirm')).toHaveLength(1);
    expect(elements(hw, 'supplier-finish-apply')).toEqual([]);
  });

  it('a skipped suggestion drops from the list; a kind left empty says "No catalog matches"', () => {
    const html = render(done, { skipped: [finishKey('counter', 'q'), finishKey('door_style', 's')] });
    expect(elements(kind(html, 'counter'), 'supplier-finish-row')).toEqual([]);
    expect(textOf(elements(kind(html, 'counter'), 'supplier-finish-none')[0]!.inner)).toBe('No catalog matches');
    expect(elements(kind(html, 'door_style'), 'supplier-finish-row')).toHaveLength(1);
  });

  it('without Add markup or the lock Confirm is off; without Edit model Confirm and apply is off', () => {
    const off = render(done, { canConfirm: false });
    for (const b of [...elements(off, 'supplier-finish-confirm'), ...elements(off, 'supplier-finish-apply')]) {
      expect(attr(b.attrs, 'disabled')).not.toBeNull();
    }
    const noModel = render(done, { canApply: false });
    expect(elements(noModel, 'supplier-finish-apply').every((b) => attr(b.attrs, 'disabled') !== null)).toBe(true);
    expect(elements(noModel, 'supplier-finish-confirm').every((b) => attr(b.attrs, 'disabled') === null)).toBe(true);
  });

  it('a running read says so with a progress bar; a failed one says so', () => {
    const running = render({ status: 'running', jobId: 'j1', kinds: emptyKinds() });
    expect(textOf(elements(running, 'supplier-finishes-reading')[0]!.inner)).toBe('Suggesting finishes…');
    expect(running).toContain('<progress');
    expect(elements(render({ status: 'failed', jobId: 'j1', kinds: emptyKinds() }), 'supplier-finishes-failed')).toHaveLength(1);
  });
});
