// EZD-1410 (S17 Tab: Photo; Photo pin; Layers "Photo pins"; vault/build/assumptions/EZD-1410.md Settled "Capture and
// pin": JPEG, PNG and HEIC, queued offline; AC-EZD-1410-1 "A pin placed offline syncs with its photo"). Expected values
// come from those rules and hand arithmetic: a 200 x 100 inch view drawn in a 400 x 200 px canvas is 2 px per inch,
// so the canvas middle (200, 100) is the view's middle; the media bucket takes 5,000,000 bytes (FIELD_PHOTO_MAX_BYTES).
import { describe, expect, it } from 'vitest';
import type { FieldAction } from '../lib/outbox/field-action';
import {
  localPins,
  photoIntake,
  photoPinOps,
  pinLevel,
  pinsOn,
  planPins,
  screenToModel,
  type PlanPin,
} from './photo-pins';
import type { FieldPlanData } from './plan/plan-drawing';
import type { FieldPackPin } from './types';

const P = 'a0000000-0000-4000-8000-000000000001';
const ISSUE = 'b0000000-0000-4000-8000-000000000002';
const KITCHEN = 'c0000000-0000-4000-8000-000000000003';
const BATH_UP = 'c0000000-0000-4000-8000-000000000004';

const plan = {
  firstLevel: 'L1',
  rooms: [
    { id: KITCHEN, level: 'L1' },
    { id: BATH_UP, level: 'L2' },
  ],
} as unknown as FieldPlanData;

const action = (over: Partial<FieldAction>): FieldAction => ({
  id: 'd0000000-0000-4000-8000-000000000005',
  projectId: P,
  kind: 'photo_pin',
  ops: { issueId: ISSUE, roomId: KITCHEN, xy: { x: 30, y: 18 }, note: 'Outlet' },
  baseVersionId: null,
  queuedAt: 1,
  photo: { blob: new Blob(['x'], { type: 'image/jpeg' }), ext: 'jpg' },
  state: 'queued',
  refusal: null,
  ...over,
});

describe('EZD-1410 photoPinOps', () => {
  it('names the pack, the room chip and the tapped point, and keeps a typed note', () => {
    expect(photoPinOps(ISSUE, KITCHEN, { x: 30.12345, y: 18 }, '  Outlet behind the fridge ')).toEqual({
      issueId: ISSUE,
      roomId: KITCHEN,
      xy: { x: 30.123, y: 18 },
      note: 'Outlet behind the fridge',
    });
  });

  it('All is no room; an empty note is no note', () => {
    expect(photoPinOps(ISSUE, 'all', { x: 1, y: 2 }, '   ')).toEqual({
      issueId: ISSUE,
      roomId: null,
      xy: { x: 1, y: 2 },
      note: null,
    });
  });

  it('a note is kept to 1000 characters', () => {
    expect(photoPinOps(null, 'all', { x: 0, y: 0 }, 'x'.repeat(1200)).note).toHaveLength(1000);
  });
});

describe('EZD-1410 localPins and planPins', () => {
  it("this project's queued photo pins, with their photos; other kinds and projects are left out", () => {
    const pin = action({});
    const pins = localPins(
      [pin, action({ id: 'e1', kind: 'task_check', ops: { taskId: 't' } }), action({ id: 'e2', projectId: 'other' })],
      P,
    );
    expect(pins).toEqual([
      {
        key: pin.id,
        xy: { x: 30, y: 18 },
        roomId: KITCHEN,
        note: 'Outlet',
        source: { kind: 'local', changeId: pin.id, photo: pin.photo!.blob, state: 'queued' },
      },
    ]);
  });

  it('a queued pin is dropped once the pack carries its field action (it synced with its photo)', () => {
    const local = localPins([action({})], P);
    expect(planPins(undefined, local)).toHaveLength(1);
    const synced: FieldPackPin = {
      id: 'f0000000-0000-4000-8000-000000000006',
      changeId: action({}).id,
      xy: { x: 30, y: 18 },
      roomId: KITCHEN,
      note: 'Outlet',
      photo: true,
      by: 'Ana',
      at: '2026-12-09T14:30:00+00:00',
    };
    expect(planPins([synced], local)).toEqual([
      {
        key: synced.id,
        xy: { x: 30, y: 18 },
        roomId: KITCHEN,
        note: 'Outlet',
        source: { kind: 'server', pinId: synced.id, photo: true },
      },
    ]);
  });
});

describe('EZD-1410 pins by floor', () => {
  const pin = (roomId: string | null): PlanPin => ({
    key: String(roomId),
    xy: { x: 0, y: 0 },
    roomId,
    note: null,
    source: { kind: 'server', pinId: 'p', photo: true },
  });

  it("a pin sits on its room's floor; one placed on All on the first floor", () => {
    expect(pinLevel(plan, KITCHEN)).toBe('L1');
    expect(pinLevel(plan, BATH_UP)).toBe('L2');
    expect(pinLevel(plan, null)).toBe('L1');
    const all = [pin(KITCHEN), pin(BATH_UP), pin(null)];
    expect(pinsOn(all, plan, 'L1').map((p) => p.roomId)).toEqual([KITCHEN, null]);
    expect(pinsOn(all, plan, 'L2').map((p) => p.roomId)).toEqual([BATH_UP]);
    expect(pinsOn(all, plan, null)).toEqual([]);
  });
});

describe('EZD-1410 screenToModel', () => {
  const box = { x: 0, y: -100, width: 200, height: 100 };
  it('the canvas middle is the view middle; y is up in model inches', () => {
    const rect = { left: 0, top: 0, width: 400, height: 200 };
    expect(screenToModel(200, 100, rect, box)).toEqual({ x: 100, y: 50 });
    expect(screenToModel(0, 0, rect, box)).toEqual({ x: 0, y: 100 });
  });
  it('a taller canvas letterboxes the view (meet): 400 x 400 px keeps 2 px per inch, 100 px above and below', () => {
    expect(screenToModel(400, 300, { left: 0, top: 0, width: 400, height: 400 }, box)).toEqual({ x: 200, y: 0 });
  });
});

describe('EZD-1410 photoIntake', () => {
  it('a JPEG or PNG within 5,000,000 bytes goes as it is', () => {
    expect(photoIntake({ type: 'image/jpeg', name: 'a.jpg', size: 5_000_000 })).toEqual({ kind: 'direct', ext: 'jpg' });
    expect(photoIntake({ type: 'image/png', name: 'a.png', size: 10 })).toEqual({ kind: 'direct', ext: 'png' });
  });
  it('a HEIC, or a larger JPEG, is made a smaller JPEG first', () => {
    expect(photoIntake({ type: 'image/heic', name: 'IMG_1.HEIC', size: 2_000_000 })).toEqual({ kind: 'shrink' });
    expect(photoIntake({ type: '', name: 'IMG_1.heic', size: 2_000_000 })).toEqual({ kind: 'shrink' });
    expect(photoIntake({ type: 'image/jpeg', name: 'a.jpg', size: 5_000_001 })).toEqual({ kind: 'shrink' });
  });
  it('another type, or over 20 MB, is refused', () => {
    expect(photoIntake({ type: 'image/gif', name: 'a.gif', size: 10 })).toEqual({ kind: 'problem', problem: 'type' });
    expect(photoIntake({ type: 'image/jpeg', name: 'a.jpg', size: 20_000_001 })).toEqual({
      kind: 'problem',
      problem: 'size',
    });
  });
});
