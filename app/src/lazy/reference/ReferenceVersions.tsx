'use client';
// EZD-908 (S11 Controls "Tab: Files ... Reference files and versions; upload", "Upload new version (not in mockup) ...
// Uploads revised DXF as a new version of the same reference. DWG upload prompts for a DXF"; S11 States "New version
// received: "New rev" badge"; Q-0781 no board, built in the panel's own look; vault/build/assumptions/EZD-908.md Settled
// "Upload new version", "From [Architect]", "New rev badge and the review pill"): the Files tab's reference files.
// Each reference with its versions, newest first, as "Arch rev {X} · {Mon D}", the current one marked "Current", a
// newer one with no decision marked "New rev", and under each "From {name} · received {when}" ("Received {when}" with
// no name). With Upload references (`canUpload`) and online, each reference has "Upload new version": a DXF picked
// opens the dialog (Architect revision prefilled with the next letter, From prefilled with the last name); a DWG gets
// the DXF prompt. The upload queues the conversion job; its end reads the list again (watched over the project
// channel, push, never poll). The new version is not current: Keep or Accept is EZD-910's.
// EZD-922a (S11 States "Offline: ... upload and export need network"; vault/build/assumptions/EZD-922a.md Settled
// "Offline"): offline, Upload new version stays in place but is off, with "Needs connection".
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { PanelButton } from '../../components/panel/PanelParts';
import { DxfTooLargeRefusal, entityRefusalOf } from '../../lib/defaults/dxf-limits';
import { isDwg } from '../../lib/imports/upload-files';
import { watchJob, type WatchedJob } from '../../lib/jobs/watch-job';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import { getRealtimeHub } from '../../lib/realtime';
import { normalizeArchRev, revInput, SOURCE_NAME_MAX } from '../../lib/reference/arch-rev';
import { receivedWhen, versionDay } from '../../lib/reference/arch-rev-label';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import {
  hasNewRevision,
  nextUpload,
  onVersionsChanged,
  referencesOf,
  uploadVersion,
  versionRowsOf,
  VersionUploadError,
  type ReferenceGroup,
  type ReferenceVersionRow,
} from './versions';
import styles from './ReferenceVersions.module.css';

async function fetchJob(jobId: string): Promise<WatchedJob> {
  const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
  if (res.status !== 200) throw new Error('job_fetch_failed');
  return ((await res.json()) as { job: WatchedJob }).job;
}

