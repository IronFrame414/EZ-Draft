'use client';
// EZD-922a (S11 States "Empty: no reference uploaded; prompt to upload DXF", "Error: DWG uploaded, prompt for DXF.
// Unreadable file: error message with Upload again", "Offline: ... upload and export need network"; S11 Permissions
// "Upload reference ...: Upload references"; vault/build/assumptions/EZD-922a.md Settled "Empty and error", "Offline";
// Q-0781 no board): what the reference canvas shows in reference mode while no reference is drawn.
// - No reference: "No architect drawing yet" with "Upload DXF".
// - The project's references all failed to read (EZD-901a's failure, or a binary DXF): "Couldn't read {name}." with
//   "Upload again".
// - A conversion running: "Converting…" (its end reads the list again, through the reference part's job watch).
// The upload button shows only with Upload references; offline it is off with "Needs connection". A DWG picked gets
// the EZD-301 prompt and is not sent.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { DxfTooLargeRefusal, entityRefusalOf } from '../../lib/defaults/dxf-limits';
import { watchJob, type WatchedJob } from '../../lib/jobs/watch-job';
import { getRealtimeHub } from '../../lib/realtime';
import { isDwg } from '../../lib/imports/upload-files';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import type { MessageKey } from '../../server/messages/catalog';
import type { ReferenceListing } from './ReferencePart';
import { ReferenceUploadError, uploadReference } from './upload-reference';
// The part's own stylesheet (ReadOnlyNotice.module.css), so the card adds none to the editor page (CLAUDE.md rule 11).
import styles from './ReadOnlyNotice.module.css';

export type ReferenceEmptyState =
  | { kind: 'empty' }
  | { kind: 'converting' }
  | { kind: 'unreadable'; name: string | null };

/** What the canvas shows with no reference drawn: converting first, then a failed read, else the upload prompt. */
export function emptyStateOf(listing: ReferenceListing): ReferenceEmptyState {
  if (listing.converting.length > 0) return { kind: 'converting' };
  const failed = listing.references.find((r) => r.status === 'failed');
  if (failed !== undefined && !listing.references.some((r) => r.status === 'ready'))
    return { kind: 'unreadable', name: failed.fileName ?? null };
  return { kind: 'empty' };
}

async function fetchJob(jobId: string): Promise<WatchedJob> {
  const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
  if (res.status !== 200) throw new Error('job_fetch_failed');
  return ((await res.json()) as { job: WatchedJob }).job;
}

// EZD-1702: follows the conversion this card queued; answers its entity-limit refusal when it ends with one.
function watchRefusal(
  projectId: string,
  jobId: string,
  onRefused: (r: { entities: number; limit: number }) => void,
): () => void {
  const channel = getRealtimeHub().project(projectId);
  const stop = watchJob({
    channel,
    jobId,
    fetchJob,
    onChange: (u) => {
      const r = u.status === 'done' ? entityRefusalOf(u.result) : null;
      if (r !== null) onRefused(r);
    },
  });
  return () => {
    stop();
    channel.release();
  };
}

export function ReferenceEmpty(props: {
  projectId: string;
  listing: ReferenceListing;
  canUpload: boolean;
  // After the conversion is queued: the editor reads the list again (and the part watches the job).
  onQueued: () => void;
  upload?: typeof uploadReference;
  // EZD-1702: follows a queued conversion for its entity-limit refusal (tests pass a stub).
  watch?: typeof watchRefusal;
}): ReactElement {
  const t = useT();
  const online = useOnline();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [dwg, setDwg] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; limit?: number } | null>(null);
  const state = emptyStateOf(props.listing);
  const upload = props.upload ?? uploadReference;
  const watch = props.watch ?? watchRefusal;
  // EZD-1702: the conversion this card queued, and its refusal for more entities than the company allows.
  const [jobId, setJobId] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ entities: number; limit: number } | null>(null);
  useEffect(() => {
    if (jobId === null) return;
    return watch(props.projectId, jobId, setRefused);
  }, [jobId, props.projectId, watch]);

  const send = async (file: File) => {
    setPending(true);
    setError(null);
    try {
      setRefused(null);
      setJobId(await upload({ projectId: props.projectId, file }));
      props.onQueued();
    } catch (e) {
      setError(
        // EZD-1702: a DXF over the company's largest-file limit names the limit.
        e instanceof DxfTooLargeRefusal
          ? { key: 'office.upload.dxf_too_large', limit: e.limit }
          : {
              key:
                e instanceof ReferenceUploadError && e.code === 'not_authorized'
                  ? 'error.not_authorized'
                  : 'office.reference.upload_failed',
            },
      );
    } finally {
      setPending(false);
    }
  };

  const converting = state.kind === 'converting' || pending;
  const label: MessageKey =
    state.kind === 'unreadable' ? 'office.reference.upload_again' : 'office.reference.upload_dxf';

  return (
    <div className={styles.card} data-testid="reference-empty" data-reference-empty={state.kind}>
      {state.kind === 'unreadable' ? (
        <p className={styles.problem} role="alert" data-testid="reference-unreadable">
          {t('office.reference.unreadable', { name: state.name ?? '' })}
        </p>
      ) : (
        <p className={styles.title} data-testid="reference-empty-title">
          {t('office.reference.empty_title')}
        </p>
      )}
      {converting ? (
        <p className={styles.note} role="status" data-testid="reference-empty-converting">
          {t(pending ? 'office.reference.uploading' : 'office.reference.converting')}
        </p>
      ) : null}
      {props.canUpload && !converting ? (
        <>
          <input
            ref={input}
            type="file"
            accept=".dxf,.dwg"
            hidden
            data-testid="reference-empty-input"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0] ?? null;
              e.currentTarget.value = '';
              if (file === null || !online) return;
              if (isDwg(file.name)) {
                setDwg(true);
                return;
              }
              setDwg(false);
              void send(file);
            }}
          />
          <button
            type="button"
            className={styles.upload}
            data-testid="reference-empty-upload"
            disabled={!online}
            onClick={() => input.current?.click()}
          >
            <Icon name="upload" size={18} />
            {t(label)}
          </button>
          {!online ? (
            <p className={styles.note} data-testid="reference-empty-offline">
              {t('office.reference.markup_needs_connection')}
            </p>
          ) : null}
          {dwg ? (
            <p className={styles.problem} role="alert" data-testid="reference-dwg-prompt">
              {t('office.reference.dwg_prompt')}
            </p>
          ) : null}
          {refused !== null ? (
            <p className={styles.problem} role="alert" data-testid="reference-entity-limit">
              {t('office.upload.dxf_too_many_entities', {
                n: refused.entities.toLocaleString('en-US'),
                limit: refused.limit.toLocaleString('en-US'),
              })}
            </p>
          ) : null}
          {error !== null ? (
            <p className={styles.problem} role="alert" data-testid="reference-empty-error">
              {t(error.key, error.limit !== undefined ? { limit: error.limit } : undefined)}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
