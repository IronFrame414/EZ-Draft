// EZD-1613 (S19 Takeoff: Entry points, Layout "left panel group by Room / Trade; main table; inspector with waste
// factors and line source", Decisions 1-4; Q-0664; Q-0919; AC-EZD-1613-1 "Clicking a line highlights its objects on
// the plan"; vault/build/assumptions/EZD-1613.md Settled rows): the Takeoff screen as a registry feature.
// - A "Takeoff" tab in the Plan left panel (after Tasks); the tab itself is held with the others by the versions
//   feature, so the header's version text and this tab share one state. The Export menu's "Takeoff" entry opens it
//   (`openTakeoff`, features/export-menu.tsx), on the Plan tab.
// - While the tab is open on Plan: its left panel part (source picker, rooms, trades, the waste warning), the table in
//   the plan's place, and its inspector in the plan's inspector place.
// - The three parts share one state (lib/takeoff/takeoff-ui.ts), which the lazy part makes once per page, keyed on the
//   page (so the editor's first load carries none of it, CLAUDE.md rule 11).
// - The parts, the takeoff worker and their messages load when the tab first opens (11 rule 7; CLAUDE.md rule 11),
//   through the screen's loader.
// - No "Push to EZ Binder estimate" (Q-0919).
import { lazyModule } from '../../lib/lazy/lazy-module';
import { lazyPart } from '../shared/lazy-part';
import type { EditorFeature, EditorFeatureContext } from './types';

// Through the screen's own loader (lazy/takeoff-screen/load.ts): the first load names one chunk for the screen.
const LazyTakeoff = lazyPart(
  lazyModule(() => import('../../lazy/takeoff-screen/load').then((m) => m.loadTakeoffScreen())),
  'TakeoffPart',
);

// The left panel's tab, as the versions feature holds it.
type HeldTab = { readonly tab: string; readonly setTab: (tab: 'takeoff') => void };

const heldTab = (ctx: Pick<EditorFeatureContext, 'own'>) =>
  ctx.own?.get('versions') as HeldTab | undefined;

/** The Takeoff tab is open and the Plan tab shows (its parts still draw only once the editor is ready). */
export const takeoffOpen = (ctx: EditorFeatureContext): boolean =>
  heldTab(ctx)?.tab === 'takeoff' && (ctx.shownView ?? 'plan') === 'plan';

/** Settled "Where it opens": opens the Takeoff tab on the Plan tab (the table shows each time the tab opens). */
export function openTakeoff(ctx: Pick<EditorFeatureContext, 'own' | 'page'>): void {
  ctx.page?.view.set('plan');
  heldTab(ctx)?.setTab('takeoff');
}

// One part of the screen, or null before the editor is ready.
const part = (ctx: EditorFeatureContext, name: 'panel' | 'table' | 'inspector') =>
  ctx.ready && ctx.page ? <LazyTakeoff part={name} ctx={ctx} /> : null;

// The part while the Takeoff tab is open on Plan.
const shown = (name: 'table' | 'inspector') => (ctx: EditorFeatureContext) =>
  takeoffOpen(ctx) ? part(ctx, name) : null;

export const feature: EditorFeature = {
  id: 'takeoff',
  order: 780,
  active: (ctx) => !!ctx.ready,
  // No Takeoff tab before the editor is ready (null: the left panel draws no tab button for it).
  leftPanelProps: (ctx) => ({ takeoff: part(ctx, 'panel') }),
  // Before the code check (CANVAS_END_ORDER.check 500), so the check pill and Help stay over the table.
  canvasItems: [{ order: 450, part: shown('table') }],
  inspectorOver: shown('inspector'),
};
