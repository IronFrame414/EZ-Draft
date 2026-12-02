'use client';
// EZD-901b (S11 Canvas, States; 11 rules 3, 5, 11; vault/build/assumptions/EZD-901b.md Settled "Loading and the
// worker", "Cached on the device"): the editor's reference drawing part. It draws the newest ready reference through
// the worker pool, trims the device cache after its files are stored, and while a conversion runs it watches the
// job over the project channel (watchJob; push, never poll) and reads the list again when the job ends. A failure
// shows "The drawing couldn't be shown. Try again." with Retry. Renders one hidden marker for tests and the perf
// check (`data-reference-state`).
// EZD-905 (S11 "Paper-space layout selector"; vault/build/assumptions/EZD-905.md Settled "Where the selector is",
// "As drawn layouts and viewports"): above the canvas, the layout select (Model, then each layout); choosing a
// layout reads that layout's files and draws it as drawn, with the model's own objects hidden (paper space is not
// aligned to the model); Model brings them back. Model is the default.
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { InlineError } from '../../components/states/InlineError';
import type { PlanController } from '../../editor/plan/controller';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { createWorkerPool, type WorkerPool } from '../../editor/workers/worker-pool';
import { watchJob, type WatchedJob } from '../../lib/jobs/watch-job';
import { getRealtimeHub } from '../../lib/realtime';
import { referenceCacheKey, trimReferenceCache } from '../../lib/reference/reference-cache';
import type { ReferenceLayerGeometry } from '../../lib/reference/layer-geometry';
import { REFERENCE_LAYER_JOB } from '../../lib/reference/layer-job';
import { LayoutSelect, type LayoutChoice } from './LayoutSelect';
import { ReadOnlyNotice } from './ReadOnlyNotice';
import { loadReference, type ReferenceFilesBody } from './load-reference';

/** Marks the reference chunk, so a test can tell it among the page's scripts (AC-EZD-901b-2). */
export const REFERENCE_CHUNK_MARK = 'ezd-reference-chunk';

export type ReferenceListing = {
  references: Array<{ id: string; status: 'ready' | 'failed' }>;
  converting: Array<{ jobId: string }>;
};

/** Where a reference's files come from: the signed-link route in the editor, a dev route on the benchmark page. */
export type ReferenceSource = {
  // `space`: 0 (model space) by default, or a layout's (EZD-905).
  files(referenceId: string, space?: number): Promise<ReferenceFilesBody>;
  key(referenceId: string, file: string): string;
  // After the files are stored on the device.
  stored?(): void;
};

