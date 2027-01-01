// EZD-2227 (AC-EZD-2227-2, AC-EZD-2227-4): a beam set's pick shape is worked out by selection/ceiling-pick.ts, which
// the pick index loads on first need (when a beam set or an ACT grid is first indexed), so the ceiling layout code is
// out of the editor's first download. Once the module is in, the set is placed without another sync, so a click picks
// it as before: EZD-505 "a click between beams picks the set, before the room" (tools/beam.test.tsx), here with no
// load beforehand. This file never loads the module itself before the first sync.
import { CURRENT_SCHEMA_VERSION, type BeamData, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { baseObjects, F1, roomValue, uid, withWalls } from '../tools/test-utils/fixtures';
import { createPickIndex, loadCeilingPick } from './pick-index';

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const FAMILY = [P(0, 0), P(240, 0), P(240, 192), P(0, 192)];

const BEAM: BeamData = {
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
};

function family(): Map<string, ObjectValue> {
  const objects = withWalls(baseObjects(), 1, FAMILY, true);
  objects.set(ROOM_ID, roomValue(FAMILY, 'Family room', null));
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: BEAM as unknown as Record<string, unknown>,
  });
  return objects;
}

describe('EZD-2227 the ceiling pick shapes load on first need', () => {
  it('a beam set indexed before its module is in picks by its room, then by its own shape, before the room', async () => {
    const index = createPickIndex();
    index.sync(family(), F1, []);
    // Before the module is in, the set picks by its room's outline, so a set the tool has just placed can be selected
    // (AC-EZD-2227-4: AC-EZD-505-1 "a click in the room places a set there and selects it").
    expect(index.has(BEAM_ID)).toBe(true);
    expect(index.pick(P(100, 50), 1)).toContain(ROOM_ID);
    expect(index.pick(P(100, 50), 1)).toContain(BEAM_ID);
    // The index started the load at the sync; the same load resolves here and the set is placed with no new sync.
    await loadCeilingPick();
    const at = index.pick(P(100, 50), 1);
    expect(at[0]).toBe(BEAM_ID);
    expect(at).toContain(ROOM_ID);
  });
});
