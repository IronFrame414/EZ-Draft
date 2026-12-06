// EZD-649 (phase-57 EZD-649 "Inspector: width, depth, and under Code: glazing (laminated, fully tempered,
// heat-strengthened, wired, approved plastic), product approval, roof slope (in 12), curb height, U-factor, SHGC,
// height above floor"; wording: vault/build/assumptions/EZD-649.md Settled row). Markup as LoftPanel.test.tsx.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import {
  productApprovalPatch,
  skylightAttributesChange,
  skylightLengthPatch,
  skylightNumberPatch,
  skylightOf,
} from './SkylightPanel';

const SKY = uid(649);

function objects(over: Record<string, unknown> = {}): Map<string, ObjectValue> {
  const m = baseObjects();
  m.set(SKY, {
    type: 'skylight',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'skylight',
        width: 22.5,
        depth: 46.5,
        impactRating: 'not_rated',
        glazing: null,
        productApproval: null,
        roofSlope: null,
        curbHeight: null,
        uFactor: null,
        shgc: null,
        heightAboveFloor: null,
        designPressure: null,
        ...over,
      },
    },
  });
  return m;
}

function render(objs: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects: objs });
  const ui = { ids: [SKY], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  );
}
const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

describe('EZD-649 skylight inspector', () => {
  it('shows the skylight fields in the Settled words, the code ones under Code', () => {
    const html = render(objects());
    expect(html).toContain('data-inspector-kind="skylight"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Skylight');
    const code = textOf(one(html, 'skylight-code').inner);
    for (const word of [
      'Glazing',
      'Laminated',
      'Fully tempered',
      'Heat-strengthened',
      'Wired',
      'Approved plastic',
      'Product approval',
      'Roof slope (in 12)',
      'Curb height',
      'U-factor',
      'SHGC',
      'Height above floor',
    ])
      expect(code, word).toContain(word);
    expect(html).toContain('Width');
    expect(html).toContain('Depth');
    for (const id of ['skylight-width', 'skylight-depth', 'skylight-glazing', 'skylight-roof-slope']) one(html, id);
  });

  it('titles a tubular skylight as one', () => {
    expect(textOf(one(render(objects({ kind: 'tubular' })), 'inspector-title').inner)).toBe('Tubular skylight');
  });

  it('disables the fields without Edit model', () => {
    const html = render(objects(), false);
    expect(html).toMatch(/data-testid="skylight-glazing"[^>]*disabled=""|disabled=""[^>]*data-testid="skylight-glazing"/);
  });

  it('reads typed values: an empty Code box is Not set, numbers in the schema range', () => {
    expect(skylightNumberPatch('roofSlope', '2')).toEqual({ ok: true, patch: { roofSlope: 2 } });
    expect(skylightNumberPatch('uFactor', '0.75')).toEqual({ ok: true, patch: { uFactor: 0.75 } });
    expect(skylightNumberPatch('shgc', '')).toEqual({ ok: true, patch: { shgc: null } });
    expect(skylightNumberPatch('shgc', '1.5').ok).toBe(false);
    expect(skylightNumberPatch('uFactor', 'abc').ok).toBe(false);
    expect(skylightLengthPatch('curbHeight', '4')).toEqual({ ok: true, patch: { curbHeight: 4 } });
    expect(skylightLengthPatch('curbHeight', '')).toEqual({ ok: true, patch: { curbHeight: null } });
    expect(skylightLengthPatch('width', '').ok).toBe(false);
    expect(productApprovalPatch('  FL1234 ')).toEqual({ productApproval: 'FL1234' });
    expect(productApprovalPatch('  ')).toEqual({ productApproval: null });
  });

  it('each edit is one undo step', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: objects(), onCommit });
    const glazing = () => skylightOf(store.getState().objects, SKY)!.attributes.glazing;
    const curb = () => skylightOf(store.getState().objects, SKY)!.attributes.curbHeight;
    store.applyEdit([skylightAttributesChange(store.getState().objects, SKY, { glazing: 'laminated' })!]);
    store.applyEdit([skylightAttributesChange(store.getState().objects, SKY, { curbHeight: 4 })!]);
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect([glazing(), curb()]).toEqual(['laminated', 4]);
    store.undo();
    expect([glazing(), curb()]).toEqual(['laminated', null]);
    store.undo();
    expect([glazing(), curb()]).toEqual([null, null]);
    // No change, no edit.
    expect(skylightAttributesChange(store.getState().objects, SKY, { glazing: null })).toBeNull();
  });
});
