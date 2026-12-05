// EZD-653 (AC-EZD-653-2 "Every inspector field edits the fireplace as one undo step and survives save and reload";
// phase-57 EZD-653 inspector field list; wording: vault/build/assumptions/EZD-653.md Settled "Wording for Josh to
// confirm" and Open wording rows). Markup through renderToStaticMarkup with the real InspectorPanel and the office
// catalog, English; the typing and clicks are proved in app/e2e/fireplace-tool.spec.ts. Lengths show as the 1/16"
// writer gives them: 36" is 3' 0", 24" is 2' 0", 20" is 1' 8", 12" is 1' 0".
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { FIREPLACE_DEFAULTS } from '../tools/fireplace-tool';
import { baseObjects, uid, F1 } from '../tools/test-utils/fixtures';
import {
  fireplaceAttributesChange,
  fireplaceLengthPatch,
  fireplaceOf,
  manufacturerModelPatch,
  type FireplaceAttributes,
} from './FireplaceSection';
import { InspectorPanel } from './InspectorPanel';

const P = (x: number, y: number): Point => ({ x, y });
const FP = uid(653);
const START: FireplaceAttributes = { ...FIREPLACE_DEFAULTS.masonry };

function withFireplace(): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(FP, {
    type: 'fireplace',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: P(120, 28), axis: P(-1, 0) },
      status: 'new',
      level: F1,
      attributes: { ...START },
    },
  });
  return objects;
}

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [FP], selectMore: false };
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
const valueOf = (html: string, testId: string) =>
  (
    new RegExp(`data-testid="${testId}"[^>]*value="([^"]*)"`).exec(html)?.[1] ??
    new RegExp(`value="([^"]*)"[^>]*data-testid="${testId}"`).exec(html)?.[1]
  )
    ?.replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");

const FIELDS = [
  'fireplace-construction',
  'fireplace-fuel',
  'fireplace-opening-width',
  'fireplace-opening-height',
  'fireplace-hearth-front',
  'fireplace-hearth-sides',
  'fireplace-chimney',
  'fireplace-surround',
  'fireplace-glass-doors',
  'fireplace-exterior-air',
  'fireplace-firebox-depth',
  'fireplace-rumford',
  'fireplace-hearth-thickness',
  'fireplace-extension-thickness',
  'fireplace-firebox-floor-above',
  'fireplace-mantel-height',
  'fireplace-mantel-projection',
  'fireplace-nearest-trim',
  'fireplace-manufacturer-model',
];

