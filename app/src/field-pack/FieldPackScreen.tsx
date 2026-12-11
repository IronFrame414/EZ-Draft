'use client';
// EZD-1404 (S17 States "First load: downloads and caches the pack; offline icon shows progress"; "Offline: fully
// usable after first load"; "Error: ... failure with Retry"; AC-EZD-1404-2 "With the network off the seeded pack
// opens"): loads /api/projects/<id>/field-pack through the project cache (lib/pwa/project-cache.ts), which stores
// the answer on this phone and answers from that copy with no network; the service worker keeps the page itself
// (sw-rules.mjs warmPageCopy). The offline icon reads that cache and this project's queued field actions.
// EZD-1409 (S17 Task row; States "Offline: tasks, photos ... queue as offline_change and sync on reconnect"): a task
// check and a task photo are queued field actions (EZD-1402); the tasks show them at once (tasks-view.ts overlay),
// including the ones still queued from before a reload. After each send the stored pack is read again while online,
// so a reload with no network shows the synced state. Edit text is online only (PATCH field-tasks/<task>).
// EZD-2002 (AC-EZD-2002-1): on a slow connection or a server error the stored pack answers (project-cache.ts); a
// pack that lands after that is shown in its place.
// EZD-2025 (audit 2026-11-27 A5, A6; Q-0903; AC-EZD-2025-3, -4): a task shows ticked only after its check is stored
// on the phone (a failed store answers 'failed' and the row says so). Checks the office refused for good are read from
// the queue (on open and after each send): they show unticked with "Not saved to the office. Retry", and Retry puts
// the check back in the queue and sends it. When the field sender cannot start, the Tasks tab says why its controls
// are missing (only to a member who holds one), and the start is tried again when the network comes back.
// EZD-1410 (S17 Photo pin; AC-EZD-1410-1 "A pin placed offline syncs with its photo"): this project's photo pins still
// on the phone are read from the queue (on open and after each change) and drawn with the pack's; Retry on one sends
// it now (a refused one is put back in the queue first). Once its action is recorded the stored pack carries the pin.
// EZD-1412 (S17 States "Revision conflict on reconnect"): every action queued here names the pack's version; actions
// the office flagged as made on an older version are read from the queue (on open and after each send) and listed in
// the stale-actions sheet, loaded only when there is one, with Resend (against the newest version, its ops re-read on
// the pack shown) and Discard per item. Close hides the sheet until another action is flagged.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useFieldSender, useOutboxActor } from '../components/outbox/OutboxDrain';
import { PhoneFrame } from '../components/phone/PhoneFrame';
import { Skeleton } from '../components/states/Skeleton';
import { AsyncView } from '../components/states/AsyncView';
import { OfflineStatusIcon } from '../components/phone/OfflineStatusIcon';
import { useOnline } from '../lib/network';
import type { Language } from '../lib/messages/types';
import { createFieldQueue } from '../lib/outbox/field-queue';
import { createFieldPackCache } from '../lib/pwa/project-cache-field';
import type { FieldAction } from '../lib/outbox/field-action';
import type { FieldPackView as PackData, SendCan } from './types';
import { FieldPackView } from './FieldPackView';
import { cameOnline, newerPack } from './pack-refresh';
import { shownChecks, type TaskOverlay } from './tasks-view';
import { localPins, type PlanPin } from './photo-pins';
import type { TaskDeps } from './task-actions';
import { LazyPart } from './LazyPart';
import { staleActions, withBase } from './stale-actions';
import { lazyModule } from '../lib/lazy/lazy-module';

// EZD-1412: the sheet loads only when this phone holds a flagged action (CLAUDE.md rule 11).
const staleSheetModule = lazyModule(() => import('./StaleActionsSheet'));

const taskIdOf = (ops: Record<string, unknown>): string | null =>
  typeof ops.taskId === 'string' ? ops.taskId : null;

