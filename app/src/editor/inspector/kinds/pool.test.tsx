// EZD-659 (AC-EZD-659-3 "Each inspector edit is one undo step"; phase-57 EZD-659 "Inspector: kind, indoor or outdoor,
// self-contained listed unit, and under Code: listed integral GFCI"; wording: vault/build/assumptions/EZD-659.md
// Settled row "Pool, Spa or hot tub; Indoor, Self-contained listed unit; Code: Listed integral GFCI"). Markup through
// renderToStaticMarkup with the real InspectorPanel and the office catalog, English; the clicks are proved in
// app/e2e/pool-spa.spec.ts.
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { poolAttributesChange, poolOf } from './pool';

const P = (x: number, y: number): Point => ({ x, y });
const SPA = uid(659);
const START = {
  kind: 'spa',
  indoor: true,
  selfContained: false,
  integralGfci: null,
  rimHeight: null,
} as const;

function withSpa(): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(SPA, {
    type: 'pool',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary: [P(24, 24), P(108, 24), P(108, 84), P(24, 84)] },
      status: 'new',
      level: F1,
      attributes: { ...START },
    },
  });
  return objects;
}

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [SPA], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  ).replace(/&quot;/g, '"');
}

const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

describe('EZD-659 pool and spa inspector', () => {
  it('one spa alone shows its type, Indoor, Self-contained listed unit and, under Code, Listed integral GFCI', () => {
    const html = render(withSpa());
    expect(html).toContain('data-inspector-kind="pool"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Spa or hot tub');
    expect(textOf(one(html, 'inspector-subtitle').inner)).toBe('New');
    const kind = one(html, 'pool-kind').inner;
    expect(kind).toContain('>Pool</option>');
    expect(kind).toMatch(/<option value="spa" selected="">Spa or hot tub<\/option>/);
    expect(html).toMatch(/<input type="checkbox" data-testid="pool-indoor" checked=""/);
    expect(html).not.toMatch(/data-testid="pool-self-contained" checked=""/);
    expect(textOf(one(html, 'inspector').inner)).toContain('Self-contained listed unit');
    const code = textOf(one(html, 'pool-code').inner);
    expect(code).toContain('Code');
    expect(code).toContain('Listed integral GFCI');
    expect(one(html, 'pool-integral-gfci').inner).toMatch(
      /<option value="not_set" selected="">Not set<\/option>/,
    );
    expect(html).not.toContain('data-testid="inspector-view-only"');
  });

  it('view only: the fields are disabled and the View only badge shows', () => {
    const html = render(withSpa(), false);
    expect(html).toContain('data-testid="inspector-view-only"');
    for (const id of ['pool-kind', 'pool-indoor', 'pool-self-contained', 'pool-integral-gfci'])
      expect(html, id).toMatch(new RegExp(`data-testid="${id}"[^>]*disabled=""`));
  });

  it('AC-3 each edit is one undo step that changes only its own value', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: withSpa(), onCommit });
    const edits = [
      { kind: 'pool' as const },
      { indoor: false },
      { selfContained: true },
      { integralGfci: true },
    ];
    const after = [
      { ...START, kind: 'pool' },
      { ...START, kind: 'pool', indoor: false },
      { ...START, kind: 'pool', indoor: false, selfContained: true },
      { ...START, kind: 'pool', indoor: false, selfContained: true, integralGfci: true },
    ];
    edits.forEach((patch, i) => {
      const change = poolAttributesChange(store.getState().objects, SPA, patch);
      expect(change, JSON.stringify(patch)).not.toBeNull();
      store.applyEdit([change!]);
      expect(poolOf(store.getState().objects, SPA)?.attributes).toEqual(after[i]);
    });
    expect(onCommit).toHaveBeenCalledTimes(4);
    // The same value again is no edit.
    expect(poolAttributesChange(store.getState().objects, SPA, { integralGfci: true })).toBeNull();
    // Undo walks back one field at a time.
    for (let i = edits.length - 2; i >= 0; i--) {
      store.undo();
      expect(poolOf(store.getState().objects, SPA)?.attributes).toEqual(after[i]);
    }
    store.undo();
    expect(poolOf(store.getState().objects, SPA)?.attributes).toEqual(START);
    // The geometry, status and floor never change.
    const v = store.getState().objects.get(SPA)!;
    expect(v.data).toMatchObject({ status: 'new', level: F1 });
  });

  it('Listed integral GFCI goes back to Not set', () => {
    const store = createModelStore({ objects: withSpa() });
    store.applyEdit([
      poolAttributesChange(store.getState().objects, SPA, { integralGfci: false })!,
    ]);
    expect(poolOf(store.getState().objects, SPA)?.attributes.integralGfci).toBe(false);
    store.applyEdit([poolAttributesChange(store.getState().objects, SPA, { integralGfci: null })!]);
    expect(poolOf(store.getState().objects, SPA)?.attributes.integralGfci).toBeNull();
  });
});
