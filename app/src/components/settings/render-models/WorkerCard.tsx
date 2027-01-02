'use client';

// EZD-1104a (board S15fRender Local render worker; S15f Controls; 13b R2, R14, R18; vault/build/assumptions/
// EZD-1104a.md Settled "The S15f Local render worker card", "Card numbers", "How a key is revoked", "Where the
// one-time token lives", wording rows): the right-hand card on Settings > Render models. Title and status pill, the
// worker row (name, "[GPU] · [memory] · worker v[x]"), Last job, Queue, Local jobs this period, Cloud fallback this
// period (dollars only with See company costs), the Use local worker first switch (saved at once), the cloud_sync
// note, Connect worker and Copy token, and the "shown once" line. Numbers are read with the page (no polling).
// Connect worker while a worker is connected asks first; the new token shows once, here, until the page is left.
// EZD-2240 (AC-EZD-2240-1; spec readiness audit 2027-01-02 R1 "move the worker card, its status line and Revoke"):
// the card's one home is Settings > Render worker (it is no longer on Render models). It adds the Last heartbeat line
// and Revoke (shown with a worker; asks first; DELETE on the worker route revokes the worker and any unused token).
import { useState } from 'react';
import { formatDollars, tierLabel, type WorkerSummary } from '../../../lib/render-settings/models';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import { Icon } from '../../icon/Icon';
import { useConfirm } from '../../states/ConfirmProvider';
import { useToast } from '../../states/ToastProvider';
import styles from './WorkerCard.module.css';

export type WorkerStatus = 'connected' | 'connected_stub' | 'offline' | 'not_connected';

/** Board S15f status pill: Connected (heartbeat within the timeout), Offline, or Not connected (no worker). */
export function workerStatus(s: WorkerSummary): WorkerStatus {
  if (s.worker === null) return 'not_connected';
  if (!s.worker.connected) return 'offline';
  return s.worker.routable ? 'connected' : 'connected_stub';
}

export const WORKER_STATUS_LABEL: Record<WorkerStatus, MessageKey> = {
  connected: 'office.render_models.worker.connected',
  connected_stub: 'office.render_models.worker.connected_stub',
  offline: 'office.render_models.worker.offline',
  not_connected: 'office.render_models.worker.not_connected',
};

