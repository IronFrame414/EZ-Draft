'use client';
// EZD-1405 (11 Budgets download.field-pack): the Tasks tab as it loads on its first tap (LazyPart.tsx): the panel
// (TasksPanel.tsx) with its controls (task-actions.ts) made from what the screen hands over.
import { useMemo, type ComponentProps, type ReactElement } from 'react';
import { taskActions, type TaskDeps } from './task-actions';
import { TasksPanel } from './TasksPanel';

export function TasksTab({
  deps,
  actions,
  ...panel
}: Omit<ComponentProps<typeof TasksPanel>, 'actions'> & {
  // The screen's state for the controls; null shows the tasks with no controls.
  deps: TaskDeps | null;
  // Controls given ready made (tests) win over `deps`.
  actions: ComponentProps<typeof TasksPanel>['actions'];
}): ReactElement {
  const made = useMemo(() => (deps === null ? null : taskActions(deps)), [deps]);
  return <TasksPanel {...panel} actions={actions ?? made} />;
}
