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
// EZD-904 (S11 Controls, left panel; AC-EZD-904-1, -2; vault/build/assumptions/EZD-904.md Settled "View state",
// "Default colour and recolor"): with the reference mode's view state (`view`), the files' layers fill it, the drawing
// follows it (each layer's eye, colour and snap, the opacity, the EZ model eye), and a layer shown that was not loaded
// (hidden in the file) is loaded then through the same worker pool. Every layer draws at its readable shade. Nothing
// is written back: the view state is the device session's.
// EZD-903 (S11 Decisions 2; AC-EZD-903-1; vault/build/assumptions/EZD-903.md Settled "What two-point align is",
// "Floor"): the files carry the reference's alignment and floor; model space is drawn, snapped and hit where the
// alignment puts it (a layout is drawn as drawn), and only on its floor. The Files tab's saves come back through the
// view state.
// EZD-922a (S11 States "Empty", "Error"; vault/build/assumptions/EZD-922a.md Settled "Empty and error"): in reference
// mode (`open`) with no ready reference, the part also shows the canvas card (ReferenceEmpty.tsx): the upload prompt,
// "Couldn't read {name}." with Upload again, or the conversion running; Upload DXF with Upload references
// (`canUpload`). A queued upload reads the list again (`onConverted`). The editor renders the part in the mode even with
// nothing to draw, so the card loads with the module, on first use.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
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
import { ReferenceEmpty } from './ReferenceEmpty';
import {
  layersToLoad,
  loadReference,
  loadReferenceLayer,
  partsOf,
  type ReferenceFilesBody,
} from './load-reference';
import { alignmentOf, placementOf } from './alignment';
import { drawnLayerColor } from './reference-color';
import type { ReferenceView } from './reference-view';

/** Marks the reference chunk, so a test can tell it among the page's scripts (AC-EZD-901b-2). */
export const REFERENCE_CHUNK_MARK = 'ezd-reference-chunk';

export type ReferenceListing = {
  // EZD-908: isCurrent false for a version that is not the reference's current one (absent: current).
  // EZD-909b: referenceId groups a reference's versions (absent: the row's own id).
  // EZD-922a: the uploaded file's name (for "Couldn't read {name}.") and the entities not drawn, by DXF type.
  references: Array<{
    id: string;
    status: 'ready' | 'failed';
    isCurrent?: boolean;
    referenceId?: string;
    fileName?: string | null;
    notRead?: Record<string, number>;
  }>;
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
      const res = await fetch(
        `/api/projects/${projectId}/references/${referenceId}/files${query}`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
        },
      );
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

type DevWindow = {
  __ezdraftReference?: {
    stats(): ReturnType<PlanController['referenceStats']>;
    // EZD-904: what one layer draws now (its draw calls, colour and the opacity).
    layer(name: string): ReturnType<PlanController['referenceLayerDrawn']>;
  };
};

export type ReferencePartPlan = Pick<
  PlanController,
  | 'setReference'
  | 'addReferenceLayer'
  | 'referenceStats'
  | 'setModelHidden'
  | 'referenceNotice'
  | 'subscribeReferenceNotice'
  | 'setModelEye'
  | 'setReferenceLayerShown'
  | 'setReferenceLayerColor'
  | 'setReferenceLayerSnap'
  | 'setReferenceOpacity'
  | 'referenceLayerDrawn'
  | 'setReferencePlacement'
  | 'setReferenceFloor'
>;

export type ReferencePartProps = {
  projectId: string;
  listing: ReferenceListing;
  plan: ReferencePartPlan;
  status: ReferenceStatusStore;
  // EZD-904: the reference mode's view state; without it the file's layers and colours.
  view?: ReferenceView;
  devHooks: boolean;
  onConverted?: () => void;
  source?: ReferenceSource;
  // EZD-907: the drawn file's inches per drawing unit, for the markup store (markup is saved in the DXF's units).
  onUnits?: (inchesPerUnit: number) => void;
  // EZD-922a: reference mode is on; the viewer holds Upload references.
  open?: boolean;
  canUpload?: boolean | undefined;
};

type State = 'loading' | 'ready' | 'failed';