export async function readVersions(projectId: string): Promise<ReferenceVersionRow[] | null> {
  try {
    const res = await fetch(`/api/projects/${projectId}/references`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return null;
    return versionRowsOf(await res.json());
  } catch {
    return null;
  }
}

/** "From {name} · received {when}", or "Received {when}" with no name; null when the time is unknown. */
export function receivedLine(
  v: Pick<ReferenceVersionRow, 'sourceName' | 'receivedAt'>,
  t: ReturnType<typeof useT>,
  now: Date,
  timeZone?: string,
): string | null {
  const at = receivedWhen(v.receivedAt, now, timeZone);
  if (at === null) return null;
  const when = at.today
    ? t('office.reference.received_today', { time: at.time })
    : t('office.reference.received_day', { day: at.day, time: at.time });
  return v.sourceName
    ? t('office.reference.from_received', { name: v.sourceName, when })
    : t('office.reference.received', { when });
}

/** "Arch rev {X} · {Mon D}"; a version with no letter shows its day only. */
export function versionText(
  v: Pick<ReferenceVersionRow, 'revLabel' | 'receivedAt'>,
  t: ReturnType<typeof useT>,
  timeZone?: string,
): string {
  const day = versionDay(v.receivedAt, timeZone) ?? '';
  if (v.revLabel) return t('office.reference.version_row', { rev: v.revLabel, day });
  return day;
}

export function ReferenceVersions(props: {
  projectId: string;
  canUpload: boolean;
  timeZone?: string;
  now?: () => Date;
}): ReactElement | null {
  const { projectId } = props;
  const t = useT();
  const [rows, setRows] = useState<ReferenceVersionRow[] | null>(null);
  const [reads, setReads] = useState(0);
  const [jobs, setJobs] = useState<string[]>([]);
  // EZD-1702: a new version refused for more entities than the company allows (nothing was stored).
  const [refused, setRefused] = useState<{ entities: number; limit: number } | null>(null);
  const reload = useCallback(() => setReads((n) => n + 1), []);
  // EZD-910: a Keep or Accept in the diff inspector reads the list again.
  useEffect(() => onVersionsChanged(reload), [reload]);

  useEffect(() => {
    let live = true;
    void readVersions(projectId).then((found) => {
      if (live && found !== null) setRows(found);
    });
    return () => {
      live = false;
    };
  }, [projectId, reads]);

  // The conversions this panel started: each one's end reads the list again.
  const jobIds = jobs.join(',');
  useEffect(() => {
    if (jobIds === '') return;
    const channel = getRealtimeHub().project(projectId);
    const stops = jobIds.split(',').map((jobId) =>
      watchJob({
        channel,
        jobId,
        fetchJob,
        onChange: (u) => {
          if (u.status === 'done' || u.status === 'failed') {
            const r = u.status === 'done' ? entityRefusalOf(u.result) : null;
            if (r !== null) setRefused(r);
            setJobs((list) => list.filter((j) => j !== jobId));
            reload();
          }
        },
      }),
    );
    return () => {
      for (const stop of stops) stop();
      channel.release();
    };
  }, [jobIds, projectId, reload]);

  if (rows === null) return null;
  const groups = referencesOf(rows);
  const now = (props.now ?? (() => new Date()))();
  return (
    <section className={styles.files} data-testid="reference-versions">
      <span className={styles.lbl}>{t('office.reference.files_heading')}</span>
      {refused !== null ? (
        <p className={styles.problem} role="alert" data-testid="reference-entity-limit">
          {t('office.upload.dxf_too_many_entities', {
            n: refused.entities.toLocaleString('en-US'),
            limit: refused.limit.toLocaleString('en-US'),
          })}
        </p>
      ) : null}
      {groups.map((g) => (
        <ReferenceFiles
          key={g.referenceId}
          group={g}
          projectId={projectId}
          canUpload={props.canUpload}
          converting={jobs.length > 0}
          now={now}
          {...(props.timeZone !== undefined ? { timeZone: props.timeZone } : {})}
          onQueued={(jobId) => {
            setRefused(null);
            setJobs((list) => [...list, jobId]);
          }}
        />
      ))}
    </section>
  );
}

function ReferenceFiles(props: {
  group: ReferenceGroup;
  projectId: string;
  canUpload: boolean;
  converting: boolean;
  now: Date;
  timeZone?: string;
  onQueued: (jobId: string) => void;
}): ReactElement {
  const t = useT();
  const online = useOnline();
  const { group: g } = props;
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [dwg, setDwg] = useState(false);
  const newRev = hasNewRevision(g.versions);
  const current = g.versions.find((v) => v.isCurrent) ?? g.versions[0];

  return (
    <div
      className={styles.reference}
      data-testid="reference-versions-group"
      data-reference-id={g.referenceId}
    >
      <ul className={styles.versions} aria-label={t('office.reference.files_heading')}>
        {g.versions.map((v) => {
          const isNew =
            newRev &&
            v.decision === null &&
            current !== undefined &&
            v.versionNo > current.versionNo;
          const line = receivedLine(v, t, props.now, props.timeZone);
          return (
            <li
              key={v.id}
              className={styles.version}
              data-testid="reference-version-row"
              data-version={v.versionNo}
              data-current={v.isCurrent ? 'true' : 'false'}
            >
              <div className={styles.versionHead}>
                <Icon name="description" size={18} />
                <span className={styles.versionName} data-testid="reference-version-label">
                  {versionText(v, t, props.timeZone)}
                </span>
                {v.isCurrent ? (
                  <span className={styles.current} data-testid="reference-version-current">
                    {t('office.reference.version_current')}
                  </span>
                ) : null}
                {isNew && v.status === 'ready' ? (
                  <span className={styles.newRev} data-testid="reference-new-rev">
                    {t('office.reference.new_rev')}
                  </span>
                ) : null}
              </div>
              {line !== null ? (
                <span className={styles.received} data-testid="reference-version-received">
                  {line}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {props.canUpload ? (
        <>
          <input
            ref={input}
            type="file"
            accept=".dxf,.dwg"
            hidden
            data-testid="reference-upload-input"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0] ?? null;
              e.currentTarget.value = '';
              if (file === null) return;
              if (isDwg(file.name)) {
                setDwg(true);
                return;
              }
              setDwg(false);
              setPicked(file);
            }}
          />
          <PanelButton
            size="panel"
            className={`${styles.upload} ${touch.target}`}
            data-testid="reference-upload-version"
            disabled={props.converting || !online}
            onClick={() => input.current?.click()}
          >
            <Icon name="upload" size={18} />
            {t(
              props.converting ? 'office.reference.converting' : 'office.reference.upload_version',
            )}
          </PanelButton>
          {!online ? (
            <span className={styles.received} data-testid="reference-upload-offline">
              {t('office.reference.markup_needs_connection')}
            </span>
          ) : null}
          {dwg ? (
            <span className={styles.problem} role="alert" data-testid="reference-dwg-prompt">
              {t('office.reference.dwg_prompt')}
            </span>
          ) : null}
          {picked !== null ? (
            <UploadVersionDialog
              file={picked}
              projectId={props.projectId}
              referenceId={g.referenceId}
              versions={g.versions}
              onClose={() => setPicked(null)}
              onQueued={(jobId) => {
                setPicked(null);
                props.onQueued(jobId);
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function UploadVersionDialog(props: {
  file: File;
  projectId: string;
  referenceId: string;
  versions: readonly ReferenceVersionRow[];
  onClose: () => void;
  onQueued: (jobId: string) => void;
}): ReactElement {
  const t = useT();
  const start = nextUpload(props.versions);
  const [rev, setRev] = useState(start.revLabel);
  const [from, setFrom] = useState(start.sourceName);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; limit?: number } | null>(null);
  const revLabel = normalizeArchRev(rev);
  const sending = useRef(false);

  const send = async () => {
    if (sending.current || revLabel === null) return;
    sending.current = true;
    setPending(true);
    setError(null);
    try {
      const jobId = await uploadVersion({
        projectId: props.projectId,
        referenceId: props.referenceId,
        file: props.file,
        revLabel,
        sourceName: from,
      });
      props.onQueued(jobId);
    } catch (e) {
      setError(
        // EZD-1702: a DXF over the company's largest-file limit names the limit.
        e instanceof DxfTooLargeRefusal
          ? { key: 'office.upload.dxf_too_large', limit: e.limit }
          : {
              key:
                e instanceof VersionUploadError && e.code === 'not_authorized'
                  ? 'error.not_authorized'
                  : 'office.reference.upload_failed',
            },
      );
      setPending(false);
    } finally {
      sending.current = false;
    }
  };
  const hold = (e: Event) => {
    if (pending) e.preventDefault();
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending) props.onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.dialog}
          data-testid="reference-upload-dialog"
          lang={t.language}
          aria-describedby={undefined}
          onEscapeKeyDown={hold}
          onPointerDownOutside={hold}
          onInteractOutside={hold}
        >
          <Dialog.Title className={styles.dialogTitle}>
            {t('office.reference.upload_version')}
          </Dialog.Title>
          <div className={styles.dialogBody}>
            <span className={styles.fileName} data-testid="reference-upload-file">
              {props.file.name}
            </span>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('office.reference.rev_field')}</span>
              <input
                type="text"
                className={styles.input}
                data-testid="reference-upload-rev"
                value={rev}
                maxLength={3}
                autoComplete="off"
                aria-invalid={revLabel === null}
                disabled={pending}
                onChange={(e) => setRev(revInput(e.target.value))}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('office.reference.from_field')}</span>
              <input
                type="text"
                className={styles.input}
                data-testid="reference-upload-from"
                value={from}
                maxLength={SOURCE_NAME_MAX}
                autoComplete="off"
                disabled={pending}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            {error !== null ? (
              <span className={styles.problem} role="alert" data-testid="reference-upload-error">
                {t(error.key, error.limit !== undefined ? { limit: error.limit } : undefined)}
              </span>
            ) : null}
          </div>
          <div className={styles.dialogFoot}>
            <PanelButton
              size="panel"
              className={touch.target}
              data-testid="reference-upload-cancel"
              disabled={pending}
              onClick={props.onClose}
            >
              {t('office.reference.upload_cancel')}
            </PanelButton>
            <PanelButton
              size="panel"
              className={`${styles.primary} ${touch.target}`}
              data-testid="reference-upload-go"
              disabled={pending || revLabel === null}
              onClick={() => void send()}
            >
              {t(pending ? 'office.reference.uploading' : 'office.reference.upload_go')}
            </PanelButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
