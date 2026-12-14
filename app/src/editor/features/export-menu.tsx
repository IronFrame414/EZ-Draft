// EZD-721 (04 Header card "Export | Opens export menu (section 7)"; 08 Exports; AC-EZD-721-1 "Users without Export see
// no export entries"): the header's Export menu. The page decides Export for this project (`canExport`, the routes
// check again); without it the header has no Export button and no entries. The entries and their messages load on the
// first press of Export (lazy/export-menu), so the editor page sends none of them (Q-0814).
// EZD-913: the CAD (DXF) entry reads the open floor at press time (null: none chosen, the lowest).
// EZD-1212: the Selections PDF entry is listed when the page says the member holds Send to client (`canSend`).
// EZD-2147 (AC-EZD-2147-2): with `canSend`, the load also asks whether that PDF needs See sell prices the member lacks;
// then the entry is disabled with the reason.
// EZD-1613 (S19 Decision 1; assumptions EZD-1613 Settled "Where it opens"): the Takeoff entry opens the Takeoff tab.
import type { ReactElement } from 'react';
import { ExportMenu } from '../../components/shell/ExportMenu';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import { openTakeoff } from './takeoff';
import type { EditorFeature, EditorFeatureContext } from './types';

const exportMenuModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/export-menu.messages'),
    import('../../lazy/export-menu'),
  ),
);

function ExportHeader({ ctx }: { ctx: EditorFeatureContext }): ReactElement | null {
  const t = useT();
  const load = async () => {
    const mod = await exportMenuModule.load();
    const canSendToClient = ctx.props?.canSend === true;
    // EZD-2147 (AC-EZD-2147-2): asked once per menu load; a failed read leaves the entry usable (the route refuses).
    const selectionsNeedsSellPrices = canSendToClient && (await mod.selectionsPdfNeedsSellPrices(ctx.projectId));
    return () =>
      mod.exportEntries({
        projectId: ctx.projectId,
        t,
        sync: () => ctx.ready?.session.sync ?? null,
        objects: () => ctx.store?.getState().objects ?? null,
        level: () => ctx.floors?.getState().chosenId ?? null,
        toast: (key) => ctx.ready?.onMessage(key),
        openTakeoff: () => openTakeoff(ctx),
        canSendToClient,
        selectionsNeedsSellPrices,
      });
  };
  return <ExportMenu load={load} />;
}

export const feature: EditorFeature = {
  id: 'export-menu',
  order: 760,
  active: (ctx) => ctx.ready !== undefined,
  headerProps: (ctx) => (ctx.props?.canExport === true ? { export: <ExportHeader ctx={ctx} /> } : {}),
};
