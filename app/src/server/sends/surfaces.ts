// EZD-3135a (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
// approves matches what was modeled"; AC-EZD-3135a-1..3; vault/build/assumptions/EZD-3135a.md): approval by surface.
//
//   - surfaceCandidates: from a frozen version's objects, every slot that holds a selection, keyed as the office
//     Material section keys it (editor/materials/object-slots.ts, whose listing is repeated here: server code may not
//     load editor code, EZD-020), with a plain label: the room and the part. Pure.
//   - freezeSendSurfaces: sendToClient calls it right after send_to_client, before the email. It reads the send's own
//     version and hands the candidates to freeze_send_surfaces, which takes each slot's selection from that version
//     and the selection's name, kind and swatch or image path from material_selection (no price, supplier or link).
//   - approveSurface: the signed-out client's approval of one frozen surface (approve_surface, anon).
//   - listSurfaceApprovals: the members' read (project_surface_approvals): the newest approval of each slot, naming
//     the selection approved, so a slot whose selection changed since reads as not approved.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CABINET_BOX_SLOT_KEYS,
  COUNTER_SLOT_KEYS,
  FIXTURE_SLOT_KEYS,
  LIGHT_SLOT_KEYS,
  ROOM_SLOT_KEYS,
  SOFFIT_SLOT_KEYS,
  TRAY_SLOT_KEYS,
  isLightDeviceKind,
  pointInRing,
  type Point,
} from '@ezdraft/geometry';
import type { SlotPlace } from '../../editor/materials/object-slots';
import { storedObjects } from '../../lib/versions/cleanup';
import type { MessageKey } from '../messages/catalogs/en';
import { getT } from '../messages/get-t';
import type { Database } from '../db/database.types';

type Db = SupabaseClient<Database>;

/** What the server sends freeze_send_surfaces for one filled slot. */
export type SurfaceCandidate = {
  objectId: string;
  slotKey: string;
  room: string | null;
  label: string;
};

/** One frozen surface of a send (sent_package.shared.surfaces). */
export type FrozenSurface = SurfaceCandidate & {
  selectionId: string;
  name: string;
  kind: 'color' | 'product_image' | 'tile_plank' | 'stone_slab';
  swatch: string | null;
  thumbPath: string | null;
};

export type SurfaceApproval = {
  objectId: string;
  slotKey: string;
  selectionId: string;
  approvedAt: string;
};

type Data = Record<string, unknown>;
type Obj = { id: string; type: string; data: Data };

const lower = (s: string) => s.toLowerCase();
const rec = (v: unknown): Data =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Data) : {};
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const point = (v: unknown): Point | null => {
  const p = rec(v);
  const x = num(p.x);
  const y = num(p.y);
  return x === null || y === null ? null : { x, y };
};
const points = (v: unknown): Point[] =>
  Array.isArray(v) ? v.map(point).filter((p): p is Point => p !== null) : [];
const centroid = (ring: readonly Point[]): Point | null =>
  ring.length === 0
    ? null
    : {
        x: ring.reduce((s, p) => s + p.x, 0) / ring.length,
        y: ring.reduce((s, p) => s + p.y, 0) / ring.length,
      };

// A hair off a wall face, so a point on a room's edge tests inside the room that face bounds (as the takeoff does).
const FACE_NUDGE_IN = 1;

/** The point `along` inches from a wall's start, `off` inches to its left (positive) or right (negative). */
function onWall(wall: Obj, along: number, off: number): Point | null {
  const g = rec(wall.data.geometry);
  const a = point(g.start);
  const b = point(g.end);
  if (a === null || b === null) return null;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len === 0) return null;
  const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  return { x: a.x + d.x * along - d.y * off, y: a.y + d.y * along + d.x * off };
}

const wallLength = (wall: Obj): number => {
  const g = rec(wall.data.geometry);
  const a = point(g.start);
  const b = point(g.end);
  return a === null || b === null ? 0 : Math.hypot(b.x - a.x, b.y - a.y);
};

type Rooms = { byId: Map<string, Obj>; list: Obj[] };

const roomName = (r: Obj | undefined): string | null => {
  const name = rec(r?.data.attributes).name;
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
};

function roomAt(rooms: Rooms, level: unknown, ps: readonly (Point | null)[]): string | null {
  for (const p of ps) {
    if (p === null) continue;
    const r = rooms.list.find(
      (o) => o.data.level === level && pointInRing(p, points(rec(o.data.geometry).boundary)),
    );
    if (r !== undefined) return roomName(r);
  }
  return null;
}

