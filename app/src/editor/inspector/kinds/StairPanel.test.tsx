// EZD-645 (AC-EZD-645-2 "Each inspector field edits the stair as one undo step and the stair survives save and reload
// with every value"; phase-57 EZD-645 inspector field list; wording: vault/build/assumptions/EZD-645.md Settled rows
// "Wording for Josh to confirm (no board)" and "Handrail profile values"). Markup through renderToStaticMarkup with the
// real InspectorPanel and the office catalog, English; the typing and clicks are proved in app/e2e/stair.spec.ts.
// Lengths show as the 1/16" writer gives them: 36" is 3' 0", 7 3/4" is 7 3/4", 80" is 6' 8".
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
import {
  readRiserCount,
  stairAttributesChange,
  stairLengthPatch,
  stairOf,
  type StairAttributes,
} from './StairPanel';

const P = (x: number, y: number): Point => ({ x, y });
const STAIR = uid(645);
const START: StairAttributes = {
  shape: 'straight',
  width: 36,
  riserCount: 14,
  riserHeight: 7.75,
  treadDepth: 10,
  solidRisers: true,
  handrails: 'one_side',
  headroom: 80,
  topLanding: 36,
  bottomLanding: 36,
  location: 'interior',
  nosingProjection: null,
  handrailHeight: null,
  handrailProfile: null,
  underStairEnclosed: null,
  existingHandrailSound: null,
};

function withStair(): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(STAIR, {
    type: 'stair',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { point: P(24, 12), axis: P(0, 1) },
      status: 'new',
      level: F1,
      attributes: { ...START },
    },
  });
  return objects;
}

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [STAIR], selectMore: false };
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
// The box's value as typed text (the markup writes " as &quot; and ' as &#x27;).
const valueOf = (html: string, testId: string) =>
  (
    new RegExp(`data-testid="${testId}"[^>]*value="([^"]*)"`).exec(html)?.[1] ??
    new RegExp(`value="([^"]*)"[^>]*data-testid="${testId}"`).exec(html)?.[1]
  )
    ?.replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");

const FIELDS = [
  'stair-shape',
  'stair-width',
  'stair-risers',
  'stair-riser-height',
  'stair-tread-depth',
  'stair-solid-risers',
  'stair-handrails',
  'stair-headroom',
  'stair-top-landing',
  'stair-bottom-landing',
  'stair-location',
  'stair-nosing-projection',
  'stair-handrail-height',
  'stair-handrail-profile',
  'stair-under-enclosed',
  'stair-existing-handrail-sound',
];

