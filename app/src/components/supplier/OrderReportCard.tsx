'use client';

// EZD-922b (S12 States "Loading: progress bar with lines read while reading the order report or codes"; S12 Controls
// File row "order report summary"; S12 Order report import "Reads codes, sizes, finishes and order line numbers";
// Decisions 2 "shown in Import review for the user to confirm"; S12 States "Offline"; Q-0781 no board, built in the
// style of the S12 cards; vault/build/assumptions/EZD-922b.md Settled "Numbers for tests" "the bar reads the job's
// percent"): an order report opened on the Supplier markup screen. It shows the lines read, or Read order report
// (Edit model and See company costs, as the import it starts, EZD-916); while the read runs, a bar with the job's
// percent; a finished read whose lines are not confirmed yet links to Import review; a failed one says so and offers
// the read again. Read order report needs a connection.
import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { reviewHref, type ReportReadState } from '../../lib/supplier/report-read';
import { Icon } from '../icon/Icon';
import {
  fetchReportRead,
  followReportRead,
  startReportRead,
  type ChannelSource,
} from './report-read-client';
import type { SupplierFile } from './SupplierFilesPanel';
import styles from './SupplierTags.module.css';

/** The read state after the followed job `jobId` reports `percent`: the bar moves only while that job is running. */
export function withPercent(
  read: ReportReadState | null,
  jobId: string,
  percent: number,
): ReportReadState | null {
  return read?.status === 'running' && read.jobId === jobId ? { ...read, percent } : read;
}

export function OrderReportCard({
  projectId,
  file,
  canRead,
  online,
  deps,
}: {
  projectId: string;
  file: Pick<SupplierFile, 'id' | 'originalName' | 'linesRead'>;
  // Edit model and See company costs on the project (POST /api/projects/[id]/imports).
  canRead: boolean;
  online: boolean;
  deps?: { fetchImpl?: typeof fetch; channel?: ChannelSource };
}): ReactElement {
  const fetchImpl = deps?.fetchImpl;
  const channel = deps?.channel;
  const [read, setRead] = useState<ReportReadState | null>(null);
  const [starting, setStarting] = useState(false);
  const fileId = file.id;

  useEffect(() => {
    let live = true;
    void fetchReportRead(projectId, fileId, fetchImpl).then((r) => {
      if (live) setRead(r ?? { status: 'none' });
    });
    return () => {
      live = false;
    };
  }, [projectId, fileId, fetchImpl]);

  const runningJob = read?.status === 'running' ? read.jobId : null;
  // A running read is followed until it ends: each percent moves the bar.
  useEffect(() => {
    if (runningJob === null) return;
    const follow = followReportRead(
      projectId,
      fileId,
      runningJob,
      (percent) => setRead((r) => withPercent(r, runningJob, percent)),
      { ...(fetchImpl ? { fetchImpl } : {}), ...(channel ? { channel } : {}) },
    );
    void follow.done.then((state) => {
      setRead((r) =>
        r?.status === 'running' && r.jobId === runningJob
          ? (state ?? { status: 'failed', jobId: runningJob })
          : r,
      );
    });
    return follow.stop;
  }, [projectId, fileId, runningJob, fetchImpl, channel]);

  const start = async () => {
    if (!canRead || !online || starting) return;
    setStarting(true);
    const jobId = await startReportRead(projectId, fileId, fetchImpl);
    setStarting(false);
    setRead(
      jobId === null ? { status: 'failed', jobId: '' } : { status: 'running', jobId, percent: 0 },
    );
  };

  return (
    <OrderReportView
      projectId={projectId}
      file={file}
      read={read}
      canRead={canRead}
      online={online}
      starting={starting}
      onRead={() => void start()}
    />
  );
}

/** The card for one read state (null while the state is read). */
export function OrderReportView({
  projectId,
  file,
  read,
  canRead,
  online,
  starting,
  onRead,
}: {
  projectId: string;
  file: Pick<SupplierFile, 'id' | 'originalName' | 'linesRead'>;
  read: ReportReadState | null;
  canRead: boolean;
  online: boolean;
  starting: boolean;
  onRead: () => void;
}): ReactElement {
  const t = useT();
  const lines = file.linesRead ?? 0;
  const readButton = (
    <div className={styles.reportActions}>
      <button
        type="button"
        className={styles.reportButton}
        data-testid="supplier-read-report"
        disabled={!canRead || !online || starting}
        onClick={onRead}
      >
        {t('office.supplier.read_report')}
      </button>
      {!online ? (
        <span className={styles.offlineNote} data-testid="supplier-read-report-offline">
          {t('office.supplier.needs_connection')}
        </span>
      ) : null}
    </div>
  );

  let body: ReactElement | null = null;
  if (read?.status === 'running') {
    body = (
      <>
        <p className={styles.suggestedNote} role="status" data-testid="supplier-reading-report">
          {t('office.supplier.reading_report')}
        </p>
        <div className={styles.reportBar}>
          <progress
            data-testid="supplier-report-progress"
            max={100}
            value={read.percent}
            aria-label={t('office.supplier.reading_report')}
          />
          <span className={styles.reportPercent} data-testid="supplier-report-percent">
            {t('office.supplier.report_percent', { n: read.percent })}
          </span>
        </div>
      </>
    );
  } else if (read?.status === 'failed') {
    body = (
      <>
        <p className={styles.suggestedError} role="alert" data-testid="supplier-report-failed">
          {t('office.supplier.report_failed')}
        </p>
        {readButton}
      </>
    );
  } else if (read?.status === 'done' && lines === 0) {
    body = (
      <>
        <p className={styles.suggestedNote} data-testid="supplier-report-ready">
          {t('office.supplier.report_ready')}
        </p>
        <div className={styles.reportActions}>
          <a
            className={styles.reportButton}
            href={reviewHref(projectId, read.jobId)}
            data-testid="supplier-report-review"
          >
            {t('office.supplier.report_review')}
          </a>
        </div>
        {/* A cancelled review leaves the job done with no lines: the report can be read again. */}
        {readButton}
      </>
    );
  } else if (read !== null && lines === 0) {
    body = (
      <>
        <p className={styles.suggestedNote} data-testid="supplier-report-not-read">
          {t('office.supplier.report_not_read')}
        </p>
        {readButton}
      </>
    );
  }

  return (
    <section
      className={styles.report}
      data-testid="supplier-report"
      aria-busy={read === null || undefined}
    >
      <h2 className={styles.reportTitle}>
        <Icon name="description" size={18} /> {t('office.supplier.report_title')}
      </h2>
      <p className={styles.reportName} title={file.originalName}>
        {file.originalName}
      </p>
      {lines > 0 ? (
        <p className={styles.suggestedNote} data-testid="supplier-report-lines">
          {t('office.supplier.report_lines', { n: lines })}
        </p>
      ) : null}
      {body}
    </section>
  );
}