export function routeSource(projectId: string): ReferenceSource {
  return {
    async files(referenceId, space = 0) {
      const query = space === 0 ? '' : `?space=${space}`;
      const res = await fetch(`/api/projects/${projectId}/references/${referenceId}/files${query}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status !== 200) throw new Error('reference.files_failed');
      return ((await res.json()) as { reference: ReferenceFilesBody }).reference;
    },
    key: (referenceId, file) => referenceCacheKey(location.origin, projectId, referenceId, file),
    stored: () => void trimReferenceCache(projectId),
  };
}

async function fetchJob(jobId: string): Promise<WatchedJob> {
  const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
  if (res.status !== 200) throw new Error('job_fetch_failed');
  return ((await res.json()) as { job: WatchedJob }).job;
}

function createReferencePool(): WorkerPool {
  return createWorkerPool({
    create: () =>
      new Worker(new URL('../../workers/reference.worker.ts', import.meta.url), { type: 'module' }),
  });
}

type DevWindow = { __ezdraftReference?: { stats(): ReturnType<PlanController['referenceStats']> } };

export type ReferencePartProps = {
  projectId: string;
  listing: ReferenceListing;
  plan: Pick<
    PlanController,
    | 'setReference'
    | 'addReferenceLayer'
    | 'referenceStats'
    | 'setModelHidden'
    | 'referenceNotice'
    | 'subscribeReferenceNotice'
  >;
  status: ReferenceStatusStore;
  devHooks: boolean;
  onConverted?: () => void;
  source?: ReferenceSource;
};

type State = 'loading' | 'ready' | 'failed';

export function ReferencePart(props: ReferencePartProps): ReactElement {
  const { projectId, listing, plan, status, devHooks, onConverted } = props;
  const source = useMemo(() => props.source ?? routeSource(projectId), [props.source, projectId]);
  const referenceId = listing.references.find((r) => r.status === 'ready')?.id ?? null;
  const [state, setState] = useState<State>('loading');
  const [layers, setLayers] = useState(0);
  const [attempt, setAttempt] = useState(0);
  // The chosen space, for the reference it was chosen on (a new reference starts on Model).
  const [chosen, setChosen] = useState<{ referenceId: string | null; space: number }>({
    referenceId: null,
    space: 0,
  });
  const space = chosen.referenceId === referenceId ? chosen.space : 0;
  const [choices, setChoices] = useState<LayoutChoice[]>([]);

  // The drawing: the newest ready reference (the list is newest first).
  useEffect(() => {
    if (referenceId === null) return;
    let live = true;
    const pool = createReferencePool();
    void (async () => {
      try {
        const files = await source.files(referenceId, space);
        if (!live) return;
        setChoices(files.spaces ?? []);
        plan.setModelHidden(space !== 0);
        const n = await loadReference({
          files,
          plan,
          status,
          run: (input) => pool.run<ReferenceLayerGeometry>(REFERENCE_LAYER_JOB, input),
          keyOf: (file) => source.key(referenceId, file),
          live: () => live,
        });
        if (!live) return;
        setLayers(n);
        setState('ready');
        source.stored?.();
      } catch {
        if (!live) return;
        plan.setReference(null);
        plan.setModelHidden(false);
        status.set(null);
        setState('failed');
      }
    })();
    return () => {
      live = false;
      pool.dispose();
      plan.setReference(null);
      plan.setModelHidden(false);
      status.set(null);
    };
  }, [referenceId, space, source, plan, status, attempt]);

  // A conversion still running: its end reads the list again.
  const jobIds = listing.converting.map((j) => j.jobId).join(',');
  useEffect(() => {
    if (jobIds === '' || !onConverted) return;
    const channel = getRealtimeHub().project(projectId);
    let ended = false;
    const stops = jobIds.split(',').map((jobId) =>
      watchJob({
        channel,
        jobId,
        fetchJob,
        onChange: (u) => {
          if (!ended && (u.status === 'done' || u.status === 'failed')) {
            ended = true;
            onConverted();
          }
        },
      }),
    );
    return () => {
      for (const stop of stops) stop();
      channel.release();
    };
  }, [jobIds, projectId, onConverted]);

  useEffect(() => {
    if (!devHooks) return;
    const w = window as unknown as DevWindow;
    w.__ezdraftReference = { stats: () => plan.referenceStats() };
    return () => {
      delete w.__ezdraftReference;
    };
  }, [devHooks, plan]);

  return (
    <>
      <span
        hidden
        data-testid="reference-drawing"
        data-reference-state={referenceId === null ? 'converting' : state}
        data-reference-layers={layers}
        data-reference-space={space}
        data-chunk-mark={REFERENCE_CHUNK_MARK}
      />
      {/* EZD-902: the read-only notice after a Select click on reference geometry only. */}
      <ReadOnlyNotice plan={plan} />
      {referenceId !== null ? (
        <LayoutSelect
          choices={choices}
          space={space}
          onChange={(next) => {
            setState('loading');
            setChosen({ referenceId, space: next });
          }}
        />
      ) : null}
      {state === 'failed' && referenceId !== null ? (
        <div data-testid="reference-failed-banner">
          <InlineError
            message="office.reference.failed"
            onRetry={() => {
              setState('loading');
              setAttempt((a) => a + 1);
            }}
          />
        </div>
      ) : null}
    </>
  );
}