describe('EZD-645 stair inspector', () => {
  it('one stair alone shows every field with the Settled wording, and the Code fields under Code', () => {
    const html = render(withStair());
    expect(html).toContain('data-inspector-kind="stair"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Stair');
    expect(textOf(one(html, 'inspector-subtitle').inner)).toBe('New');
    const text = textOf(one(html, 'inspector').inner);
    for (const label of [
      'Shape',
      'Width',
      'Risers',
      'Riser height',
      'Tread depth',
      'Solid risers',
      'Handrails',
      'Headroom',
      'Top landing',
      'Bottom landing',
      'Location',
    ])
      expect(text, label).toContain(label);
    for (const id of FIELDS) one(html, id);
    expect(one(html, 'stair-shape').inner).toMatch(
      /<option value="straight" selected="">Straight<\/option><option value="winder">Winder<\/option><option value="spiral">Spiral<\/option>/,
    );
    expect(one(html, 'stair-handrails').inner).toMatch(
      /<option value="none">None<\/option><option value="one_side" selected="">One side<\/option><option value="both_sides">Both sides<\/option>/,
    );
    expect(one(html, 'stair-location').inner).toMatch(
      /<option value="interior" selected="">Interior<\/option><option value="exterior">Exterior<\/option>/,
    );
    expect(valueOf(html, 'stair-width')).toBe(`3' 0"`);
    expect(valueOf(html, 'stair-risers')).toBe('14');
    expect(valueOf(html, 'stair-riser-height')).toBe('7 3/4"');
    expect(valueOf(html, 'stair-tread-depth')).toBe('10"');
    expect(valueOf(html, 'stair-headroom')).toBe(`6' 8"`);
    expect(valueOf(html, 'stair-top-landing')).toBe(`3' 0"`);
    expect(html).toMatch(/<input type="checkbox" data-testid="stair-solid-risers" checked=""/);

    const code = textOf(one(html, 'stair-code').inner);
    for (const label of [
      'Code',
      'Nosing projection',
      'Handrail height',
      'Handrail profile',
      'Space under stair enclosed',
      'Existing handrail sound',
    ])
      expect(code, label).toContain(label);
    expect(valueOf(html, 'stair-nosing-projection')).toBe('');
    expect(one(html, 'stair-handrail-profile').inner).toMatch(
      /<option value="not_set" selected="">Not set<\/option><option value="type_1">Type I round<\/option><option value="type_1_non_round">Type I non-round<\/option><option value="type_2">Type II<\/option><option value="other">Not graspable<\/option>/,
    );
    expect(one(html, 'stair-under-enclosed').inner).toMatch(
      /<option value="not_set" selected="">Not set<\/option><option value="yes">Yes<\/option><option value="no">No<\/option>/,
    );
    expect(html).not.toContain('data-testid="inspector-view-only"');
  });

  it('view only: every field is disabled and the View only badge shows', () => {
    const html = render(withStair(), false);
    expect(html).toContain('data-testid="inspector-view-only"');
    for (const id of FIELDS) expect(html, id).toMatch(new RegExp(`data-testid="${id}"[^>]*disabled=""|disabled=""[^>]*data-testid="${id}"`));
  });

  it('typed values: lengths to the 1/16", an empty Code box is Not set, risers a whole number from 1', () => {
    expect(stairLengthPatch('width', `3' 2"`)).toEqual({ ok: true, patch: { width: 38 } });
    expect(stairLengthPatch('riserHeight', '7 1/2')).toEqual({ ok: true, patch: { riserHeight: 7.5 } });
    expect(stairLengthPatch('width', '0')).toMatchObject({ ok: false, messageKey: 'office.length.refused' });
    expect(stairLengthPatch('width', '')).toMatchObject({ ok: false });
    expect(stairLengthPatch('topLanding', '0')).toEqual({ ok: true, patch: { topLanding: 0 } });
    expect(stairLengthPatch('nosingProjection', '1')).toEqual({ ok: true, patch: { nosingProjection: 1 } });
    expect(stairLengthPatch('nosingProjection', ' ')).toEqual({ ok: true, patch: { nosingProjection: null } });
    expect(stairLengthPatch('handrailHeight', '')).toEqual({ ok: true, patch: { handrailHeight: null } });
    expect(stairLengthPatch('handrailHeight', '0')).toMatchObject({ ok: false });
    expect(readRiserCount('15')).toBe(15);
    expect(readRiserCount(' 1 ')).toBe(1);
    expect(readRiserCount('0')).toBeNull();
    expect(readRiserCount('14.5')).toBeNull();
    expect(readRiserCount('')).toBeNull();
  });

  it('AC-2 each field is one undo step that changes only its own value', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: withStair(), onCommit });
    const edits: Partial<StairAttributes>[] = [
      { shape: 'winder' },
      { width: 42 },
      { riserCount: 13 },
      { riserHeight: 7.5 },
      { treadDepth: 11 },
      { solidRisers: false },
      { handrails: 'both_sides' },
      { headroom: 84 },
      { topLanding: 40 },
      { bottomLanding: 48 },
      { location: 'exterior' },
      { nosingProjection: 1 },
      { handrailHeight: 36 },
      { handrailProfile: 'type_1_non_round' },
      { underStairEnclosed: true },
      { existingHandrailSound: false },
    ];
    const after: StairAttributes[] = [];
    let acc = { ...START };
    for (const e of edits) {
      acc = { ...acc, ...e };
      after.push(acc);
    }
    edits.forEach((patch, i) => {
      const change = stairAttributesChange(store.getState().objects, STAIR, patch);
      expect(change, JSON.stringify(patch)).not.toBeNull();
      store.applyEdit([change!]);
      expect(stairOf(store.getState().objects, STAIR)?.attributes).toEqual(after[i]);
    });
    expect(onCommit).toHaveBeenCalledTimes(edits.length);
    // The same value again is no edit.
    expect(stairAttributesChange(store.getState().objects, STAIR, { existingHandrailSound: false })).toBeNull();
    // A value the schema refuses is no edit.
    expect(stairAttributesChange(store.getState().objects, STAIR, { riserCount: 0 })).toBeNull();
    // Every value survives the stored form (what save and reload read; the e2e reloads the page).
    const stored = store.getState().objects.get(STAIR)!;
    expect(JSON.parse(JSON.stringify(stored.data)).attributes).toEqual(after[after.length - 1]);
    // Undo walks back one field at a time.
    for (let i = edits.length - 2; i >= 0; i--) {
      store.undo();
      expect(stairOf(store.getState().objects, STAIR)?.attributes).toEqual(after[i]);
    }
    store.undo();
    expect(stairOf(store.getState().objects, STAIR)?.attributes).toEqual(START);
    // The geometry, status and floor never change.
    expect(store.getState().objects.get(STAIR)!.data).toMatchObject({
      geometry: { point: P(24, 12), axis: P(0, 1) },
      status: 'new',
      level: F1,
    });
  });

  it('a Code value goes back to Not set', () => {
    const store = createModelStore({ objects: withStair() });
    store.applyEdit([stairAttributesChange(store.getState().objects, STAIR, { handrailProfile: 'other' })!]);
    expect(stairOf(store.getState().objects, STAIR)?.attributes.handrailProfile).toBe('other');
    store.applyEdit([stairAttributesChange(store.getState().objects, STAIR, { handrailProfile: null })!]);
    expect(stairOf(store.getState().objects, STAIR)?.attributes.handrailProfile).toBeNull();
  });
});
