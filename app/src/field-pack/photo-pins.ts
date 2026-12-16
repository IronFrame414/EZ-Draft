// EZD-1410 (S17 Tab: Photo "Camera capture, then tap the plan to pin, then add a note"; Photo pin "Tap opens photo +
// note"; Layers "Photo pins"; States "Offline: ... photos ... queue as offline_change and sync on reconnect";
// vault/build/assumptions/EZD-1410.md Settled "Capture and pin", "Photo pins layer"): the pure parts of photo pins.
// The pins the plan draws are the pack's (synced, from the server) and this phone's still queued photo_pin actions; a
// queued one is dropped once the pack carries its field action. Kept free of heavy code: the Plan tab, in the page's
// first download, draws pins with it (CLAUDE.md rule 11).
import {
  FIELD_NOTE_MAX_CHARS,
  FIELD_PHOTO_MAX_BYTES,
  photoExtOf,
  type FieldAction,
  type FieldPhotoExt,
  type PhotoPinOps,
} from '../lib/outbox/field-action';
import { ALL_ROOMS } from './pack-view';
import type { FieldPlanData } from './plan/plan-drawing';
import type { FieldPackPin } from './types';

export type ModelPt = { x: number; y: number };

// A pin on the plan. `server`: a synced pin (its photo is read on a tap). `local`: this phone's queued photo_pin,
// with its photo; `refused` when the office refused it for good (kept on the phone, 03b rule 9).
export type PlanPin = {
  key: string;
  xy: ModelPt;
  roomId: string | null;
  note: string | null;
  source:
    | { kind: 'server'; pinId: string; photo: boolean }
    | { kind: 'local'; changeId: string; photo: Blob | null; state: 'queued' | 'refused' };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const lower = (s: string) => s.toLowerCase();
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
// Model inches to the 1/1000", as the plan's marks.
const round = (v: number) => Math.round(v * 1000) / 1000;

/** The ops of a photo pin placed at `xy` with the room chip `room` (All is no room) and the typed note. */
export function photoPinOps(issueId: string | null, room: string, xy: ModelPt, note: string): PhotoPinOps {
  const r = lower(room);
  const text = note.trim().slice(0, FIELD_NOTE_MAX_CHARS);
  return {
    issueId: issueId !== null && UUID.test(lower(issueId)) ? lower(issueId) : null,
    roomId: room !== ALL_ROOMS && UUID.test(r) ? r : null,
    xy: { x: round(xy.x), y: round(xy.y) },
    note: text === '' ? null : text,
  };
}

/**
 * This project's photo_pin actions on the phone as pins (an action whose ops are not a pin is left out). EZD-1412: a
 * conflicted one (made on an older version) is left out too; the stale-actions sheet lists it.
 */
export function localPins(actions: readonly FieldAction[], projectId: string): PlanPin[] {
  const out: PlanPin[] = [];
  for (const a of actions) {
    if (a.kind !== 'photo_pin' || a.projectId !== projectId || a.state === 'conflicted') continue;
    const xy = a.ops.xy as { x?: unknown; y?: unknown } | undefined;
    if (!num(xy?.x) || !num(xy.y)) continue;
    out.push({
      key: a.id,
      xy: { x: xy.x, y: xy.y },
      roomId: typeof a.ops.roomId === 'string' ? a.ops.roomId : null,
      note: typeof a.ops.note === 'string' ? a.ops.note : null,
      source: { kind: 'local', changeId: a.id, photo: a.photo?.blob ?? null, state: a.state },
    });
  }
  return out;
}

/** The pack's pins, then this phone's queued ones the pack does not carry yet. */
export function planPins(server: readonly FieldPackPin[] | undefined, local: readonly PlanPin[]): PlanPin[] {
  const synced = new Set((server ?? []).map((p) => p.changeId).filter((c): c is string => c !== null));
  return [
    ...(server ?? []).map(
      (p): PlanPin => ({
        key: p.id,
        xy: p.xy,
        roomId: p.roomId,
        note: p.note,
        source: { kind: 'server', pinId: p.id, photo: p.photo },
      }),
    ),
    ...local.filter((p) => p.source.kind !== 'local' || !synced.has(p.source.changeId)),
  ];
}

/** The floor a pin is drawn on: its room's floor, else (placed on All) the first floor, as the plan opens on All. */
export function pinLevel(plan: FieldPlanData, roomId: string | null): string | null {
  const room = roomId === null ? undefined : plan.rooms.find((r) => lower(r.id) === lower(roomId));
  return room?.level ?? plan.firstLevel;
}

/** The pins drawn on the floor the plan shows. */
export function pinsOn(pins: readonly PlanPin[], plan: FieldPlanData, level: string | null): PlanPin[] {
  if (level === null) return [];
  return pins.filter((p) => {
    const l = pinLevel(plan, p.roomId);
    return l !== null && lower(l) === lower(level);
  });
}

// The pin marker's radius: a fiftieth of the fitted view's longer side (about 7 px on a phone at the opening zoom).
export function pinRadius(box: { width: number; height: number }): number {
  return Math.max(box.width, box.height) / 50;
}

// EZD-2124 (spec 11 "touch targets at least 44 px"; AC-EZD-2124-1): the invisible tap circle is three times the pin
// radius, 12% of the longer side across: about 47 px on a 390 px wide phone at the opening zoom.
export const PIN_TAP_RADII = 3;
export function pinTapRadius(box: { width: number; height: number }): number {
  return pinRadius(box) * PIN_TAP_RADII;
}

/**
 * EZD-2124 (AC-EZD-2124-2): the pin a tap at `at` (model inches, y up) opens: of the pins whose tap circle (radius
 * `tapR`) holds the point, the one whose centre is nearest (the first of equals); null when none holds it.
 */
export function pinAt(pins: readonly PlanPin[], at: ModelPt, tapR: number): PlanPin | null {
  let best: PlanPin | null = null;
  let bestD = Infinity;
  for (const p of pins) {
    const d = Math.hypot(p.xy.x - at.x, p.xy.y - at.y);
    if (d <= tapR && d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** A screen point to model inches (y up) through the drawn box (preserveAspectRatio xMidYMid meet). */
export function screenToModel(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  box: { x: number; y: number; width: number; height: number },
): ModelPt {
  if (rect.width === 0 || rect.height === 0) return { x: box.x + box.width / 2, y: -(box.y + box.height / 2) };
  const k = Math.min(rect.width / box.width, rect.height / box.height);
  const ox = rect.left + (rect.width - box.width * k) / 2;
  const oy = rect.top + (rect.height - box.height * k) / 2;
  // `0 -` keeps a point on the axis 0, not -0.
  return { x: box.x + (clientX - ox) / k, y: 0 - (box.y + (clientY - oy) / k) };
}

// The largest photo the phone takes in (the assistant photo rules' limit; it is made smaller before it is queued).
export const PIN_PHOTO_MAX_FILE_BYTES = 20_000_000;
const HEIC = /\.(heic|heif)$/i;

export type PhotoIntake =
  | { kind: 'direct'; ext: FieldPhotoExt }
  | { kind: 'shrink' }
  | { kind: 'problem'; problem: 'type' | 'size' };

/**
 * What to do with a picked photo (vault/build/assumptions/EZD-1410.md Settled "Capture and pin": JPEG, PNG, HEIC).
 * A JPEG or PNG within the media bucket's 5,000,000 bytes is queued as it is; a HEIC, or a larger JPEG or PNG, is made
 * a JPEG within the limit first (the photo worker); anything else, or over 20 MB, is refused.
 */
export function photoIntake(file: { type: string; name: string; size: number }): PhotoIntake {
  const ext = photoExtOf(file.type);
  const heic = file.type === 'image/heic' || file.type === 'image/heif' || HEIC.test(file.name);
  if (ext === null && !heic) return { kind: 'problem', problem: 'type' };
  if (file.size > PIN_PHOTO_MAX_FILE_BYTES) return { kind: 'problem', problem: 'size' };
  if (ext !== null && file.size <= FIELD_PHOTO_MAX_BYTES) return { kind: 'direct', ext };
  return { kind: 'shrink' };
}

// The input's accepted types: the phone's camera, JPEG, PNG and HEIC.
export const PIN_PHOTO_ACCEPT = 'image/jpeg,image/png,image/heic,image/heif,.jpg,.jpeg,.png,.heic,.heif';
