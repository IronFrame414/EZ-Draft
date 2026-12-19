'use client';
// EZD-909b (S11 Inspector "Reference version; Current vs Compared selects; change summary; Changes list"; S11 Chip
// "Show Arch rev C changes"; S11 Change row, Show N more; Q-0703; Q-0781; AC-EZD-909b-1, -2;
// vault/build/assumptions/EZD-909b.md Settled rows): the reference diff view.
// - ReferenceDiff (the inspector in reference mode): "Reference version", the Current and Compared to selects (ready
//   versions, "Arch rev {X} · {Mon D}"; they only choose the pair shown and write nothing), the change summary with
//   its added / removed / changed tags, and the Changes list ("Affects you first"; other text and dim rows behind
//   "Show {n} more (text and dims)"), windowed by hand. A row click zooms the plan to the change.
//   A pair is read first (GET, never queues). A pair never asked for is asked for once (POST, one diff job); a
//   queued one watches its job over the project channel (push, never poll) and reads again when it ends; a failed
//   one shows "Couldn't compare these versions." with Retry, which asks once. A ready pair is the cached result.
// - DiffTags (over the plan): the "Show Arch rev {X} changes" chip and, while it is on, a tag per model-space change
//   at its place (the alignment, then the plan's camera, written onto the elements as the markup layer does), with
//   the changed geometry's box outlined amber and the removed geometry's red dashed (Q-0703).
// EZD-910 (S11 Keep Arch rev B, Accept Arch rev C; S11 Decisions 1, 5; vault/build/assumptions/EZD-910.md Settled
// "What the buttons act on", "Permission and lock"): with Upload references (`canDecide`) and online, while the Current
// select's version is not the reference's current (accepted) one, "Keep Arch rev {current one}" and "Accept Arch rev
// {Current select}" follow the change list (whatever state the pair is in). Keep stores the choice and leaves the
// current version (it hides once that version is kept; Accept stays); Accept makes it current. Either one keeps the
// pair in the selects, reads the versions again (the buttons hide after Accept) and tells the plan (`onDecided`) so it
// draws the current version. A refusal shows "Couldn't save your choice. Try again."
// EZD-911 (S11 Layout Inspector "... Keep / Accept buttons; Send markup back; Export markup"): with Export
// (`canExport`), Send markup back follows, for the Current select's version (SendMarkupBack.tsx).
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import { InlineError } from '../../components/states/InlineError';
import type { ModelStore } from '../../editor/model/model-store';
import type { PlanController } from '../../editor/plan/controller';
import { watchJob, type WatchedJob } from '../../lib/jobs/watch-job';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import { getRealtimeHub } from '../../lib/realtime';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import { applyAlignment } from './alignment';
import {
  affects,
  changeBox,
  defaultPair,
  diffReadOf,
  readyVersions,
  rowParts,
  rowsOf,
  summaryOf,
  tagAt,
  tagText,
  objectTag,
  type Box,
  type DiffChange,
  type DiffPair,
  type DiffRead,
  type DiffStore,
  type DiffT,
  type ObjectInfo,
} from './diff';
import type { MarkupStore } from './markup-store';
import { TOOL_NAME } from './MarkupTab';
import type { ReferenceView } from './reference-view';
import { readVersions, versionText } from './ReferenceVersions';
import { SendMarkupBack } from './SendMarkupBack';
import { versionsChanged, type ReferenceVersionRow } from './versions';
import styles from './ReferenceDiff.module.css';

/** One row's height (px) without and with its tag line, as the CSS's .row. */
export const DIFF_ROW_PX = 36;
export const DIFF_ROW_TAGGED_PX = 56;
/** EZD-2172 (11 Non-functional requirements, 44 px on touch): a plain row's height under a coarse pointer. */
export const DIFF_ROW_TOUCH_PX = 44;
const COARSE = '(any-pointer: coarse)';
const hasMatchMedia = () => typeof window.matchMedia === 'function';
const watchCoarse = (onChange: () => void) => {
  if (!hasMatchMedia()) return () => {};
  const mq = window.matchMedia(COARSE);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
};
function useCoarse(): boolean {
  return useSyncExternalStore(
    watchCoarse,
    () => hasMatchMedia() && window.matchMedia(COARSE).matches,
    () => false,
  );
}
/** The list's height (px) before it scrolls, as the CSS's .list max-height. */
export const DIFF_LIST_PX = 360;
const OVERSCAN = 6;

