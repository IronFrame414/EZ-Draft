// EZD-2116 (AC-EZD-2116-2 "the task row opens the same photos; photos still queued on that phone show from the device
// until they sync"). Expected values: the server's photos first, oldest first, each opening through
// ?open=<change id>; then this phone's task_photo actions for the task that the server list does not carry yet (an
// action's id is the change id the server keeps); other tasks', other projects' and other kinds' actions are not shown.
import { describe, expect, it } from 'vitest';
import { localTaskPhotos, taskPhotoItems, taskPhotosPath } from './task-photos';

const P = '00000000-0000-4000-8000-0000000000aa';
const T = '00000000-0000-4000-8000-0000000000bb';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const blob = (n: number) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' });

describe('EZD-2116 task photos on the phone', () => {
  it('the route and its open link', () => {
    expect(taskPhotosPath(P, T)).toBe(`/api/projects/${P}/field-tasks/${T}/photos`);
    expect(taskPhotosPath(P, T, A)).toBe(`/api/projects/${P}/field-tasks/${T}/photos?open=${A}`);
  });

  it('synced photos first, then queued ones the server does not have yet', () => {
    const items = taskPhotoItems(
      P,
      T,
      [
        { changeId: A, at: '2026-12-14T09:00:00Z', url: 'https://s/a.jpg?token=1' },
        { changeId: B, at: '2026-12-14T09:05:00Z', url: 'https://s/b.jpg?token=2' },
      ],
      [
        { changeId: B.toUpperCase(), photo: blob(3) },
        { changeId: C, photo: blob(4) },
      ],
    );
    expect(items.map((i) => [i.key, i.kind])).toEqual([
      [A, 'server'],
      [B, 'server'],
      [C, 'local'],
    ]);
    expect(items[0]).toMatchObject({ thumb: 'https://s/a.jpg?token=1', full: taskPhotosPath(P, T, A) });
  });

  it('offline (no server list) every queued photo shows', () => {
    const items = taskPhotoItems(P, T, [], [{ changeId: C, photo: blob(4) }]);
    expect(items).toEqual([{ key: C, kind: 'local', photo: expect.any(Blob) }]);
  });

  it("the queue's task photos of this task only", () => {
    const base = { projectId: P, ops: { taskId: T }, photo: { blob: blob(2) } };
    const actions = [
      { ...base, id: A, kind: 'task_photo' },
      { ...base, id: B, kind: 'task_check', photo: null },
      { ...base, id: C, kind: 'task_photo', ops: { taskId: A } },
      { ...base, id: 'd', kind: 'task_photo', projectId: A },
      { ...base, id: 'e', kind: 'photo_pin' },
      { ...base, id: 'f', kind: 'task_photo', photo: null },
    ];
    expect(localTaskPhotos(actions, P, T).map((p) => p.changeId)).toEqual([A]);
  });
});
