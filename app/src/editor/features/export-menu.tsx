// EZD-721 (04 Header card "Export | Opens export menu (section 7)"; 08 Exports; AC-EZD-721-1 "Users without Export see
// no export entries"): the header's Export menu. The page decides Export for this project (`canExport`, the routes
// check again); without it the header has no Export button and no entries. The entries and their messages load on the
// first press of Export (lazy/export-menu), so the editor page sends none of them (Q-0814).
// EZD-913: the CAD (DXF) entry reads the open floor at press time (null: none chosen, the lowest).
import type { ReactElement } from 'react';
import { ExportMenu } from '../../components/shell/ExportMenu';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import { withScreenMessages } from '../../lib/messages/screen-messages';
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
    return () =>
      mod.exportEntries({
        projectId: ctx.projectId,
        t,
        sync: () => ctx.ready?.session.sync ?? null,
        objects: () => ctx.store?.getState().objects ?? null,
        level: () => ctx.floors?.getState().chosenId ?? null,
        toast: (key) => ctx.ready?.onMessage(key),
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
