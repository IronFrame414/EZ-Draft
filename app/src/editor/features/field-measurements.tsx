// EZD-1413 (S21 Field measurements review: Entry points "Notification when a measurement arrives ...; 'N to review'
// pill"; Layout "Left panel list of pending measurements; ... inspector with detail, photo and actions";
// vault/build/assumptions/EZD-1413.md Settled "Where the screen opens": no new left-panel tab (Q-0664); the review list's
// "Field measurements" line and the notification link open the S21 left-panel mode, and its back arrow returns to the
// tabs): the review screen as a registry feature.
// - Open: the editor address carries ?review=field-measurements (lib/field-measurements/types.ts
//   fieldMeasurementsPath), so the review list line and the notification both open it on the Plan view.
// - While open on Plan: its left panel part takes the panel tabs' place and its inspector the inspector's place.
// - The parts and their messages load when the screen first opens (11 rule 7; CLAUDE.md rule 11).
import { useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { lazyPart } from '../shared/lazy-part';
import type { EditorFeature, EditorFeatureContext } from './types';

const LazyFieldMeasurements = lazyPart(
  lazyModule(() =>
    import('../../lazy/field-measurements/load').then((m) => m.loadFieldMeasurementsScreen()),
  ),
  'FieldMeasurementsPart',
);

type Own = { readonly open: boolean; readonly setOpen: (open: boolean) => void };

const ID = 'field-measurements';

/** The address's ask to open the screen. */
export const opensReview = (search: string): boolean =>
  new URLSearchParams(search).get('review') === 'field-measurements';

const own = (ctx: Pick<EditorFeatureContext, 'own'>) => ctx.own?.get(ID) as Own | undefined;

/** The screen is open and the Plan view shows (its parts draw only once the editor is ready). */
export const fieldMeasurementsOpen = (ctx: EditorFeatureContext): boolean =>
  own(ctx)?.open === true && (ctx.shownView ?? 'plan') === 'plan' && !!ctx.ready && !!ctx.page;

function part(name: 'panel' | 'inspector' | 'canvas') {
  return function FieldMeasurementsSlot(ctx: EditorFeatureContext) {
    return fieldMeasurementsOpen(ctx) ? (
      <LazyFieldMeasurements part={name} ctx={ctx} onClose={() => own(ctx)?.setOpen(false)} />
    ) : null;
  };
}

/** The address without its ask to open the screen. */
export function withoutReview(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('review');
  return `${url.pathname}${url.search}${url.hash}`;
}

// The open state follows the address: it opens at start and each time the address comes to carry the ask (the bell's
// link is a soft navigation while this project's editor is already open). Closing takes the ask off the address, so
// the same link opens the screen again.
function useReviewOpen(): Own {
  const asked = useSearchParams()?.get('review') === 'field-measurements';
  const [open, setOpenState] = useState(asked);
  const [seen, setSeen] = useState(asked);
  if (asked !== seen) {
    setSeen(asked);
    if (asked) setOpenState(true);
  }
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (!next && opensReview(window.location.search))
      window.history.replaceState(window.history.state, '', withoutReview(window.location.href));
  }, []);
  return { open, setOpen };
}

export const feature: EditorFeature = {
  id: ID,
  order: 790,
  active: (ctx) => !!ctx.ready,
  usePage: useReviewOpen,
  leftPanel: part('panel'),
  inspector: part('inspector'),
  // S21 Layout: the selected measurement dimensioned on the plan, over the plan's own layers.
  overlay: part('canvas'),
};
