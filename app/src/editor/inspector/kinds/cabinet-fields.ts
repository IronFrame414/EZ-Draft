// EZD-3064 (2.5D build spec "Input and editing > Inspector fields" Cabinet row "Type, width, depth, height (labeled as
// the wall's or this cabinet's), custom height checkbox, position, rotate (islands)"; "Geometry and height rules >
// Cabinet heights" rules 1 to 5, rule 5 built by EZD-3018 (setCabinetHeight, setCabinetCustomHeight); "Model data >
// Cabinet" offset, position, rotation; AC-EZD-3064-1..4; vault/build/assumptions/EZD-3064.md): one cabinet box's
// fields as the Plan inspector shows and edits them. Each edit is one change set, so one undo step; a refused edit
// leaves the model unchanged. Pure: no React, no DOM.
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_WALL_CABINET_TOP_IN,
  cabinetGroup,
  cabinetRunBaseHeight,
  cabinetRunKind,
  formatLength,
  isCabinetRunMember,
  parseLength,
  resizeCabinetMember,
  setCabinetCustomHeight,
  setCabinetHeight,
  wallCabinetHeights,
  wallInsideRange,
  type CabinetGroup,
  type CabinetRow,
  type CabinetRunMember,
  type CabinetRunKind,
  type ModelObject,
  type WallObject,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import type { MessageKey } from '../../../server/messages/catalog';
import { parsedModel, spaceFollowChanges } from '../../cabinets/appliance-space';
import type { Change, Objects } from '../../model/patches';
import { idKey, sameId } from '../../shared/ids';
import { inchText } from '../../shared/inch-text';
import { levelModelObjects } from '../inspector-edits';

type Box = Extract<ModelObject, { type: 'cabinet_box' }>;
type Run = Extract<ModelObject, { type: 'cabinet_run' }>;

/** Whose value the height field shows and edits: the host wall's, the island or peninsula run's, or the cabinet's. */
export type CabinetHeightSource = 'wall' | 'island' | 'peninsula' | 'cabinet';

export type CabinetPosition =
  { kind: 'wall'; fromWallStart: string } | { kind: 'plan'; x: string; y: string };

export type CabinetFieldsView = {
  id: string;
  code: string;
  group: CabinetGroup;
  width: string;
  depth: string;
  /** The height field's value: a base box's height, a wall box's top (rule 3), a tall box's own height. */
  height: string;
  /** 'top' for a wall cabinet (its top), else 'height'. */
  heightField: 'height' | 'top';
  heightSource: CabinetHeightSource;
  /** The "Custom height" box: ticked or not; null when no override changes this cabinet's height (rule 4). */
  customHeight: boolean | null;
  position: CabinetPosition | null;
  /** True for a cabinet on an island or peninsula run: the Rotate button. */
  rotate: boolean;
};

export type CabinetFieldEdit =
  | { field: 'width' | 'depth' | 'height' | 'fromWallStart' | 'x' | 'y'; text: string }
  | { field: 'customHeight'; value: boolean }
  | { field: 'rotate' };

export type CabinetFieldResult =
  { ok: true; changes: Change[] } | { ok: false; messageKey: MessageKey };

const FAILED: CabinetFieldResult = {
  ok: false,
  messageKey: 'office.inspector.cabinet.edit_failed',
};
const REFUSED: CabinetFieldResult = { ok: false, messageKey: 'office.length.refused' };
const PAST_END: CabinetFieldResult = {
  ok: false,
  messageKey: 'office.device.fields.past_wall_end',
};
const NOTHING: CabinetFieldResult = { ok: true, changes: [] };

const EPS = 1e-6;

type Found = { box: Box; all: ModelObject[]; row: CabinetRow; objects: Objects };

function findBox(objects: Objects, id: string): Found | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'cabinet_box' || typeof v.data.level !== 'string') return null;
    const all = levelModelObjects(objects, v.data.level);
    const box = all.find((o): o is Box => o.type === 'cabinet_box' && sameId(o.id, k));
    if (box === undefined) return null;
    const row: CabinetRow = all.some(
      (o) => o.type === 'cabinet_run' && o.data.attributes.upper.some((x) => sameId(x, k)),
    )
      ? 'upper'
      : 'base';
    return { box, all, row, objects };
  }
  return null;
}

