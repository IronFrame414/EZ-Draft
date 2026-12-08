// EZD-1409, moved here unchanged from tasks-view.ts by EZD-1405 (11 Budgets download.field-pack): what only the Tasks
// tab's panel uses (a task's text in the user's language, the phase groups, the time a task was checked), so it
// loads with the tab (LazyPart.tsx) and not with the page.
import type { Language } from '../lib/messages/types';
import { ALL_ROOMS } from './pack-view';
import type { FieldPackTask } from './types';

// Spanish when the user's language is Spanish and the task has it, else English (assumptions EZD-1409 "Language of
// task text").
export function taskText(t: Pick<FieldPackTask, 'textEn' | 'textEs'>, language: Language): string {
  return language === 'es' && t.textEs ? t.textEs : t.textEn;
}

export type TaskGroup = { phase: string; tasks: FieldPackTask[] };

// The selected room's tasks (every task under All), one group per phase name. Groups in phase order (the lowest
// phase position of the phase's tasks; a tie keeps the first seen); tasks keep the pack's order (phase position,
// then position).
export function groupTasks(tasks: readonly FieldPackTask[], room: string): TaskGroup[] {
  const shown = room === ALL_ROOMS ? tasks : tasks.filter((t) => t.roomId === room);
  const groups = new Map<string, { group: TaskGroup; rank: number; first: number }>();
  shown.forEach((t, i) => {
    const g = groups.get(t.phase);
    if (g === undefined) {
      groups.set(t.phase, { group: { phase: t.phase, tasks: [t] }, rank: t.phasePosition, first: i });
    } else {
      g.group.tasks.push(t);
      g.rank = Math.min(g.rank, t.phasePosition);
    }
  });
  return [...groups.values()]
    .sort((a, b) => a.rank - b.rank || a.first - b.first)
    .map((g) => g.group);
}

// "Oct 8, 2:30 PM" in the phone's time zone.
export function doneTime(iso: string, language: Language, timeZone?: string): string {
  return new Intl.DateTimeFormat(language === 'es' ? 'es-US' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso));
}
