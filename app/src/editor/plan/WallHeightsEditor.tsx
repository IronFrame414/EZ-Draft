'use client';

// EZD-3153 (2.5D build spec "Starting a model" item 2: "The user then sets wall heights"; AC-EZD-3153-2): Plan right
// after a layout import's Confirm. Import review opens /projects/[id]?imported=…&heights=1; the page renders the editor
// through this, which shows the Wall heights step over the plan once the project is open, on the open model (so each
// Set is an edit of the model, saved and undone as any other). Done closes the step and takes `heights` off the
// address, so a reload opens the plan without it. The step's code loads only here (lazy), not with every editor page.
import { DEFAULT_WALL_HEIGHT_IN } from '@ezdraft/geometry';
import { lazy, Suspense, useCallback, useState, type ReactElement } from 'react';
import { wallHeightOf } from '../../lib/defaults/wall-height';
import type { EditorSession } from '../editor-session';
import { ProjectEditor, type ProjectEditorProps } from '../ProjectEditor';

const WallHeightsStep = lazy(() =>
  import('./WallHeightsStep').then((m) => ({ default: m.WallHeightsStep })),
);

/** The query value Import review adds after a layout import's Confirm. */
export const WALL_HEIGHTS_QUERY = 'heights';

export function WallHeightsEditor(props: Omit<ProjectEditorProps, 'onSession'>): ReactElement {
  const [session, setSession] = useState<EditorSession | null>(null);
  const [open, setOpen] = useState(true);
  const done = useCallback(() => {
    setOpen(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has(WALL_HEIGHTS_QUERY)) {
      url.searchParams.delete(WALL_HEIGHTS_QUERY);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, []);
  return (
    <>
      <ProjectEditor {...props} onSession={setSession} />
      {open && session ? (
        <Suspense fallback={null}>
          <WallHeightsStep
            store={session.store}
            defaultHeight={wallHeightOf(session.defaults.get()) ?? DEFAULT_WALL_HEIGHT_IN}
            canEdit={session.lock.canEditModel}
            onDone={done}
          />
        </Suspense>
      ) : null}
    </>
  );
}