/** The run the box is hosted on, when it is an island or peninsula run. */
function freeRun(f: Found): { run: Run; kind: CabinetRunKind } | null {
  const host = f.box.data.geometry?.host;
  if (host?.kind !== 'run') return null;
  const run = f.all.find((o): o is Run => o.type === 'cabinet_run' && sameId(o.id, host.runId));
  if (run === undefined) return null;
  const kind = cabinetRunKind(run);
  return kind === 'island' || kind === 'peninsula' ? { run, kind } : null;
}

// Rule 6 as geometry's cabinetHasCounter reads it (cabinets/heights.ts): the box's counter flag, else every box but a
// tall one. Read here, not from '@ezdraft/geometry/cabinets', whose placement words would load with the inspector.
const hasCounter = (c: Box): boolean =>
  c.data.attributes.counter ??
  (c.data.attributes.boxType !== 'tall' && cabinetGroup(c, 'base') !== 'tall');

// Whose value the height is and what it is, as setCabinetHeight edits it and hostedCabinetHeights reads it (EZD-3018,
// rules 1 to 5): a tall box, an appliance without the counter flag and an unhosted box keep their own height (rule 4);
// an override is this cabinet's (a base box's height, a wall box's top); else the host wall's base height or
// wall-cabinet top, a run's base height, or for a wall box on a run its attached wall's top.
function heightSource(
  f: Found,
  islandBaseHeight: number | undefined,
): { source: CabinetHeightSource; own: boolean; value: number } {
  const c = f.box;
  const a = c.data.attributes;
  const group = cabinetGroup(c, f.row);
  const host = c.data.geometry?.host;
  const hostObject =
    host === undefined
      ? undefined
      : f.all.find((o) =>
          host.kind === 'wall'
            ? o.type === 'wall' && sameId(o.id, host.wallId)
            : o.type === 'cabinet_run' && sameId(o.id, host.runId),
        );
  const ownRule =
    group === 'tall' || (group === 'appliance' && !hasCounter(c)) || hostObject === undefined;
  if (ownRule) return { source: 'cabinet', own: true, value: a.height };
  const o = a.heightOverride;
  if (o !== null && o !== undefined) return { source: 'cabinet', own: false, value: o };
  const hung = group === 'wall';
  if (hostObject.type === 'wall') {
    const h = wallCabinetHeights(hostObject as WallObject);
    return { source: 'wall', own: false, value: hung ? h.wallTop : h.base };
  }
  const run = hostObject as Run;
  if (hung) {
    const wallId = run.data.attributes.attachedWallId ?? '';
    const wall = f.all.find((x): x is WallObject => x.type === 'wall' && sameId(x.id, wallId));
    return wall === undefined
      ? { source: 'cabinet', own: false, value: DEFAULT_WALL_CABINET_TOP_IN }
      : { source: 'wall', own: false, value: wallCabinetHeights(wall).wallTop };
  }
  return {
    source: cabinetRunKind(run) === 'peninsula' ? 'peninsula' : 'island',
    own: false,
    value: cabinetRunBaseHeight(run, islandBaseHeight),
  };
}

// A plan coordinate may be below 0 (the model's origin is anywhere); formatLength takes 0 and up.
const signedLength = (v: number): string =>
  v < 0 ? `-${formatLength(-v, 16)}` : formatLength(v, 16);

function readSigned(text: string): number | null {
  const s = text.trim();
  const negative = s.startsWith('-');
  const r = parseLength(negative ? s.slice(1) : s, 'other');
  if (!r.ok) return null;
  return negative ? -r.inches : r.inches;
}

