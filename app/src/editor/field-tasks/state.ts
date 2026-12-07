// EZD-1420 (S22 Field tasks; board S22FieldTasks): the Tasks tab's state for the page's life. The list is read when
// the tab first opens and after every write (each write answers before the list is read again, so the screen shows
// what was stored). Selecting a room's phase shows its tasks; a task row selects the task for the inspector. Drafting
// waits for the job on the project channel (draft-wait.ts). "Pick on plan" hides the task list so objects can be
// selected on the plan; Done ties the selection to the task. Offline the tab is read-only (S22 States).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnline } from '../../lib/network';
import {
  deleteFieldTask,
  fetchFieldTasks,
  postFieldTask,
  publishFieldTasks,
  putFieldTask,
  startFieldTaskDraft,
  type TaskChange,
} from '../../lib/field-tasks/client';
import {
  groupTasks,
  roomsOf,
  type FieldTasksList,
  type OfficeTask,
  type RoomGroup,
} from '../../lib/field-tasks/office';
import type { Objects } from '../model/patches';
import { waitForDraft, type DraftWaitDeps } from './draft-wait';

export type PhaseChoice = { roomKey: string; phase: string };

export type FieldTasksState = {
  readonly list: FieldTasksList | null;
  readonly failed: boolean;
  readonly groups: RoomGroup[];
  readonly choice: PhaseChoice | null;
  readonly choose: (choice: PhaseChoice) => void;
  readonly taskId: string | null;
  readonly selectTask: (id: string | null) => void;
  readonly checked: ReadonlySet<string>;
  readonly toggleChecked: (id: string) => void;
  readonly online: boolean;
  /** Edit field tasks and online. */
  readonly mayEdit: boolean;
  readonly drafting: boolean;
  readonly draftFailed: boolean;
  readonly picking: boolean;
  readonly busy: boolean;
  /** The last write's refusal: the text was empty or refused, or the write failed. */
  readonly error: 'text_required' | 'save_failed' | null;
  readonly reload: () => void;
  readonly draft: () => Promise<void>;
  readonly add: (text: string) => Promise<boolean>;
  readonly change: (id: string, change: TaskChange) => Promise<boolean>;
  readonly remove: (id: string) => Promise<void>;
  readonly publish: (ids: readonly string[] | undefined) => Promise<void>;
  readonly startPick: () => void;
  readonly endPick: (ids: readonly string[] | null) => Promise<void>;
};

export type FieldTasksDeps = DraftWaitDeps & { fetchImpl?: typeof fetch };

/** The selected phase's tasks in task order, and its room. */
export function chosenPhase(
  groups: readonly RoomGroup[],
  choice: PhaseChoice | null,
): { room: RoomGroup; phase: string; phasePosition: number; tasks: OfficeTask[] } | null {
  if (choice === null) return null;
  const room = groups.find((g) => g.key === choice.roomKey);
  const phase = room?.phases.find((p) => p.name === choice.phase);
  if (room === undefined || phase === undefined) return null;
  return { room, phase: phase.name, phasePosition: phase.position, tasks: phase.tasks };
}

/**
 * The phase shown: the user's choice while its room and phase are listed; else the first phase with tasks; else the
 * first room's first phase; null with no rooms.
 */
export function phaseShown(
  groups: readonly RoomGroup[],
  choice: PhaseChoice | null,
): PhaseChoice | null {
  const room = choice === null ? undefined : groups.find((g) => g.key === choice.roomKey);
  if (choice !== null && room?.phases.some((p) => p.name === choice.phase)) return choice;
  for (const g of groups)
    for (const p of g.phases) if (p.tasks.length > 0) return { roomKey: g.key, phase: p.name };
  const first = groups[0];
  return first?.phases[0] ? { roomKey: first.key, phase: first.phases[0].name } : null;
}

