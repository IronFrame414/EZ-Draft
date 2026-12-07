// EZD-1011 Make options from the RCP, the pure part (make-options.ts). Expected values come from vault/build/
// assumptions/EZD-1011.md Settled "What Make options creates": one group for the beam set's room; A has an empty delta
// (the current ceiling); B and C each hold a replace patch of that beam set, identical at first; a room that already
// has a group opens it. And Settled "Beam finish becomes the selection item of the current option": with B or C of
// that group current the finish goes into the option's patch; with A or no option, the working set. S05 Controls
// "Maximum three options".
import { CURRENT_SCHEMA_VERSION, designOptionDataSchema } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { finishTarget, makeOptions, roomGroupId, type CurrentOption } from './make-options';

const ROOM = '40000000-0000-4000-8000-000000001011';
const ROOM2 = '40000000-0000-4000-8000-000000002011';
const BEAM = '50000000-0000-4000-8000-000000001011';
const BEAM2 = '50000000-0000-4000-8000-000000002011';
const FLOOR = '10000000-0000-4000-8000-000000000001';
const OTHER_GROUP = '70000000-0000-4000-8000-000000001011';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

const beamData = (roomId: string, heightAff = 100) => ({
  geometry: { roomId, shift: { x: 0, y: 0 } },
  status: 'new',
  level: FLOOR,
  attributes: {
    placement: 'level_in_vault',
    heightAff,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'spacing', spacing: 48 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

const NAMES = { group: 'Family room · faux beams', a: 'Current ceiling', b: 'Option B', c: 'Option C' };

function ids() {
  let n = 0;
  return () => `90000000-0000-4000-8000-00000000000${++n}`;
}

const model = () =>
  new Map<string, ObjectValue>([
    [BEAM, v('beam', beamData(ROOM))],
    [BEAM2, v('beam', beamData(ROOM2))],
  ]);

describe('EZD-1011 makeOptions', () => {
  it('AC-EZD-1011-1: makes three options of one group for the room: A empty, B and C the same replace of the set', () => {
    const objects = model();
    const made = makeOptions(objects, BEAM, NAMES, ids());
    expect(made?.kind).toBe('create');
    if (made?.kind !== 'create') return;
    expect(made.changes).toHaveLength(3);
    const [a, b, c] = made.changes.map((ch) => ch.value!);
    for (const o of [a, b, c]) {
      expect(o.type).toBe('design_option');
      // Every option passes the stored schema (so the save accepts it).
      expect(designOptionDataSchema.safeParse(o.data).success).toBe(true);
      expect(o.data['groupId']).toBe(ROOM);
      expect(o.data['groupName']).toBe('Family room · faux beams');
      expect(o.data['status']).toBe('draft');
    }
    expect([a, b, c].map((o) => o!.data['label'])).toEqual(['A', 'B', 'C']);
    expect([a, b, c].map((o) => o!.data['name'])).toEqual(['Current ceiling', 'Option B', 'Option C']);
    expect(a!.data['modelDelta']).toEqual([]);
    const replace = [{ op: 'replace', object: { id: BEAM, type: 'beam', data: beamData(ROOM) } }];
    expect(b!.data['modelDelta']).toEqual(replace);
    expect(c!.data['modelDelta']).toEqual(replace);
    // Copies: B's patch is not C's, and neither is the working set's data.
    const bObj = (b!.data['modelDelta'] as { object: { data: unknown } }[])[0]!.object.data;
    const cObj = (c!.data['modelDelta'] as { object: { data: unknown } }[])[0]!.object.data;
    expect(bObj).not.toBe(cObj);
    expect(bObj).not.toBe(objects.get(BEAM)!.data);
    expect(made.groupId).toBe(ROOM);
    expect(made.bId).toBe(made.changes[1]!.id);
    expect(new Set(made.changes.map((ch) => ch.id)).size).toBe(3);
  });

  it("a room that has a group already opens it, found by the group's id or by a beam patch in the room", () => {
    const objects = model();
    const first = makeOptions(objects, BEAM, NAMES, ids());
    if (first?.kind !== 'create') throw new Error('create');
    for (const ch of first.changes) objects.set(ch.id, ch.value!);
    expect(makeOptions(objects, BEAM, NAMES, ids())).toEqual({ kind: 'open', groupId: ROOM });
    // The other room has none yet.
    expect(roomGroupId(objects, BEAM2)).toBeNull();
    // A group made another way (EZD-1010 seed) whose option patches the room's set is the room's group.
    const other = model();
    other.set(
      '80000000-0000-4000-8000-00000000000b',
      v('design_option', {
        groupId: OTHER_GROUP,
        groupName: 'Family room vault · faux beams',
        label: 'B',
        name: 'Three beams',
        status: 'draft',
        modelDelta: [{ op: 'replace', object: { id: BEAM, type: 'beam', data: beamData(ROOM, 90) } }],
      }),
    );
    expect(makeOptions(other, BEAM, NAMES, ids())).toEqual({ kind: 'open', groupId: OTHER_GROUP });
    expect(roomGroupId(other, BEAM2)).toBeNull();
  });

  it('is null for an id that is not a beam set', () => {
    expect(makeOptions(model(), ROOM, NAMES, ids())).toBeNull();
    expect(makeOptions(model(), '00000000-0000-4000-8000-000000000000', NAMES, ids())).toBeNull();
  });
});

describe('EZD-1011 finishTarget', () => {
  const working = createModelStore({ objects: model() });
  const optionModel = createModelStore({
    objects: new Map([
      ...model(),
      [
        '80000000-0000-4000-8000-00000000000b',
        v('design_option', {
          groupId: ROOM,
          groupName: 'Family room · faux beams',
          label: 'B',
          name: 'Option B',
          status: 'draft',
          modelDelta: [{ op: 'replace', object: { id: BEAM, type: 'beam', data: beamData(ROOM) } }],
        }),
      ],
    ]),
  });
  const current = (label: string): CurrentOption => ({
    groupId: ROOM,
    optionId: '80000000-0000-4000-8000-00000000000b',
    label,
    store: optionModel,
  });

  it("with B current and B patching this set, the option's model", () => {
    expect(finishTarget(current('B'), working, BEAM)).toBe(optionModel);
  });

  it('with no option, A current, or an option that does not hold this set, the working set', () => {
    expect(finishTarget(null, working, BEAM)).toBe(working);
    expect(finishTarget(current('A'), working, BEAM)).toBe(working);
    expect(finishTarget(current('B'), working, BEAM2)).toBe(working);
  });
});
