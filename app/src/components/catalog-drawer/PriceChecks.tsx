'use client';

// EZD-1608 (S09 Controls "Refresh prices | Item detail and 'In this project' collection | Re-checks the product source;
// shows a change list (price change, discontinued) before anything updates. User accepts or rejects each change. |
// Updates the project snapshot only after acceptance", "Price snapshot indicator | Product card / item detail in project
// context | Shows the snapshotted project price and snapshot date"; States "Offline ... Refresh prices disabled with a
// 'Needs connection' note", "Price refresh results pending review"; Validation "Refresh: shows 'price changed' and
// 'discontinued' before update"; Decisions 7 and 10; Permissions "Refresh prices: Edit catalog"; Q-0771 (no board: built
// from the written spec in the style of the item detail); vault/build/assumptions/EZD-1608.md Settled rows):
//   - usePriceChecks: the open project's snapshots and pending checks, Refresh (one item or all) and Accept / Reject.
//   - RefreshPrices: the Refresh button (or Refresh all), its status line and the change list.
//   - SnapshotLine: "Project price $… · date" (See sell prices) or "Project cost $… · date" (See company costs).
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { PriceCheck, PriceSnapshot } from '../../lib/catalog/price-check';
import { useT } from '../../lib/messages';
import type { Channel } from './add-product-client';
import {
  decidePriceCheck,
  fetchPriceSnapshots,
  startItemRefresh,
  startRefreshAll,
  watchJobs,
} from './price-check-client';
import { formatPrice, snapshotText } from './ProductCard';
import styles from './AddProductCard.module.css';

export type ChannelSource = () => Promise<{ handle: Channel; release: () => void }>;

const hubChannel = (projectId: string): ChannelSource => async () => {
  const { getRealtimeHub } = await import('../../lib/realtime');
  const handle = getRealtimeHub().project(projectId);
  return { handle, release: () => handle.release() };
};

export type PriceChecksState = {
  snapshots: ReadonlyMap<string, PriceSnapshot>;
  checks: readonly PriceCheck[];
  // Items being checked now, and the last check's end per item ('done', or the job's error code).
  running: ReadonlySet<string>;
  ended: ReadonlyMap<string, 'done' | { failed: string }>;
  deciding: ReadonlySet<string>;
  // Items accepted as discontinued since the drawer read the catalog (their cards show the tag at once).
  discontinued: ReadonlySet<string>;
  failed: 'start' | 'decide' | null;
  // The start's refusal for one item (`no_source_link`), shown as the route's own words.
  refresh: (target: string | 'all') => void;
  decide: (checkId: string, decision: 'accept' | 'reject') => void;
};