/** The room the surface is in, by name; null when it is in no room (or the room has no name). */
function surfaceRoom(o: Obj, slotKey: string, byId: Map<string, Obj>, rooms: Rooms): string | null {
  const g = rec(o.data.geometry);
  const a = rec(o.data.attributes);
  const level = o.data.level;
  switch (o.type) {
    case 'room':
      return roomName(o);
    case 'soffit':
    case 'ceiling_shape':
      return typeof g.roomId === 'string' ? roomName(rooms.byId.get(lower(g.roomId))) : null;
    case 'countertop_piece':
      return roomAt(rooms, level, [centroid(points(g.outline))]);
    case 'fixture':
      return roomAt(rooms, level, [point(g.center)]);
    case 'device': {
      const host = rec(g.host);
      const wall = typeof host.wallId === 'string' ? byId.get(lower(host.wallId)) : undefined;
      const off = host.side === 'right' ? -FACE_NUDGE_IN : FACE_NUDGE_IN;
      const onHost = wall === undefined ? null : onWall(wall, num(host.offset) ?? 0, off);
      return roomAt(rooms, level, [point(g.point), onHost]);
    }
    case 'cabinet_box': {
      const at = point(g.position);
      if (at !== null) return roomAt(rooms, level, [at]);
      const host = rec(g.host);
      const s = (num(g.offset) ?? 0) + (num(a.width) ?? 0) / 2;
      const depth = (num(a.depth) ?? 0) / 2 + FACE_NUDGE_IN;
      if (host.kind === 'wall' && typeof host.wallId === 'string') {
        const wall = byId.get(lower(host.wallId));
        if (wall === undefined) return null;
        return roomAt(rooms, level, [onWall(wall, s, host.side === 'right' ? -depth : depth)]);
      }
      const run = typeof host.runId === 'string' ? byId.get(lower(host.runId)) : undefined;
      if (run === undefined) return null;
      const rg = rec(run.data.geometry);
      const start = point(rg.start);
      const axis = point(rg.axis);
      if (start === null || axis === null) return null;
      const mid = { x: start.x + axis.x * s, y: start.y + axis.y * s };
      const left = { x: mid.x - axis.y * depth, y: mid.y + axis.x * depth };
      const right = { x: mid.x + axis.y * depth, y: mid.y - axis.x * depth };
      return roomAt(rooms, run.data.level, [left, right]);
    }
    case 'wall': {
      const face = slotKey.split('.')[1];
      return roomAt(rooms, level, [
        onWall(o, wallLength(o) / 2, face === 'right' ? -FACE_NUDGE_IN : FACE_NUDGE_IN),
      ]);
    }
    default:
      return null;
  }
}

type T = ReturnType<typeof getT>;

function partLabel(t: T, place: SlotPlace): string {
  if (place.kind === 'slot') return t(`office.send.surface.slot.${place.slot}` as MessageKey);
  const face = t(`office.send.surface.face.${place.face}` as MessageKey);
  if (place.kind === 'band') return t('office.send.surface.band', { face, n: place.n });
  if (place.kind === 'backsplash') return t('office.send.surface.backsplash', { face });
  return t('office.send.surface.area', { face, n: place.n });
}

/** The object's own words before the part; null where the part alone says it (a room, soffit or tray). */
function objectLabel(t: T, o: Obj): string | null {
  const a = rec(o.data.attributes);
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  switch (o.type) {
    case 'cabinet_box': {
      const code = text(a.code);
      return code === ''
        ? t('office.send.surface.cabinet')
        : t('office.send.surface.cabinet_code', { code });
    }
    case 'countertop_piece': {
      const label = text(a.label);
      return label === ''
        ? t('office.send.surface.countertop')
        : t('office.send.surface.countertop_label', { label });
    }
    case 'fixture':
      return t('office.send.surface.fixture');
    case 'device':
      return t('office.send.surface.light');
    case 'wall':
      return t('office.send.surface.wall');
    default:
      return null;
  }
}

type Slot = { key: string; place: SlotPlace; selectionId: string | null };

/** The object's fixed slot keys (object-slots.ts slotKeysOf). */
function slotKeysOf(type: string, attrs: Data): readonly string[] {
  switch (type) {
    case 'room':
      return ROOM_SLOT_KEYS;
    case 'cabinet_box':
      return CABINET_BOX_SLOT_KEYS;
    case 'countertop_piece':
      return COUNTER_SLOT_KEYS;
    case 'fixture':
      return FIXTURE_SLOT_KEYS;
    case 'device':
      return typeof attrs.kind === 'string' && isLightDeviceKind(attrs.kind) ? LIGHT_SLOT_KEYS : [];
    case 'soffit':
      return SOFFIT_SLOT_KEYS;
    case 'ceiling_shape':
      return attrs.kind === 'tray' ? TRAY_SLOT_KEYS : [];
    default:
      return [];
  }
}

