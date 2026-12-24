// EZD-1011 (AC-EZD-1011-1 "Three beam options open in 3D from the RCP"; S05 Controls "Make options A / B / C ... Opens
// options in 3D (07)"; vault/build/assumptions/EZD-1011.md Settled "What Make options creates": "Then the 3D tab opens
// with B selected", and "Beam finish becomes the selection item of the current option"): the lazy module's `attach`
// takes Make options' request. Before 3D is pressed it presses 3D and keeps the request; the attach that makes the
// option view opens the group with B selected and shows 3D; while B is current, the RCP's Beam finish goes into B's
// patch of the set, not the working set, and C's patch is unchanged. Stand-ins as attach-preview.test.ts.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  currentOption,
  finishTarget,
  makeOptions,
  optionRequest,
} from '../../editor/ceiling/make-options';
import { previewLink } from '../../editor/inspector/preview-3d';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { beamEdit } from '../../editor/tools/beam-edits';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { attach, type Scene3dOwn } from './index';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const ROOM = '40000000-0000-4000-8000-000000001011';
const BEAM = '50000000-0000-4000-8000-000000001011';
const WALNUT = '0b8f6a52-6d3c-4d0e-9a51-3f3f0c7b9a10';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

const beam = v('beam', {
  geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
  status: 'new',
  level: FLOOR,
  attributes: {
    placement: 'on_flat',
    heightAff: 96,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'count', count: 3 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

function controllers() {
  const plan = { attachCanvas: async () => 'ready' as const, setCanvasRect: () => {}, renderOffscreen: vi.fn(() => null) };
  const routed = createModelStore({
    objects: new Map<string, ObjectValue>([
      [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
      [BEAM, beam],
    ]),
  });
  return { routed, phase: null, floors: undefined, plan } as unknown as Parameters<typeof attach>[0];
}

function page() {
  const pressed: string[] = [];
  const shown: string[] = [];
  return {
    pressed,
    shown,
    page: {
      viewPressed: { notify: (x: string) => pressed.push(x) },
      // EZD-3036: attach also reads the shown view (Demo is turned off the first time 3D is shown).
      view: { set: (x: string) => shown.push(x), get: () => 'plan', subscribe: () => () => {} },
    } as never,
  };
}

let n = 0;
const newId = () => `90000000-0000-4000-8000-0000000010${String(++n).padStart(2, '0')}`;
const NAMES = { group: 'Faux beams', a: 'Current ceiling', b: 'Option B', c: 'Option C' };

beforeEach(() => {
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
});
afterEach(() => {
  vi.unstubAllGlobals();
  previewLink.set(null);
  optionRequest.set(null);
  currentOption.set(null);
});

describe('EZD-1011 Make options opens the options in 3D', () => {
  it('AC-EZD-1011-1: before 3D is made the request presses 3D; the attach with the scene opens the group on B', () => {
    const c = controllers();
    const made = makeOptions(c.routed.getState().objects, BEAM, NAMES, newId);
    if (made?.kind !== 'create') throw new Error('create');
    c.routed.applyEdit([...made.changes]);
    // One edit: one undo step.
    expect((c.routed as ModelStore).getState().past).toHaveLength(1);

    const want = vi.fn();
    const before = page();
    const stopIdle = attach(c, null, 'p-1', false, vi.fn(), before.page, want);
    optionRequest.set({ groupId: made.groupId, optionId: made.bId, ids: [BEAM] });
    expect(want).toHaveBeenCalledTimes(1);
    expect(before.pressed).toEqual(['3d']);
    expect(before.shown).toEqual(['3d']);
    // Kept for the attach that makes the option view.
    expect(optionRequest.get()).not.toBeNull();
    stopIdle();

    const after = page();
    const set = vi.fn<(own: Scene3dOwn) => void>();
    const stop = attach(c, null, 'p-1', true, set, after.page, want);
    expect(optionRequest.get()).toBeNull();
    const own = set.mock.calls.at(-1)![0];
    const choice = own.options!.getChoice();
    expect(choice.group!.id).toBe(ROOM);
    expect(choice.group!.options.map((o) => o.data.label)).toEqual(['A', 'B', 'C']);
    expect(choice.option!.data.label).toBe('B');
    expect(own.hasOptions).toBe(true);
    expect(after.shown).toEqual(['3d']);
    // The current option is published for the RCP's Beam finish.
    expect(currentOption.get()).toMatchObject({ groupId: ROOM, optionId: made.bId, label: 'B' });
    stop();
    expect(currentOption.get()).toBeNull();
  });

  it('with 3D open, a request for a room that has its group opens that group at once', () => {
    const c = controllers();
    const made = makeOptions(c.routed.getState().objects, BEAM, NAMES, newId);
    if (made?.kind !== 'create') throw new Error('create');
    c.routed.applyEdit([...made.changes]);
    const p = page();
    const set = vi.fn<(own: Scene3dOwn) => void>();
    const stop = attach(c, null, 'p-1', true, set, p.page, vi.fn());
    const own = set.mock.calls.at(-1)![0];
    // Nothing asked yet: the first group, option A.
    expect(own.options!.getChoice().option!.data.label).toBe('A');
    const again = makeOptions(c.routed.getState().objects, BEAM, NAMES, newId);
    expect(again).toEqual({ kind: 'open', groupId: ROOM });
    optionRequest.set({ groupId: ROOM, optionId: null, ids: [BEAM] });
    expect(optionRequest.get()).toBeNull();
    expect(own.options!.getChoice().group!.id).toBe(ROOM);
    expect(p.shown).toEqual(['3d']);
    // Still three options: nothing new was made.
    expect([...c.routed.getState().objects.values()].filter((o) => o.type === 'design_option')).toHaveLength(3);
    stop();
  });

  it("AC-EZD-516-4: while B is current the Beam finish goes into B's patch; the working set and C keep theirs", () => {
    const c = controllers();
    const made = makeOptions(c.routed.getState().objects, BEAM, NAMES, newId);
    if (made?.kind !== 'create') throw new Error('create');
    c.routed.applyEdit([...made.changes]);
    optionRequest.set({ groupId: made.groupId, optionId: made.bId, ids: [BEAM] });
    const stop = attach(c, null, 'p-1', true, vi.fn(), page().page, vi.fn());

    const target = finishTarget(currentOption.get(), c.routed, BEAM);
    expect(target).not.toBe(c.routed);
    const r = beamEdit(target.getState().objects, BEAM, { field: 'finishItemId', value: WALNUT });
    if (!r.ok) throw new Error('edit');
    target.applyEdit([r.change]);

    const objects = c.routed.getState().objects;
    const attrsOf = (data: unknown) => (data as { attributes: { finishItemId?: string } }).attributes;
    expect(attrsOf(objects.get(BEAM)!.data).finishItemId).toBeUndefined();
    const patchOf = (id: string) =>
      (objects.get(id)!.data['modelDelta'] as { object: { data: unknown } }[])[0]!.object.data;
    expect(attrsOf(patchOf(made.bId)).finishItemId).toBe(WALNUT);
    expect(attrsOf(patchOf(made.changes[2]!.id)).finishItemId).toBeUndefined();
    // A is current: the working set.
    const a = made.changes[0]!.id;
    stop();
    const p = page();
    const set = vi.fn<(o: Scene3dOwn) => void>();
    const stop2 = attach(c, null, 'p-1', true, set, p.page, vi.fn());
    set.mock.calls.at(-1)![0].options!.select(a);
    expect(currentOption.get()!.label).toBe('A');
    expect(finishTarget(currentOption.get(), c.routed, BEAM)).toBe(c.routed);
    stop2();
  });
});