export function usePriceChecks({
  projectId,
  channel,
  fetchFn,
}: {
  // The open project; null (the test page without one) reads and starts nothing.
  projectId: string | null;
  // Tests pass a channel and a fetch; the app takes the project channel from the realtime hub.
  channel?: ChannelSource;
  fetchFn?: typeof fetch;
}): PriceChecksState {
  const [snapshots, setSnapshots] = useState<ReadonlyMap<string, PriceSnapshot>>(() => new Map());
  const [checks, setChecks] = useState<readonly PriceCheck[]>([]);
  const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set());
  const [ended, setEnded] = useState<ReadonlyMap<string, 'done' | { failed: string }>>(() => new Map());
  const [deciding, setDeciding] = useState<ReadonlySet<string>>(() => new Set());
  const [failed, setFailed] = useState<'start' | 'decide' | null>(null);
  const [discontinued, setDiscontinued] = useState<ReadonlySet<string>>(() => new Set());
  const live = useRef(true);
  const stops = useRef<(() => void)[]>([]);

  const reload = useCallback(() => {
    if (projectId === null) return;
    void fetchPriceSnapshots(projectId, fetchFn).then((out) => {
      if (!live.current || out === null) return;
      setSnapshots(new Map(out.snapshots.map((s) => [s.itemId, s])));
      setChecks(out.checks);
    });
  }, [projectId, fetchFn]);

  useEffect(() => {
    live.current = true;
    reload();
    const held = stops.current;
    return () => {
      live.current = false;
      for (const stop of held.splice(0)) stop();
    };
  }, [reload]);

  const follow = useCallback(
    async (jobs: { itemId: string; jobId: string }[]) => {
      if (jobs.length === 0 || projectId === null) return;
      const byJob = new Map(jobs.map((j) => [j.jobId, j.itemId]));
      let ch: { handle: Channel; release: () => void };
      try {
        ch = await (channel ?? hubChannel(projectId))();
      } catch {
        return;
      }
      if (!live.current) {
        ch.release();
        return;
      }
      let left = byJob.size;
      const off = watchJobs(
        ch.handle,
        [...byJob.keys()],
        (jobId, end) => {
          const itemId = byJob.get(jobId);
          if (itemId === undefined || !live.current) return;
          setRunning((r) => {
            const next = new Set(r);
            next.delete(itemId);
            return next;
          });
          setEnded((e) => new Map(e).set(itemId, end.status === 'done' ? 'done' : { failed: end.code }));
          reload();
          left -= 1;
          if (left === 0) stop();
        },
        fetchFn,
      );
      const stop = () => {
        off();
        ch.release();
        stops.current = stops.current.filter((s) => s !== stop);
      };
      stops.current.push(stop);
    },
    [channel, projectId, fetchFn, reload],
  );

  const refresh = useCallback(
    (target: string | 'all') => {
      if (projectId === null) return;
      setFailed(null);
      const start = target === 'all' ? startRefreshAll(projectId, fetchFn) : startItemRefresh(projectId, target, fetchFn);
      if (target !== 'all') {
        setRunning((r) => new Set(r).add(target));
        setEnded((e) => {
          const next = new Map(e);
          next.delete(target);
          return next;
        });
      }
      void start.then((out) => {
        if (!live.current) return;
        if ('failed' in out) {
          if (target !== 'all') {
            setRunning((r) => {
              const next = new Set(r);
              next.delete(target);
              return next;
            });
            if (out.failed === 'no_source_link') setEnded((e) => new Map(e).set(target, { failed: out.failed }));
            else setFailed('start');
          } else setFailed('start');
          return;
        }
        if (target === 'all') {
          setRunning((r) => new Set([...r, ...out.jobs.map((j) => j.itemId)]));
          setEnded((e) => {
            const next = new Map(e);
            for (const j of out.jobs) next.delete(j.itemId);
            return next;
          });
        }
        void follow(out.jobs);
      });
    },
    [projectId, fetchFn, follow],
  );

  const decide = useCallback(
    (checkId: string, decision: 'accept' | 'reject') => {
      if (projectId === null) return;
      setFailed(null);
      setDeciding((d) => new Set(d).add(checkId));
      void decidePriceCheck(projectId, checkId, decision, fetchFn).then((out) => {
        if (!live.current) return;
        setDeciding((d) => {
          const next = new Set(d);
          next.delete(checkId);
          return next;
        });
        if ('failed' in out) {
          setFailed('decide');
          return;
        }
        const decided = checks.find((x) => x.id === checkId);
        if (decision === 'accept' && decided?.discontinued === true) {
          setDiscontinued((d) => new Set(d).add(decided.itemId));
        }
        setChecks((c) => c.filter((x) => x.id !== checkId));
        const snap = out.snapshot;
        if (snap !== null) setSnapshots((s) => new Map(s).set(snap.itemId, snap));
      });
    },
    [projectId, fetchFn, checks],
  );

  return { snapshots, checks, running, ended, deciding, discontinued, failed, refresh, decide };
}

export function SnapshotLine({ snapshot }: { snapshot: PriceSnapshot | undefined }) {
  const t = useT();
  const text = snapshotText(t, snapshot);
  if (text === null) return null;
  return (
    <span className={styles.snapshotLine} data-testid="price-snapshot-line">
      {text}
    </span>
  );
}

const money = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatPrice(v));

