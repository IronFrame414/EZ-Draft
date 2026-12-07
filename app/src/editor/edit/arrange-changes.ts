// EZD-233 (S03 Context menu "Mirror, Align, Group, Save as group, Set status"; S03 Decisions "Demo is set per object,
// from the status pill or Set status in the context menu. Multi-select works for many objects at once", "Save as
// group"; 04 Selection, undo and flags "Saved groups (e.g. vanity + mirror + light) can be placed again"; Q-0630 03
// row "Space flips swing only; Mirror swaps hand"; AC-EZD-233-1, -2; vault/build/assumptions.md EZD-233): the model
// changes of the context menu commands. Each command is one edit (one undo step). Pure; values that fail
// `parseStoredObject` are skipped, never thrown on. Loaded only with the context menu and the Fixtures panel.
import {
  CURRENT_SCHEMA_VERSION,
  moveSelection,
  parseStoredObject,
  type ModelObject,
  type NumberHighs,
  type ObjectStatus,
  type OpeningObject,
  type Point,
  type WallObject,
  hasLevel,
  isWallFixtureKind,
  placeWallFixture,
  stairOutline,
} from '@ezdraft/geometry';
import { fireplaceOutline } from '@ezdraft/geometry/fireplaces';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MessageKey } from '../../server/messages/catalog';
import type { Change, Objects } from '../model/patches';
import {
  looseChange,
  moveEditChanges,
  openingChange,
  toModelObjects,
  wallEditChanges,
  type LooseObject,
} from '../tools/model-changes';
import { pasteChanges, type ClipItem } from './edit-changes';
import { idKey } from '../shared/ids';

export type ArrangeContext = {
  objects: Objects;
  level: string;
  ids: readonly string[];
  newId: () => string;
  highs: NumberHighs;
  // EZD-214: the phase view's status for rooms an arrange command makes; Existing when not given.
  status?: ObjectStatus;
};

// `ids`, when given, is the selection after the command.
export type ArrangeResult =
  { ok: true; changes: Change[]; ids?: string[] } | { ok: false; messageKey: MessageKey };

const NOTHING: ArrangeResult = { ok: true, changes: [] };

function parse(id: string, value: ObjectValue): ModelObject | null {
  const r = parseStoredObject({
    id,
    type: value.type,
    schema_version: value.schemaVersion,
    data: value.data,
  });
  return r.ok ? r.object : null;
}

// The selected objects of `level`, once each, in selection order; a group's own object is never one of them.
function selectedOn(ctx: ArrangeContext, types: ReadonlySet<string>): ModelObject[] {
  const byLower = new Map<string, string>();
  for (const id of ctx.objects.keys()) byLower.set(idKey(id), id);
  const lvl = idKey(ctx.level);
  const seen = new Set<string>();
  const out: ModelObject[] = [];
  for (const id of ctx.ids) {
    const key = byLower.get(idKey(id));
    if (key === undefined || seen.has(idKey(key))) continue;
    const value = ctx.objects.get(key)!;
    if (!types.has(value.type)) continue;
    const o = parse(key, value);
    if (o === null || !hasLevel(o) || idKey(o.data.level) !== lvl) continue;
    seen.add(idKey(key));
    out.push(o);
  }
  return out;
}

const toValue = (o: ModelObject): ObjectValue => ({
  type: o.type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: o.data as unknown as Record<string, unknown>,
});

// ---- Mirror ----

// EZD-645 (AC-EZD-645-3): a stair mirrors as a fixture does.
// EZD-653 (AC-EZD-653-3): a fireplace mirrors as a fixture does.
const MIRROR_TYPES: ReadonlySet<string> = new Set([
  'wall',
  'opening',
  'fixture',
  'utility_point',
  'stair',
  'fireplace',
]);