describe('EZD-653 fireplace inspector', () => {
  it('one fireplace alone shows every field with the Settled wording, and the Code fields under Code', () => {
    const html = render(withFireplace());
    expect(html).toContain('data-inspector-kind="fireplace"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Masonry fireplace');
    expect(textOf(one(html, 'inspector-subtitle').inner)).toBe('New');
    for (const id of FIELDS) one(html, id);
    const text = textOf(one(html, 'inspector').inner);
    for (const label of [
      'Fuel',
      'Opening width',
      'Opening height',
      'Hearth extension front',
      'Hearth extension sides',
      'Chimney',
      'Surround',
      'Glass doors',
      'Exterior air',
    ])
      expect(text, label).toContain(label);
    expect(one(html, 'fireplace-construction').inner).toMatch(
      /<option value="masonry" selected="">Masonry fireplace<\/option><option value="factory_built">Factory-built fireplace<\/option><option value="masonry_heater">Masonry heater<\/option>/,
    );
    expect(one(html, 'fireplace-fuel').inner).toMatch(
      /<option value="wood" selected="">Wood<\/option><option value="vented_gas">Vented gas<\/option><option value="gas_logs">Gas logs<\/option><option value="unvented_gas_logs">Unvented gas logs<\/option>/,
    );
    expect(one(html, 'fireplace-chimney').inner).toMatch(
      /<option value="masonry" selected="">Masonry<\/option><option value="factory_built">Factory-built<\/option><option value="none">None<\/option>/,
    );
    expect(one(html, 'fireplace-surround').inner).toMatch(
      /<option value="masonry_veneer" selected="">Masonry veneer<\/option><option value="tile">Tile<\/option><option value="other">Other<\/option>/,
    );
    expect(valueOf(html, 'fireplace-opening-width')).toBe(`3' 0"`);
    expect(valueOf(html, 'fireplace-opening-height')).toBe(`2' 0"`);
    expect(valueOf(html, 'fireplace-hearth-front')).toBe(`1' 8"`);
    expect(valueOf(html, 'fireplace-hearth-sides')).toBe(`1' 0"`);
    expect(html).toMatch(/<input type="checkbox" data-testid="fireplace-glass-doors"(?![^>]*checked)/);
    expect(html).toMatch(/<input type="checkbox" data-testid="fireplace-exterior-air" checked=""/);

    const code = textOf(one(html, 'fireplace-code').inner);
    for (const label of [
      'Code',
      'Firebox depth',
      'Rumford',
      'Hearth thickness',
      'Extension thickness',
      'Firebox floor above extension',
      'Mantel height',
      'Mantel projection',
      'Nearest combustible trim',
      'Manufacturer and model',
    ])
      expect(code, label).toContain(label);
    expect(valueOf(html, 'fireplace-firebox-depth')).toBe('');
    expect(valueOf(html, 'fireplace-manufacturer-model')).toBe('');
    expect(one(html, 'fireplace-rumford').inner).toMatch(
      /<option value="not_set" selected="">Not set<\/option><option value="yes">Yes<\/option><option value="no">No<\/option>/,
    );
    expect(html).not.toContain('data-testid="inspector-view-only"');
  });

  it('view only: every field is disabled and the View only badge shows', () => {
    const html = render(withFireplace(), false);
    expect(html).toContain('data-testid="inspector-view-only"');
    for (const id of FIELDS)
      expect(html, id).toMatch(
        new RegExp(`data-testid="${id}"[^>]*disabled=""|disabled=""[^>]*data-testid="${id}"`),
      );
  });

  it('typed values: lengths to the 1/16", an empty Code box is Not set, the model trimmed', () => {
    expect(fireplaceLengthPatch('openingWidth', `3' 6"`)).toEqual({ ok: true, patch: { openingWidth: 42 } });
    expect(fireplaceLengthPatch('openingWidth', '0')).toMatchObject({ ok: false, messageKey: 'office.length.refused' });
    expect(fireplaceLengthPatch('openingHeight', '')).toMatchObject({ ok: false });
    expect(fireplaceLengthPatch('hearthFront', '0')).toEqual({ ok: true, patch: { hearthFront: 0 } });
    expect(fireplaceLengthPatch('fireboxDepth', '20')).toEqual({ ok: true, patch: { fireboxDepth: 20 } });
    expect(fireplaceLengthPatch('fireboxDepth', ' ')).toEqual({ ok: true, patch: { fireboxDepth: null } });
    expect(fireplaceLengthPatch('fireboxDepth', '0')).toMatchObject({ ok: false });
    expect(fireplaceLengthPatch('mantelProjection', '0')).toEqual({ ok: true, patch: { mantelProjection: 0 } });
    expect(fireplaceLengthPatch('nearestTrim', '')).toEqual({ ok: true, patch: { nearestTrim: null } });
    expect(manufacturerModelPatch('  Acme FP-36  ')).toEqual({ manufacturerModel: 'Acme FP-36' });
    expect(manufacturerModelPatch('   ')).toEqual({ manufacturerModel: null });
  });

  it('AC-2 each field is one undo step that changes only its own value, and every value survives the stored form', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: withFireplace(), onCommit });
    const edits: Partial<FireplaceAttributes>[] = [
      { construction: 'factory_built' },
      { fuel: 'vented_gas' },
      { openingWidth: 30 },
      { openingHeight: 22 },
      { hearthFront: 16 },
      { hearthSides: 8 },
      { chimney: 'factory_built' },
      { surround: 'tile' },
      { glassDoors: true },
      { exteriorAir: false },
      { fireboxDepth: 20 },
      { rumford: false },
      { hearthThickness: 4 },
      { extensionThickness: 2 },
      { fireboxFloorAbove: 8 },
      { mantelHeight: 12 },
      { mantelProjection: 6 },
      { nearestTrim: 12 },
      { manufacturerModel: 'Acme FP-36' },
    ];
    const after: FireplaceAttributes[] = [];
    let acc = { ...START };
    for (const e of edits) {
      acc = { ...acc, ...e };
      after.push(acc);
    }
    edits.forEach((patch, i) => {
      const change = fireplaceAttributesChange(store.getState().objects, FP, patch);
      expect(change, JSON.stringify(patch)).not.toBeNull();
      store.applyEdit([change!]);
      expect(fireplaceOf(store.getState().objects, FP)?.attributes).toEqual(after[i]);
    });
    expect(onCommit).toHaveBeenCalledTimes(edits.length);
    expect(fireplaceAttributesChange(store.getState().objects, FP, { nearestTrim: 12 })).toBeNull();
    expect(fireplaceAttributesChange(store.getState().objects, FP, { openingWidth: 0 })).toBeNull();
    const stored = store.getState().objects.get(FP)!;
    expect(JSON.parse(JSON.stringify(stored.data)).attributes).toEqual(after[after.length - 1]);
    for (let i = edits.length - 2; i >= 0; i--) {
      store.undo();
      expect(fireplaceOf(store.getState().objects, FP)?.attributes).toEqual(after[i]);
    }
    store.undo();
    expect(fireplaceOf(store.getState().objects, FP)?.attributes).toEqual(START);
    expect(store.getState().objects.get(FP)!.data).toMatchObject({
      geometry: { center: P(120, 28), axis: P(-1, 0) },
      status: 'new',
      level: F1,
    });
  });

  it('a Code value goes back to Not set', () => {
    const store = createModelStore({ objects: withFireplace() });
    store.applyEdit([fireplaceAttributesChange(store.getState().objects, FP, { rumford: true })!]);
    expect(fireplaceOf(store.getState().objects, FP)?.attributes.rumford).toBe(true);
    store.applyEdit([fireplaceAttributesChange(store.getState().objects, FP, { rumford: null })!]);
    expect(fireplaceOf(store.getState().objects, FP)?.attributes.rumford).toBeNull();
  });
});