function CheckRow({
  check,
  canDecide,
  busy,
  onDecide,
}: {
  check: PriceCheck;
  canDecide: boolean;
  busy: boolean;
  onDecide: (d: 'accept' | 'reject') => void;
}) {
  const t = useT();
  return (
    <li className={styles.checkRow} data-testid="price-check" data-check={check.id} data-item={check.itemId}>
      <div className={styles.checkText}>
        <span className={styles.checkName}>{check.name}</span>
        <span className={styles.checkTags}>
          {check.priceChanged ? (
            <span className={styles.checkTag} data-testid="price-check-changed">
              {t('office.catalog_drawer.refresh.price_changed')}
            </span>
          ) : null}
          {check.discontinued ? (
            <span className={styles.checkTag} data-testid="price-check-discontinued">
              {t('office.catalog_drawer.refresh.discontinued')}
            </span>
          ) : null}
        </span>
        {check.newUnitCost !== undefined ? (
          <span className={styles.checkChange} data-testid="price-check-cost">
            {t('office.catalog_drawer.refresh.cost_change', { from: money(check.oldUnitCost), to: money(check.newUnitCost) })}
          </span>
        ) : null}
        {check.newSellPrice !== undefined ? (
          <span className={styles.checkChange} data-testid="price-check-sell">
            {t('office.catalog_drawer.refresh.sell_change', { from: money(check.oldSellPrice), to: money(check.newSellPrice) })}
          </span>
        ) : null}
      </div>
      {canDecide ? (
        <div className={styles.checkActions}>
          <button
            type="button"
            className={styles.add}
            data-testid="price-check-reject"
            disabled={busy}
            onClick={() => onDecide('reject')}
          >
            {t('office.catalog_drawer.refresh.reject')}
          </button>
          <button
            type="button"
            className={styles.addPlace}
            data-testid="price-check-accept"
            disabled={busy}
            onClick={() => onDecide('accept')}
          >
            {t('office.catalog_drawer.refresh.accept')}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export type RefreshPricesProps = {
  state: PriceChecksState;
  // One item (the item detail) or every item in the project (the In this project collection).
  target: { itemId: string; name: string; sourceUrl: string | null } | { all: true; names: ReadonlyMap<string, string> };
  // Edit catalog: Refresh, Accept and Reject.
  canEdit: boolean;
  online: boolean;
};

export function RefreshPrices({ state, target, canEdit, online }: RefreshPricesProps) {
  const t = useT();
  const noteId = useId();
  const one = 'itemId' in target ? target : null;
  const checks = useMemo(
    () => (one === null ? state.checks : state.checks.filter((c) => c.itemId === one.itemId)),
    [state.checks, one],
  );
  const running = one === null ? state.running.size > 0 : state.running.has(one.itemId);
  const ends = one === null ? [...state.ended] : state.ended.has(one.itemId) ? [[one.itemId, state.ended.get(one.itemId)!] as const] : [];
  const nameOf = (itemId: string) => (one !== null ? one.name : (('names' in target && target.names.get(itemId)) || ''));
  const couldNot = ends.flatMap(([itemId, end]) =>
    end !== 'done' && end.failed !== 'no_source_link' ? [itemId] : [],
  );
  const noSource = one !== null && (one.sourceUrl === null || ends.some(([, end]) => end !== 'done' && end.failed === 'no_source_link'));
  const finished = !running && ends.some(([, end]) => end === 'done');
  const disabled = !online || running || noSource;
  return (
    <div className={styles.refresh} data-testid="refresh-prices">
      {canEdit ? (
        <div className={styles.refreshRow}>
          <button
            type="button"
            className={styles.add}
            data-testid={one === null ? 'refresh-prices-all' : 'refresh-prices-item'}
            disabled={disabled}
            aria-describedby={!online || noSource ? noteId : undefined}
            onClick={() => state.refresh(one === null ? 'all' : one.itemId)}
          >
            <Icon name="autorenew" size={18} />
            {t(one === null ? 'office.catalog_drawer.refresh.all' : 'office.catalog_drawer.refresh.button')}
          </button>
          {!online ? (
            <span id={noteId} className={styles.footerNote} data-testid="refresh-prices-needs-connection">
              {t('office.catalog_drawer.needs_connection')}
            </span>
          ) : noSource ? (
            <span id={noteId} className={styles.footerNote} data-testid="refresh-prices-no-source">
              {t('office.catalog_drawer.refresh.no_source')}
            </span>
          ) : null}
        </div>
      ) : null}
      <div role="status" aria-live="polite" className={styles.refreshStatus}>
        {running ? <span data-testid="refresh-prices-checking">{t('office.catalog_drawer.refresh.checking')}</span> : null}
        {couldNot.map((itemId) => (
          <span key={itemId} className={styles.footerError} data-testid="refresh-prices-couldnt-check">
            {t('office.catalog_drawer.refresh.couldnt_check', { name: nameOf(itemId) })}
          </span>
        ))}
        {finished && checks.length === 0 ? (
          <span data-testid="refresh-prices-no-changes">{t('office.catalog_drawer.refresh.no_changes')}</span>
        ) : null}
        {state.failed !== null ? (
          <span className={styles.footerError} data-testid="refresh-prices-failed" role="alert">
            {t(state.failed === 'start' ? 'office.catalog_drawer.refresh.start_failed' : 'office.catalog_drawer.refresh.failed')}
          </span>
        ) : null}
      </div>
      {checks.length > 0 ? (
        <section className={styles.checks} data-testid="price-checks" aria-labelledby={`${noteId}-title`}>
          <h3 id={`${noteId}-title`} className={styles.checksTitle}>
            {t('office.catalog_drawer.refresh.list_title')}
          </h3>
          <ul className={styles.checkList}>
            {checks.map((c) => (
              <CheckRow
                key={c.id}
                check={c}
                canDecide={canEdit && online}
                busy={state.deciding.has(c.id)}
                onDecide={(d) => state.decide(c.id, d)}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
