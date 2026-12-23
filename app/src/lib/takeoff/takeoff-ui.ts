// EZD-1613 (S19 Layout "left panel group by Room / Trade; main table; inspector with waste factors and line source";
// vault/build/assumptions/EZD-1613.md Settled rows): what the Takeoff screen's three parts share (the left panel part,
// the table over the plan and the inspector). The feature (editor/features/takeoff.tsx) makes one per editor page;
// the lazy parts (lazy/takeoff-screen) read and write it. No React.
import type { TakeoffScope } from '@ezdraft/geometry/takeoff';
import type { GroupBy, TakeoffViewLine } from './takeoff-lines';

/** The takeoff shown: the working copy computed in the browser, or a sent version's stored takeoff. */
export type TakeoffSource =
  | { readonly kind: 'live' }
  | { readonly kind: 'version'; readonly id: string; readonly label: string };

export type TakeoffStatus = 'computing' | 'ready' | 'failed';

export type TakeoffUiState = {
  readonly source: TakeoffSource;
  readonly groupBy: GroupBy;
  /**
   * EZD-3097: the working copy's scope, all work (every object not Demo) or new work only; a view choice kept for the
   * page's session, never in the model. A sent version's stored takeoff is all work.
   */
  readonly scope: TakeoffScope;
  /** undefined: all rooms; null: "Not in a room". */
  readonly room: string | null | undefined;
  readonly hiddenTrades: ReadonlySet<string>;
  /** The line clicked last (its id); null: none. */
  readonly lineId: string | null;
  readonly status: TakeoffStatus;
  /** The shown source's lines; null until the first answer. */
  readonly lines: readonly TakeoffViewLine[] | null;
  /** When the shown lines were worked out (ISO). */
  readonly computedAt: string | null;
  /** The newest stored takeoff, for "{n} lines differ from {label}"; null: none stored (or not read yet). */
  readonly newest: {
    readonly versionId: string;
    readonly label: string;
    readonly lines: readonly TakeoffViewLine[];
  } | null;
  /** The sent versions (each stores a snapshot), newest first; null while not read; 'failed': offline or refused. */
  readonly snapshots: readonly { readonly id: string; readonly label: string }[] | null | 'failed';
  /** "Show on plan": the plan shows in the table's place, with the line's objects selected. */
  readonly planShown: boolean;
};

export const TAKEOFF_UI_START: TakeoffUiState = {
  source: { kind: 'live' },
  groupBy: 'room',
  scope: 'all',
  room: undefined,
  hiddenTrades: new Set(),
  lineId: null,
  status: 'computing',
  lines: null,
  computedAt: null,
  newest: null,
  snapshots: null,
  planShown: false,
};

export type TakeoffUi = {
  readonly get: () => TakeoffUiState;
  readonly update: (patch: Partial<TakeoffUiState>) => void;
  readonly subscribe: (listener: () => void) => () => void;
};

export function createTakeoffUi(): TakeoffUi {
  let state = TAKEOFF_UI_START;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    update(patch) {
      state = { ...state, ...patch };
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * Settled "Line click" (AC-EZD-1613-1): shows the line's source objects on the plan (EZD-207b showObject, which also
 * turns on the eye of a status the phase view hides, EZD-214), the first one last so the plan ends on it, then selects
 * them all (EZD-208a selection, which holds only objects the view shows). Answers whether the first is on the plan.
 */
export function highlightLine(
  line: Pick<TakeoffViewLine, 'sourceIds'>,
  plan: {
    readonly select: (ids: readonly string[]) => void;
    readonly showObject: (id: string) => boolean;
  },
): boolean {
  const [first, ...rest] = line.sourceIds;
  if (first === undefined) {
    plan.select([]);
    return false;
  }
  for (const id of rest.reverse()) plan.showObject(id);
  const shown = plan.showObject(first);
  plan.select(line.sourceIds);
  return shown;
}
