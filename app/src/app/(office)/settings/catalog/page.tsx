// EZD-614 (S15e; board S15eCatalog; Q-0766; ARCH Settings shell page contract): Settings > Catalog, with the Appliance
// rating defaults card (the other S15e parts are EZD-1609 and EZD-1617). Without settings_catalog the no-access line in
// place (HTTP 200, URL unchanged); a failed load is reported (`appliance_ratings_load_failed`) and shows the inline
// error with Retry. This static folder takes precedence over [section]. EZD-2042: no loading file here; its skeleton
// was a second `main` beside the streamed page (one main landmark per page).
// EZD-1609 (S15e Layout "Open catalog link, then Categories, Allowance categories, Pricing, Suppliers, Appliance rating
// defaults"; Open catalog "Shown with Edit catalog or View projects"): the page also loads the company's categories,
// allowance categories and suppliers, both reads started together (CLAUDE.md rule 11).
// EZD-1617 (S15e Pricing "Hidden without See sell prices"; Decision 3 the edge profile library): the markup is read
// only with See sell prices; the edge profile library and how many tops offer each profile load with the rest, all
// reads started together.
import { connection } from 'next/server';
import { ApplianceRatingsLoadError } from '../../../../components/settings/catalog/ApplianceRatingsPage';
import { CatalogSettingsPage } from '../../../../components/settings/catalog/CatalogSettingsPage';
import { SettingsMain } from '../../../../components/settings/SettingsShell';
import { NoAccess } from '../../../../components/states/NoAccess';
import { loadApplianceRatings } from '../../../../server/appliance-ratings/appliance-ratings';
import { requireSession } from '../../../../server/auth/session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { loadCatalogSettings } from '../../../../server/catalog/catalog-settings';
import { edgeProfileUsage, listEdgeProfiles } from '../../../../server/countertops/edge-profiles';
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
  const canSeeSell = can(ctx, 'see_sell_prices');
  const [rows, settings, edges, usage] = await Promise.all([
    loadApplianceRatings(client).catch(() => null),
    loadCatalogSettings(client, { withSell: canSeeSell }).catch(() => null),
    listEdgeProfiles(client).catch(() => null),
    edgeProfileUsage(client).catch(() => null),
  ]);
  if (rows === null || settings === null || edges === null || usage === null) {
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
      initialEdgeProfiles={edges.map((p) => ({
        ...p,
        tops: usage[p.id]?.tops ?? 0,
        projects: usage[p.id]?.projects ?? 0,
      }))}
      canOpenCatalog={can(ctx, 'edit_catalog') || can(ctx, 'view_projects')}
      canSeeSell={canSeeSell}
    />
  );
}
