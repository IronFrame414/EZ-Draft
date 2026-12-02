'use client';
// EZD-901b (S11 Canvas; 11 rules 5, 7; AC-EZD-901b-1, AC-EZD-901b-2; vault/build/assumptions/EZD-901b.md Settled
// "Loading and the worker"): once the plan is up the editor reads the project's references; only when one is ready
// or converting does the reference lazy module (the worker pool, the job watch, the drawing) load and do its part.
// A project with no reference loads nothing more (11 Budgets editor download). This file stays small: one read, one
// tiny status store the status bar reads.
// EZD-902 (S03 "Overlay: Architect DXF"; vault/build/assumptions/EZD-902.md Settled "S03 Overlay row"): while a
// ready reference is drawn, the left panel's Overlays section shows its Architect DXF row (`layers.setReference`).
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { ReferenceListing } from '../../lazy/reference';
import type { LayerSetting } from '../layers/layer-setting';
import type { PlanController } from './controller';

// The module brings its own messages (screen "reference"), so a page without a reference sends none of them.
export const referenceModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/reference.messages'),
    import('../../lazy/reference'),
  ),
);

/** The unit names the conversion writes (reference_drawing.units). */
export const REFERENCE_UNITS = [
  'inches',
  'feet',
  'millimeters',
  'centimeters',
  'meters',
  'unitless',
] as const;

export type ReferenceStatus = { units: string; loading: { n: number; m: number } | null } | null;
export type ReferenceStatusStore = {
  get(): ReferenceStatus;
  set(next: ReferenceStatus): void;
  subscribe(listener: () => void): () => void;
};

export function createReferenceStatus(): ReferenceStatusStore {
  let value: ReferenceStatus = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// The server answers only what its own read returned, so the editor checks the shape alone (no schema library in
// the editor's download).
function listingOf(body: unknown): ReferenceListing | null {
  const b = body as { references?: unknown; converting?: unknown } | null;
  if (!b || !Array.isArray(b.references) || !Array.isArray(b.converting)) return null;
  const references = b.references.flatMap((r: { id?: unknown; status?: unknown }) =>
    typeof r?.id === 'string' && (r.status === 'ready' || r.status === 'failed')
      ? [{ id: r.id, status: r.status as 'ready' | 'failed' }]
      : [],
  );
  const converting = b.converting.flatMap((j: { jobId?: unknown }) =>
    typeof j?.jobId === 'string' ? [{ jobId: j.jobId }] : [],
  );
  return { references, converting };
}

async function readListing(projectId: string): Promise<ReferenceListing | null> {
  const res = await fetch(`/api/projects/${projectId}/references`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status !== 200) return null;
  return listingOf(await res.json());
}

/** Whether the listing has anything to draw or watch; only then is the reference module loaded. */
export function needsReferenceModule(l: ReferenceListing | null): boolean {
  return l !== null && (l.references.some((r) => r.status === 'ready') || l.converting.length > 0);
}

// The reference's test hook goes up with the plan's (`__ezdraftPlan`, put up only where the page turns dev hooks on).
const planHookUp = () => typeof window !== 'undefined' && '__ezdraftPlan' in window;

export function useReferenceDrawing(o: {
  projectId: string;
  plan: Pick<
    PlanController,
    | 'setReference'
    | 'addReferenceLayer'
    | 'referenceStats'
    | 'setModelHidden'
    | 'referenceNotice'
    | 'subscribeReferenceNotice'
  > | null;
  layers?: Pick<LayerSetting, 'setReference'> | null;
}): { part: ReactElement | null; status: ReferenceStatusStore; statusItems: ReactElement | null } {
  const { projectId, plan } = o;
  const status = useMemo(() => createReferenceStatus(), []);
  const [listing, setListing] = useState<ReferenceListing | null>(null);
  const [reads, setReads] = useState(0);
  const [mod, setMod] = useState(() => referenceModule.peek());
  const refresh = useCallback(() => setReads((n) => n + 1), []);

  useEffect(() => {
    if (plan === null) return;
    let live = true;
    readListing(projectId).then(
      (found) => {
        if (live) setListing(found);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [projectId, plan, reads]);

  const needed = needsReferenceModule(listing);
  // EZD-902: the Architect DXF overlay row, while a ready reference is drawn and the reference module (which brings
  // the row's words) is in.
  const drawn =
    plan !== null && listing !== null && listing.references.some((r) => r.status === 'ready') && !!mod;
  const layers = o.layers ?? null;
  useEffect(() => {
    if (layers === null) return;
    layers.setReference(drawn);
    return () => layers.setReference(false);
  }, [layers, drawn]);
  useEffect(() => {
    if (!needed || mod) return;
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
  }, [needed, mod]);

  const part =
    plan !== null && listing !== null && needed && mod ? (
      <mod.ReferencePart
        projectId={projectId}
        listing={listing}
        plan={plan}
        status={status}
        devHooks={planHookUp()}
        onConverted={refresh}
      />
    ) : null;
  // The status bar's Units and loading items, once the module (and its messages) are in.
  const statusItems = mod ? <mod.ReferenceStatusItems status={status} /> : null;
  return { part, status, statusItems };
}
