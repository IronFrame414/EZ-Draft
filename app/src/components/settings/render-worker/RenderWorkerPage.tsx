'use client';

// EZD-2240 (AC-EZD-2240-1; spec readiness audit 2027-01-02 R1): the Settings > Render worker page body, the one home
// of the Local render worker card (WorkerCard.tsx, not a copy): Connect worker issues the one-time token, the card
// shows the status, last heartbeat and GPU label, and Revoke disconnects it. Offline: read-only, as on Render models.
import { useRouter } from 'next/navigation';
import type { WorkerSummary } from '../../../lib/render-settings/models';
import { useOnline } from '../../../lib/network';
import { InlineError } from '../../states/InlineError';
import { OfflineBanner } from '../../states/OfflineBanner';
import { SettingsMain } from '../SettingsShell';
import { WorkerCard } from '../render-models/WorkerCard';
import styles from './RenderWorkerPage.module.css';

export function RenderWorkerPage({
  initial,
  costs,
  fetchImpl,
  now,
}: {
  initial: WorkerSummary;
  costs: boolean;
  fetchImpl?: typeof fetch;
  now?: Date;
}) {
  const online = useOnline();
  return (
    <SettingsMain
      section="render_worker"
      title="office.settings.section.render_worker"
      subtitle="office.render_worker.subtitle"
    >
      <div data-testid="render-worker-page" className={styles.body}>
        {online ? null : (
          <div data-testid="render-worker-offline">
            <OfflineBanner message="office.render_worker.offline" />
          </div>
        )}
        <WorkerCard
          initial={initial}
          costs={costs}
          readOnly={!online}
          fetchImpl={fetchImpl}
          now={now}
        />
      </div>
    </SettingsMain>
  );
}

export function RenderWorkerLoadError() {
  const router = useRouter();
  return (
    <SettingsMain section="render_worker" title="office.settings.section.render_worker">
      <div data-testid="render-worker-load-error">
        <InlineError message="office.render_worker.load_failed" onRetry={() => router.refresh()} />
      </div>
    </SettingsMain>
  );
}
