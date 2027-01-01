// EZD-801 (S10 Layout "rail shows Detail active and no Catalog button"; vault/build/assumptions/EZD-801.md Settled
// "Rail", "How the editor is reached"): the Detail tool and the detail page links, moved unchanged out of
// detail-rail.ts by EZD-2227 (CLAUDE.md rule 11) so the plan's rail (tools/DrawingRail.tsx, details/use-detail-tool.ts)
// does not carry the detail editor's rail. Pure; no React.
import type { RailTool } from '../../components/shell/rail-types';

/** The Detail tool: the shortcut command `detail-callout` (lib/defaults/shortcuts.ts), so the rail shows its key. */
export const DETAIL_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'detail-callout',
  icon: 'frame_inspect',
  label: 'office.tool.detail_callout',
  shortcut: 'X',
};

/** The detail page of a detail, or the detail editor's Empty state (`new`). */
export function detailHref(projectId: string, detailId: string | null): string {
  return `/projects/${projectId}/details/${detailId ?? 'new'}`;
}

// The last detail opened on this device, per project (Settled "X opens Detail mode on the last opened detail").
const LAST_KEY = (projectId: string) => `ezdraft.detail.last.${projectId}`;

export function readLastDetail(projectId: string): string | null {
  try {
    return globalThis.localStorage?.getItem(LAST_KEY(projectId)) ?? null;
  } catch {
    return null;
  }
}

export function writeLastDetail(projectId: string, detailId: string): void {
  try {
    globalThis.localStorage?.setItem(LAST_KEY(projectId), detailId);
  } catch {
    /* storage refused (private mode): X opens the Empty state */
  }
}

