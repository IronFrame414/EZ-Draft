// EZD-1613 (S19 Takeoff: Entry points, Layout "left panel group by Room / Trade; main table; inspector with waste
// factors and line source", Decisions 1-4; Q-0664; Q-0919; AC-EZD-1613-1 "Clicking a line highlights its objects on
// the plan"; vault/build/assumptions/EZD-1613.md Settled rows): the Takeoff screen as a registry feature.
// - EZD-3068 (2.5D build spec "UI requirements > Screen layout": header tabs "Plan, Elevation, 3D, Sheets, Render,
//   Takeoff"; AC-EZD-3068-2): Takeoff is the header's last tab, no longer a tab of the Plan left panel. While it shows,
//   the screen covers the plan as Sheets does: its left panel part (source picker, rooms, trades, the waste warning) in
//   the left panel's place, the table in the main area, and its inspector in the inspector's place. The Export menu's
//   "Takeoff" entry chooses the tab (`openTakeoff`, features/export-menu.tsx).
// - The three parts share one state (lib/takeoff/takeoff-ui.ts), which the lazy part makes once per page, keyed on the
//   page (so the editor's first load carries none of it, CLAUDE.md rule 11).
// - The parts, the takeoff worker and their messages load when the tab is first chosen (11 rule 7; CLAUDE.md rule 11),
//   through the screen's loader.
// - No "Push to EZ Binder estimate" (Q-0919).
// - EZD-3113 (2.5D build spec "Takeoff": "computed from the model on every change"): the page's live takeoff
//   (lazy/takeoff-screen/live-takeoff.ts) keeps the screen's lines current whether the tab is open or not. Its code
//   and the takeoff worker load on the first model change after the editor is ready (or when the tab opens), never
//   with the editor's first load (CLAUDE.md rule 11).
import { useEffect } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { lazyPart } from '../shared/lazy-part';
import type { RailScreen } from '../tools/DrawingRail';
import type { EditorFeature, EditorFeatureContext } from './types';

// Through the screen's own loader (lazy/takeoff-screen/load.ts): the first load names one chunk for the screen.
const LazyTakeoff = lazyPart(
  lazyModule(() => import('../../lazy/takeoff-screen/load').then((m) => m.loadTakeoffScreen())),
  'TakeoffPart',
);

// EZD-3113: the page's live takeoff, its own chunk.
const liveTakeoff = lazyModule(() => import('../../lazy/takeoff-screen/live-takeoff'));

/** EZD-3113: starts the page's live takeoff on the first model change of the open session; stops it with the session. */
function useLiveTakeoff(ctx: EditorFeatureContext): void {
  const { ready, page } = ctx;
  // The page makes a new `ready` each render; the session changes only when the editor opens again.
  const session = ready?.session;
  useEffect(() => {
    if (!ready || !session || !page) return;
    const { store } = session;
    const first = store.getState().objects;
    let live = true;
    let off: (() => void) | null = null;
    const offStore = store.subscribe(() => {
      if (off !== null || store.getState().objects === first) return;
      off = () => {};
      void liveTakeoff.load().then(
        (m) => {
          if (live) off = m.startPageTakeoff(page, ready);
        },
        () => {
          off = null;
        },
      );
    });
    return () => {
      live = false;
      offStore();
      off?.();
      // Opening the tab may have started it before any change.
      liveTakeoff.peek()?.stopPageTakeoff(page, { session });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ready` is new each render; its session is the key
  }, [session, page]);
}

const shows = (ctx: EditorFeatureContext): boolean =>
  ctx.ready !== undefined && ctx.chosenView === 'takeoff';

/** EZD-3068: the Takeoff screen shows (its header tab chosen; its parts draw only once the editor is ready). */
export const takeoffOpen = (ctx: EditorFeatureContext): boolean => ctx.shownView === 'takeoff';

/** EZD-3068: chooses the Takeoff header tab (the Export menu's Takeoff entry; the table shows each time it opens). */
export function openTakeoff(ctx: Pick<EditorFeatureContext, 'page'>): void {
  const page = ctx.page;
  if (page === undefined) return;
  page.viewPressed.notify('takeoff');
  page.view.set('takeoff');
}

/** EZD-3068: the rail while the screen shows: Select, with Check and Help at the bottom as on every tab. */
export const TAKEOFF_RAIL: RailScreen = {
  tools: ['select', 'check', 'help'],
  activeId: 'select',
  onSelect: () => false,
};

// One part of the screen, or null before the editor is ready.
const part = (ctx: EditorFeatureContext, name: 'panel' | 'table' | 'inspector') =>
  ctx.ready && ctx.page ? <LazyTakeoff part={name} ctx={ctx} /> : null;

export const feature: EditorFeature = {
  id: 'takeoff',
  order: 780,
  active: (ctx) => !!ctx.ready,
  // EZD-3068: the last header tab, listed once the plan canvas is up (as 3D, Render and Elevation). It covers the plan,
  // which stays mounted (so the selection is kept for Plan).
  screen: {
    view: 'takeoff',
    available: (ctx) => ctx.planUp === true,
    shows,
    hidesPlan: true,
    standardRail: shows,
  },
  railProps: (ctx) => (shows(ctx) ? { screen: TAKEOFF_RAIL } : {}),
  screenCanvas: (ctx) => part(ctx, 'table'),
  screenLeftPanel: (ctx) => part(ctx, 'panel'),
  screenInspector: (ctx) => (shows(ctx) ? part(ctx, 'inspector') : null),
  usePage: (ctx) => useLiveTakeoff(ctx),
};
