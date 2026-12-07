// EZD-1011 (S05 Controls "Make options A / B / C | Inspector, bottom | Creates design options from the current ceiling
// (e.g. beam size, spacing, stain). Opens options in 3D (07). | Edit model. Maximum three options."; S05 States "Make
// options disabled" while locked; S05 Events "design_option.created when Make options A/B/C runs"; phase-10 EZD-1011
// "A is the current ceiling; B and C start as copies for the user to change ... the beam finish becomes the selection
// item of the current option"; AC-EZD-1011-1; vault/build/assumptions/EZD-1011.md Settled rows): what Make options
// does, pure, and the two links between the RCP inspector and the lazy 3D module.
// - `makeOptions`: for the selected beam set, either the room's group that is already there (it is opened), or one new
//   group: A with no patches (the current ceiling), B and C each with one replace patch of the beam set as it is now.
//   The three objects go in as one edit (one undo step); the objects route sends design_option.created for each
//   (EZD-1009).
// - `optionRequest`: the group (and option) Make options asks the 3D screen to open. The lazy scene-3d module's
//   `attach` takes it: without the scene yet it presses 3D, with it it opens the group and selects the option.
// - `currentOption`: the 3D screen's current option and the model it shows, published by the lazy module, so the
//   RCP's Beam finish writes into B's or C's patch while one of them is current (Settled "Beam finish becomes the
//   selection item of the current option").
// This file is read by the beam inspector and by the lazy scene-3d module; it imports no 3D code (11 rule 7).
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ModelStore } from '../model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';
import { createValueStore, type ValueStore } from '../shared/value-store';

export type OptionNames = {
  /** The group's name (the room's). */
  readonly group: string;
  readonly a: string;
  readonly b: string;
  readonly c: string;
};

export type MadeOptions =
  | { readonly kind: 'open'; readonly groupId: string }
  | {
      readonly kind: 'create';
      readonly groupId: string;
      /** Option B's id: the 3D screen opens with B selected. */
      readonly bId: string;
      readonly changes: readonly Change[];
    };

type Patch = { op?: unknown; id?: unknown; object?: { id?: unknown; type?: unknown; data?: unknown } };

const roomOfBeam = (data: unknown): string | null => {
  const g = (data as { geometry?: { roomId?: unknown } } | undefined)?.geometry;
  return typeof g?.roomId === 'string' ? g.roomId : null;
};

/**
 * The id of the design option group that already holds options for the beam set's room: a group named by the room's
 * id, or one whose options patch a beam set of that room (the working set, or a set whose patch sits in that room).
 * Null when the room has none.
 */
export function roomGroupId(objects: Objects, beamId: string): string | null {
  const beam = objects.get(beamId);
  if (beam === undefined || beam.type !== 'beam') return null;
  const room = roomOfBeam(beam.data);
  if (room === null) return null;
  const roomKey = idKey(room);
  for (const v of objects.values()) {
    if (v.type !== 'design_option') continue;
    const d = v.data as { groupId?: unknown; modelDelta?: unknown };
    if (typeof d.groupId !== 'string') continue;
    if (idKey(d.groupId) === roomKey) return d.groupId;
    const delta = Array.isArray(d.modelDelta) ? (d.modelDelta as Patch[]) : [];
    for (const p of delta) {
      const target = p.op === 'remove' ? p.id : p.object?.id;
      if (typeof target !== 'string') continue;
      const working = [...objects].find(([id]) => idKey(id) === idKey(target))?.[1];
      const patched = p.op === 'remove' ? undefined : p.object;
      const inRoom =
        (working?.type === 'beam' && roomOfBeam(working.data) !== null && idKey(roomOfBeam(working.data)!) === roomKey) ||
        (patched?.type === 'beam' && roomOfBeam(patched.data) !== null && idKey(roomOfBeam(patched.data)!) === roomKey);
      if (inRoom) return d.groupId;
    }
  }
  return null;
}

/**
 * Make options for the beam set: the room's group when it has one, else the three new options of one new group whose
 * id is the room's id. Null when the id is not a beam set.
 */
export function makeOptions(
  objects: Objects,
  beamId: string,
  names: OptionNames,
  newId: () => string,
): MadeOptions | null {
  const beam = objects.get(beamId);
  if (beam === undefined || beam.type !== 'beam') return null;
  const existing = roomGroupId(objects, beamId);
  if (existing !== null) return { kind: 'open', groupId: existing };
  const groupId = roomOfBeam(beam.data);
  if (groupId === null) return null;
  const option = (label: 'A' | 'B' | 'C', name: string, modelDelta: unknown[]): Change => ({
    id: newId(),
    value: {
      type: 'design_option',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: { groupId, groupName: names.group, label, name, status: 'draft', modelDelta },
    },
  });
  // B and C start as copies of the set (each its own copy, so a change to one never reaches the other).
  const copy = () => [{ op: 'replace', object: { id: beamId, type: 'beam', data: structuredClone(beam.data) } }];
  const a = option('A', names.a, []);
  const b = option('B', names.b, copy());
  const c = option('C', names.c, copy());
  return { kind: 'create', groupId, bId: b.id, changes: [a, b, c] };
}

/** What Make options asks the 3D screen to open; `ids` is what the camera is put on. */
export type OptionRequest = {
  readonly groupId: string;
  readonly optionId: string | null;
  readonly ids: readonly string[];
};

// The one request of the open editor: set by the beam inspector, taken (set back to null) by the lazy scene-3d module.
export const optionRequest: ValueStore<OptionRequest | null> = createValueStore<OptionRequest | null>(null);

/** The 3D screen's current option and the model it shows (its edits become the option's patches). */
export type CurrentOption = {
  readonly groupId: string;
  readonly optionId: string;
  readonly label: string;
  readonly store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
};

// Set by the lazy scene-3d module while its option view lives; null otherwise.
export const currentOption: ValueStore<CurrentOption | null> = createValueStore<CurrentOption | null>(null);

/**
 * Where the beam set's finish is read and written: the current option's model when B or C of a group holding this
 * set is current (the option's patches), else the given store (the working beam set, or the 3D option model as given).
 */
export function finishTarget<S extends Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>>(
  current: CurrentOption | null,
  working: S,
  beamId: string,
): S | CurrentOption['store'] {
  if (current === null || current.label === 'A') return working;
  if (current.store === working) return working;
  const option = current.store.getState().objects.get(current.optionId) ?? findKey(current.store.getState().objects, current.optionId);
  const delta = (option?.data as { modelDelta?: unknown } | undefined)?.modelDelta;
  if (!Array.isArray(delta)) return working;
  const own = (delta as Patch[]).some(
    (p) => p.op !== 'remove' && p.object?.type === 'beam' && typeof p.object.id === 'string' && idKey(p.object.id) === idKey(beamId),
  );
  return own ? current.store : working;
}

const findKey = (objects: Objects, id: string): ObjectValue | undefined =>
  [...objects].find(([k]) => idKey(k) === idKey(id))?.[1];