const zones = (attrs: Data, field: 'faces' | 'faceAreas', face: 'left' | 'right'): Data[] => {
  const list = rec(attrs[field])[face];
  return Array.isArray(list) ? list.map(rec) : [];
};
const selectionOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The object's slots in the Material section's order and keys (object-slots.ts objectSlots); none on a demo. */
function filledSlots(o: Obj): Slot[] {
  if (o.data.status === 'demo') return [];
  const attrs = rec(o.data.attributes);
  const out: Slot[] = [];
  if (o.type === 'wall') {
    for (const face of ['left', 'right'] as const) {
      zones(attrs, 'faces', face).forEach((b, i) =>
        out.push({
          key: `faces.${face}.${String(b.id)}`,
          place: { kind: 'band', face, n: i + 1 },
          selectionId: selectionOf(b.selectionId),
        }),
      );
      let n = 0;
      for (const a of zones(attrs, 'faceAreas', face)) {
        const place: SlotPlace =
          a.kind === 'backsplash' ? { kind: 'backsplash', face } : { kind: 'area', face, n: ++n };
        out.push({
          key: `faceAreas.${face}.${String(a.id)}`,
          place,
          selectionId: selectionOf(a.selectionId),
        });
      }
    }
  } else {
    const materials = rec(attrs.materials);
    for (const slot of slotKeysOf(o.type, attrs))
      out.push({
        key: slot,
        place: { kind: 'slot', slot },
        selectionId: selectionOf(rec(materials[slot]).selectionId),
      });
  }
  return out.filter((x) => x.selectionId !== null);
}

/** Every slot of the version's objects that holds a selection, in model order, with its room and label. */
export function surfaceCandidates(modelJson: unknown): SurfaceCandidate[] {
  const t = getT('office', 'en');
  const objects: Obj[] = storedObjects(modelJson).map((o) => ({
    id: o.id,
    type: o.type,
    data: rec(o.data),
  }));
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  const roomList = objects.filter((o) => o.type === 'room' && o.data.status !== 'demo');
  const rooms: Rooms = { byId: new Map(roomList.map((r) => [lower(r.id), r])), list: roomList };
  const out: SurfaceCandidate[] = [];
  for (const o of objects) {
    for (const slot of filledSlots(o)) {
      if (slot.selectionId === null) continue;
      const part = partLabel(t, slot.place);
      const head = objectLabel(t, o);
      out.push({
        objectId: o.id,
        slotKey: slot.key,
        room: surfaceRoom(o, slot.key, byId, rooms),
        label: head === null ? part : t('office.send.surface.label', { object: head, part }),
      });
    }
  }
  return out;
}

/**
 * Freezes the send's surfaces from its own version. Null when the version cannot be read; the send is already made,
 * so the caller reports a failure and goes on.
 */
export async function freezeSendSurfaces(
  db: Db,
  input: { projectId: string; sentPackageId: string; modelVersionId: string },
): Promise<FrozenSurface[]> {
  const version = await db
    .from('model_version')
    .select('model_json')
    .eq('project_id', input.projectId)
    .eq('id', input.modelVersionId)
    .maybeSingle();
  if (version.error) throw version.error;
  const candidates =
    version.data === null ? [] : surfaceCandidates(version.data.model_json).slice(0, 500);
  const { data, error } = await db.rpc('freeze_send_surfaces', {
    p_sent_package: input.sentPackageId,
    p_surfaces: candidates,
  });
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as FrozenSurface[]) : [];
}

export type ApproveSurfaceResult =
  { status: 'approved'; approval: SurfaceApproval } | { status: 'not_found' | 'invalid' };

/** The client's approval of one frozen surface, through the signed-out client (anon, the gate header). */
export async function approveSurface(
  anon: Db,
  input: { tokenHash: string; objectId: string; slotKey: string },
): Promise<ApproveSurfaceResult> {
  const { data, error } = await anon.rpc('approve_surface', {
    p_token_hash: input.tokenHash,
    p_object: input.objectId,
    p_slot: input.slotKey,
  });
  if (error) {
    // A malformed uuid is the caller's mistake, as a surface not on the send.
    if (error.code === '22P02') return { status: 'invalid' };
    throw error;
  }
  const r = rec(data);
  if (r.status !== 'approved') return { status: r.status === 'invalid' ? 'invalid' : 'not_found' };
  return {
    status: 'approved',
    approval: {
      objectId: String(r.objectId),
      slotKey: String(r.slotKey),
      selectionId: String(r.selectionId),
      approvedAt: String(r.approvedAt),
    },
  };
}

/** For each slot of the project, its newest client approval; null for a project the member cannot see. */
export async function listSurfaceApprovals(
  db: Db,
  projectId: string,
): Promise<SurfaceApproval[] | null> {
  const { data, error } = await db.rpc('project_surface_approvals', { p_project: projectId });
  if (error) throw error;
  if (!Array.isArray(data)) return null;
  return data.map((row) => {
    const r = rec(row);
    return {
      objectId: String(r.objectId),
      slotKey: String(r.slotKey),
      selectionId: String(r.selectionId),
      approvedAt: String(r.approvedAt),
    };
  });
}
