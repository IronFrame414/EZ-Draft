'use client';
// EZD-1405 (S17 Tab: 3D "Full 3D view with orbit; measure between two points" / "One finger orbit, two-finger pan,
// pinch zoom"; board S17c3DPhone; vault/build/assumptions/EZD-1405.md Settled "3D tab contents"): the 3D tab. The
// phone 3D viewer (EZD-1013, lazy/phone-3d, loaded with import() the first time the tab shows) in its field mode,
// this panel itself loading on the 3D tab's first tap (LazyPart.tsx),
// drawing the issue's objects read only: the room chips aim it, a tapped object opens its card (no price), and a
// measurement shows with a delete. A pack stored on this phone before EZD-1405 has no drawing and says so.
import { useMemo, type ReactElement } from 'react';
import { InlineError } from '../components/states/InlineError';
import { Skeleton } from '../components/states/Skeleton';
import { lazyModule, type LazyModule } from '../lib/lazy/lazy-module';
import { useT } from '../lib/messages';
import type { ObjectValue } from '../lib/outbox/model-api';
import { ALL_ROOMS } from './pack-view';
import type { FieldPackModel } from './types';
import { useLazy } from './use-lazy';
import styles from './PlanPanel.module.css';

export type Phone3dModule = typeof import('../lazy/phone-3d');

// The viewer's own words (field.phone3d.*) and its view cube and Home labels (office.scene3d.*, English only) come
// with the field page's messages (app/(field)/projects/[id]/field/page.tsx), so the code loads alone.
const phone3dModule: LazyModule<Phone3dModule> = lazyModule(() => import('../lazy/phone-3d'));

type Box = { minX: number; minY: number; maxX: number; maxY: number };

// A room's outline box and floor, from its stored boundary.
function roomBoxes(model: FieldPackModel): { id: string; name: string; box: Box; level: string }[] {
  const out: { id: string; name: string; box: Box; level: string }[] = [];
  for (const o of model.objects) {
    if (o.type !== 'room') continue;
    const d = o.data as {
      geometry?: { boundary?: { x: number; y: number }[] };
      level?: string;
      attributes?: { name?: string };
    };
    const pts = d.geometry?.boundary ?? [];
    if (pts.length === 0) continue;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    out.push({
      id: o.id,
      name: d.attributes?.name ?? '',
      box: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
      level: d.level ?? '',
    });
  }
  return out;
}

export function View3dPanel({
  projectId,
  title,
  model,
  room,
  onPlan,
  module = phone3dModule,
}: {
  projectId: string;
  title: string;
  model: FieldPackModel | undefined;
  room: string;
  onPlan: () => void;
  // Tests give the module; the app loads it.
  module?: LazyModule<Phone3dModule>;
}): ReactElement {
  const t = useT();
  const { mod, failed, retry } = useLazy(module);
  // The issue's objects as a store that never changes (the field pack is read only).
  const controllers = useMemo(() => {
    const objects = new Map<string, ObjectValue>();
    for (const o of model?.objects ?? [])
      objects.set(o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> });
    const state = { objects };
    return {
      routed: { getState: () => state, subscribe: () => () => {} },
      phase: null,
      floors: undefined,
    };
  }, [model]);
  const rooms = useMemo(() => (model === undefined ? [] : roomBoxes(model)), [model]);
  const finishNames = model?.finishNames;
  const field = useMemo(() => {
    if (mod === undefined) return undefined;
    const typeName = (type: string) => type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
    return {
      room: room === ALL_ROOMS ? null : room,
      roomCenter: (id: string) => {
        const r = rooms.find((x) => x.id === id);
        return r === undefined ? null : { x: (r.box.minX + r.box.maxX) / 2, y: (r.box.minY + r.box.maxY) / 2 };
      },
      card: (id: string) =>
        mod.objectCard(id, controllers.routed.getState().objects, rooms, finishNames ?? {}, typeName),
      onPlan,
    };
  }, [mod, room, rooms, controllers, finishNames, onPlan]);
  if (model === undefined) {
    return (
      <div className={styles.panel} data-testid="view3d-panel" data-state="no-drawing">
        <p className={styles.note}>{t('field.plan.no_drawing')}</p>
      </div>
    );
  }
  return (
    <div className={styles.panel} data-testid="view3d-panel" data-state={mod === undefined ? 'loading' : 'ready'}>
      {failed ? (
        <div className={styles.note}>
          <InlineError message="field.phone3d.load_failed" onRetry={retry} />
        </div>
      ) : mod === undefined || field === undefined ? (
        <div className={styles.loading} aria-busy="true">
          <Skeleton height="560px" radius="md" />
        </div>
      ) : (
        <mod.PhoneViewer3d
          controllers={controllers}
          projectId={projectId}
          title={title}
          onClose={onPlan}
          field={field}
        />
      )}
    </div>
  );
}
