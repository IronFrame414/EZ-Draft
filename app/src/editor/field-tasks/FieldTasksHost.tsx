// EZD-1420 (11 Budgets; CLAUDE.md rule 11): the Tasks tab's body, with everything the tab shows. It holds the tab's
// state (state.ts) here, in the lazy module, so the editor's first load carries only the tab itself. Besides the left
// panel part it draws, over the plan (a portal into the shell's canvas region), the task list with the selected task
// beside it, or the pick bar while objects are picked on the plan. When the tab closes, or Ceiling, electrical or
// reference mode swaps the left panel's tabs away, the body unmounts and the plan shows again.
import { useCallback, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { templateRoomType } from '../../lib/field-tasks/office';
import type { FeatureReady } from '../features/types';
import { useStoreValue } from '../shared/use-store-value';
import { FieldTaskInspector, FieldTasksBoard, FieldTasksPanel, PickBar } from './FieldTasks';
import styles from './FieldTasks.module.css';
import { chosenPhase, useFieldTasks } from './state';

export type FieldTasksHostProps = {
  projectId: string;
  /** The open session (its model store) and its controllers (the plan's selection). */
  ready: Pick<FeatureReady, 'session' | 'controllers' | 'onMessage'>;
};

const canvasRegion = () =>
  typeof document === 'undefined' ? null : document.querySelector('[data-shell-region="canvas"]');

export function FieldTasksHost({ projectId, ready }: FieldTasksHostProps): ReactElement {
  const { store } = ready.session;
  const { selection } = ready.controllers;
  const objects = useStoreValue(store, (s) => s.getState().objects, null);
  const base = useFieldTasks(projectId, true, objects);
  const [canvas] = useState(canvasRegion);
  const has = useCallback((id: string) => objects?.has(id) ?? false, [objects]);
  const at = chosenPhase(base.groups, base.choice);
  const state = {
    ...base,
    startPick: () => {
      const task = at?.tasks.find((t) => t.id === base.taskId);
      // The task's objects show selected on the plan, so Done keeps them unless the user changes the selection.
      selection.select((task?.linkedObjects ?? []).filter(has));
      base.startPick();
    },
  };
  const roomId = at?.room.roomId ?? null;
  const attrs = roomId === null ? undefined : objects?.get(roomId)?.data.attributes;
  const roomType = templateRoomType((attrs as { roomType?: unknown } | undefined)?.roomType);
  return (
    <>
      <FieldTasksPanel state={state} has={has} roomType={roomType} />
      {canvas === null
        ? null
        : createPortal(
            state.picking ? (
              <PickBar state={state} picked={() => selection.getUi().ids} />
            ) : (
              <div className={styles.stage}>
                <FieldTasksBoard
                  projectId={projectId}
                  onMessage={ready.onMessage}
                  state={state}
                  has={has}
                />
                <FieldTaskInspector state={state} has={has} projectId={projectId} />
              </div>
            ),
            canvas,
          )}
    </>
  );
}