// The points that bound an object for Mirror and Align.
function pointsOf(o: ModelObject): Point[] {
  switch (o.type) {
    case 'wall':
      return [o.data.geometry.start, o.data.geometry.end];
    case 'opening':
    case 'blocking':
      return [o.data.geometry.center];
    case 'utility_point':
      return [o.data.geometry.point];
    case 'tile_shower':
      return o.data.geometry.footprint;
    case 'stair':
      return stairOutline(o);
    case 'fireplace':
      return fireplaceOutline(o);
    case 'fixture': {
      const { center, axis } = o.data.geometry;
      const w = o.data.attributes.width / 2;
      const d = o.data.attributes.depth / 2;
      const left = { x: -axis.y, y: axis.x };
      return [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ].map(([a, b]) => ({
        x: center.x + a! * w * axis.x + b! * d * left.x,
        y: center.y + a! * w * axis.y + b! * d * left.y,
      }));
    }
    default:
      return [];
  }
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

function boxOf(points: readonly Point[]): Box | null {
  if (points.length === 0) return null;
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

// Mirror flips the selection left to right about the vertical line through the middle of its box. A wall's ends are
// swapped as well as flipped, so it keeps walking the same way: a door on it keeps its swing and swaps its hand
// (Q-0630). An opening whose wall is not in the selection stays where it is and swaps its hand. A fixture's back
// stays on the same side; a utility point flips. Tile showers and blocking are left as they are. EZD-645: a stair's
// bottom nosing flips and its direction of travel turns to its mirror image, so a stair going up east goes up west.
// EZD-2044 (AC-EZD-2044-5): a shower head or handle follows the opening rule: on a wall that stays it stays where it
// is; on a mirrored wall (or off every wall) it flips with the rest and keeps its wall. It is written once, as flipped.
export function mirrorChanges(ctx: ArrangeContext): ArrangeResult {
  const selected = selectedOn(ctx, MIRROR_TYPES);
  if (selected.length === 0) return NOTHING;
  const box = boxOf(selected.flatMap(pointsOf));
  if (box === null) return NOTHING;
  const cx = (box.minX + box.maxX) / 2;
  const flip = (p: Point): Point => ({ x: 2 * cx - p.x, y: p.y });
  const flipAxis = (a: Point): Point => ({ x: a.x, y: a.y === 0 ? 0 : -a.y });

  const wallIds = new Set(selected.filter((o) => o.type === 'wall').map((o) => idKey(o.id)));
  const walls: WallObject[] = [];
  const openings: OpeningObject[] = [];
  const loose: LooseObject[] = [];
  for (const o of selected) {
    if (o.type === 'wall') {
      const { start, end } = o.data.geometry;
      walls.push({ ...o, data: { ...o.data, geometry: { start: flip(end), end: flip(start) } } });
    } else if (o.type === 'opening') {
      const g = o.data.geometry;
      const a = o.data.attributes;
      // On a mirrored wall, or on no wall: flipped with the rest. On a wall that stays: kept where it is.
      const kept = g.hostWallId !== null && !wallIds.has(idKey(g.hostWallId));
      const geometry = kept
        ? g
        : { ...g, center: flip(g.center), axis: g.axis === null ? null : flipAxis(g.axis) };
      const hand = a.hand === null ? null : a.hand === 'left' ? 'right' : 'left';
      openings.push({ ...o, data: { ...o.data, geometry, attributes: { ...a, hand } } });
    } else if (o.type === 'fixture') {
      const g = o.data.geometry;
      const host = g.hostWallId;
      if (isWallFixtureKind(o.data.attributes.kind) && host != null && !wallIds.has(idKey(host)))
        continue;
      loose.push({
        ...o,
        data: { ...o.data, geometry: { ...g, center: flip(g.center), axis: flipAxis(g.axis) } },
      });
    } else if (o.type === 'utility_point') {
      loose.push({ ...o, data: { ...o.data, geometry: { point: flip(o.data.geometry.point) } } });
    } else if (o.type === 'stair') {
      // EZD-645: the bottom nosing flips and the direction of travel turns to its mirror image (x reversed).
      const { point, axis } = o.data.geometry;
      const turned = { x: axis.x === 0 ? 0 : -axis.x, y: axis.y };
      loose.push({ ...o, data: { ...o.data, geometry: { point: flip(point), axis: turned } } });
    } else if (o.type === 'fireplace') {
      // EZD-653: as a fixture, its opening's middle flips and its axis turns to its mirror image.
      const g = o.data.geometry;
      loose.push({
        ...o,
        data: { ...o.data, geometry: { center: flip(g.center), axis: flipAxis(g.axis) } },
      });
    }
  }

  const temp = new Map(ctx.objects);
  for (const o of openings) temp.set(o.id, openingChange(o).value!);
  const looseIds = new Set(loose.map((o) => idKey(o.id)));
  const changes: Change[] =
    walls.length > 0
      ? wallEditChanges(temp, ctx.level, walls, ctx.newId, ctx.highs, ctx.status).filter(
          (c) => !looseIds.has(idKey(c.id)),
        )
      : [];
  const written = new Set(changes.map((c) => idKey(c.id)));
  for (const o of openings) if (!written.has(idKey(o.id))) changes.push(openingChange(o));
  for (const o of loose) changes.push(looseChange(o));
  return { ok: true, changes };
}

// ---- Align ----

export const ALIGN_EDGES = ['left', 'right', 'top', 'bottom'] as const;
export type AlignEdge = (typeof ALIGN_EDGES)[number];

const ALIGN_TYPES: ReadonlySet<string> = new Set([
  'wall',
  'opening',
  'fixture',
  'utility_point',
  'tile_shower',
  'blocking',
]);

// Align moves each selected object so its edge lines up with the same edge of the whole selection (left: the
// leftmost; top: the highest on the plan). Two or more objects are needed. Walls stretch their neighbours and hosted
// openings slide along their wall, as in a Move.
export function alignChanges(ctx: ArrangeContext, edge: AlignEdge): ArrangeResult {
  const selected = selectedOn(ctx, ALIGN_TYPES);
  if (selected.length < 2) return NOTHING;
  const boxes = selected.map((o) => boxOf(pointsOf(o)));
  if (boxes.some((b) => b === null)) return NOTHING;
  const all = boxes as Box[];
  const target =
    edge === 'left'
      ? Math.min(...all.map((b) => b.minX))
      : edge === 'right'
        ? Math.max(...all.map((b) => b.maxX))
        : edge === 'top'
          ? Math.max(...all.map((b) => b.maxY))
          : Math.min(...all.map((b) => b.minY));

  let current: ModelObject[] = [];
  for (const [id, value] of ctx.objects) {
    const o = parse(id, value);
    if (o !== null) current.push(o);
  }
  const changed = new Map<string, ModelObject>();
  for (let i = 0; i < selected.length; i += 1) {
    const b = all[i]!;
    const delta =
      edge === 'left'
        ? { x: target - b.minX, y: 0 }
        : edge === 'right'
          ? { x: target - b.maxX, y: 0 }
          : edge === 'top'
            ? { x: 0, y: target - b.maxY }
            : { x: 0, y: target - b.minY };
    if (delta.x === 0 && delta.y === 0) continue;
    const r = moveSelection(current, [selected[i]!.id], delta);
    if (!r.ok) return { ok: false, messageKey: 'office.tools.move.failed' };
    const swap = new Map(r.changed.map((o) => [idKey(o.id), o]));
    current = current.map((o) => swap.get(idKey(o.id)) ?? o);
    for (const o of r.changed) changed.set(idKey(o.id), o);
  }
  if (changed.size === 0) return NOTHING;
  return {
    ok: true,
    changes: moveEditChanges(
      ctx.objects,
      ctx.level,
      [...changed.values()],
      ctx.newId,
      ctx.highs,
      ctx.status,
    ),
  };
}

// ---- Set status ----

// A pin is always existing, a room takes its status from its walls' edits elsewhere, and a group has none.
const STATUS_TYPES: ReadonlySet<string> = new Set([
  'wall',
  'opening',
  'fixture',
  'utility_point',
  'tile_shower',
  'blocking',
  'pool', // EZD-659: a pool or spa has a status as a fixture does
  'valve', // EZD-662: a valve has a status as a utility point does
  'stair', // EZD-645: a stair has a status as a fixture does
  'guard', // EZD-647: a guard, ramp or loft has a status as a fixture does
  'ramp',
  'loft',
  'fireplace', // EZD-653: a fireplace has a status as a fixture does
]);

// Set status writes one status on every selected object that has one. EZD-215 (09-calculations Q-0704): a bearing
// wall is set to Demo too; the model store adds its "Engineer required" note in the same edit.
export function statusChanges(ctx: ArrangeContext, status: ObjectStatus): ArrangeResult {
  const selected = selectedOn(ctx, STATUS_TYPES);
  const changes: Change[] = [];
  for (const o of selected) {
    if (!('status' in o.data) || o.data.status === status) continue;
    const next = parse(o.id, { ...toValue(o), data: { ...o.data, status } });
    if (next !== null) changes.push({ id: o.id, value: toValue(next) });
  }
  return { ok: true, changes };
}

// ---- Group ----

const GROUP_MEMBER_TYPES: ReadonlySet<string> = new Set([
  'wall',
  'opening',
  'fixture',
  'utility_point',
  'tile_shower',
  'blocking',
  'pin',
]);

type GroupRef = { id: string; level: string; memberIds: string[] };

function groupsIn(objects: Objects): GroupRef[] {
  const out: GroupRef[] = [];
  for (const [id, value] of objects) {
    if (value.type !== 'group') continue;
    const o = parse(id, value);
    if (o !== null && o.type === 'group')
      out.push({ id, level: o.data.level, memberIds: o.data.memberIds });
  }
  return out;
}

// Group makes one group of the selected objects (two or more). A member already in another group leaves it, and a
// group left with fewer than two members goes.
export function groupChanges(ctx: ArrangeContext): ArrangeResult {
  const members = selectedOn(ctx, GROUP_MEMBER_TYPES).map((o) => o.id);
  if (members.length < 2) return NOTHING;
  const taken = new Set(members.map(idKey));
  const changes: Change[] = [];
  for (const g of groupsIn(ctx.objects)) {
    if (!g.memberIds.some((m) => taken.has(idKey(m)))) continue;
    const left = g.memberIds.filter((m) => !taken.has(idKey(m)));
    changes.push(
      left.length < 2
        ? { id: g.id, value: null }
        : {
            id: g.id,
            value: {
              type: 'group',
              schemaVersion: CURRENT_SCHEMA_VERSION,
              data: { level: g.level, memberIds: left },
            },
          },
    );
  }
  changes.push({
    id: ctx.newId(),
    value: {
      type: 'group',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: { level: ctx.level, memberIds: members },
    },
  });
  return { ok: true, changes, ids: members };
}

// Ungroup removes every group that holds a selected object; the objects stay selected.
export function ungroupChanges(ctx: ArrangeContext): ArrangeResult {
  const selected = new Set(ctx.ids.map(idKey));
  const changes: Change[] = groupsIn(ctx.objects)
    .filter((g) => g.memberIds.some((m) => selected.has(idKey(m))))
    .map((g) => ({ id: g.id, value: null }));
  return { ok: true, changes };
}

// ---- Saved groups ----

// EZD-2044: how far past its back a placed shower head or handle looks for a wall face: 12", the thickest wall face
// offset a saved group's wall is expected to have (vault/build/assumptions/EZD-2044.md).
export const SAVED_WALL_FIXTURE_REACH_IN = 12;

export const SAVED_GROUP_TYPES = [
  'wall',
  'opening',
  'fixture',
  'utility_point',
  'tile_shower',
] as const;
const SAVED_TYPES: ReadonlySet<string> = new Set(SAVED_GROUP_TYPES);

export type SavedGroupItem = {
  id: string;
  type: string;
  schemaVersion: number;
  data: Record<string, unknown>;
};
export type SavedGroupPayload = { items: SavedGroupItem[] };

// What Save as group stores: the selected walls, openings, fixtures, utility points and tile showers as they are.
export function savedGroupPayload(
  ctx: Pick<ArrangeContext, 'objects' | 'level' | 'ids'>,
): SavedGroupPayload | null {
  const items = selectedOn({ ...ctx, newId: () => '', highs: {} as NumberHighs }, SAVED_TYPES).map(
    (o) => ({ id: o.id, ...toValue(o) }),
  );
  return items.length === 0 ? null : { items };
}

// Placing a saved group puts a copy of it with new ids centred on `at`: walls, doors and windows as Paste places them,
// and fixtures, utility points and tile showers moved by the same distance. A utility point keeps its appliance only
// when that appliance is in the group too. `ids` names the placed objects.
// EZD-2044 (AC-EZD-2044-5): a shower head or handle is seated again on the nearest wall of the floor within reach of
// where it lands (the group's own pasted wall when it came with one); with no wall in reach it is placed flagged, off
// every wall (vault/build/assumptions/EZD-2044.md).
export function placeSavedGroup(
  ctx: ArrangeContext,
  payload: SavedGroupPayload,
  at: Point,
): ArrangeResult {
  const refused: ArrangeResult = { ok: false, messageKey: 'office.saved_groups.place_failed' };
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return refused;
  const clip: ClipItem[] = [];
  const loose: LooseObject[] = [];
  const anchors: Point[] = [];
  const wallAnchors: Point[] = [];
  for (const i of payload.items) {
    if (!SAVED_TYPES.has(i.type)) continue;
    const o = parse(i.id, { type: i.type, schemaVersion: i.schemaVersion, data: i.data });
    if (o === null) continue;
    const points = o.type === 'fixture' ? [o.data.geometry.center] : pointsOf(o);
    anchors.push(...points);
    if (o.type === 'wall' || o.type === 'opening') {
      wallAnchors.push(...points);
      clip.push({ id: o.id, value: toValue(o) });
    } else if (o.type === 'fixture' || o.type === 'utility_point' || o.type === 'tile_shower') {
      loose.push(o);
    }
  }
  const box = boxOf(anchors);
  if (box === null) return refused;
  const d = { x: at.x - (box.minX + box.maxX) / 2, y: at.y - (box.minY + box.maxY) / 2 };
  const shift = (p: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });

  const changes: Change[] = [];
  const ids: string[] = [];
  const wb = boxOf(wallAnchors);
  if (wb !== null) {
    const centre = { x: (wb.minX + wb.maxX) / 2, y: (wb.minY + wb.maxY) / 2 };
    const r = pasteChanges(
      ctx.objects,
      ctx.level,
      clip,
      shift(centre),
      ctx.newId,
      ctx.highs,
      ctx.status,
    );
    changes.push(...r.changes);
    ids.push(...r.ids);
  }
  // EZD-2044: the walls a wall fixture of the group may hang on: the floor's walls and the pasted ones.
  const reachWalls: ModelObject[] = toModelObjects(ctx.objects, ctx.level).filter((o) => o.type === 'wall');
  for (const c of changes) {
    if (c.value === null || c.value.type !== 'wall') continue;
    const w = parse(c.id, c.value);
    if (w !== null) reachWalls.push(w);
  }
  const fixtureIds = new Map<string, string>();
  const newIds = loose.map((o) => {
    const id = ctx.newId();
    if (o.type === 'fixture') fixtureIds.set(idKey(o.id), id);
    return id;
  });
  loose.forEach((o, n) => {
    const id = newIds[n]!;
    let next: ModelObject;
    if (o.type === 'fixture') {
      const g = o.data.geometry;
      const moved = { ...o.data, level: ctx.level, geometry: { ...g, center: shift(g.center) } };
      if (isWallFixtureKind(o.data.attributes.kind)) {
        const seated = placeWallFixture({
          data: moved,
          at: moved.geometry.center,
          objects: reachWalls,
          captureIn: o.data.attributes.depth / 2 + SAVED_WALL_FIXTURE_REACH_IN,
        });
        next = {
          ...o,
          id,
          data: seated ?? { ...moved, geometry: { ...moved.geometry, hostWallId: null } },
        };
      } else next = { ...o, id, data: moved };
    } else if (o.type === 'utility_point') {
      const serves = o.data.attributes.servesObjectId;
      next = {
        ...o,
        id,
        data: {
          ...o.data,
          level: ctx.level,
          geometry: { point: shift(o.data.geometry.point) },
          attributes: {
            ...o.data.attributes,
            servesObjectId: serves === null ? null : (fixtureIds.get(idKey(serves)) ?? null),
          },
        },
      };
    } else if (o.type === 'tile_shower') {
      next = {
        ...o,
        id,
        data: {
          ...o.data,
          level: ctx.level,
          geometry: { footprint: o.data.geometry.footprint.map(shift) },
        },
      };
    } else return; // EZD-659, EZD-645: a pool or a stair is not a saved group member (SAVED_GROUP_TYPES).
    const checked = parse(id, toValue(next));
    if (checked === null) return;
    changes.push({ id, value: toValue(checked) });
    ids.push(id);
  });
  if (changes.length === 0) return refused;
  return { ok: true, changes, ids };
}
