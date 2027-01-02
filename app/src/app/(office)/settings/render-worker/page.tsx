// EZD-2240 (AC-EZD-2240-1, -2, -4; spec readiness audit 2027-01-02 R1): Settings > Render worker, where the owner
// connects the render worker. Open whether AI client renders are on or off (it never reads the switch), under the same
// switch as the worker card had on Render models, settings_render_models; without it the no-access line in place (HTTP
// 200, URL unchanged). The card's numbers: server/renders/worker-card.ts (Cloud fallback dollars only with See company
// costs, never for a company on credits). A failed load is reported (`render_worker_load_failed`) and shows the inline
// error with Retry. This static folder takes precedence over [section].
import { connection } from 'next/server';
import { SettingsMain } from '../../../../components/settings/SettingsShell';
import {
  RenderWorkerLoadError,
  RenderWorkerPage,
} from '../../../../components/settings/render-worker/RenderWorkerPage';
import { NoAccess } from '../../../../components/states/NoAccess';
import type { WorkerSummary } from '../../../../lib/render-settings/models';
import { requireSession } from '../../../../server/auth/session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { reportError } from '../../../../server/errors/report';
import { can } from '../../../../server/permissions';
import { loadWorkerCard } from '../../../../server/renders/worker-card';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';

export default async function Page() {
  await connection();
  await requireSession();
  const ctx = await settingsPermissionContext();
  // The layout shows the load error.
  if (ctx === 'failed') return null;
  if (!can(ctx, 'settings_render_models')) {
    return (
      <SettingsMain>
        <NoAccess />
      </SettingsMain>
    );
  }
  let summary: WorkerSummary | null = null;
  try {
    summary = await loadWorkerCard(createSessionClient());
  } catch {
    summary = null;
  }
  if (summary === null) {
    // Code only, never the caught message (ARCH Errors and logging).
    await reportError(new Error('render_worker_load_failed'), {
      source: 'function',
      location: 'settings.render_worker',
    });
    return <RenderWorkerLoadError />;
  }
  return <RenderWorkerPage initial={summary} costs={can(ctx, 'see_company_costs')} />;
}
