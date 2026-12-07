// EZD-1007 (S07 Controls "Click object", "Right-click object", "Apply finish", "Selected object details"; S07 Decisions
// 4, 7; vault/build/assumptions/EZD-1007.md Settled rows): what is picked in 3D. A click picks the smallest object
// under the point; a click again at the same spot on the same objects picks the next one out, and so on round. A click
// on nothing clears the pick. A right-click or long press picks the object under it too and opens the object menu
// there. `finishChange` is the model change of Apply finish for the picked surface; `finishGroups` the catalog groups
// its picker lists; `tagText` the canvas tag.
import { formatLength, roomLabelText, type Point, type WallFaceFinish } from '@ezdraft/geometry';
import type { Change, Objects } from '../../editor/model/patches';
import type { CatalogCategory } from '../../lib/catalog/catalog';
import { wallFaceFinish, type Picked3d, type PickSurface, type Scene3d } from './scene';

type At = { x: number; y: number };

export type Pick3dState = {
  readonly picked: Picked3d | null;
  // The object menu's page point while it is open.
  readonly menu: At | null;
  // The inspector's Finish picker is open (the menu's Apply finish, or a press on the Finish tile).
  readonly finishOpen: boolean;
};

export type Pick3d = {
  get(): Pick3dState;
  subscribe(listener: () => void): () => void;
  // `at` is the click's time in ms (the event's timeStamp).
  click(ndc: At, client: At, at?: number): void;
  openMenu(ndc: At, client: At): void;
  closeMenu(): void;
  setFinishOpen(open: boolean): void;
  clear(): void;
};

// A second click this close (page pixels) to the last one cycles; the surface's tap slop.
const SAME_SPOT_PX = 10;
// A second click this soon is the second half of a double-click (which sets the orbit target): it keeps the pick.
export const DOUBLE_CLICK_MS = 300;

const key = (p: Picked3d) => `${p.id}:${p.surface ?? ''}`;

export function createPick3d(o: {
  scene: Pick<Scene3d, 'pickObjects'>;
  // Told of each new pick (null when cleared), so the editor's selection follows.
  onPick?: (picked: Picked3d | null) => void;
}): Pick3d {
  let state: Pick3dState = { picked: null, menu: null, finishOpen: false };
  const listeners = new Set<() => void>();
  let last: { at: At; keys: string; index: number } | null = null;
  let lastClick: { at: number; client: At } | null = null;
  const set = (next: Pick3dState) => {
    const changed = next.picked !== state.picked;
    state = next;
    if (changed) o.onPick?.(next.picked);
    for (const l of [...listeners]) l();
  };
  const pickAt = (ndc: At, client: At, cycle: boolean): Picked3d | null => {
    const hits = o.scene.pickObjects(ndc);
    if (hits.length === 0) {
      last = null;
      return null;
    }
    const keys = hits.map(key).join(' ');
    const same =
      cycle &&
      last !== null &&
      last.keys === keys &&
      Math.hypot(client.x - last.at.x, client.y - last.at.y) < SAME_SPOT_PX;
    const index = same ? (last!.index + 1) % hits.length : 0;
    last = { at: client, keys, index };
    return hits[index]!;
  };
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    click(ndc, client, at) {
      const prev = lastClick;
      lastClick = at === undefined ? null : { at, client };
      if (
        at !== undefined &&
        prev !== null &&
        at - prev.at <= DOUBLE_CLICK_MS &&
        Math.hypot(client.x - prev.client.x, client.y - prev.client.y) < SAME_SPOT_PX
      )
        return;
      set({ picked: pickAt(ndc, client, true), menu: null, finishOpen: false });
    },
    openMenu(ndc, client) {
      // The object under the menu is picked first, unless it is the one already picked.
      const hits = o.scene.pickObjects(ndc);
      const now = state.picked;
      const keep = now !== null && hits.some((h) => key(h) === key(now));
      const picked = keep ? now : pickAt(ndc, client, false);
      set({ picked, menu: picked === null ? null : client, finishOpen: keep && state.finishOpen });
    },
    closeMenu() {
      if (state.menu !== null) set({ ...state, menu: null });
    },
    setFinishOpen(open) {
      if (state.picked === null || (state.finishOpen === open && state.menu === null)) return;
      set({ ...state, menu: null, finishOpen: open });
    },
    clear() {
      last = null;
      if (state.picked !== null || state.menu !== null)
        set({ picked: null, menu: null, finishOpen: false });
    },
  };
}

