// EZD-614 (S15e; board S15eCatalog; Q-0766; ARCH Settings shell page contract): Settings > Catalog, with the Appliance
// rating defaults card (the other S15e parts are EZD-1609 and EZD-1617). Without settings_catalog the no-access line in
// place (HTTP 200, URL unchanged); a failed load is reported (`appliance_ratings_load_failed`) and shows the inline
// error with Retry. This static folder takes precedence over [section]. EZD-2042: no loading file here; its skeleton
// was a second `main` beside the streamed page (one main landmark per page).
// EZD-1609 (S15e Layout "Open catalog link, then Categories, Allowance categories, Pricing, Suppliers, Appliance rating
// defaults"; Open catalog "Shown with Edit catalog or View projects"): the page also loads the company's categories,
// allowance categories and suppliers, both reads started together (CLAUDE.md rule 11).
import { connection } from 'next/server';
import { ApplianceRatingsLoadError } from '../../../../components/settings/catalog/ApplianceRatingsPage';
import { CatalogSettingsPage } from '../../../../components/settings/catalog/CatalogSettingsPage';
import { SettingsMain } from '../../../../components/settings/SettingsShell';
import { NoAccess } from '../../../../components/states/NoAccess';
import { loadApplianceRatings } from '../../../../server/appliance-ratings/appliance-ratings';
import { requireSession } from '../../../../server/auth/session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { loadCatalogSettings } from '../../../../server/catalog/catalog-settings';
import { reportError } from '../../../../server/errors/report';
import { can } from '../../../../server/permissions';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';

export default async function Page() {
  await connection();
  await requireSession();
  const ctx = await settingsPermissionContext();
  // The layout shows the load error.
  if (ctx === 'failed') return null;
  if (!can(ctx, 'settings_catalog')) {
    return (
      <SettingsMain>
        <NoAccess />
      </SettingsMain>
    );
  }
  const client = createSessionClient();
  const [rows, settings] = await Promise.all([
    loadApplianceRatings(client).catch(() => null),
    loadCatalogSettings(client).catch(() => null),
  ]);
  if (rows === null || settings === null) {
    // Code only, never the caught message (ARCH Errors and logging).
    await reportError(new Error('appliance_ratings_load_failed'), {
      source: 'function',
      location: 'settings.catalog',
    });
    return <ApplianceRatingsLoadError />;
  }
  return (
    <CatalogSettingsPage
      initialRatings={rows}
      initialSettings={settings}
      canOpenCatalog={can(ctx, 'edit_catalog') || can(ctx, 'view_projects')}
    />
  );
}
