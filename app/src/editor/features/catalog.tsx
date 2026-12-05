// EZD-1616 (S09 Entry points "Left rail Catalog tool (P). The Catalog button (icon inventory_2) sits on the standard
// rail (Plan, 3D, Render tabs) between Ceiling and Dimension and opens this drawer over the canvas"; S09 Controls
// "Catalog rail button (P) | Opens/closes the catalog drawer. | Shortcut P. Pressed state while drawer open"; S09
// Layout "status bar adds Catalog count and In project count"; 04 Tool rail "Catalog | P | Plan, 3D, Render";
// AC-EZD-1616-1 "Pressing P on the 3D tab opens the catalog drawer"; vault/build/assumptions/EZD-1616.md): the catalog
// drawer as a registry feature. On an open editor the rail shows the Catalog button (DrawingRail, after Ceiling), and
// the button or the company's Catalog key (P) opens or closes the drawer on the Plan and 3D tabs (not on Sheets, and
// not on the Plan tab's Ceiling and Both views, where P is the ceiling rail's Access panel key). The drawer and its
// messages load when it is first opened (11 rule 7); while it is open the plan's status bar shows "Catalog N
// products" and "In project N placed".
// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item. | Requires Edit model and
// edit lock. New object takes the phase from the status-bar toggle."): while the member may edit and the plan's floor
// view shows, the drawer places a dropped card's item (catalog/drop-target-of.ts); the placing code, and the reading of
// the editor's context for it, load with the drawer.
// EZD-1610 (S09 States "Offline: browsing cached catalog"): the drawer keeps its read under the open session's member
// and company, so it browses offline.
import { useCallback, useState } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import { lazyPart } from '../shared/lazy-part';
import { useCommandKey } from '../shared/use-command-key';
import type { EditorFeature, EditorFeatureContext } from './types';

// EZD-1616 (11 rule 7): the drawer, and the status bar counts it reads, load when Catalog is first opened.
const LazyCatalog = lazyPart(
  lazyModule(() =>
    withScreenMessages(
      import('../../lib/messages/screens/catalog-drawer.messages'),
      import('../../lazy/catalog-drawer'),
    ),
  ),
  'EditorCatalogPart',
);

// The open session's member and company, read loosely (EZD-1610).
type EditorSessionLike = { model?: { viewer?: { appUserId: string; tenantId: string } } };

/** Whether the drawer is open, and its setter. */
export type CatalogOwn = readonly [boolean, (open: boolean | ((o: boolean) => boolean)) => void];

/**
 * Whether the catalog shows now: an open editor on a tab the catalog is shown on (04 Tool rail "Catalog | Shown on
 * Plan, 3D, Render": not Sheets). With `key`, whether the Catalog key opens or closes it: on the Plan tab only on the
 * floor view (S05: on Ceiling and Both, P is the ceiling rail's Access panel key).
 */
export function catalogOn(
  ctx: Pick<EditorFeatureContext, 'ready' | 'shownView' | 'page'>,
  key?: boolean,
): boolean {
  const view = ctx.shownView ?? 'plan';
  return (
    ctx.ready !== undefined &&
    view !== 'sheets' &&
    !(key && view === 'plan' && ctx.page?.surface.get().surface !== 'floor')
  );
}

function useCatalogOwn(ctx: EditorFeatureContext): CatalogOwn {
  const own = useState(false);
  const setOpen = own[1];
  // The surface is read at the key press (it changes without a render of this hook); the tab and key map by render.
  const { ready, shownView, page } = ctx;
  const onKey = useCallback(
    () => catalogOn({ ready, shownView, page }, true) && setOpen((o) => !o),
    [ready, shownView, page, setOpen],
  );
  useCommandKey(ready?.bindings, 'catalog', onKey);
  return own;
}

const ownOf = (ctx: EditorFeatureContext) => ctx.own?.get('catalog') as CatalogOwn | undefined;
// The setter while the drawer shows now, else undefined.
const shownSetter = (ctx: EditorFeatureContext) => {
  const own = ownOf(ctx);
  return own?.[0] && catalogOn(ctx) ? own[1] : undefined;
};

export const feature: EditorFeature = {
  id: 'catalog',
  order: 550,
  // On an open editor.
  active: (ctx) => ctx.ready !== undefined,
  useOwn: useCatalogOwn,
  railProps: (ctx) => {
    const own = ownOf(ctx);
    return {
      catalog: own && ctx.ready ? { open: own[0], onToggle: () => own[1]((o) => !o) } : null,
    };
  },
  canvasItems: [
    {
      // After the code check (CANVAS_END_ORDER.check 500), before Help (600).
      order: 550,
      part: (ctx) => {
        const set = shownSetter(ctx);
        // A test's ready may carry no session: then nothing is kept.
        const viewer = (ctx.ready?.session as EditorSessionLike | undefined)?.model?.viewer;
        return (
          set && (
            <LazyCatalog
              part="drawer"
              projectId={ctx.projectId}
              store={ctx.store}
              onClose={() => set(false)}
              placeFrom={ctx}
              cacheKey={
                viewer ? { appUserId: viewer.appUserId, tenantId: viewer.tenantId } : null
              }
            />
          )
        );
      },
    },
  ],
  // S09 Layout: the status bar adds the Catalog and In project counts, after the plan's own start items.
  statusStartItems: [
    { order: 550, part: (ctx) => shownSetter(ctx) && <LazyCatalog part="status" /> },
  ],
};