// The editor's selection, as the pick needs it.
export type PickSelection = {
  select(ids: readonly string[]): void;
  clear(): void;
  getUi(): { readonly ids: readonly string[] };
  subscribe(listener: () => void): () => void;
};

// EZD-1007 (Settled "Object details and canvas tag": "The inspector shows the same panel as Plan for that object"):
// the pick and the editor's selection kept as one. Each pick selects its object (a clear clears the selection), and
// the selection as it stands then is remembered; when the selection is changed by anything else (another object
// selected in Plan, Escape, the object deleted or off the floor), the pick is dropped without touching the selection
// again, so the Finish section and the tag never stand under another object's panel. Returns the pick and the stop.
// EZD-1022 (Settled "Picking ... work on every shown floor"): every floor shows in 3D, and the selection holds the open
// floor's objects only, so a pick first opens the picked object's floor (`openFloorOf`).
export function createSelectionPick3d(o: {
  scene: Pick<Scene3d, 'pickObjects'>;
  selection: PickSelection | null;
  openFloorOf?: (id: string) => void;
}): { pick: Pick3d; stop(): void } {
  const selection = o.selection;
  let expected: readonly string[] | null = null;
  let following = false;
  const pick = createPick3d({
    scene: o.scene,
    onPick: (p) => {
      if (selection === null || following) return;
      // The selection's own notice of this change is not a change by anything else.
      following = true;
      try {
        if (p === null) selection.clear();
        else {
          o.openFloorOf?.(p.id);
          selection.select([p.id]);
        }
      } finally {
        following = false;
      }
      expected = p === null ? null : selection.getUi().ids;
    },
  });
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((id, i) => id === b[i]);
  const off = selection?.subscribe(() => {
    if (following || expected === null || pick.get().picked === null) return;
    if (same(selection.getUi().ids, expected)) return;
    expected = null;
    following = true;
    try {
      pick.clear();
    } finally {
      following = false;
    }
  });
  return { pick, stop: () => off?.() };
}

// What Apply finish works on (Settled "What Apply finish works on"): wall faces, floors, ceilings, beam sets and tops.
// Cabinets, fixtures and devices take their look from their catalog item in their own inspector.
export type FinishTarget =
  | { kind: 'wall'; id: string; face: 'left' | 'right' }
  | { kind: 'floor' | 'ceiling'; id: string }
  | { kind: 'beam'; id: string }
  | { kind: 'top'; id: string };

export function finishTarget(p: Picked3d | null): FinishTarget | null {
  if (p === null) return null;
  if (p.type === 'wall' && (p.surface === 'left' || p.surface === 'right'))
    return { kind: 'wall', id: p.id, face: p.surface };
  if (p.type === 'room' && (p.surface === 'floor' || p.surface === 'ceiling'))
    return { kind: p.surface, id: p.id };
  if (p.type === 'beam') return { kind: 'beam', id: p.id };
  if (p.type === 'countertop_piece') return { kind: 'top', id: p.id };
  return null;
}

// The catalog groups a finish picks from (assumptions EZD-1007 Open "Finish picker groups"): walls and ceilings paint
// and tile; floors tile; tops countertops; beams "Trim and beams" (Q-0768).
export function finishGroups(t: FinishTarget): readonly CatalogCategory[] {
  switch (t.kind) {
    case 'wall':
    case 'ceiling':
      return ['paint', 'tile'];
    case 'floor':
      return ['tile'];
    case 'top':
      return ['countertops'];
    case 'beam':
      return ['trim_beams'];
  }
}

type Attributes = Record<string, unknown>;
const attributesOf = (data: Record<string, unknown>): Attributes =>
  (data.attributes ?? {}) as Attributes;

