// EZD-647 (phase-57 EZD-647 "loft room below, clear height above and below, access (stair, ladder, alternating
// tread)"; AC-EZD-647-3 "each inspector edit is one undo step"; wording: vault/build/assumptions/EZD-647.md Settled
// row). Markup as GuardPanel.test.tsx. 84" is 7' 0".
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, roomValue, uid, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { railAttributesChange, railOf, type RailData } from './GuardPanel';
import { roomsOnLevel } from './LoftPanel';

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

const LOFT = uid(649);
const BED = uid(10);
const DEN = uid(11);
type A = RailData<'loft'>['attributes'];
const START: A = {
  roomId: BED,
  clearHeightAbove: 84,
  clearHeightBelow: 84,
  access: 'stair',
  sleepingLoft: false,
};

function withLoft(roomId: string | null = BED): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(BED, roomValue([P(0, 0), P(144, 0), P(144, 120), P(0, 120)], 'Bedroom', null));
  objects.set(DEN, roomValue([P(144, 0), P(288, 0), P(288, 120), P(144, 120)], 'Den', null));
  objects.set(LOFT, {
    type: 'loft',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary: [P(12, 12), P(132, 12), P(132, 84), P(12, 84)] },
      status: 'new',
      level: F1,
      attributes: { ...START, roomId },
    },
  });
  return objects;
}

const FIELDS = [
  'loft-room-below',
  'loft-clear-above',
  'loft-clear-below',
  'loft-access',
  'loft-sleeping',
];

describe('EZD-647 loft inspector', () => {
  it('one loft alone shows every field with the Settled wording; Room below lists the rooms of its floor', () => {
    const html = render(withLoft(), LOFT);
    expect(html).toContain('data-inspector-kind="loft"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Loft');
    for (const id of FIELDS) one(html, id);
    const text = textOf(one(html, 'inspector').inner);
    for (const label of [
      'Room below',
      'Clear height above',
      'Clear height below',
      'Access',
      'Sleeping loft',
    ])
      expect(text, label).toContain(label);
    expect(one(html, 'loft-room-below').inner).toBe(
      `<option value="${BED}" selected="">Bedroom</option><option value="${DEN}">Den</option>`,
    );
    expect(one(html, 'loft-access').inner).toMatch(
      /<option value="stair" selected="">Stair<\/option><option value="ladder">Ladder<\/option><option value="alternating_tread">Alternating tread<\/option>/,
    );
    expect(valueOf(html, 'loft-clear-above')).toBe(`7' 0"`);
    const off = render(withLoft(), LOFT, false);
    for (const id of FIELDS) expect(disabled(off, id), id).toBe(true);
  });

  it('a loft whose room was deleted shows Not set in Room below', () => {
    const html = render(withLoft(null), LOFT);
    expect(one(html, 'loft-room-below').inner).toMatch(
      /^<option value="" selected="">Not set<\/option>/,
    );
    expect(roomsOnLevel(withLoft(), F1).map((r) => r.name)).toEqual(['Bedroom', 'Den']);
  });

  it('AC-3 each field is one undo step that changes only its own value', () => {
    const store = oneUndoEach<A>(
      withLoft(),
      (o, patch) => railAttributesChange(o, LOFT, 'loft', patch),
      (o) => railOf(o, LOFT, 'loft')?.data.attributes,
      START,
      [
        { roomId: DEN },
        { clearHeightAbove: 36 },
        { clearHeightBelow: 83 },
        { access: 'ladder' },
        { sleepingLoft: true },
      ],
    );
    expect(store.getState().objects.get(LOFT)!.data).toMatchObject({
      geometry: { boundary: [P(12, 12), P(132, 12), P(132, 84), P(12, 84)] },
    });
  });
});