/** One cabinet box's fields; null when the id names no cabinet box. */
export function cabinetFieldsView(
  objects: Objects,
  id: string,
  islandBaseHeight?: number,
): CabinetFieldsView | null {
  const f = findBox(objects, id);
  if (f === null) return null;
  const c = f.box;
  const a = c.data.attributes;
  const group = cabinetGroup(c, f.row);
  const { source, own, value } = heightSource(f, islandBaseHeight);
  const hung = group === 'wall' && !own;
  const g = c.data.geometry;
  const position: CabinetPosition | null =
    g === undefined
      ? null
      : g.host.kind === 'wall'
        ? { kind: 'wall', fromWallStart: formatLength(g.offset, 16) }
        : g.position === undefined
          ? null
          : { kind: 'plan', x: signedLength(g.position.x), y: signedLength(g.position.y) };
  const o = a.heightOverride;
  return {
    id: c.id,
    code: a.code,
    group,
    width: inchText(a.width),
    depth: inchText(a.depth),
    height: inchText(value),
    heightField: hung ? 'top' : 'height',
    heightSource: source,
    customHeight: own ? null : o !== null && o !== undefined,
    position,
    rotate: freeRun(f) !== null,
  };
}

function boxChange(f: Found, next: ModelObject): Change {
  return { id: next.id, value: objectValueOf(f, next) };
}

// The stored value of a changed object, under its stored schema version.
function objectValueOf(f: Found, o: ModelObject): ObjectValue {
  const key = idKey(o.id);
  let schemaVersion: number = CURRENT_SCHEMA_VERSION;
  for (const [k, v] of f.objects) if (idKey(k) === key) schemaVersion = v.schemaVersion;
  return {
    type: o.type,
    schemaVersion,
    data: o.data as unknown as ObjectValue['data'],
  } as ObjectValue;
}

const asChanges = (f: Found, list: readonly { after: ModelObject }[]): CabinetFieldResult => ({
  ok: true,
  changes: list.map((x) => boxChange(f, x.after)),
});

const withAttributes = (c: Box, attributes: Partial<Box['data']['attributes']>): Box => ({
  ...c,
  data: { ...c.data, attributes: { ...c.data.attributes, ...attributes } },
});

// Turn a point 90 degrees counter-clockwise about `p` (rotation is counter-clockwise from +x, schema/cabinet.ts).
// `+ 0` stores 0, never -0.
const turn = (q: { x: number; y: number }, p: { x: number; y: number }) => ({
  x: p.x - (q.y - p.y) + 0,
  y: p.y + (q.x - p.x) + 0,
});

