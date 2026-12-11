'use client';

// EZD-1609 (S15e Open catalog; assumptions EZD-1609 Settled "'Open catalog' at company scope"): the company catalog
// page body. The drawer (components/catalog-drawer, shared with the editor's lazy module) is loaded with its screen
// messages after the Settings shell paints. It holds no editor code and no lazy module, which an office page's first
// load may not contain (docs/architecture.md, Page size and loading rules).
import dynamic from 'next/dynamic';
import { withScreenMessages } from '../../../lib/messages/screen-messages';
import { SettingsMain } from '../SettingsShell';

const Host = dynamic(
  () =>
    withScreenMessages(
      import('../../../lib/messages/screens/catalog-drawer.messages'),
      import('../../catalog-drawer/CompanyCatalogHost'),
    ).then((m) => m.CompanyCatalogHost),
  { ssr: false },
);

export function CompanyCatalog({ canEditCatalog, canSeeCosts }: { canEditCatalog: boolean; canSeeCosts: boolean }) {
  return (
    <SettingsMain section="catalog" title="office.settings.section.catalog" flush>
      <Host canEditCatalog={canEditCatalog} canSeeCosts={canSeeCosts} />
    </SettingsMain>
  );
}
