// EZD-650 (phase-57 EZD-650 "Inspector: width, height, impact rating (existing field), and under Code: glazed, design
// pressure, product approval number, automatic opener"; wording: vault/build/assumptions/EZD-650.md Settled rows
// "Wording for Josh to confirm", "Garage door number and schedule"). Markup as SkylightPanel.test.tsx.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, withWalls, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import {
  designPressurePatch,
  garageDoorApprovalPatch,
  garageDoorCodeChange,
  garageDoorOf,
} from './GarageDoorPanel';

const GD = uid(650);

function objects(over: Record<string, unknown> = {}, code?: Record<string, unknown>): Map<string, ObjectValue> {
  const m = withWalls(baseObjects(), 1, [{ x: 0, y: 0 }, { x: 288, y: 0 }, { x: 288, y: 240 }, { x: 0, y: 240 }], true);
  m.set(GD, {
    type: 'opening',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x: 144, y: 0 }, hostWallId: uid(1), axis: null },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'garage_door',
        width: 192,
        height: 84,
        roughOpening: { width: 192, height: 84 },
        sillHeight: 0,
        number: 3,
        swing: null,
        hand: null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
        ...over,
      },
      ...(code === undefined ? {} : { code }),
    },
  });
  return m as Map<string, ObjectValue>;
}

function render(objs: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects: objs });
  const ui = { ids: [GD], selectMore: false };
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

describe('EZD-650 garage door inspector', () => {
  it('is the opening inspector of a garage door: numbered as a door, its size and impact rating, no swing or sill', () => {
    const html = render(objects());
    expect(html).toContain('data-opening-kind="garage_door"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Garage door 3');
    one(html, 'inspector-width');
    one(html, 'inspector-opening-height');
    expect(html).toContain('Impact rating');
    expect(elements(html, 'inspector-swing-hand')).toHaveLength(0);
    expect(elements(html, 'inspector-sill')).toHaveLength(0);
  });

  it('shows Glazed, Design pressure, Product approval number and Automatic opener under Code, in the Settled words', () => {
    const html = render(objects());
    const code = textOf(one(html, 'garage-door-code').inner);
    for (const word of ['Code', 'Glazed', 'Design pressure', 'Product approval number', 'Automatic opener', 'Not set'])
      expect(code, word).toContain(word);
    for (const id of ['garage-door-glazed', 'garage-door-design-pressure', 'garage-door-product-approval', 'garage-door-opener'])
      one(html, id);
  });

  it('shows the stored values', () => {
    const html = render(objects({ glazed: true, designPressure: 40, productApproval: 'FL 12345', opener: false }));
    expect(one(html, 'garage-door-design-pressure').attrs).toContain('value="40"');
    expect(one(html, 'garage-door-product-approval').attrs).toContain('value="FL 12345"');
  });

  it('the shared Code fields of a garage door are only its wind zone and required pressure (no second approval box)', () => {
    const html = render(objects());
    const keys = [...html.matchAll(/data-testid="inspector-code-field"[^>]*data-key="([a-z_]+)"/g)].map((m) => m[1]);
    expect(keys).not.toContain('product_approval');
    expect(keys).not.toContain('design_pressure_rating');
  });

  it('disables the fields without Edit model', () => {
    const html = render(objects(), false);
    expect(html).toMatch(/data-testid="garage-door-glazed"[^>]*disabled=""|disabled=""[^>]*data-testid="garage-door-glazed"/);
  });

  it('reads typed values: empty is Not set; a design pressure above 0', () => {
    expect(designPressurePatch('40')).toEqual({ ok: true, patch: { designPressure: 40 } });
    expect(designPressurePatch(' ')).toEqual({ ok: true, patch: { designPressure: null } });
    expect(designPressurePatch('0').ok).toBe(false);
    expect(designPressurePatch('abc').ok).toBe(false);
    expect(garageDoorApprovalPatch('  FL 12345 ')).toEqual({ productApproval: 'FL 12345' });
    expect(garageDoorApprovalPatch('')).toEqual({ productApproval: null });
  });

  it('each edit is one undo step, and keeps the door’s Code fields', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: objects({}, { required_design_pressure: 45 }), onCommit });
    const a = () => garageDoorOf(store.getState().objects, GD)!.data.attributes;
    store.applyEdit([garageDoorCodeChange(store.getState().objects, GD, { glazed: true })!]);
    store.applyEdit([garageDoorCodeChange(store.getState().objects, GD, { opener: true })!]);
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect([a().glazed, a().opener]).toEqual([true, true]);
    expect((store.getState().objects.get(GD)!.data as { code?: unknown }).code).toEqual({ required_design_pressure: 45 });
    store.undo();
    expect([a().glazed, a().opener ?? null]).toEqual([true, null]);
    // No change, no edit; a door that is not a garage door is not one.
    expect(garageDoorCodeChange(store.getState().objects, GD, { glazed: true })).toBeNull();
    expect(garageDoorOf(store.getState().objects, uid(1))).toBeNull();
  });
});
