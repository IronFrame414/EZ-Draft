'use client';

// EZD-3153 (2.5D build spec "Starting a model" item 2: "The user then sets wall heights"; AC-EZD-3153-2): Plan right
// after a layout import's Confirm. Import review opens /projects/[id]?imported=…&heights=1; the page gives the editor
// `wallHeights`, and the editor shows the Wall heights step over the plan once the project is open, on the open model
// (so each Set is an edit of the model, saved and undone as any other). Done closes the step and takes `heights` off
// the address, so a reload opens the plan without it. The step's code loads only here (lazy), not with every editor
// page.
// EZD-2227 (CLAUDE.md rule 11; AC-EZD-2227-2): this module is loaded (shared/editor-notices.tsx) only when `wallHeights`
// is set.
// It used to wrap ProjectEditor as a second client component of the editor page, which put a second copy of the
// editor's lazy-part loaders (about 3.8 KB compressed) in every editor page's first download.
import { DEFAULT_WALL_HEIGHT_IN } from '@ezdraft/geometry';
import { lazy, Suspense, useCallback, useState, type ReactElement } from 'react';
import { wallHeightOf } from '../../lib/defaults/wall-height';
import type { EditorSession } from '../editor-session';

const WallHeightsStep = lazy(() =>
  import('./WallHeightsStep').then((m) => ({ default: m.WallHeightsStep })),
);

/** The query value Import review adds after a layout import's Confirm. */
export const WALL_HEIGHTS_QUERY = 'heights';

/** The Wall heights step over the open editor, until Done. */
export function WallHeights({ session }: { session: EditorSession }): ReactElement | null {
  const [open, setOpen] = useState(true);
  const done = useCallback(() => {
    setOpen(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has(WALL_HEIGHTS_QUERY)) {
      url.searchParams.delete(WALL_HEIGHTS_QUERY);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, []);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <WallHeightsStep
        store={session.store}
        defaultHeight={wallHeightOf(session.defaults.get()) ?? DEFAULT_WALL_HEIGHT_IN}
        canEdit={session.lock.canEditModel}
        onDone={done}
      />
    </Suspense>
  );
}
