'use client';
// EZD-207c Build step 6 (vault/plans/EZD-207c.md D-Page client): the plan canvas on EZD-236's benchmark model,
// generated in the browser, with no database and no save.
// EZD-901b (AC-EZD-901b-3): with `reference`, the 150,000-entity benchmark reference DXF under it, through the same
// lazy reference module the editor loads, its files from the dev route (no database).
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { lazyModule } from '../../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../../lib/messages/screen-messages';
import { referenceCacheKey } from '../../../lib/reference/reference-cache';
import { createReferenceStatus } from '../../../editor/plan/ReferenceDrawing';
import type { ReferenceFilesBody, ReferenceSource } from '../../../lazy/reference';
import { DeviceLayout } from '../../../components/device/DeviceLayout';
import { EditorPhoneNotice } from '../../../components/phone/EditorPhoneNotice';
import { EditorFrame } from '../../../components/shell/EditorFrame';
import { HeaderCard } from '../../../components/shell/HeaderCard';
import { StatusBar } from '../../../components/shell/StatusBar';
import { createModelStore } from '../../../editor/model/model-store';
import {
  createPlanController,
  type PlanCanvasHandle,
  type PlanController,
  type PlanStats,
} from '../../../editor/plan/controller';
import { createGlyphAtlas } from '../../../editor/plan/glyph-atlas-canvas';
import { PlanCanvas, PlanInputSurface } from '../../../editor/plan/PlanCanvas';
import { createPlanRoot, webglContextsCreated } from '../../../editor/plan/render-root';
import { benchmarkObjects } from './benchmark-objects';

const referenceModule = lazyModule(() =>
  withScreenMessages(
    import('../../../lib/messages/screens/reference.messages'),
    import('../../../lazy/reference'),
  ),
);
const BENCHMARK_REFERENCE = 'benchmark';
const BENCHMARK_LISTING = {
  references: [{ id: BENCHMARK_REFERENCE, status: 'ready' as const }],
  converting: [],
};

const benchmarkSource: ReferenceSource = {
  async files() {
    const res = await fetch('/dev/benchmark-plan/reference/files.json', { cache: 'no-store' });
    if (res.status !== 200) throw new Error('reference.files_failed');
    return ((await res.json()) as { reference: ReferenceFilesBody }).reference;
  },
  key: (referenceId, file) =>
    referenceCacheKey(location.origin, BENCHMARK_REFERENCE, referenceId, file),
};

export function BenchmarkPlan(props: { reference?: boolean }): ReactElement {
  const [plan, setPlan] = useState<PlanController | null>(null);
  const [mod, setMod] = useState(() => referenceModule.peek());
  const status = useMemo(() => createReferenceStatus(), []);
  const withReference = props.reference === true;

  useEffect(() => {
    if (!withReference || mod) return;
    let live = true;
    referenceModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [withReference, mod]);
  const [failed, setFailed] = useState(false);
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const objects = benchmarkObjects();
    const store = createModelStore({ objects });
    const controller = createPlanController(
      { store },
      { createRoot: createPlanRoot, createAtlas: createGlyphAtlas },
    );
    const w = window as unknown as {
      __ezdraftPlan?: { handle: PlanCanvasHandle; stats(): PlanStats & { contexts: number } };
    };
    w.__ezdraftPlan = {
      handle: controller.handle,
      stats: () => ({ ...controller.stats(), contexts: webglContextsCreated() }),
    };
    // State is set from a microtask, not in the effect body (react-hooks/set-state-in-effect; as ProjectEditor does).
    let live = true;
    void Promise.resolve().then(() => {
      if (!live) return;
      setPlan(controller);
      setCount(objects.size);
    });
    return () => {
      live = false;
      delete w.__ezdraftPlan;
      controller.dispose();
    };
  }, []);

  return (
    <>
      {count !== null ? <span hidden data-benchmark-objects={count} /> : null}
      {withReference && plan && mod ? (
        <mod.ReferencePart
          projectId={BENCHMARK_REFERENCE}
          listing={BENCHMARK_LISTING}
          plan={plan}
          status={status}
          devHooks
          source={benchmarkSource}
        />
      ) : null}
      <DeviceLayout
        full={
          <EditorFrame
            header={<HeaderCard />}
            rail={null}
            backdrop={
              plan && !failed ? <PlanCanvas controller={plan} onFailed={() => setFailed(true)} /> : undefined
            }
            canvas={plan && !failed ? <PlanInputSurface controller={plan} /> : null}
            statusBar={<StatusBar />}
          />
        }
        phone={<EditorPhoneNotice />}
      />
    </>
  );
}