// The run turned 90 degrees counter-clockwise about the centre of its boxes' plan footprints: its start and axis, and
// each member's (box, filler, panel, corner or shelf) position and rotation. Members with no plan place stand by the run's start and axis, so they turn
// with it.
function rotateRun(f: Found): CabinetFieldResult {
  const r = freeRun(f);
  if (r === null) return FAILED;
  const run = r.run;
  const ids = [...run.data.attributes.base, ...run.data.attributes.upper];
  const members = ids
    .map((id) => f.all.find((o) => sameId(o.id, id)))
    .filter((o): o is CabinetRunMember => o !== undefined && isCabinetRunMember(o));
  const corners: { x: number; y: number }[] = [];
  for (const m of members) {
    const p = m.data.geometry?.position;
    if (p === undefined) continue;
    const t = ((m.data.geometry?.rotation ?? 0) * Math.PI) / 180;
    const u = { x: Math.cos(t), y: Math.sin(t) };
    const v = { x: -u.y, y: u.x };
    const hw = m.data.attributes.width / 2;
    const hd = m.data.attributes.depth / 2;
    for (const [sw, sd] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const)
      corners.push({
        x: p.x + sw * hw * u.x + sd * hd * v.x,
        y: p.y + sw * hw * u.y + sd * hd * v.y,
      });
  }
  const xs = corners.map((q) => q.x);
  const ys = corners.map((q) => q.y);
  const pivot =
    corners.length === 0
      ? run.data.geometry.start
      : { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const ax = run.data.geometry.axis;
  const nextRun: Run = {
    ...run,
    data: {
      ...run.data,
      geometry: {
        ...run.data.geometry,
        start: turn(run.data.geometry.start, pivot),
        axis: { x: -ax.y + 0, y: ax.x + 0 },
      },
    },
  };
  const changes: Change[] = [boxChange(f, nextRun)];
  for (const m of members) {
    const g = m.data.geometry;
    if (g?.position === undefined) continue;
    const next = {
      ...m,
      data: {
        ...m.data,
        geometry: {
          ...g,
          position: turn(g.position, pivot),
          rotation: ((g.rotation ?? 0) + 90) % 360,
        },
      },
    };
    changes.push(boxChange(f, next as CabinetRunMember));
  }
  return { ok: true, changes };
}

/**
 * One edit to a cabinet's Width, Depth, Height, Custom height, position or Rotate: one change set (one undo step), or
 * the message it is refused with, the model unchanged. Text that is not feet and inches is refused with the length
 * message; a wall offset that puts the box past either end of the wall's inside face with the wall-end message.
 */
export function cabinetFieldEdit(
  objects: Objects,
  id: string,
  edit: CabinetFieldEdit,
  islandBaseHeight?: number,
): CabinetFieldResult {
  const r = boxFieldEdit(objects, id, edit, islandBaseHeight);
  if (!r.ok || r.changes.length === 0) return r;
  // EZD-2241 (AC-EZD-2241-3): an appliance space's created devices and points follow the box, in the same edit.
  const moved = parsedModel(
    new Map(r.changes.flatMap((c) => (c.value?.type === 'cabinet_box' ? [[c.id, c.value] as const] : []))),
  );
  return { ok: true, changes: [...r.changes, ...spaceFollowChanges(objects, moved)] };
}

function boxFieldEdit(
  objects: Objects,
  id: string,
  edit: CabinetFieldEdit,
  islandBaseHeight?: number,
): CabinetFieldResult {
  const f = findBox(objects, id);
  if (f === null) return FAILED;
  const c = f.box;
  if (edit.field === 'rotate') return rotateRun(f);
  if (edit.field === 'customHeight')
    return asChanges(f, setCabinetCustomHeight(f.all, c.id, edit.value, islandBaseHeight));

  if (edit.field === 'width' || edit.field === 'depth' || edit.field === 'height') {
    const r = parseLength(edit.text, 'positive');
    if (!r.ok) return REFUSED;
    if (edit.field === 'width') {
      const next = resizeCabinetMember(c, r.inches);
      return next === null ? NOTHING : { ok: true, changes: [boxChange(f, next)] };
    }
    if (edit.field === 'depth') {
      if (Math.abs(c.data.attributes.depth - r.inches) < EPS) return NOTHING;
      return { ok: true, changes: [boxChange(f, withAttributes(c, { depth: r.inches }))] };
    }
    return asChanges(f, setCabinetHeight(f.all, c.id, r.inches, 'top'));
  }

  const g = c.data.geometry;
  if (g === undefined) return FAILED;
  if (edit.field === 'fromWallStart') {
    if (g.host.kind !== 'wall') return FAILED;
    const r = parseLength(edit.text, 'other');
    if (!r.ok) return REFUSED;
    const host = g.host;
    const wall = f.all.find((o): o is WallObject => o.type === 'wall' && sameId(o.id, host.wallId));
    if (wall === undefined) return FAILED;
    const walls = f.all.filter((o): o is WallObject => o.type === 'wall');
    const range = wallInsideRange(wall, host.side, walls);
    if (range === null) return FAILED;
    if (r.inches < range[0] - EPS || r.inches + c.data.attributes.width > range[1] + EPS)
      return PAST_END;
    if (Math.abs(g.offset - r.inches) < EPS) return NOTHING;
    const next: Box = { ...c, data: { ...c.data, geometry: { ...g, offset: r.inches } } };
    return { ok: true, changes: [boxChange(f, next)] };
  }

  // X or Y: an island or peninsula cabinet's plan point (its footprint's centre).
  if (g.host.kind !== 'run' || g.position === undefined) return FAILED;
  const v = readSigned(edit.text);
  if (v === null) return REFUSED;
  const position = edit.field === 'x' ? { ...g.position, x: v } : { ...g.position, y: v };
  if (Math.abs(position.x - g.position.x) < EPS && Math.abs(position.y - g.position.y) < EPS)
    return NOTHING;
  const next: Box = { ...c, data: { ...c.data, geometry: { ...g, position } } };
  return { ok: true, changes: [boxChange(f, next)] };
}