export function FieldPackScreen({
  projectId,
  language,
  canPhoto,
  canCheck = false,
  canEdit = false,
  sendCan,
  userName = null,
}: {
  projectId: string;
  language: Language;
  canPhoto: boolean;
  canCheck?: boolean;
  canEdit?: boolean;
  // EZD-1407: Send measurement (Send field measurement) and Flag conflict (Flag conflict) on the Measure sheet.
  sendCan?: SendCan;
  // Shown as who checked a task checked on this phone.
  userName?: string | null;
}): ReactElement {
  const cache = useMemo(() => createFieldPackCache(), [projectId]);
  const actor = useOutboxActor();
  const sender = useFieldSender();
  const rawSync = sender.sync;
  const online = useOnline();
  const [checked, setChecked] = useState<ReadonlyMap<string, number>>(new Map());
  const [photos, setPhotos] = useState<ReadonlyMap<string, number>>(new Map());
  const [edited, setEdited] = useState<TaskOverlay['edited']>(new Map());
  // EZD-2002: the pack that landed after the stored pack answered.
  const [fresh, setFresh] = useState<PackData | null>(null);
  // EZD-2025: task id → this project's task check the office refused for good (kept on the phone).
  const [refused, setRefused] = useState<ReadonlyMap<string, FieldAction>>(new Map());
  // EZD-1410: this project's photo pins still on the phone.
  const [pins, setPins] = useState<readonly PlanPin[]>([]);
  // EZD-1412: this project's actions flagged as made on an older version, and whether the sheet was closed.
  const [stale, setStale] = useState<readonly FieldAction[]>([]);
  const [staleClosed, setStaleClosed] = useState(false);
  const staleIds = useRef<ReadonlySet<string>>(new Set());

  const packUrl = `/api/projects/${projectId}/field-pack`;
  // EZD-2028: fetch is looked up on each read, so the pack read goes through the version check the root layout
  // installs (version-fetch.ts) even when this screen renders first; a newer build then shows the reload notice.
  const fetchPack = useMemo(() => cache.wrap((...a) => globalThis.fetch(...a)), [cache]);

  // EZD-1421: the pack on screen, so a reconnect can tell a newer issue.
  const shown = useRef<PackData | null>(null);
  // EZD-1412: every action queued from this screen names the version of the pack shown.
  const sync = useMemo(
    () =>
      rawSync === null
        ? null
        : withBase(rawSync, () => shown.current?.pack?.modelVersionId ?? null),
    [rawSync],
  );
  const load = useCallback(
    async (signal: AbortSignal): Promise<PackData> => {
      const res = await fetchPack(packUrl, { signal, credentials: 'same-origin' });
      if (!res.ok) throw new Error(`field pack ${res.status}`);
      const body = (await res.json()) as PackData;
      shown.current = body;
      return body;
    },
    [fetchPack, packUrl],
  );

  // EZD-1421 (07 field_pack.issued "phones refresh the cached pack"): back online, read the pack again and show a
  // newer issue.
  const wasOnline = useRef(online);
  useEffect(() => {
    const back = cameOnline(wasOnline.current, online);
    wasOnline.current = online;
    if (!back) return;
    const ctl = new AbortController();
    void newerPack(fetchPack, packUrl, shown.current, ctl.signal).then((next) => {
      if (next === null || ctl.signal.aborted) return;
      shown.current = next;
      setFresh(next);
    });
    return () => ctl.abort();
  }, [online, fetchPack, packUrl]);

  useEffect(
    () =>
      cache.fresh((href, body) => {
        if (new URL(href).pathname !== packUrl) return;
        shown.current = body as PackData;
        setFresh(body as PackData);
      }),
    [cache, packUrl],
  );

  const queued = useCallback(async () => {
    if (actor === null) return [];
    const queue = createFieldQueue(actor);
    try {
      return (await queue.list()).filter((a) => a.state === 'queued');
    } finally {
      queue.close();
    }
  }, [actor]);

  // The checks and photos still queued on this phone (from before a reload).
  useEffect(() => {
    let live = true;
    void queued().then((actions) => {
      if (!live) return;
      const c = new Map<string, number>();
      const p = new Map<string, number>();
      for (const a of actions) {
        const task = taskIdOf(a.ops);
        if (a.projectId !== projectId || task === null) continue;
        if (a.kind === 'task_check') c.set(task, a.queuedAt);
        if (a.kind === 'task_photo') p.set(task, (p.get(task) ?? 0) + 1);
      }
      setChecked((old) => new Map([...c, ...old]));
      setPhotos((old) => {
        const next = new Map(p);
        for (const [k, n] of old) next.set(k, (next.get(k) ?? 0) + n);
        return next;
      });
    }, () => {});
    return () => {
      live = false;
    };
  }, [queued, projectId]);

  // EZD-2025: this project's refused task checks, read from the queue. EZD-1410: and its photo pins; true when a pin
  // that was on the phone has left the queue (it was sent), so the pack is shown again with it.
  const pinIds = useRef<ReadonlySet<string>>(new Set());
  const readRefused = useCallback(async (): Promise<boolean> => {
    if (actor === null) return false;
    const queue = createFieldQueue(actor);
    let sent = false;
    try {
      const next = new Map<string, FieldAction>();
      const all = await queue.list();
      const mine = localPins(all, projectId);
      const now = new Set(mine.map((p) => p.key));
      sent = [...pinIds.current].some((id) => !now.has(id));
      pinIds.current = now;
      setPins(mine);
      for (const a of all) {
        const task = taskIdOf(a.ops);
        if (a.state === 'refused' && a.kind === 'task_check' && a.projectId === projectId && task !== null) {
          next.set(task, a);
        }
      }
      setRefused(next);
      const flagged = staleActions(all, projectId);
      if (flagged.some((a) => !staleIds.current.has(a.id))) setStaleClosed(false);
      staleIds.current = new Set(flagged.map((a) => a.id));
      setStale(flagged);
    } catch {
      /* the device database could not be read: the lines stay as they are */
    } finally {
      queue.close();
    }
    return sent;
  }, [actor, projectId]);

  useEffect(() => {
    queueMicrotask(() => void readRefused());
  }, [readRefused]);

  // After a send, store the pack again while online, so the stored copy carries the synced tasks. EZD-2025: and read
  // the refused checks again. EZD-1410: when a photo pin was sent, show that pack, which carries the pin.
  useEffect(() => {
    if (sync === null) return;
    return sync.subscribe(() => {
      const pinSent = readRefused();
      if (globalThis.navigator?.onLine === false) return;
      void fetchPack(packUrl, { credentials: 'same-origin' })
        .then(async (res) => {
          if (!(await pinSent) || !res.ok) return;
          const body = (await res.json()) as PackData;
          shown.current = body;
          setFresh(body);
        })
        .catch(() => {});
    });
  }, [sync, fetchPack, packUrl, readRefused]);

  // EZD-1405: what the Tasks tab's controls work with. The controls themselves (task-actions.ts) load with the tab
  // (LazyPart.tsx), not with the page.
  const taskDeps = useMemo<TaskDeps | null>(
    () =>
      sync === null
        ? null
        : {
            sync,
            actor,
            canCheck,
            canEdit,
            online,
            projectId,
            refused,
            setRefused,
            setChecked,
            setPhotos,
            setEdited,
            storePack: () => void fetchPack(packUrl, { credentials: 'same-origin' }).catch(() => {}),
          },
    [sync, canCheck, canEdit, online, projectId, fetchPack, packUrl, refused, actor],
  );

  // EZD-1410: Retry on a pin still on the phone.
  const retryPin = useCallback(
    (pin: PlanPin) => {
      if (sync === null || actor === null || pin.source.kind !== 'local') return;
      const changeId = pin.source.changeId;
      const refusedPin = pin.source.state === 'refused';
      void (async () => {
        if (refusedPin) {
          const queue = createFieldQueue(actor);
          try {
            await queue.requeue({ projectId, id: changeId });
          } finally {
            queue.close();
          }
        }
        await sync.drain();
      })().catch(() => {});
    },
    [sync, actor, projectId],
  );

  // EZD-1412: Resend and Discard on one flagged action.
  const resend = useCallback(
    async (a: FieldAction, ops: Record<string, unknown>) => {
      if (sync === null) throw new Error('no_sender');
      await sync.resend(a, ops);
    },
    [sync],
  );
  const discard = useCallback(
    async (a: FieldAction): Promise<'done' | 'failed'> =>
      sync === null ? 'failed' : sync.discard(a),
    [sync],
  );

  const overlay = useMemo<TaskOverlay>(
    () => ({ checked: shownChecks(checked, new Set(refused.keys())), photos, edited, me: userName }),
    [checked, refused, photos, edited, userName],
  );
  // AC-EZD-2025-4: say why the controls are missing only to a member who holds one (S17 "No permission for an
  // action: that control is hidden").
  const senderFailed = sender.state === 'failed' && (canCheck || canPhoto || canEdit);

  return (
    <AsyncView
      load={load}
      skeleton={
        <PhoneFrame>
          <Skeleton height="44px" />
        </PhoneFrame>
      }
      errorMessage="field.pack.load_failed"
    >
      {(data) => (
        <>
          <FieldPackView
            data={fresh ?? data}
            projectId={projectId}
            language={language}
            canPhoto={canPhoto}
            sendCan={sendCan}
            overlay={overlay}
            taskDeps={taskDeps}
            senderFailed={senderFailed}
            localPins={pins}
            fieldSync={sync}
            onRetryPin={sync === null ? null : retryPin}
            icon={
              <OfflineStatusIcon
                cache={cache}
                projectId={projectId}
                queued={queued}
                sync={sync}
                labels="field"
              />
            }
          />
          {stale.length > 0 && !staleClosed && sync !== null ? (
            <LazyPart module={staleSheetModule} failed="field.pack.stale.failed">
              {(m) => (
                <m.StaleActionsSheet
                  actions={stale}
                  pack={(fresh ?? data).pack}
                  language={language}
                  onResend={resend}
                  onDiscard={discard}
                  onClose={() => setStaleClosed(true)}
                />
              )}
            </LazyPart>
          ) : null}
        </>
      )}
    </AsyncView>
  );
}
