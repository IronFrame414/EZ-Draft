// EZD-647 (phase-57 EZD-647 "Inspectors in the S03d style: guard height, infill (balusters, cable, glass, solid),
// largest opening, drop height, existing guard sound (Code section)"; AC-EZD-647-3 "each inspector edit is one undo
// step"; wording: vault/build/assumptions/EZD-647.md Settled "Wording for Josh to confirm (no board)"). Markup through
// renderToStaticMarkup with the real InspectorPanel and the office catalog, English; typing is proved in
// app/e2e/guard-ramp-loft.spec.ts. 36" is 3' 0" (the 1/16" writer).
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
import { railAttributesChange, railOf, readRailLength, type RailData } from './GuardPanel';

const P = (x: number, y: number): Point => ({ x, y });

function render(objects: Map<string, ObjectValue>, id: string, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [id], selectMore: false };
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
const disabled = (html: string, id: string) =>
  new RegExp(`data-testid="${id}"[^>]*disabled=""|disabled=""[^>]*data-testid="${id}"`).test(html);

// Applies each patch as its own edit, checks each is one commit and that undo walks back one at a time.
function oneUndoEach<A>(
  objects: Map<string, ObjectValue>,
  change: (
    o: ReturnType<ReturnType<typeof createModelStore>['getState']>['objects'],
    patch: Partial<A>,
  ) => unknown,
  read: (
    o: ReturnType<ReturnType<typeof createModelStore>['getState']>['objects'],
  ) => A | undefined,
  start: A,
  edits: Partial<A>[],
) {
  const onCommit = vi.fn();
  const store = createModelStore({ objects, onCommit });
  const after: A[] = [];
  let acc = { ...start };
  for (const e of edits) {
    acc = { ...acc, ...e };
    after.push(acc);
  }
  edits.forEach((patch, i) => {
    const c = change(store.getState().objects, patch);
    expect(c, JSON.stringify(patch)).not.toBeNull();
    store.applyEdit([c as never]);
    expect(read(store.getState().objects)).toEqual(after[i]);
  });
  expect(onCommit).toHaveBeenCalledTimes(edits.length);
  for (let i = edits.length - 2; i >= 0; i--) {
    store.undo();
    expect(read(store.getState().objects)).toEqual(after[i]);
  }
  store.undo();
  expect(read(store.getState().objects)).toEqual(start);
  return store;
}

const GUARD = uid(647);
type A = RailData<'guard'>['attributes'];
const START: A = {
  height: 36,
  infill: 'balusters',
  largestOpening: null,
  dropHeight: null,
  existingSound: null,
};

function withGuard(): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(GUARD, {
    type: 'guard',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { points: [P(0, 0), P(48, 0)] },
      status: 'new',
      level: F1,
      attributes: { ...START },
    },
  });
  return objects;
}

const FIELDS = [
  'guard-height',
  'guard-infill',
  'guard-largest-opening',
  'guard-drop-height',
  'guard-existing-sound',
];

describe('EZD-647 guard inspector', () => {
  it('one guard alone shows every field with the Settled wording, the Code fields under Code', () => {
    const html = render(withGuard(), GUARD);
    expect(html).toContain('data-inspector-kind="guard"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Guard');
    expect(textOf(one(html, 'inspector-subtitle').inner)).toBe('New');
    for (const id of FIELDS) one(html, id);
    expect(textOf(one(html, 'inspector').inner)).toContain('Height');
    expect(textOf(one(html, 'inspector').inner)).toContain('Infill');
    expect(one(html, 'guard-infill').inner).toMatch(
      /<option value="balusters" selected="">Balusters<\/option><option value="cable">Cable<\/option><option value="glass">Glass<\/option><option value="solid">Solid<\/option>/,
    );
    expect(valueOf(html, 'guard-height')).toBe(`3' 0"`);
    const code = textOf(one(html, 'guard-code').inner);
    for (const label of ['Code', 'Largest opening', 'Drop height', 'Existing guard sound'])
      expect(code, label).toContain(label);
    expect(valueOf(html, 'guard-largest-opening')).toBe('');
    expect(one(html, 'guard-existing-sound').inner).toMatch(
      /<option value="not_set" selected="">Not set<\/option><option value="yes">Yes<\/option><option value="no">No<\/option>/,
    );
    expect(html).not.toContain('data-testid="inspector-view-only"');
  });

  it('view only: every field is disabled', () => {
    const html = render(withGuard(), GUARD, false);
    expect(html).toContain('data-testid="inspector-view-only"');
    for (const id of FIELDS) expect(disabled(html, id), id).toBe(true);
  });

  it('typed lengths: an empty Code box is Not set; a required one is refused empty', () => {
    expect(readRailLength(`3' 2"`, 'positive', false)).toEqual({ ok: true, inches: 38 });
    expect(readRailLength('', 'positive', true)).toEqual({ ok: true, inches: null });
    expect(readRailLength('', 'positive', false)).toMatchObject({ ok: false });
    expect(readRailLength('0', 'positive', true)).toMatchObject({
      ok: false,
      messageKey: 'office.length.refused',
    });
    expect(readRailLength('0', 'other', true)).toEqual({ ok: true, inches: 0 });
  });

  it('AC-3 each field is one undo step that changes only its own value', () => {
    const store = oneUndoEach<A>(
      withGuard(),
      (o, patch) => railAttributesChange(o, GUARD, 'guard', patch),
      (o) => railOf(o, GUARD, 'guard')?.data.attributes,
      START,
      [
        { height: 42 },
        { infill: 'glass' },
        { largestOpening: 4 },
        { dropHeight: 84 },
        { existingSound: true },
      ],
    );
    expect(
      railAttributesChange(store.getState().objects, GUARD, 'guard', { height: 36 }),
    ).toBeNull();
    expect(
      railAttributesChange(store.getState().objects, GUARD, 'guard', { height: 0 }),
    ).toBeNull();
    expect(store.getState().objects.get(GUARD)!.data).toMatchObject({
      geometry: { points: [P(0, 0), P(48, 0)] },
      status: 'new',
    });
  });
});