async function fetchJob(jobId: string): Promise<WatchedJob> {
  const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
  if (res.status !== 200) throw new Error('job_fetch_failed');
  return ((await res.json()) as { job: WatchedJob }).job;
}

const diffUrl = (projectId: string, referenceId: string) =>
  `/api/projects/${projectId}/references/${referenceId}/diff`;

/** Reads a pair (never queues); undefined when the read failed. */
export async function readPair(
  projectId: string,
  referenceId: string,
  pair: DiffPair,
): Promise<DiffRead | null | undefined> {
  try {
    const q = `?from=${encodeURIComponent(pair.compared)}&to=${encodeURIComponent(pair.current)}`;
    const res = await fetch(`${diffUrl(projectId, referenceId)}${q}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return undefined;
    return diffReadOf(await res.json());
  } catch {
    return undefined;
  }
}

/** Asks for a pair (queues a new or failed one); undefined when the request failed. */
export async function askPair(
  projectId: string,
  referenceId: string,
  pair: DiffPair,
): Promise<DiffRead | null | undefined> {
  try {
    const res = await fetch(diffUrl(projectId, referenceId), {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromVersionId: pair.compared, toVersionId: pair.current }),
    });
    if (res.status !== 200) return undefined;
    return diffReadOf(await res.json());
  } catch {
    return undefined;
  }
}

/** Keeps or accepts a version (POST .../decision); whether it was saved. */
export async function decideVersion(
  projectId: string,
  referenceId: string,
  versionId: string,
  decision: 'kept' | 'accepted',
): Promise<boolean> {
  try {
    const res = await fetch(`/api/projects/${projectId}/references/${referenceId}/decision`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId, decision }),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

type Shown =
  | { state: 'loading' }
  | { state: 'queued'; jobId: string | null }
  | { state: 'failed' }
  | { state: 'ready'; read: DiffRead };

function useStore<T>(subscribe: (l: () => void) => () => void, get: () => T): T {
  return useSyncExternalStore(subscribe, get, get);
}

const noStore = () => () => {};

export function ReferenceDiff(props: {
  projectId: string;
  view: ReferenceView;
  store: DiffStore;
  model: Pick<ModelStore, 'getState' | 'subscribe'> | null;
  markup: MarkupStore | null;
  canManageDefaults?: boolean;
  timeZone?: string;
  // EZD-910: the viewer holds Upload references; the plan reads its references again after a Keep or Accept.
  canDecide?: boolean;
  onDecided?: () => void;
  // EZD-911: the viewer holds Export (Send markup back shows).
  canExport?: boolean;
}): ReactElement | null {
  const { projectId, view, store } = props;
  const t = useT() as unknown as DiffT & ReturnType<typeof useT>;
  const drawnId = useStore(view.subscribe, () => view.get().referenceId);
  const alignment = useStore(view.subscribe, () => view.get().alignment);
  const [rows, setRows] = useState<ReferenceVersionRow[] | null>(null);
  const [chosen, setChosen] = useState<DiffPair | null>(null);
  // What was read, for the pair it was read for (another pair shows loading until its read ends).
  const [got, setGot] = useState<{ key: string; shown: Shown } | null>(null);
  const [reads, setReads] = useState(0);
  const online = useOnline();
  const [deciding, setDeciding] = useState(false);
  const [decideFailed, setDecideFailed] = useState(false);
  const [versionReads, setVersionReads] = useState(0);

  useEffect(() => {
    let live = true;
    void readVersions(projectId).then((found) => {
      if (live && found !== null) setRows(found);
    });
    return () => {
      live = false;
    };
  }, [projectId, versionReads]);

  // The drawn reference's versions.
  const versions = useMemo(() => {
    if (rows === null || drawnId === null) return [];
    const refId = rows.find((r) => r.id === drawnId)?.referenceId ?? drawnId;
    return rows.filter((r) => r.referenceId === refId);
  }, [rows, drawnId]);
  const referenceId = versions[0]?.referenceId ?? null;
  const ready = useMemo(() => readyVersions(versions), [versions]);
  const fallback = useMemo(() => defaultPair(versions), [versions]);
  const pair =
    chosen &&
    ready.some((v) => v.id === chosen.current) &&
    ready.some((v) => v.id === chosen.compared)
      ? chosen
      : fallback;
  const pairKey = pair ? `${pair.compared}>${pair.current}` : '';
  const shown: Shown = got !== null && got.key === pairKey ? got.shown : { state: 'loading' };
  const settle = useCallback(
    (key: string, read: DiffRead | null | undefined) =>
      setGot({
        key,
        shown:
          read === undefined || read === null || read.status === 'failed'
            ? { state: 'failed' }
            : read.status === 'queued'
              ? { state: 'queued', jobId: read.jobId }
              : { state: 'ready', read },
      }),
    [],
  );

  // Read the pair; ask for it once when it was never asked for, or its job is gone.
  useEffect(() => {
    if (pair === null || referenceId === null) return;
    let live = true;
    const key = pairKey;
    void (async () => {
      let read = await readPair(projectId, referenceId, pair);
      if (
        read !== undefined &&
        (read === null || (read.status === 'queued' && read.jobId === null))
      )
        read = await askPair(projectId, referenceId, pair);
      if (live) settle(key, read);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the pair is its key
  }, [projectId, referenceId, pairKey, reads]);

  // A queued pair: its job's end reads the pair again.
  const jobId = shown.state === 'queued' ? shown.jobId : null;
  useEffect(() => {
    if (jobId === null) return;
    const channel = getRealtimeHub().project(projectId);
    const stop = watchJob({
      channel,
      jobId,
      fetchJob,
      onChange: (u) => {
        if (u.status === 'done' || u.status === 'failed') setReads((n) => n + 1);
      },
    });
    return () => {
      stop();
      channel.release();
    };
  }, [jobId, projectId]);

  const current = ready.find((v) => v.id === pair?.current) ?? null;
  const compared = ready.find((v) => v.id === pair?.compared) ?? null;
  const changes = shown.state === 'ready' ? shown.read.changes : null;
  useEffect(() => {
    store.set({ changes: changes ?? [], rev: current?.revLabel ?? null });
  }, [store, changes, current?.revLabel]);
  useEffect(() => () => store.set({ changes: [] }), [store]);

  const retry = useCallback(() => {
    if (pair === null || referenceId === null) return;
    const key = pairKey;
    setGot({ key, shown: { state: 'loading' } });
    void askPair(projectId, referenceId, pair).then((read) => settle(key, read));
  }, [pair, pairKey, projectId, referenceId, settle]);

  const onDecided = props.onDecided;
  const decide = useCallback(
    (versionId: string, decision: 'kept' | 'accepted') => {
      if (pair === null || referenceId === null) return;
      setDeciding(true);
      setDecideFailed(false);
      void decideVersion(projectId, referenceId, versionId, decision).then((saved) => {
        setDeciding(false);
        if (!saved) {
          setDecideFailed(true);
          return;
        }
        // The selects keep the pair; the versions are read again, and the plan draws the current one.
        setChosen(pair);
        setVersionReads((n) => n + 1);
        versionsChanged();
        onDecided?.();
      });
    },
    [pair, projectId, referenceId, onDecided],
  );

  if (rows === null || pair === null || current === null || compared === null) return null;

  const accepted = versions.find((v) => v.isCurrent) ?? null;
  const decidable = canDecideOn({
    canDecide: props.canDecide === true,
    online,
    acceptedId: accepted?.id ?? null,
    currentId: current.id,
  });

  const choose = (side: 'current' | 'compared', id: string) => {
    const next = { ...pair, [side]: id };
    // The two selects never name one version: choosing the other side's version swaps them.
    if (next.current === next.compared) {
      if (side === 'current') next.compared = pair.current;
      else next.current = pair.compared;
    }
    setChosen(next);
  };

  return (
    <section className={styles.diff} data-testid="reference-diff" data-state={shown.state}>
      <h2 className={styles.heading}>{t('office.reference.diff_heading')}</h2>
      <div className={styles.selects}>
        <label className={styles.field}>
          <span className={styles.lbl}>{t('office.reference.diff_current')}</span>
          <select
            className={`${styles.select} ${touch.target}`}
            data-testid="reference-diff-current"
            value={pair.current}
            onChange={(e) => choose('current', e.target.value)}
          >
            {ready.map((v) => (
              <option key={v.id} value={v.id}>
                {versionText(v, t, props.timeZone)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.lbl}>{t('office.reference.diff_compared')}</span>
          <select
            className={`${styles.select} ${touch.target}`}
            data-testid="reference-diff-compared"
            value={pair.compared}
            onChange={(e) => choose('compared', e.target.value)}
          >
            {ready.map((v) => (
              <option key={v.id} value={v.id}>
                {versionText(v, t, props.timeZone)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.state === 'queued' || shown.state === 'loading' ? (
        <p className={styles.note} data-testid="reference-diff-queued" role="status">
          {t('office.reference.diff_queued', {
            current: current.revLabel ?? '',
            compared: compared.revLabel ?? '',
          })}
        </p>
      ) : null}
      {shown.state === 'failed' ? (
        <div data-testid="reference-diff-failed">
          <InlineError message="office.reference.diff_failed" onRetry={retry} />
        </div>
      ) : null}
      {shown.state === 'ready' ? (
        <ReadyDiff
          read={shown.read}
          t={t}
          store={store}
          model={props.model}
          markup={props.markup}
          alignment={alignment}
          canManageDefaults={props.canManageDefaults === true}
        />
      ) : null}
      {decidable ? (
        <DecideButtons
          t={t}
          keepRev={current.decision === 'kept' ? null : (accepted?.revLabel ?? '')}
          acceptRev={current.revLabel ?? ''}
          busy={deciding}
          failed={decideFailed}
          onDecide={(decision) => decide(current.id, decision)}
        />
      ) : null}
      {props.canExport === true ? (
        <SendMarkupBack
          projectId={projectId}
          versionId={current.id}
          revLabel={current.revLabel}
          markup={props.markup}
        />
      ) : null}
    </section>
  );
}

/** Keep / Accept show with Upload references, online, while the Current select is not the current version. */
export function canDecideOn(o: {
  canDecide: boolean;
  online: boolean;
  acceptedId: string | null;
  currentId: string;
}): boolean {
  return o.canDecide && o.online && o.acceptedId !== null && o.acceptedId !== o.currentId;
}

/** "Keep Arch rev {keepRev}" (none when `keepRev` is null: that version is already kept) and "Accept Arch rev {acceptRev}". */
export function DecideButtons(props: {
  t: DiffT;
  keepRev: string | null;
  acceptRev: string;
  busy: boolean;
  failed: boolean;
  onDecide: (decision: 'kept' | 'accepted') => void;
}): ReactElement {
  const { t } = props;
  return (
    <>
      <div className={styles.decide} data-testid="reference-decide">
        {props.keepRev !== null ? (
          <button
            type="button"
            className={`${styles.decideButton} ${touch.target}`}
            data-testid="reference-keep"
            disabled={props.busy}
            onClick={() => props.onDecide('kept')}
          >
            {t('office.reference.keep_rev', { rev: props.keepRev })}
          </button>
        ) : null}
        <button
          type="button"
          className={`${styles.decideButton} ${touch.target}`}
          data-testid="reference-accept"
          disabled={props.busy}
          onClick={() => props.onDecide('accepted')}
        >
          {t('office.reference.accept_rev', { rev: props.acceptRev })}
        </button>
      </div>
      {props.failed ? (
        <p className={styles.decideFailed} data-testid="reference-decide-failed" role="alert">
          {t('office.reference.decide_failed')}
        </p>
      ) : null}
    </>
  );
}

export function ReadyDiff(props: {
  read: DiffRead;
  t: DiffT;
  store: DiffStore;
  model: Pick<ModelStore, 'getState' | 'subscribe'> | null;
  markup: MarkupStore | null;
  alignment: ReturnType<ReferenceView['get']>['alignment'];
  canManageDefaults: boolean;
}): ReactElement {
  const { read, t, store, model, markup } = props;
  const objects = useStore(model?.subscribe ?? noStore, () => model?.getState().objects ?? null);
  const markups = useStore(markup?.subscribe ?? noStore, () => markup?.get().markups ?? null);
  const objectOf = useCallback(
    (id: string): ObjectInfo | null => {
      const o = objects?.get(id);
      return o ? { type: o.type, data: o.data } : null;
    },
    [objects],
  );
  const summary = useMemo(() => summaryOf(read.changes, objectOf), [read.changes, objectOf]);
  const { shown, folded } = useMemo(() => rowsOf(read.changes), [read.changes]);
  const [more, setMore] = useState(false);
  const list = more ? [...shown, ...folded] : shown;

  const markupTag = (id: string): string | null => {
    const m = markups?.find((x) => x.id === id);
    if (!m) return null;
    return m.number !== null
      ? t('office.reference.diff_markup', { number: m.number })
      : t(TOOL_NAME[m.kind]);
  };
  const tagsOf = (c: DiffChange): string[] => [
    ...c.markupIds.flatMap((id) => markupTag(id) ?? []),
    ...c.objectIds.map((id) => objectTag(objectOf(id), t)),
  ];

  const clauses = [
    t('office.reference.diff_changes', { count: summary.total }),
    ...(summary.markups > 0
      ? [t('office.reference.diff_touch_markups', { count: summary.markups })]
      : []),
    ...summary.kinds.map((k) =>
      t(`office.reference.diff_touch_${k.kind}` as MessageKey, { count: k.count }),
    ),
  ];

  return (
    <>
      {!read.toleranceSet ? (
        <p className={styles.defaults} data-testid="reference-diff-tolerance">
          <span>{t('office.reference.diff_tolerance_not_set')}</span>
          {props.canManageDefaults ? (
            <Link
              href="/settings/defaults"
              prefetch={false}
              data-testid="reference-diff-set-in-defaults"
            >
              {t('office.reference.diff_set_in_defaults')}
            </Link>
          ) : null}
        </p>
      ) : null}
      {read.changes.length === 0 ? (
        <p className={styles.note} data-testid="reference-diff-none">
          {t('office.reference.diff_none')}
        </p>
      ) : (
        <>
          <div className={styles.summary} data-testid="reference-diff-summary">
            <p className={styles.summaryText} data-testid="reference-diff-summary-text">
              {clauses.join(' · ')}
            </p>
            <div className={styles.counts}>
              <span
                className={`${styles.count} ${styles.added}`}
                data-testid="reference-diff-added"
              >
                {t('office.reference.diff_added', { count: summary.added })}
              </span>
              <span
                className={`${styles.count} ${styles.removed}`}
                data-testid="reference-diff-removed"
              >
                {t('office.reference.diff_removed', { count: summary.removed })}
              </span>
              <span
                className={`${styles.count} ${styles.changed}`}
                data-testid="reference-diff-changed"
              >
                {t('office.reference.diff_changed', { count: summary.changed })}
              </span>
            </div>
          </div>
          <div className={styles.listHead}>
            <span className={styles.lbl}>{t('office.reference.diff_list')}</span>
            <span className={styles.sort}>{t('office.reference.diff_sort')}</span>
          </div>
          <ChangeList
            list={list}
            render={(c) => {
              const { mark, text } = rowParts(c, props.alignment, t);
              return { mark, text, tags: tagsOf(c) };
            }}
            onPick={(c) => {
              const box = changeBox(c);
              if (box) store.focus(box);
            }}
          />
          {!more && folded.length > 0 ? (
            <button
              type="button"
              className={`${styles.more} ${touch.target}`}
              data-testid="reference-diff-more"
              onClick={() => setMore(true)}
            >
              {t('office.reference.diff_more', { count: folded.length })}
            </button>
          ) : null}
        </>
      )}
    </>
  );
}

/**
 * Row offsets (px) for a list whose rows are one of two heights; the last entry is the total. On touch (`coarse`)
 * a plain row is DIFF_ROW_TOUCH_PX tall; a tagged row is already taller.
 */
export function rowOffsets(tagged: readonly boolean[], coarse = false): number[] {
  const plain = coarse ? DIFF_ROW_TOUCH_PX : DIFF_ROW_PX;
  const out = [0];
  for (const t of tagged) out.push(out[out.length - 1] + (t ? DIFF_ROW_TAGGED_PX : plain));
  return out;
}

/** The rows [from, to) to draw for a scroll position, with overscan. */
export function visibleRows(
  offsets: readonly number[],
  top: number,
  height: number,
): [number, number] {
  const n = offsets.length - 1;
  let from = 0;
  while (from < n && offsets[from + 1] <= top) from++;
  let to = from;
  while (to < n && offsets[to] < top + height) to++;
  return [Math.max(0, from - OVERSCAN), Math.min(n, to + OVERSCAN)];
}

function ChangeList(props: {
  list: readonly DiffChange[];
  render: (c: DiffChange) => { mark: string; text: string; tags: string[] };
  onPick: (c: DiffChange) => void;
}): ReactElement {
  const { list } = props;
  const [top, setTop] = useState(0);
  const coarse = useCoarse();
  const offsets = useMemo(() => rowOffsets(list.map(affects), coarse), [list, coarse]);
  const [from, to] = visibleRows(offsets, top, DIFF_LIST_PX);
  const total = offsets[offsets.length - 1];
  return (
    <div
      className={styles.list}
      data-testid="reference-diff-list"
      data-rows={list.length}
      onScroll={(e) => setTop(e.currentTarget.scrollTop)}
    >
      <ul className={styles.rows} style={{ height: total }}>
        {list.slice(from, to).map((c, i) => {
          const { mark, text, tags } = props.render(c);
          const at = from + i;
          return (
            <li
              key={c.id}
              className={styles.rowItem}
              style={{ top: offsets[at], height: offsets[at + 1] - offsets[at] }}
            >
              <button
                type="button"
                className={styles.row}
                data-testid="reference-diff-row"
                data-kind={c.kind}
                data-change-id={c.id}
                onClick={() => props.onPick(c)}
              >
                <span className={`${styles.mark} ${styles[c.kind]}`} aria-hidden="true">
                  {mark}
                </span>
                <span className={styles.rowBody}>
                  <span className={styles.rowText} data-testid="reference-diff-row-text">
                    {text}
                  </span>
                  {tags.length > 0 ? (
                    <span className={styles.rowTags}>
                      {tags.map((tag, k) => (
                        <span
                          key={k}
                          className={styles.rowTag}
                          data-testid="reference-diff-row-tag"
                        >
                          {tag}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --- Over the plan: the chip and the tags ---

export type DiffTagsPlan = Pick<PlanController, 'handle'>;

const f = (v: number) => (Math.round(v * 1000) / 1000).toString();

export function DiffTags(props: {
  store: DiffStore;
  view: ReferenceView;
  plan: DiffTagsPlan;
}): ReactElement | null {
  const { store, view, plan } = props;
  const t = useT() as unknown as DiffT;
  const s = useStore(store.subscribe, store.get);
  const rootRef = useRef<HTMLDivElement>(null);
  const handle = plan.handle;
  // Model space only: a layout is drawn as drawn, not where the alignment puts it.
  const placed = useMemo(
    () =>
      s.changes.flatMap((c) => {
        const at = tagAt(c);
        return c.space === 0 && at ? [{ c, at }] : [];
      }),
    [s.changes],
  );

  // A row click: the view is centred on the change.
  useEffect(
    () =>
      store.onFocus((box: Box) => {
        const p = applyAlignment(view.get().alignment, {
          x: (box[0] + box[2]) / 2,
          y: (box[1] + box[3]) / 2,
        });
        const v = handle.getView();
        const c = handle.getViewCenter();
        if (c === null) return;
        handle.setView({ x: v.x + p.x - c.x, y: v.y + p.y - c.y, ppi: v.ppi });
      }),
    [store, view, handle],
  );

  // Reference inches to the region: the alignment, then the camera; written onto the elements, never through state.
  const write = useCallback(() => {
    const a = view.get().alignment;
    const toScreen = (p: { x: number; y: number }) => handle.modelToScreen(applyAlignment(a, p));
    for (const el of rootRef.current?.querySelectorAll<HTMLElement>('[data-at]') ?? []) {
      const at = JSON.parse(el.dataset.at ?? 'null') as { x: number; y: number } | null;
      if (at === null) continue;
      const p = toScreen(at);
      el.style.transform = `translate(${f(p.x)}px, ${f(p.y)}px)`;
    }
    for (const el of rootRef.current?.querySelectorAll<HTMLElement>('[data-box]') ?? []) {
      const b = JSON.parse(el.dataset.box ?? 'null') as Box | null;
      if (b === null) continue;
      const corners = [
        toScreen({ x: b[0], y: b[1] }),
        toScreen({ x: b[2], y: b[1] }),
        toScreen({ x: b[2], y: b[3] }),
        toScreen({ x: b[0], y: b[3] }),
      ];
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      const x0 = Math.min(...xs) - 3;
      const y0 = Math.min(...ys) - 3;
      el.style.transform = `translate(${f(x0)}px, ${f(y0)}px)`;
      el.style.width = `${f(Math.max(...xs) + 3 - x0)}px`;
      el.style.height = `${f(Math.max(...ys) + 3 - y0)}px`;
    }
  }, [view, handle]);
  useLayoutEffect(() => {
    write();
  });
  useEffect(() => handle.onCameraChange(write), [handle, write]);
  useEffect(() => view.subscribe(write), [view, write]);

  if (s.changes.length === 0 || s.rev === null) return null;
  return (
    <div ref={rootRef} className={styles.layer} data-testid="reference-diff-layer">
      <button
        type="button"
        className={`${styles.chip} ${touch.target}`}
        data-testid="reference-diff-chip"
        aria-pressed={s.tags}
        onClick={() => store.set({ tags: !s.tags })}
      >
        {t('office.reference.diff_chip', { rev: s.rev })}
      </button>
      {s.tags
        ? placed.map(({ c, at }) => (
            <span key={c.id}>
              {c.kind === 'moved' || c.kind === 'changed' ? (
                c.newBox ? (
                  <span
                    className={`${styles.outline} ${styles.outlineChanged}`}
                    data-box={JSON.stringify(c.newBox)}
                  />
                ) : null
              ) : c.kind === 'removed' && c.oldBox ? (
                <span
                  className={`${styles.outline} ${styles.outlineRemoved}`}
                  data-box={JSON.stringify(c.oldBox)}
                />
              ) : null}
              <span
                className={`${styles.tag} ${styles[`tag_${c.kind}`]}`}
                data-testid="reference-diff-tag"
                data-kind={c.kind}
                data-change-id={c.id}
                data-at={JSON.stringify(at)}
              >
                {tagText(c, t)}
              </span>
            </span>
          ))
        : null}
    </div>
  );
}