/** "4 min ago": the age of an ISO time against `now`, in whole minutes or hours; a date after a day. */
export function agoText(t: ReturnType<typeof useT>, iso: string, now: Date): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < 60_000) return t('office.render_models.worker.ago_now');
  if (ms < 3_600_000) {
    return t('office.render_models.worker.ago_minutes', { count: Math.floor(ms / 60_000) });
  }
  if (ms < 86_400_000) {
    return t('office.render_models.worker.ago_hours', { count: Math.floor(ms / 3_600_000) });
  }
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function WorkerCard({
  initial,
  costs,
  readOnly,
  onChange,
  fetchImpl,
  now,
}: {
  initial: WorkerSummary;
  costs: boolean;
  readOnly: boolean;
  onChange?: (s: WorkerSummary) => void;
  fetchImpl?: typeof fetch;
  now?: Date;
}) {
  const t = useT();
  const ask = useConfirm();
  const toast = useToast();
  const [summary, setSummary] = useState<WorkerSummary>(initial);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const status = workerStatus(summary);
  const w = summary.worker;
  const at = now ?? new Date();
  const send = fetchImpl ?? fetch;

  const update = (s: WorkerSummary) => {
    setSummary(s);
    onChange?.(s);
  };

  const toggle = async () => {
    const next = !summary.localFirst;
    setBusy(true);
    setFailed(false);
    try {
      const res = await send('/api/settings/render-models/worker', {
        method: 'PATCH',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ localFirst: next }),
      });
      if (res.status !== 200) throw new Error('worker_switch_failed');
      update((await res.json()) as WorkerSummary);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (w !== null) {
      const choice = await ask({
        title: 'office.render_models.worker.reconnect_title',
        message: 'office.render_models.worker.reconnect_message',
        confirmLabel: 'office.render_models.worker.reconnect_confirm',
        cancelLabel: 'office.render_models.worker.reconnect_cancel',
        tone: 'danger',
      });
      if (choice !== 'confirm') return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const res = await send('/api/settings/render-models/worker', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.status !== 200) throw new Error('worker_connect_failed');
      const body = (await res.json()) as { token: string };
      setToken(body.token);
      // The earlier worker is disconnected at once.
      update({ ...summary, worker: null });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    const choice = await ask({
      title: 'office.render_models.worker.revoke_title',
      message: 'office.render_models.worker.revoke_message',
      confirmLabel: 'office.render_models.worker.revoke_confirm',
      cancelLabel: 'office.render_models.worker.reconnect_cancel',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await send('/api/settings/render-models/worker', {
        method: 'DELETE',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.status !== 200) throw new Error('worker_revoke_failed');
      // A token shown here and not yet used stops working too.
      setToken(null);
      update((await res.json()) as WorkerSummary);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (token === null) return;
    toast.show({
      message: (await copyText(token))
        ? 'office.render_models.worker.copied'
        : 'office.render_models.worker.copy_failed',
    });
  };

  const specs =
    w === null
      ? ''
      : [
          w.gpuLabel,
          w.gpuMemoryGb === null
            ? null
            : t('office.render_models.worker.memory', { count: w.gpuMemoryGb }),
          w.workerVersion === null
            ? null
            : t('office.render_models.worker.version', { version: w.workerVersion }),
        ]
          .filter((x): x is string => x !== null && x !== '')
          .join(' · ');

  const cloudValue =
    costs && summary.cloudUsd !== undefined
      ? t('office.render_models.worker.cloud_fallback_value', {
          count: summary.cloudRuns,
          amount: formatDollars(summary.cloudUsd),
        })
      : String(summary.cloudRuns);

  return (
    <aside data-testid="render-worker-card" className={styles.card}>
      <div className={styles.head}>
        <h2 className={styles.title}>
          <Icon name="settings" size={18} />
          {t('office.render_models.worker.title')}
        </h2>
        <span
          data-testid="render-worker-status"
          data-status={status}
          className={`${styles.pill} ${styles[status]}`}
        >
          {status === 'not_connected' ? null : (
            <span aria-hidden="true" className={styles.pillDot} />
          )}
          {t(WORKER_STATUS_LABEL[status])}
        </span>
      </div>

      {w === null ? (
        <p data-testid="render-worker-empty" className={styles.empty}>
          {t('office.render_models.worker.empty')}
        </p>
      ) : (
        <div data-testid="render-worker-row" className={styles.worker}>
          <span aria-hidden="true" className={styles.workerIcon}>
            <Icon name="tune" size={18} />
          </span>
          <span className={styles.workerText}>
            <span className={styles.workerName}>{w.name}</span>
            {specs === '' ? null : <span className={styles.workerSpecs}>{specs}</span>}
          </span>
        </div>
      )}

      <dl className={styles.facts}>
        {w === null ? null : (
          <div className={styles.fact}>
            <dt>{t('office.render_models.worker.last_heartbeat')}</dt>
            <dd data-testid="render-worker-heartbeat">
              {w.lastHeartbeatAt === null ? '—' : agoText(t, w.lastHeartbeatAt, at)}
            </dd>
          </div>
        )}
        <div className={styles.fact}>
          <dt>{t('office.render_models.worker.last_job')}</dt>
          <dd data-testid="render-worker-last-job">
            {summary.lastJob === null || summary.lastJob.finishedAt === null
              ? '—'
              : t('office.render_models.worker.last_job_value', {
                  ago: agoText(t, summary.lastJob.finishedAt, at),
                  tier: t(tierLabel(summary.lastJob.tier)),
                })}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{t('office.render_models.worker.queue')}</dt>
          <dd data-testid="render-worker-queue" className={styles.mono}>
            {t('office.render_models.worker.queue_value', { count: summary.queue })}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{t('office.render_models.worker.local_jobs')}</dt>
          <dd data-testid="render-worker-local" className={styles.mono}>
            {t('office.render_models.worker.local_jobs_value', {
              count: summary.localJobs,
              total: summary.periodRenders,
            })}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{t('office.render_models.worker.cloud_fallback')}</dt>
          <dd data-testid="render-worker-cloud" className={styles.mono}>
            {cloudValue}
          </dd>
        </div>
      </dl>

      <div className={styles.switchRow}>
        <span className={styles.switchText}>
          <span id="render-worker-local-first" className={styles.switchTitle}>
            {t('office.render_models.worker.local_first')}
          </span>
          <span className={styles.switchHint}>
            {t('office.render_models.worker.local_first_hint')}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={summary.localFirst}
          aria-labelledby="render-worker-local-first"
          data-testid="render-worker-local-first"
          className={styles.switch}
          disabled={readOnly || busy}
          onClick={() => void toggle()}
        />
      </div>

      <p className={styles.note}>
        <Icon name="cloud" size={16} />
        {t('office.render_models.worker.cloud_sync_note')}
      </p>

      {failed ? (
        <p data-testid="render-worker-failed" role="alert" className={styles.failed}>
          {t('office.render_models.worker.failed')}
        </p>
      ) : null}

      {token === null ? null : (
        <div data-testid="render-worker-token" className={styles.token}>
          <label className={styles.tokenLabel} htmlFor="render-worker-token-text">
            {t('office.render_models.worker.token_label')}
          </label>
          <input
            id="render-worker-token-text"
            readOnly
            className={styles.tokenText}
            value={token}
            onFocus={(e) => e.currentTarget.select()}
          />
          <span className={styles.tokenNote}>{t('office.render_models.worker.expires')}</span>
        </div>
      )}

      <div className={styles.buttons}>
        <button
          type="button"
          data-testid="render-worker-connect"
          className={styles.button}
          disabled={readOnly || busy}
          onClick={() => void connect()}
        >
          <Icon name="key" size={16} />
          {t('office.render_models.worker.connect')}
        </button>
        <button
          type="button"
          data-testid="render-worker-copy"
          className={styles.button}
          disabled={token === null}
          onClick={() => void copy()}
        >
          <Icon name="content_copy" size={16} />
          {t('office.render_models.worker.copy')}
        </button>
        {w === null ? null : (
          <button
            type="button"
            data-testid="render-worker-revoke"
            className={`${styles.button} ${styles.revoke}`}
            disabled={readOnly || busy}
            onClick={() => void revoke()}
          >
            <Icon name="block" size={16} />
            {t('office.render_models.worker.revoke')}
          </button>
        )}
      </div>

      <span className={styles.spacer} />
      <p className={styles.shownOnce}>
        {t('office.render_models.worker.shown_once', { company: summary.company })}
      </p>
    </aside>
  );
}
