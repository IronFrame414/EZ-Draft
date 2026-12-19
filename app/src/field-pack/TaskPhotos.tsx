'use client';
// EZD-2116 (S17 Task row; Data shown "field_task: ... photos"; States "Offline"; AC-EZD-2116-2 "the task row opens the
// same photos; photos still queued on that phone show from the device until they sync"): a task's photos on the
// phone, opened from the row's photo count (TasksPanel.tsx), loaded with the Tasks tab. The synced photos are read
// through GET /api/projects/<id>/field-tasks/<task>/photos (short signed links; offline they cannot be read and a line
// says so); this phone's queued ones show from the device, marked "Photo not uploaded yet". A tap on a thumbnail
// shows that photo full size (a synced one through a fresh signed link); a tap on the large photo goes back.
// EZD-2171 (audit 2026-12-17 N7; AC-EZD-2171-3): the full-size photo is the shared inline dialog (a11y/InlineDialog),
// non-modal as the other field pack layers, named "Photo {n} of {count}": on open focus moves into it (its Close
// button), Escape closes it, and on close focus goes back to the thumbnail that opened it (the thumbnails are drawn
// again on close, so the opener is found by its photo key).
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { InlineDialog } from '../a11y/InlineDialog';
import { Icon } from '../components/icon/Icon';
import { useT } from '../lib/messages';
import { useOnline } from '../lib/network';
import touch from '../styles/touch.module.css';
import {
  taskPhotoItems,
  taskPhotosPath,
  type LocalTaskPhoto,
  type ServerTaskPhoto,
  type TaskPhotoItem,
} from './task-photos';
import styles from './TasksPanel.module.css';

type Server = { state: 'ok'; photos: ServerTaskPhoto[] } | { state: 'failed' };

export function TaskPhotos({
  projectId,
  taskId,
  queued,
}: {
  projectId: string;
  taskId: string;
  // This phone's queued photos of the task; null when the phone's queue cannot be read (no sender).
  queued: ((taskId: string) => Promise<LocalTaskPhoto[]>) | null;
}): ReactElement {
  const online = useOnline();
  // null while loading (or offline, when the list cannot be read).
  const [server, setServer] = useState<Server | null>(null);
  const [local, setLocal] = useState<LocalTaskPhoto[]>([]);

  useEffect(() => {
    if (!online) return;
    const ctl = new AbortController();
    fetch(taskPhotosPath(projectId, taskId), { signal: ctl.signal, credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`task photos ${res.status}`);
        const body = (await res.json()) as { photos: ServerTaskPhoto[] };
        setServer({ state: 'ok', photos: body.photos });
      })
      .catch(() => {
        if (!ctl.signal.aborted) setServer({ state: 'failed' });
      });
    return () => ctl.abort();
  }, [projectId, taskId, online]);

  useEffect(() => {
    if (queued === null) return;
    let live = true;
    queued(taskId).then(
      (p) => {
        if (live) setLocal(p);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [queued, taskId]);

  const items = taskPhotoItems(projectId, taskId, server?.state === 'ok' ? server.photos : [], local);
  const note = server?.state === 'ok' ? null : !online ? 'offline' : server?.state === 'failed' ? 'failed' : null;
  return <TaskPhotoGrid items={items} note={note} />;
}

// This phone's photos as object links, let go when they leave the screen.
function useLocalUrls(items: readonly TaskPhotoItem[]): ReadonlyMap<string, string> {
  const blobs = useMemo(
    () => items.flatMap((i) => (i.kind === 'local' ? [[i.key, i.photo] as const] : [])),
    [items],
  );
  const sig = blobs.map(([k]) => k).join(',');
  const urls = useMemo(
    () =>
      new Map(
        typeof URL.createObjectURL === 'function' ? blobs.map(([k, b]) => [k, URL.createObjectURL(b)] as const) : [],
      ),
    // The blobs change only when the set of keys does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig],
  );
  useEffect(
    () => () => {
      for (const u of urls.values()) URL.revokeObjectURL(u);
    },
    [urls],
  );
  return urls;
}

/** The thumbnails, or one photo full size. `note` says why synced photos are missing. */
export function TaskPhotoGrid({
  items,
  note,
}: {
  items: readonly TaskPhotoItem[];
  note: 'offline' | 'failed' | null;
}): ReactElement {
  const t = useT();
  const urls = useLocalUrls(items);
  const [open, setOpen] = useState<string | null>(null);
  const shown = items.find((i) => i.key === open) ?? null;
  // The photo last opened, whose thumbnail takes focus back when the large photo closes.
  const opened = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const srcOf = (i: TaskPhotoItem, full: boolean): string | undefined =>
    i.kind === 'server' ? (full ? i.full : i.thumb) : urls.get(i.key);
  const close = () => setOpen(null);
  const label = (i: TaskPhotoItem) => t('field.tasks.photo_open', { n: items.indexOf(i) + 1, count: items.length });

  return (
    <div className={styles.taskPhotos} data-testid="task-photo-list" ref={listRef}>
      {shown !== null ? (
        <InlineDialog
          onClose={close}
          modal={false}
          returnTo={() =>
            Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-photo-key]') ?? []).find(
              (b) => b.dataset.photoKey === opened.current,
            ) ?? null
          }
          className={styles.taskPhotoFull}
          aria-label={label(shown)}
          aria-labelledby={undefined}
          data-testid="task-photo-full"
        >
          <figure>
            <button
              type="button"
              className={`${styles.taskPhotoClose} ${touch.target}`}
              aria-label={t('common.close')}
              onClick={close}
            >
              <Icon name="close" size={20} />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed Storage link, or this phone's photo */}
            <img src={srcOf(shown, true)} alt={label(shown)} onClick={close} />
            {shown.kind === 'local' ? (
              <figcaption className={styles.taskMeta}>{t('field.pack.photo.not_uploaded')}</figcaption>
            ) : null}
          </figure>
        </InlineDialog>
      ) : (
        <ul className={styles.taskPhotoThumbs}>
          {items.map((i, n) => (
            <li key={i.key} data-kind={i.kind}>
              <button
                type="button"
                className={styles.taskPhotoThumb}
                aria-label={t('field.tasks.photo_open', { n: n + 1, count: items.length })}
                data-photo-key={i.key}
                onClick={() => {
                  opened.current = i.key;
                  setOpen(i.key);
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed Storage link, or this phone's photo */}
                <img src={srcOf(i, false)} alt="" loading="lazy" />
                {i.kind === 'local' ? (
                  <span className={styles.taskPhotoBadge} title={t('field.pack.photo.not_uploaded')}>
                    <Icon name="schedule" size={14} />
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.some((i) => i.kind === 'local') && shown === null ? (
        <p className={styles.taskMeta} data-testid="task-photo-not-uploaded">
          {t('field.pack.photo.not_uploaded')}
        </p>
      ) : null}
      {note !== null ? (
        <p className={styles.taskMeta} role="status" data-testid="task-photo-note">
          {t(note === 'offline' ? 'field.tasks.photos_offline' : 'field.tasks.photos_failed')}
        </p>
      ) : null}
    </div>
  );
}
