// EZD-801 (S10 Entry points; vault/build/assumptions/EZD-801.md Settled "How the editor is reached" and "Rail"): the
// plan editor's side of the detail editor, called by the plan's DrawingRail (kept out of ProjectEditor.tsx, EZD-1914).
// A null project (a rail with no Detail tool) does nothing.
// - The Detail tool opens the detail editor on the last detail opened on this device, or on its Empty state.
// - The detail editor's rail opens the plan at `?tool=<id>`; once the plan's rail is ready that tool is turned on, if
//   this viewer's rail has it. The `tool` parameter is then taken off the address. `?tool=check` runs the code check
//   and `?tool=help` opens Help, once the plan offers them (a viewer the plan gives no Check keeps the plain plan).
import { appNavigate } from '../../lib/nav/app-navigate';
import { useCallback, useEffect } from 'react';
import type { DrawingController } from '../tools/controller/types';
import { detailHref, readLastDetail } from './detail-rail';

/** What the plan does with `?tool=<asked>`: run a rail action (Check, Help) or turn on a drawing tool. */
export function planRequest(asked: string): 'check' | 'help' | 'tool' {
  return asked === 'check' || asked === 'help' ? asked : 'tool';
}

export function useDetailTool(
  projectId: string | null,
  drawing: DrawingController | null,
  railTools: readonly { id?: string }[],
  actions: { check?: () => void; help?: () => void } = {},
): (() => void) | null {
  const { check, help } = actions;
  const onOpen = useCallback(() => {
    if (projectId !== null)
      appNavigate(detailHref(projectId, readLastDetail(projectId)));
  }, [projectId]);
  useEffect(() => {
    if (projectId === null || drawing === null) return;
    const url = new URL(window.location.href);
    const asked = url.searchParams.get('tool');
    if (asked === null) return;
    const kind = planRequest(asked);
    const action = kind === 'check' ? check : kind === 'help' ? help : null;
    // Check and Help wait for the plan to offer them (the check needs the loaded editor).
    if (action === undefined) return;
    url.searchParams.delete('tool');
    window.history.replaceState(window.history.state, '', url);
    if (action !== null) {
      action();
      return;
    }
    if (asked === 'select' || !railTools.some((t) => t.id === asked)) return;
    drawing.selectTool(asked as Parameters<DrawingController['selectTool']>[0]);
  }, [projectId, drawing, railTools, check, help]);
  return projectId === null ? null : onOpen;
}
