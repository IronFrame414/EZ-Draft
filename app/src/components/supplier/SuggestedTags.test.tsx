// EZD-918 (AC-EZD-918-1 "No suggested tag becomes a tag without Confirm"; S12 Decisions 3 "they show as dashed suggested
// tags and each needs Confirm"; S12 States "Loading ... while reading ... codes"; vault/build/assumptions/EZD-918.md
// Settled "Where suggested tags live until Confirm" ("Confirm all" is not offered), "Wording for Josh to confirm").
// Rendered in the real office catalog, English. Clicks are the e2e's (supplier-read-codes.spec.ts).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ReadCodesState, SuggestedTag } from '../../lib/supplier/tags';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { RenderingCard } from './RenderingCard';
import { SuggestedTags } from './SuggestedTags';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

// The stub's three suggestions (recordings/read-codes.ts).
const suggestions: SuggestedTag[] = [
  { index: 0, x: 0.44, y: 0.52, code: 'SB36', orderLineNo: 7 },
  { index: 1, x: 0.8, y: 0.55, code: 'B21', orderLineNo: 4 },
  { index: 2, x: 0.3, y: 0.24, code: 'W3030', orderLineNo: 11 },
];
const done: ReadCodesState = { status: 'done', jobId: 'j1', found: 3, suggestions };

const list = (read: ReadCodesState, canDecide = true) =>
  render(
    <SuggestedTags
      read={read}
      canDecide={canDecide}
      busy={null}
      selectedIndex={null}
      notice={null}
      onSelect={() => {}}
      onDecide={() => {}}
    />,
  );

describe('EZD-918 suggested tags', () => {
  it('each suggestion has its own Confirm and Skip, and there is no Confirm all', () => {
    const html = list(done);
    const rows = elements(html, 'supplier-suggestion-row');
    expect(rows.map((r) => textOf(elements(r.inner, 'supplier-suggestion-select')[0]!.inner))).toEqual([
      'Suggested · SB36',
      'Suggested · B21',
      'Suggested · W3030',
    ]);
    expect(elements(html, 'supplier-suggestion-confirm').map((b) => textOf(b.inner))).toEqual([
      'Confirm',
      'Confirm',
      'Confirm',
    ]);
    expect(elements(html, 'supplier-suggestion-skip')).toHaveLength(3);
    expect(html).not.toMatch(/Confirm all/i);
  });

  it('Confirm and Skip are off without Add markup, the lock or a connection', () => {
    const html = list(done, false);
    for (const b of [...elements(html, 'supplier-suggestion-confirm'), ...elements(html, 'supplier-suggestion-skip')]) {
      expect(attr(b.attrs, 'disabled')).not.toBeNull();
    }
  });

  it('a running read shows "Reading codes…" with a progress bar', () => {
    const html = list({ status: 'running', jobId: 'j1' });
    expect(textOf(elements(html, 'supplier-reading-codes')[0]!.inner)).toBe('Reading codes…');
    expect(html).toContain('<progress');
  });

  it('a read that found nothing says so; one that failed says so', () => {
    expect(textOf(elements(list({ ...done, found: 0, suggestions: [] }), 'supplier-no-codes')[0]!.inner)).toBe(
      'No codes found in this image.',
    );
    expect(elements(list({ status: 'failed', jobId: 'j1' }), 'supplier-read-codes-failed')).toHaveLength(1);
    expect(elements(list({ status: 'none' }), 'supplier-suggested')).toEqual([]);
  });

  it('the rendering card draws the suggestions dashed at their points, apart from the tags', () => {
    const html = render(
      <RenderingCard
        file={{ id: 'f1', name: 'r.png', supplierName: null, kind: 'image', views: 1, url: 'https://x/f1' }}
        tags={[]}
        view={1}
        onView={() => {}}
        selectedId={null}
        onSelectTag={() => {}}
        onPlace={null}
        suggestions={suggestions}
        selectedSuggestion={1}
      />,
    );
    const shown = elements(html, 'supplier-suggested-tag');
    expect(shown.map((s) => textOf(s.inner))).toEqual(['Suggested · SB36', 'Suggested · B21', 'Suggested · W3030']);
    expect(attr(shown[0]!.attrs, 'style')).toBe('left:44%;top:52%');
    expect(attr(shown[1]!.attrs, 'data-selected')).toBe('true');
    // A suggestion is not a tag.
    expect(elements(html, 'supplier-tag')).toEqual([]);
  });
});
