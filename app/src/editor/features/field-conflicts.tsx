// EZD-1414 (04 Header card "N to review" pill "Opens a review list: ... field conflicts"; AC-EZD-1414-1 "A flagged
// conflict appears in the review pill and opens its location"; vault/build/assumptions/EZD-1414.md Settled "The list":
// a left-panel mode like S21, opened from the review list's "Field conflicts" line, the field_conflict notification and
// S21's "Conflicts (n)" link): the Field conflicts list as a registry feature.
// - Open: the editor address carries ?review=field-conflicts (lib/field-conflicts/types.ts fieldConflictsPath).
// - While open on Plan: its left panel part takes the panel tabs' place (before the field measurements review, order
//   780 < 790), and the shown conflict's pin is marked over the plan.
// - The parts and their messages load when the list first opens (11 rule 7; CLAUDE.md rule 11).
import { useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { lazyPart } from '../shared/lazy-part';
import type { EditorFeature, EditorFeatureContext } from './types';

const LazyFieldConflicts = lazyPart(
  lazyModule(() => import('../../lazy/field-conflicts/load').then((m) => m.loadFieldConflictsScreen())),
  'FieldConflictsPart',
);

type Own = { readonly open: boolean; readonly setOpen: (open: boolean) => void };

const ID = 'field-conflicts';
// The ask's value (lib/field-conflicts/types.ts FIELD_CONFLICTS_REVIEW), written here so the editor's first load does
// not take in the list's API address and, with it, the list route's messages (page-messages-coverage.test.ts).
const ASK = 'field-conflicts';

/** The address's ask to open the list. */
export const opensConflicts = (search: string): boolean =>
  new URLSearchParams(search).get('review') === ASK;

const own = (ctx: Pick<EditorFeatureContext, 'own'>) => ctx.own?.get(ID) as Own | undefined;

/** The list is open and the Plan view shows (its parts draw only once the editor is ready). */
export const fieldConflictsOpen = (ctx: EditorFeatureContext): boolean =>
  own(ctx)?.open === true && (ctx.shownView ?? 'plan') === 'plan' && !!ctx.ready && !!ctx.page;

function part(name: 'panel' | 'canvas') {
  return function FieldConflictsSlot(ctx: EditorFeatureContext) {
    return fieldConflictsOpen(ctx) ? (
      <LazyFieldConflicts part={name} ctx={ctx} onClose={() => own(ctx)?.setOpen(false)} />
    ) : null;
  };
}

/** The address without its ask to open the list. */
export function withoutConflicts(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('review');
  return `${url.pathname}${url.search}${url.hash}`;
}

// The open state follows the address: it opens at start and each time the address comes to carry the ask (the bell's
// or S21's link is a soft navigation while this project's editor is already open). Closing takes the ask off the
// address, so the same link opens the list again.
function useConflictsOpen(): Own {
  const asked = useSearchParams()?.get('review') === ASK;
  const [open, setOpenState] = useState(asked);
  const [seen, setSeen] = useState(asked);
  if (asked !== seen) {
    setSeen(asked);
    if (asked) setOpenState(true);
  }
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (!next && opensConflicts(window.location.search))
      window.history.replaceState(window.history.state, '', withoutConflicts(window.location.href));
  }, []);
  return { open, setOpen };
}

export const feature: EditorFeature = {
  id: ID,
  order: 780,
  active: (ctx) => !!ctx.ready,
  usePage: useConflictsOpen,
  leftPanel: part('panel'),
  overlay: part('canvas'),
};
