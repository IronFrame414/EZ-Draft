// EZD-1609 (S15e Open catalog "Opens the Catalog screen (S09) at tenant scope. Shown with Edit catalog or View
// projects"; assumptions EZD-1609 Settled "'Open catalog' at company scope"): the company catalog, full page in the
// Settings shell. Without Edit catalog or View projects the no-access line in place (HTTP 200, URL unchanged).
import { connection } from 'next/server';
import { CompanyCatalog } from '../../../../../components/settings/catalog/CompanyCatalog';
import { SettingsMain } from '../../../../../components/settings/SettingsShell';
import { NoAccess } from '../../../../../components/states/NoAccess';
import { requireSession } from '../../../../../server/auth/session';
import { can } from '../../../../../server/permissions';
import { settingsPermissionContext } from '../../../../../server/settings/shell-data';

export default async function Page() {
  await connection();
  await requireSession();
  const ctx = await settingsPermissionContext();
  if (ctx === 'failed') return null;
  if (!can(ctx, 'edit_catalog') && !can(ctx, 'view_projects')) {
    return (
      <SettingsMain>
        <NoAccess />
      </SettingsMain>
    );
  }
  return <CompanyCatalog canEditCatalog={can(ctx, 'edit_catalog')} canSeeCosts={can(ctx, 'see_company_costs')} />;
}
