// EZD-1412 (vault/build/assumptions/EZD-1412.md Settled "Resend and Discard": "Resend re-applies the action against
// the current version (a measurement's drawing value is re-read from the current model)"). Expected values from the
// worked example: a base cabinet 36" wide on Rev 1 was measured corner to corner, (0, 0) to (36, 0), drawing 36". On
// Rev 2 the same cabinet is 33" wide, outline (0, 0) (33, 0) (33, 24) (0, 24): the points go to its nearest corners,
// (0, 0) and (33, 0), and the drawing value is 33". The measured value and note stay as the crew sent them.
import { describe, expect, it } from 'vitest';
import type { FieldAction } from '../lib/outbox/field-action';
import { resendOps } from './stale-resend';
import type { FieldPack, MeasureTarget } from './types';

const CAB = 'c1111111-1111-4111-8111-111111111111';
const OLD_ISSUE = 'b1111111-1111-4111-8111-111111111111';
const NEW_ISSUE = 'b2222222-2222-4222-8222-222222222222';

const pack = (measure: Record<string, MeasureTarget[]>): FieldPack =>
  ({
    issueId: NEW_ISSUE,
    revision: { kind: 'rev', no: 2 },
    issuedAt: '2026-12-10T00:00:00Z',
    note: null,
    rooms: [],
    openTasks: 0,
    model: { objects: [], finishNames: {}, plan: {} as never, measure },
  });

const action = (kind: FieldAction['kind'], ops: Record<string, unknown>): FieldAction => ({
  id: 'x',
  projectId: 'p',
  kind,
  ops,
  baseVersionId: null,
  queuedAt: 1,
  photo: null,
  state: 'conflicted',
  refusal: null,
});

const measured = {
  issueId: OLD_ISSUE,
  roomId: null,
  objectId: CAB,
  a: { x: 0, y: 0 },
  b: { x: 36, y: 0 },
  measured: 36.25,
  drawing: 36,
  note: 'Gap at the wall',
};

describe('EZD-1412 resend ops', () => {
  it("re-reads a measurement's drawing value on the current model", () => {
    const p = pack({ f1: [{ id: CAB, name: 'base', code: 'B33', outline: [0, 0, 33, 0, 33, 24, 0, 24] }] });
    expect(resendOps(action('measurement', measured), p)).toEqual({
      ...measured,
      issueId: NEW_ISSUE,
      a: { x: 0, y: 0 },
      b: { x: 33, y: 0 },
      drawing: 33,
    });
  });

  it('keeps the points and drawing value when the object is gone from the current model', () => {
    const p = pack({ f1: [] });
    expect(resendOps(action('conflict_flag', measured), p)).toEqual({ ...measured, issueId: NEW_ISSUE });
  });

  it('sends a task check as it was made, and a pin on the current pack', () => {
    expect(resendOps(action('task_check', { taskId: 'T1', done: true }), pack({}))).toEqual({
      taskId: 'T1',
      done: true,
    });
    const pin = { issueId: OLD_ISSUE, roomId: null, xy: { x: 1, y: 2 }, note: null };
    expect(resendOps(action('photo_pin', pin), pack({}))).toEqual({ ...pin, issueId: NEW_ISSUE });
    expect(resendOps(action('photo_pin', pin), null)).toEqual(pin);
  });
});