export function ReferencePart(props: ReferencePartProps): ReactElement {
  const { projectId, listing, plan, status, devHooks, onConverted } = props;
  const source = useMemo(() => props.source ?? routeSource(projectId), [props.source, projectId]);
  // EZD-908: the newest ready current version; a newer version waiting for Keep or Accept is not drawn.
  const referenceId =
    listing.references.find((r) => r.status === 'ready' && r.isCurrent !== false)?.id ?? null;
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
  const view = props.view;
  // EZD-904: the files drawn now, their pool, the layers loaded or loading, and what was last applied to the plan.
  const drawnRef = useRef<{
    files: ReferenceFilesBody;
    pool: WorkerPool;
    loaded: Set<string>;
    live: () => boolean;
  } | null>(null);
  const appliedRef = useRef<Map<string, string>>(new Map());
  const colorOf = (l: { name: string; color: string }) =>
    drawnLayerColor(l.color, view?.get().layers.find((v) => v.name === l.name)?.recolor ?? null);

  // The drawing: the newest ready current reference (the list is current first, then newest first).
  useEffect(() => {
    if (referenceId === null) return;
    let live = true;
    const pool = createReferencePool();
    void (async () => {
      try {
        const files = await source.files(referenceId, space);
        if (!live) return;
        setChoices(files.spaces ?? []);
        props.onUnits?.(files.units.inchesPerUnit);
        plan.setModelHidden(space !== 0);
        const shown = (name: string) =>
          view ? view.get().layers.find((l) => l.name === name)?.visible === true : true;
        view?.setFiles(referenceId, files.fileName ?? null, files.layers, {
          revLabel: files.revLabel ?? null,
          receivedAt: files.receivedAt ?? null,
        });
        // The layers loading now count as loaded, so a view change does not load them twice.
        const loaded = new Set(layersToLoad(files, view ? shown : undefined).map((l) => l.name));
        drawnRef.current = { files, pool, loaded, live: () => live };
        appliedRef.current = new Map();
        // EZD-903: the saved alignment and floor; with the view they are applied from it (below).
        const alignment = alignmentOf(files.alignment);
        const floorId = typeof files.floorId === 'string' ? files.floorId : null;
        if (view) view.setAlignment(alignment, floorId);
        else {
          plan.setReferencePlacement(space === 0 ? placementOf(alignment) : null);
          plan.setReferenceFloor(floorId);
        }
        const n = await loadReference({
          files,
          plan,
          status,
          run: (input) => pool.run<ReferenceLayerGeometry>(REFERENCE_LAYER_JOB, input),
          keyOf: (file) => source.key(referenceId, file),
          live: () => live,
          ...(view ? { shown } : {}),
          colorOf,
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
      drawnRef.current = null;
      pool.dispose();
      plan.setReference(null);
      plan.setModelHidden(false);
      plan.setReferencePlacement(null);
      plan.setReferenceFloor(null);
      status.set(null);
    };
    // `colorOf` reads the view when called; the drawing restarts only for a new reference, space or retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referenceId, space, source, plan, status, attempt, view]);

  // EZD-904: the view state applied to the drawing on every change; a shown layer not loaded is loaded now.
  useEffect(() => {
    if (!view || referenceId === null) return;
    const apply = () => {
      const s = view.get();
      const applied = appliedRef.current;
      const once = (key: string, value: string, run: () => void) => {
        if (applied.get(key) === value) return;
        applied.set(key, value);
        run();
      };
      once('model', String(s.modelEye), () => plan.setModelEye(s.modelEye));
      once('opacity', String(s.opacity), () => plan.setReferenceOpacity(s.opacity / 100));
      // EZD-903: model space only is aligned; a layout is drawn as drawn.
      const placed = (drawnRef.current?.files.space ?? 0) === 0 ? s.alignment : null;
      once('placement', JSON.stringify(placed), () =>
        plan.setReferencePlacement(placementOf(placed)),
      );
      once('floor', s.floorId ?? '', () => plan.setReferenceFloor(s.floorId));
      for (const l of s.layers) {
        once(`eye:${l.name}`, String(l.visible), () =>
          plan.setReferenceLayerShown(l.name, l.visible),
        );
        once(`snap:${l.name}`, String(l.snap), () => plan.setReferenceLayerSnap(l.name, l.snap));
        once(`color:${l.name}`, l.recolor ?? '', () =>
          plan.setReferenceLayerColor(l.name, drawnLayerColor(l.fileColor, l.recolor)),
        );
      }
      const drawn = drawnRef.current;
      if (drawn === null) return;
      for (const l of s.layers) {
        if (!l.visible || drawn.loaded.has(l.name)) continue;
        const fileLayer = drawn.files.layers.find((f) => f.name === l.name);
        if (fileLayer === undefined || partsOf(fileLayer).length === 0) continue;
        drawn.loaded.add(l.name);
        loadReferenceLayer({
          files: drawn.files,
          layer: fileLayer,
          plan,
          run: (input) => drawn.pool.run<ReferenceLayerGeometry>(REFERENCE_LAYER_JOB, input),
          keyOf: (file) => source.key(referenceId, file),
          colorOf,
          live: drawn.live,
        }).catch(() => {
          // Not drawn: the next time it is shown it is tried again.
          drawn.loaded.delete(l.name);
        });
      }
    };
    apply();
    const off = view.subscribe(apply);
    return () => {
      off();
      plan.setModelEye(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, plan, referenceId, source]);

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
    w.__ezdraftReference = {
      stats: () => plan.referenceStats(),
      layer: (name) => plan.referenceLayerDrawn(name),
    };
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
      {props.open && !listing.references.some((r) => r.status === 'ready') ? (
        <ReferenceEmpty
          projectId={projectId}
          listing={listing}
          canUpload={props.canUpload === true}
          onQueued={onConverted ?? (() => {})}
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
