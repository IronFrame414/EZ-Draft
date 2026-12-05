// EZD-647 (phase-57 EZD-647 "ramp width, rise, run, serves the egress door, handrails, handrail height, landing
// depths"; AC-EZD-647-2, -3 "each inspector edit is one undo step"; wording: vault/build/assumptions/EZD-647.md Settled
// row). Markup as GuardPanel.test.tsx. Worked by hand: a 36" x 72" ramp on (0, 0) going up +y; a width of 48" makes its
// outline (0, 0), (48, 0), (48, 72), (0, 72); then a run of 96" makes it (0, 0), (48, 0), (48, 96), (0, 96).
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
import { railOf, type RailData } from './GuardPanel';
import { rampAttributesChange } from './RampPanel';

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

const RAMP = uid(648);
type A = RailData<'ramp'>['attributes'];
const START: A = {
  width: 36,
  rise: 6,
  run: 72,
  servesEgressDoor: false,
  handrails: 'none',
  handrailHeight: null,
  topLanding: 36,
  bottomLanding: 36,
};

function withRamp(): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(RAMP, {
    type: 'ramp',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary: [P(0, 0), P(36, 0), P(36, 72), P(0, 72)] },
      status: 'new',
      level: F1,
      attributes: { ...START },
    },
  });
  return objects;
}

const FIELDS = [
  'ramp-width',
  'ramp-rise',
  'ramp-run',
  'ramp-serves-egress-door',
  'ramp-handrails',
  'ramp-top-landing',
  'ramp-bottom-landing',
  'ramp-handrail-height',
];

describe('EZD-647 ramp inspector', () => {
  it('one ramp alone shows every field with the Settled wording, handrail height under Code', () => {
    const html = render(withRamp(), RAMP);
    expect(html).toContain('data-inspector-kind="ramp"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Ramp');
    for (const id of FIELDS) one(html, id);
    const text = textOf(one(html, 'inspector').inner);
    for (const label of [
      'Width',
      'Rise',
      'Run',
      'Serves egress door',
      'Handrails',
      'Top landing',
      'Bottom landing',
    ])
      expect(text, label).toContain(label);
    expect(valueOf(html, 'ramp-rise')).toBe('6"');
    expect(valueOf(html, 'ramp-run')).toBe(`6' 0"`);
    expect(one(html, 'ramp-handrails').inner).toMatch(
      /<option value="none" selected="">None<\/option><option value="one_side">One side<\/option><option value="both_sides">Both sides<\/option>/,
    );
    expect(textOf(one(html, 'ramp-code').inner)).toContain('Handrail height');
    expect(valueOf(html, 'ramp-handrail-height')).toBe('');
    const off = render(withRamp(), RAMP, false);
    for (const id of FIELDS) expect(disabled(off, id), id).toBe(true);
  });

  it('AC-3 each field is one undo step; width and run reshape the outline', () => {
    const store = oneUndoEach<A>(
      withRamp(),
      (o, patch) => rampAttributesChange(o, RAMP, patch),
      (o) => railOf(o, RAMP, 'ramp')?.data.attributes,
      START,
      [
        { width: 48 },
        { rise: 8 },
        { run: 96 },
        { servesEgressDoor: true },
        { handrails: 'one_side' },
        { handrailHeight: 36 },
        { topLanding: 48 },
        { bottomLanding: 60 },
      ],
    );
    store.applyEdit([rampAttributesChange(store.getState().objects, RAMP, { width: 48 }) as never]);
    expect(railOf(store.getState().objects, RAMP, 'ramp')?.data.geometry.boundary).toEqual([
      P(0, 0),
      P(48, 0),
      P(48, 72),
      P(0, 72),
    ]);
    store.applyEdit([rampAttributesChange(store.getState().objects, RAMP, { run: 96 }) as never]);
    expect(railOf(store.getState().objects, RAMP, 'ramp')?.data.geometry.boundary).toEqual([
      P(0, 0),
      P(48, 0),
      P(48, 96),
      P(0, 96),
    ]);
    store.undo();
    expect(railOf(store.getState().objects, RAMP, 'ramp')?.data.geometry.boundary[2]).toEqual(
      P(48, 72),
    );
    expect(rampAttributesChange(store.getState().objects, RAMP, { rise: 0 })).toBeNull();
  });
});
