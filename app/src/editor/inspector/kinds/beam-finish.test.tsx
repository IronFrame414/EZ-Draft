// EZD-516 Beam finish in the beam inspector (AC-EZD-516-1 "A finish picked from the catalog picker is stored on the
// beam set and shows in the inspector"; AC-EZD-516-3 view only). Expected values: board S05Ceiling "Client
// selections", "Beam finish"; vault/build/assumptions/EZD-516.md Settled wording "Pick a finish"; S05 Controls "Beam
// finish (client selection) ... Edit model"; S05 States "inspector fields read only". The family room is 20' x 16'
// with its ridge east-west. Markup through renderToStaticMarkup in the real office catalog, English. No browser: the
// press, the picker and the picked name on the tile are proved in app/e2e/ceiling-beam-finish.spec.ts.
import { CURRENT_SCHEMA_VERSION, type BeamData, type Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { beamEdit, beamOf, beamView } from '../../tools/beam-edits';
import { baseObjects, F1, roomValue, uid, withWalls } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const WALNUT = '0b8f6a52-6d3c-4d0e-9a51-3f3f0c7b9a10';
const FAMILY = [P(0, 0), P(240, 0), P(240, 192), P(0, 192)];

function withBeam(attrs: Partial<BeamData['attributes']> = {}): Map<string, ObjectValue> {
  const objects = withWalls(baseObjects(), 1, FAMILY, true);
  const room = roomValue(FAMILY, 'Family room', null);
  const data = room.data as { attributes: Record<string, unknown> };
  data.attributes = {
    ...data.attributes,
    ceilingType: 'vaulted',
    ceiling: {
      heightsBy: 'pitch',
      wallHeights: [],
      pointHeights: [],
      pitch: 9.4,
      ridge: { start: P(0, 96), end: P(240, 96), height: 156 },
    },
  };
  objects.set(ROOM_ID, room);
  const beam: BeamData = {
    geometry: { roomId: ROOM_ID, shift: P(0, 0) },
    status: 'new',
    level: F1,
    attributes: {
      placement: 'level_in_vault',
      heightAff: 108,
      match: 'custom',
      matchRoomId: null,
      width: 6,
      height: 8,
      layout: { by: 'spacing', spacing: 48 },
      length: null,
      direction: 'across_ridge',
      endDetail: 'square',
      ...attrs,
    },
  };
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: beam as unknown as Record<string, unknown>,
  });
  return objects;
}

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [BEAM_ID], selectMore: false };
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

describe('EZD-516 Beam finish', () => {
  it('the inspector has Client selections with the Beam finish tile; none picked reads Pick a finish', () => {
    const html = render(withBeam());
    expect(textOf(one(html, 'beam-selections').inner)).toContain('Client selections');
    expect(textOf(one(html, 'beam-finish').inner)).toContain('Beam finish');
    expect(textOf(one(html, 'beam-finish-name').inner)).toBe('Pick a finish');
    // With Edit model the tile is the button that opens the picker; the picker is closed until it is pressed.
    expect(html).toMatch(/<button[^>]*data-testid="beam-finish"/);
    expect(elements(html, 'catalog-picker')).toHaveLength(0);
  });

  it('AC-EZD-516-1: a picked finish is stored on the beam set, in one undo step', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: withBeam(), onCommit });
    expect(beamView(store.getState().objects, BEAM_ID)?.finishItemId).toBeNull();
    const r = beamEdit(store.getState().objects, BEAM_ID, { field: 'finishItemId', value: WALNUT });
    if (!r.ok) throw new Error(r.messageKey);
    expect(r.change.id).toBe(BEAM_ID);
    store.applyEdit([r.change]);
    const stored = beamOf(store.getState().objects, BEAM_ID)!.data.attributes;
    expect(stored.finishItemId).toBe(WALNUT);
    // Nothing else on the set changes.
    expect({ ...stored, finishItemId: undefined }).toEqual({
      ...beamOf(withBeam(), BEAM_ID)!.data.attributes,
      finishItemId: undefined,
    });
    expect(beamView(store.getState().objects, BEAM_ID)?.finishItemId).toBe(WALNUT);
    expect(onCommit).toHaveBeenCalledTimes(1);
    store.undo();
    expect(beamView(store.getState().objects, BEAM_ID)?.finishItemId).toBeNull();
  });

  it('a set with a finish no longer reads Pick a finish', () => {
    const html = render(withBeam({ finishItemId: WALNUT }));
    expect(textOf(one(html, 'beam-finish-name').inner)).not.toBe('Pick a finish');
  });

  it('view only: the tile shows but is not a button, and there is no picker', () => {
    const html = render(withBeam({ finishItemId: WALNUT }), false);
    expect(textOf(one(html, 'beam-finish').inner)).toContain('Beam finish');
    expect(html).not.toMatch(/<button[^>]*data-testid="beam-finish"/);
    expect(elements(html, 'catalog-picker')).toHaveLength(0);
  });
});
