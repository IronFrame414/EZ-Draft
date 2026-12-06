'use client';
// EZD-911 (S11 Controls "Send markup back toggle: PDF overlay / DXF layer | Chooses export format | DXF exports to layer
// Z-MARKUP-WP. PDF overlay: red markups with a revision legend", "Export markup | Inspector footer (primary) | Runs
// export job; produces file for download or send | Requires Export"; S11 States "Permission denied ... no Export hides
// Export markup", "Offline ... upload and export need network"; Q-0209; board S11 inspector footer;
// vault/build/assumptions/EZD-911.md Settled "Flow", "Wording for Josh to confirm"): the inspector's Send markup back
// section. Shown only with Export (the caller leaves it out without). The toggle chooses the format (PDF overlay first,
// as the board); the line under it counts the reference's clouds and comments over the Current select's version. The
// PDF overlay is a PDF export, so the Q-0209 tick box shows first and Export markup waits for it (it starts unticked on
// every export). Export markup runs the markup run of the export job for that version (POST
// /api/projects/[id]/exports, then GET /api/jobs/[id] until it ends, then the file's signed link) and downloads the
// file; "Send" is the member sending that file. Offline the button is off; EZD-922a (Settled "Offline"): with
// "Needs connection" under it.
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { ResponsibilityBox } from '../../components/shell/ResponsibilityBox';
import {
  POLL_LIMIT,
  POLL_MS,
  browserExportDeps,
  type ExportDeps,
  type ExportFileLink,
} from '../../components/shell/export-actions';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import touch from '../../styles/touch.module.css';
import { markupCounts } from './markup';
import type { MarkupStore } from './markup-store';
import styles from './SendMarkupBack.module.css';

export type MarkupFormat = 'pdf' | 'dxf';

async function json<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Runs one markup export of a reference version and answers its files, or null when it could not be made. The PDF
 * overlay says the tick box was ticked (acknowledged: true).
 */
export async function runMarkupExport(
  projectId: string,
  input: { versionId: string; format: MarkupFormat },
  deps: Pick<ExportDeps, 'fetch' | 'wait'>,
): Promise<ExportFileLink[] | null> {
  const base = `/api/projects/${encodeURIComponent(projectId)}/exports`;
  try {
    const start = await deps.fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(input.format === 'pdf' ? { acknowledged: true } : {}),
        markup: { versionId: input.versionId, format: input.format },
      }),
    });
    const jobId = start.status === 202 ? (await json<{ jobId?: unknown }>(start))?.jobId : undefined;
    if (typeof jobId !== 'string') return null;
    let status = 'queued';
    for (let i = 0; i < POLL_LIMIT; i++) {
      await deps.wait(POLL_MS);
      const res = await deps.fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
      if (!res.ok) return null;
      status = (await json<{ job?: { status?: string } }>(res))?.job?.status ?? 'failed';
      if (status === 'done' || status === 'failed') break;
    }
    if (status !== 'done') return null;
    const filesRes = await deps.fetch(`${base}?job=${encodeURIComponent(jobId)}`, { cache: 'no-store' });
    if (!filesRes.ok) return null;
    const files = (await json<{ files?: ExportFileLink[] }>(filesRes))?.files;
    return Array.isArray(files) && files.length > 0 ? files : null;
  } catch {
    return null;
  }
}

const noStore = () => () => {};
const noMarkup = () => null;

export function SendMarkupBack(props: {
  projectId: string;
  // The version exported: the Current select's (or the drawn version when there is one).
  versionId: string;
  // Its architect's revision letter; null when none was typed.
  revLabel: string | null;
  markup: MarkupStore | null;
  deps?: ExportDeps;
}): ReactElement {
  const t = useT();
  const online = useOnline();
  const deps = props.deps ?? browserExportDeps;
  const [format, setFormat] = useState<MarkupFormat>('pdf');
  const [ticked, setTicked] = useState(false);
  const [status, setStatus] = useState<'idle' | 'running' | 'failed'>('idle');
  const store = props.markup;
  const markups = useSyncExternalStore(
    store?.subscribe ?? noStore,
    store ? () => store.get().markups : noMarkup,
    store ? () => store.get().markups : noMarkup,
  );
  const counts = markupCounts(markups ?? []);
  const clouds = t('office.reference.send_clouds', { count: counts.clouds });
  const comments = t('office.reference.send_comments', { count: counts.pins });
  const info =
    props.revLabel === null || props.revLabel === ''
      ? t('office.reference.send_info_no_rev', { clouds, comments })
      : t('office.reference.send_info', { clouds, comments, rev: props.revLabel });
  const running = status === 'running';
  const ready = online && !running && (format === 'dxf' || ticked);

  const choose = (f: MarkupFormat) => {
    setFormat(f);
    setStatus((s) => (s === 'failed' ? 'idle' : s));
  };
  const exportNow = async () => {
    if (!ready) return;
    setStatus('running');
    const files = await runMarkupExport(props.projectId, { versionId: props.versionId, format }, deps);
    if (files === null) {
      setStatus('failed');
      return;
    }
    for (const f of files) deps.download(f.url, f.name);
    // The tick starts unticked on every export (assumptions EZD-736).
    setTicked(false);
    setStatus('idle');
  };

  const formatButton = (f: MarkupFormat, label: string) => (
    <button
      type="button"
      className={`${styles.choice} ${touch.target}`}
      data-testid={`send-markup-${f}`}
      aria-pressed={format === f}
      disabled={running}
      onClick={() => choose(f)}
    >
      {label}
    </button>
  );

  return (
    <section className={styles.send} data-testid="send-markup-back" data-format={format}>
      <h3 className={styles.heading}>{t('office.reference.send_heading')}</h3>
      <div className={styles.toggle} role="group" aria-label={t('office.reference.send_heading')}>
        {formatButton('pdf', t('office.reference.send_pdf'))}
        {formatButton('dxf', t('office.reference.send_dxf'))}
      </div>
      <p className={styles.info} data-testid="send-markup-info">
        {info}
      </p>
      {format === 'pdf' ? (
        <ResponsibilityBox
          label={t('office.reference.export_acknowledge')}
          checked={ticked}
          disabled={running}
          onChange={setTicked}
          testId="send-markup-acknowledge"
        />
      ) : null}
      {running ? (
        <p className={styles.note} role="status" data-testid="send-markup-running">
          {t('office.reference.export_preparing')}
        </p>
      ) : null}
      {!online ? (
        <p className={styles.note} data-testid="send-markup-offline">
          {t('office.reference.markup_needs_connection')}
        </p>
      ) : null}
      {status === 'failed' ? (
        <p className={styles.failed} role="alert" data-testid="send-markup-failed">
          {t('office.reference.export_failed')}
        </p>
      ) : null}
      <button
        type="button"
        className={`${styles.export} ${touch.target}`}
        data-testid="export-markup"
        disabled={!ready}
        onClick={() => void exportNow()}
      >
        <Icon name="upload" size={18} />
        <span>{t('office.reference.export_markup')}</span>
      </button>
    </section>
  );
}