/** The catalog item the target wears now; null for none. */
export function finishOf(objects: Objects, t: FinishTarget): string | null {
  const v = objects.get(t.id);
  if (v === undefined) return null;
  const a = attributesOf(v.data);
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  switch (t.kind) {
    case 'wall':
      return wallFaceFinish(a as { finishItemId?: WallFaceFinish | null })[t.face];
    case 'floor':
      return str(a.floorFinishItemId);
    case 'ceiling':
      return str(a.ceilingFinishItemId);
    case 'beam':
      return str(a.finishItemId);
    case 'top':
      return str(a.materialItemId);
  }
}

/** The model change that puts `itemId` (null takes it off) on the target; null when there is nothing to change. */
export function finishChange(objects: Objects, t: FinishTarget, itemId: string | null): Change | null {
  const v = objects.get(t.id);
  if (v === undefined || finishOf(objects, t) === itemId) return null;
  const a = attributesOf(v.data);
  let next: Attributes;
  switch (t.kind) {
    case 'wall':
      next = {
        ...a,
        finishItemId: {
          ...wallFaceFinish(a as { finishItemId?: WallFaceFinish | null }),
          [t.face]: itemId,
        },
      };
      break;
    case 'floor':
      next = { ...a, floorFinishItemId: itemId };
      break;
    case 'ceiling':
      next = { ...a, ceilingFinishItemId: itemId };
      break;
    case 'beam':
      next = { ...a, finishItemId: itemId };
      break;
    case 'top':
      next = { ...a, materialItemId: itemId };
      break;
  }
  return { id: t.id, value: { ...v, data: { ...v.data, attributes: next } } };
}

// The canvas tag (S07 "Tag shown on canvas with bottom-of-beam height AFF, matching the inspector"; Decision 7;
// Settled "Object details and canvas tag"): a beam set "{code} · {W×H} · {bottom AFF}", from the model; a wall its
// number and length; a room its plan label; a cabinet its code and a top its label, with the width when there is one;
// anything else "Object". Lengths as the plan writes them
// (1/16"). `names` gives the words the caller's messages hold.
export type TagWords = {
  beam: string;
  wall: (n: number | null) => string;
  aff: (height: string) => string;
  object: string;
};

const len = (n: number) => formatLength(n, 16);
const inches = (n: number) => String(Math.round(n * 16) / 16);

export function tagText(objects: Objects, p: Picked3d, words: TagWords): string {
  const v = objects.get(p.id);
  if (v === undefined) return words.object;
  const a = attributesOf(v.data);
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  if (v.type === 'beam') {
    const w = num(a.width);
    const h = num(a.height);
    const aff = num(a.heightAff);
    const parts = [words.beam];
    // As the board writes a section, in bare inches ("6x8").
    if (w !== null && h !== null) parts.push(`${inches(w)}×${inches(h)}`);
    if (aff !== null) parts.push(words.aff(len(aff)));
    return parts.join(' · ');
  }
  if (v.type === 'wall') {
    const g = v.data.geometry as { start?: Point; end?: Point } | undefined;
    const label = words.wall(num(a.number));
    if (g?.start === undefined || g.end === undefined) return label;
    return `${label} · ${len(Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y))}`;
  }
  if (v.type === 'room') {
    const boundary = (v.data.geometry as { boundary?: Point[] } | undefined)?.boundary;
    const name = typeof a.name === 'string' ? a.name : '';
    if (Array.isArray(boundary) && boundary.length >= 3 && name !== '') {
      try {
        return roomLabelText(name, boundary);
      } catch {
        return name;
      }
    }
    return name === '' ? words.object : name;
  }
  // A cabinet's code or a top's label, with its width when it has one.
  const code =
    typeof a.code === 'string' && a.code !== ''
      ? a.code
      : typeof a.label === 'string' && a.label !== ''
        ? a.label
        : null;
  if (code === null) return words.object;
  const w = num(a.width);
  return w === null ? code : `${code} · ${len(w)}`;
}

export type { PickSurface };
