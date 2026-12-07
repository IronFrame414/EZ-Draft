// EZD-1011 Make options in the RCP beam inspector (S05 Controls "Make options A / B / C | Inspector, bottom | ... |
// Edit model"; S05 States "Locked / view-only ... Make options disabled"; board S05Ceiling button "Make options A / B /
// C"; vault/build/assumptions/EZD-1011.md Settled rows). Markup through renderToStaticMarkup in the real office
// catalog, English. The press and the 3D screen it opens are proved in app/e2e/rcp-make-options.spec.ts.
import { CURRENT_SCHEMA_VERSION, type BeamData, type Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { BeamPanel } from '../inspector/kinds/BeamPanel';
import { createModelStore } from '../model/model-store';
import { baseObjects, F1, roomValue, uid, withWalls } from '../tools/test-utils/fixtures';
import { currentOption } from './make-options';

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const OPT_B = '80000000-0000-4000-8000-00000000000b';
const WALNUT = '0b8f6a52-6d3c-4d0e-9a51-3f3f0c7b9a10';
const FAMILY = [P(0, 0), P(240, 0), P(240, 192), P(0, 192)];

function beamData(finishItemId?: string): BeamData {
  return {
    geometry: { roomId: ROOM_ID, shift: P(0, 0) },
    status: 'new',
    level: F1,
    attributes: {
      placement: 'on_flat',
      heightAff: 96,
      match: 'custom',
      matchRoomId: null,
      width: 6,
      height: 8,
      layout: { by: 'spacing', spacing: 48 },
      length: null,
      direction: 'across_ridge',
      endDetail: 'square',
      ...(finishItemId === undefined ? {} : { finishItemId }),
    },
  };
}

function model(): Map<string, ObjectValue> {
  const objects = withWalls(baseObjects(), 1, FAMILY, true);
  objects.set(ROOM_ID, roomValue(FAMILY, 'Family room', null));
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: beamData() as unknown as Record<string, unknown>,
  });
  return objects;
}

const never = () => new Promise<never>(() => {});

function render(store: ReturnType<typeof createModelStore>, canEdit: boolean): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <BeamPanel store={store} beamId={BEAM_ID} canEdit={canEdit} loadCatalog={never} />
    </MessagesProvider>,
  );
}

const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

afterEach(() => currentOption.set(null));

describe('EZD-1011 Make options button', () => {
  it('shows "Make options A / B / C" at the bottom of the beam inspector, pressable with Edit model and the lock', () => {
    const html = render(createModelStore({ objects: model() }), true);
    const button = one(html, 'beam-make-options');
    expect(textOf(button.inner)).toBe('Make options A / B / C');
    expect(html).toMatch(/<button(?![^>]*disabled)[^>]*data-testid="beam-make-options"/);
    // Below Client selections (S05 "Inspector, bottom").
    expect(html.indexOf('data-testid="beam-make-options"')).toBeGreaterThan(html.indexOf('data-testid="beam-selections"'));
  });

  it('locked or view only: the button is disabled', () => {
    const html = render(createModelStore({ objects: model() }), false);
    one(html, 'beam-make-options');
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="beam-make-options"|<button[^>]*data-testid="beam-make-options"[^>]*disabled/);
  });
});

describe('EZD-1011 Beam finish follows the current option', () => {
  it("with B current and holding the set, the tile reads B's finish, not the working set's", () => {
    const working = createModelStore({ objects: model() });
    const optionModel = createModelStore({
      objects: new Map([
        ...model(),
        [
          OPT_B,
          {
            type: 'design_option',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: {
              groupId: ROOM_ID,
              groupName: 'Family room · faux beams',
              label: 'B',
              name: 'Option B',
              status: 'draft',
              modelDelta: [{ op: 'replace', object: { id: BEAM_ID, type: 'beam', data: beamData(WALNUT) } }],
            },
          },
        ],
        [BEAM_ID, { type: 'beam', schemaVersion: CURRENT_SCHEMA_VERSION, data: beamData(WALNUT) as never }],
      ]),
    });
    expect(textOf(one(render(working, true), 'beam-finish-name').inner)).toBe('Pick a finish');
    currentOption.set({ groupId: ROOM_ID, optionId: OPT_B, label: 'B', store: optionModel });
    expect(textOf(one(render(working, true), 'beam-finish-name').inner)).not.toBe('Pick a finish');
    // A current: the working set again.
    currentOption.set({ groupId: ROOM_ID, optionId: OPT_B, label: 'A', store: optionModel });
    expect(textOf(one(render(working, true), 'beam-finish-name').inner)).toBe('Pick a finish');
  });

  it("AC-EZD-516-4: with B current and B's copy without a finish, the tile reads B's (none), not the working set's", () => {
    const withFinish = model();
    withFinish.set(BEAM_ID, { type: 'beam', schemaVersion: CURRENT_SCHEMA_VERSION, data: beamData(WALNUT) as never });
    const working = createModelStore({ objects: withFinish });
    const optionModel = createModelStore({ objects: model() });
    optionModel.applyEdit([
      {
        id: OPT_B,
        value: {
          type: 'design_option',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            groupId: ROOM_ID,
            groupName: 'Family room · faux beams',
            label: 'B',
            name: 'Option B',
            status: 'draft',
            modelDelta: [{ op: 'replace', object: { id: BEAM_ID, type: 'beam', data: beamData() } }],
          },
        },
      },
    ]);
    expect(textOf(one(render(working, true), 'beam-finish-name').inner)).not.toBe('Pick a finish');
    currentOption.set({ groupId: ROOM_ID, optionId: OPT_B, label: 'B', store: optionModel });
    expect(textOf(one(render(working, true), 'beam-finish-name').inner)).toBe('Pick a finish');
  });
});
