// EZD-1214 (S07 States "Option approved ... read only"; vault/build/assumptions/EZD-1214.md Settled "After approval"):
// the RCP beam inspector's Make options is disabled once a signed approval decided the beam set's option group, and
// stays pressable while the group is only sent. Markup through renderToStaticMarkup in the real office catalog.
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { optionStatuses } from '../../lib/sends/composer';
import { catalogFor } from '../../server/messages/catalog';
import { BeamPanel } from '../inspector/kinds/BeamPanel';
import { createModelStore } from '../model/model-store';
import { baseObjects, F1, roomValue, uid, withWalls } from '../tools/test-utils/fixtures';

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const OPT_A = '80000000-0000-4000-8000-00000000000a';
const OPT_B = '80000000-0000-4000-8000-00000000000b';
const FAMILY = [P(0, 0), P(240, 0), P(240, 192), P(0, 192)];

function model(): Map<string, ObjectValue> {
  const objects = withWalls(baseObjects(), 1, FAMILY, true);
  objects.set(ROOM_ID, roomValue(FAMILY, 'Family room', null));
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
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
      },
    },
  });
  // The room's group (Make options names it by the room's id), A and B.
  for (const [id, label] of [
    [OPT_A, 'A'],
    [OPT_B, 'B'],
  ] as const) {
    objects.set(id, {
      type: 'design_option',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: { groupId: ROOM_ID, groupName: 'Family room beams', label, name: label, status: 'draft', modelDelta: [] },
    });
  }
  return objects;
}

const never = () => new Promise<never>(() => {});
const render = () =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <BeamPanel store={createModelStore({ objects: model() })} beamId={BEAM_ID} canEdit loadCatalog={never} />
    </MessagesProvider>,
  );

afterEach(() => optionStatuses.set([]));

describe('EZD-1214 Make options on a decided group', () => {
  it('stays pressable while the group is only sent', () => {
    optionStatuses.set([{ groupId: ROOM_ID, versionNo: 1 }]);
    expect(render()).toMatch(/<button(?![^>]*disabled)[^>]*data-testid="beam-make-options"/);
  });

  it('is disabled once a signed approval decided the group', () => {
    optionStatuses.set([
      {
        groupId: ROOM_ID.toUpperCase(),
        versionNo: 1,
        options: [
          { optionId: OPT_A, label: 'A', status: 'archived' },
          { optionId: OPT_B, label: 'B', status: 'approved' },
        ],
      },
    ]);
    expect(render()).toMatch(/<button[^>]*data-testid="beam-make-options"[^>]*disabled=""/);
  });
});
