// EZD-104 Build step 19 (vault/plans/EZD-104.md Decided "Page"; S15; AC-EZD-104-5; Q-0214; Q-0695): Settings >
// Users + permissions. Without the Users switch, the no-access line in place (HTTP 200, URL unchanged). The
// panel loads its rows in the browser through GET /api/settings/users. This static folder takes precedence
// over [section].
// EZD-1712: for a billed company the seats meter in the header, read with the permission context (rule 11).
import { connection } from 'next/server';
import { SeatsMeter } from '../../../../components/settings/billing/SeatsMeter';
import { SettingsMain } from '../../../../components/settings/SettingsShell';
import { UsersPanel } from '../../../../components/settings/users/UsersPanel';
import { NoAccess } from '../../../../components/states/NoAccess';
import { requireSession } from '../../../../server/auth/session';
import { getSeatCounts } from '../../../../server/billing/seats';
import { can } from '../../../../server/permissions';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';

export default async function Page() {
  await connection();
  await requireSession();
  const [ctx, seats] = await Promise.all([settingsPermissionContext(), getSeatCounts()]);
  // The layout shows the load error.
  if (ctx === 'failed') return null;
  if (!can(ctx, 'settings_users')) {
    return (
      <SettingsMain>
        <NoAccess />
      </SettingsMain>
    );
  }
  return (
    <UsersPanel
      seatsMeter={
        seats !== null ? (
          <SeatsMeter counts={seats} showCost={can(ctx, 'see_company_costs')} />
        ) : null
      }
    />
  );
}