export function useFieldTasks(
  projectId: string,
  open: boolean,
  objects: Objects | null,
  deps: FieldTasksDeps = {},
): FieldTasksState {
  const online = useOnline();
  const f = deps.fetchImpl;
  const [list, setList] = useState<FieldTasksList | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<PhaseChoice | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [drafting, setDrafting] = useState(false);
  const [draftFailed, setDraftFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'text_required' | 'save_failed' | null>(null);
  const waitRef = useRef<{ cancel: () => void } | null>(null);
  const { channel, jobStatus } = deps;

  const reload = useCallback(() => {
    void fetchFieldTasks(projectId, f).then((r) => {
      if (r.ok) {
        setList(r.body);
        setFailed(false);
      } else setFailed(true);
    });
  }, [projectId, f]);

  // Read when the tab first opens (and again on a later open after a failed read).
  const read = useRef(false);
  useEffect(() => {
    if (!open || (read.current && !failed)) return;
    read.current = true;
    reload();
  }, [open, failed, reload]);

  useEffect(() => () => waitRef.current?.cancel(), []);

  const rooms = useMemo(() => (objects === null ? [] : roomsOf(objects)), [objects]);
  const groups = useMemo(
    () => (list === null ? [] : groupTasks(rooms, list.templates, list.tasks)),
    [rooms, list],
  );

  const shownChoice = useMemo(() => phaseShown(groups, choice), [groups, choice]);

  const mayEdit = (list?.canEdit ?? false) && online;

  // One write: busy while it runs, the error key when refused, the list read again after.
  const write = useCallback(
    async (run: () => Promise<{ ok: boolean; code?: string }>): Promise<boolean> => {
      setBusy(true);
      setError(null);
      const r = await run();
      setBusy(false);
      if (!r.ok) setError(r.code === 'invalid_input' ? 'text_required' : 'save_failed');
      reload();
      return r.ok;
    },
    [reload],
  );

  const draft = useCallback(async () => {
    if (!mayEdit || drafting) return;
    setDraftFailed(false);
    setDrafting(true);
    const r = await startFieldTaskDraft(projectId, f);
    if (!r.ok) {
      setDrafting(false);
      setDraftFailed(true);
      return;
    }
    waitRef.current?.cancel();
    const wait = waitForDraft(projectId, r.body, { channel, jobStatus });
    waitRef.current = wait;
    const end = await wait.done;
    setDrafting(false);
    setDraftFailed(end === 'failed');
    reload();
  }, [mayEdit, drafting, projectId, f, reload, channel, jobStatus]);

  const add = useCallback(
    async (text: string): Promise<boolean> => {
      const at = chosenPhase(groups, shownChoice);
      if (!mayEdit || at === null || at.room.roomId === null) return false;
      if (text.trim() === '') {
        setError('text_required');
        return false;
      }
      const roomId = at.room.roomId;
      let newId: string | null = null;
      await write(async () => {
        const r = await postFieldTask(
          projectId,
          {
            roomId,
            room: at.room.name,
            phase: at.phase,
            phasePosition: at.phasePosition,
            text: text.trim(),
          },
          f,
        );
        if (r.ok) newId = r.body;
        return r;
      });
      if (newId !== null) setTaskId(newId);
      return newId !== null;
    },
    [groups, shownChoice, mayEdit, projectId, f, write],
  );

  const change = useCallback(
    (id: string, c: TaskChange) => write(() => putFieldTask(projectId, id, c, f)),
    [projectId, f, write],
  );

  const remove = useCallback(
    async (id: string) => {
      if (await write(() => deleteFieldTask(projectId, id, f))) {
        setTaskId((cur) => (cur === id ? null : cur));
        setChecked((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
      }
    },
    [projectId, f, write],
  );

  const publish = useCallback(
    async (ids: readonly string[] | undefined) => {
      if (await write(() => publishFieldTasks(projectId, ids, f))) setChecked(new Set());
    },
    [projectId, f, write],
  );

  const endPick = useCallback(
    async (ids: readonly string[] | null) => {
      setPicking(false);
      if (ids === null || taskId === null) return;
      await change(taskId, { linkedObjects: [...new Set(ids)] });
    },
    [taskId, change],
  );

  return {
    list,
    failed,
    groups,
    choice: shownChoice,
    choose: (c) => {
      setChoice(c);
      setTaskId(null);
    },
    taskId,
    selectTask: setTaskId,
    checked,
    toggleChecked: (id) =>
      setChecked((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    online,
    mayEdit,
    drafting,
    draftFailed,
    picking,
    busy,
    error,
    reload,
    draft,
    add,
    change,
    remove,
    publish,
    startPick: () => setPicking(true),
    endPick,
  };
}
