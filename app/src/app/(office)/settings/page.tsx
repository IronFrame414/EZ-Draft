// EZD-103a Step 11 (vault/plans/EZD-103a.md Decided "Index"; AC-EZD-103-4; Q-0214, Q-0232): /settings opens
// the first section the user may open, in nav order; with none, the no-access line in place.
// EZD-3149 (server/renders/ai-switch.ts): Render models is not one while AI client renders are off.
// EZD-2240: by section (aiOnly), so Render worker, under the same switch, stays one.
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { SettingsMain } from '../../../components/settings/SettingsShell';
import { NoAccess } from '../../../components/states/NoAccess';
import { allowedSections, settingsHref } from '../../../lib/settings/sections';
import { requireSession } from '../../../server/auth/session';
import { can } from '../../../server/permissions';
import { aiRendersOn } from '../../../server/renders/ai-switch';
import { settingsPermissionContext } from '../../../server/settings/shell-data';

export default async function Page() {
  await connection();
  await requireSession();
  const ctx = await settingsPermissionContext();
  // The layout shows the load error.
  if (ctx === 'failed') return null;
  const first = allowedSections((p) => can(ctx, p), false, aiRendersOn())[0];
  if (first) redirect(settingsHref(first));
  return (
    <SettingsMain>
      <NoAccess />
    </SettingsMain>
  );
}
