'use client';
// EZD-1401 (S17 Offline status icon; 11 Offline; vault/build/assumptions.md EZD-1401): the header's offline icon
// for the open project: green offline_pin once the project is on this device, a spinner while it is being stored,
// amber with the count while offline with changes queued. It reads the project cache's state, the page copy the
// worker stores (checked again when the worker says its warm work is done, and when the network comes or goes),
// and this project's queued count (read again when the autosave changes or the network comes or goes). No timer.
// EZD-1404: moved here from app/src/editor/ (which re-exports it) so the phone field pack may use it, with its labels in the field namespace (English and Spanish) and its
// queued field actions.
// EZD-2143 (Josh Q-0928; AC-EZD-2143-1, -2): a mouse reads the label from the title on hover; a finger gets nothing,
// so the icon is a button with a 44 px tap area, and a tap shows the same label text as a short line under the
// header (no new wording). A second tap, or a tap anywhere else, hides it. The line reads the label on every render,
// so it follows the icon's state while shown. It is drawn in a portal on the page body, placed just below the
// header that holds the icon, so the header's own overflow does not clip it.
// EZD-2144: while the worker is still storing what this load named (warm-pending.ts) the page does not count as
// stored, so the spinner shows until the files a tab needs offline are on the device, then the green pin.
// EZD-2091: for the field pack that flag clears only when the worker has checked that the page, its files and every
// tap-loaded part are in the stored copy (sw-rules.mjs fieldPackStored; warm-message.ts), so the green pin means
// every tab and sheet opens with no signal. A part that could not be stored keeps the spinner (nothing when offline).
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import { offlineIcon } from '../../lib/pwa/offline-icon';
import { pageStored, type ProjectCache } from '../../lib/pwa/project-cache';
import { WARM_MESSAGE } from '../../lib/pwa/sw-constants.mjs';
import { onWarmPending, warmPending } from '../../lib/pwa/warm-pending';
import styles from './OfflineStatusIcon.module.css';

export function OfflineStatusIcon({
  cache,
  projectId,
  queued,
  sync,
  labels = 'office',
}: {
  cache: ProjectCache;
  projectId: string;
  queued: () => Promise<ReadonlyArray<{ projectId: string }>>;
  // Told when the queue changes.
  sync: { subscribe(listener: () => void): () => void } | null;
  labels?: 'office' | 'field';
}): ReactElement | null {
  const t = useT();
  const online = useOnline();
  const model = useSyncExternalStore(cache.subscribe, cache.get, cache.get);
  const [page, setPage] = useState(false);
  const warming = useSyncExternalStore(onWarmPending, warmPending, () => false);
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; right: number; width: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const lineId = useId();

  useEffect(() => {
    if (model !== 'stored') return;
    let live = true;
    const check = () =>
      void pageStored(window.location.href).then((has) => {
        if (live) setPage(has);
      });
    check();
    const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; done?: unknown } | null;
      if (data && data.type === WARM_MESSAGE && data.done === true) check();
    };
    sw?.addEventListener('message', onMessage);
    return () => {
      live = false;
      sw?.removeEventListener('message', onMessage);
    };
  }, [model, online]);

  useEffect(() => {
    let live = true;
    const read = () =>
      void queued().then(
        (entries) => {
          if (live) setCount(entries.filter((e) => e.projectId === projectId).length);
        },
        () => undefined,
      );
    read();
    const off = sync?.subscribe(read);
    return () => {
      live = false;
      off?.();
    };
  }, [queued, projectId, sync, online]);

  const icon = offlineIcon({ online, model, page: page && !warming, queued: count });
  const shown = open && icon !== null;

  // Where the line goes: just below the header that holds the icon, its right edge on the header's right edge.
  useEffect(() => {
    if (!shown) return;
    const place = () => {
      const el = button.current;
      if (el === null) return;
      const box = (el.closest('header') ?? el).getBoundingClientRect();
      setAt({ top: box.bottom, right: window.innerWidth - box.right, width: box.width });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [shown]);

  // A tap anywhere but the icon hides the line (the icon's own tap toggles it).
  useEffect(() => {
    if (!shown) return;
    const onDown = (e: PointerEvent) => {
      const el = button.current;
      if (el !== null && e.target instanceof Node && el.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [shown]);

  if (icon === null) {
    // The icon went away (nothing to show): the line goes with it and does not come back by itself.
    if (open) setOpen(false);
    return null;
  }
  const label =
    icon.kind === 'queued'
      ? t(`${labels}.offline_icon.queued`, { n: icon.count })
      : t(`${labels}.offline_icon.${icon.kind}`);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`${styles.icon} ${styles[icon.kind] ?? ''}`}
        aria-label={label}
        aria-expanded={shown}
        aria-controls={shown ? lineId : undefined}
        title={label}
        data-testid="offline-icon"
        data-state={icon.kind}
        onClick={() => setOpen((o) => !o)}
      >
        {icon.kind === 'caching' ? (
          <span className={styles.spinner} />
        ) : (
          <Icon
            name={icon.kind === 'cached' ? 'offline_pin' : 'cloud_off'}
            size={icon.kind === 'cached' ? 18 : 16}
          />
        )}
        {icon.kind === 'queued' ? <span className={styles.count}>{icon.count}</span> : null}
      </button>
      {shown && at !== null
        ? createPortal(
            <div
              id={lineId}
              className={styles.line}
              style={{ top: at.top, right: at.right, maxWidth: at.width }}
              data-testid="offline-icon-line"
              data-state={icon.kind}
            >
              {label}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
