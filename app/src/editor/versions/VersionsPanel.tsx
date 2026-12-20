'use client';
// EZD-122 (board S20 left panel, inspector and status bar; S20 Controls, Permissions; Q-0700 05 "Versions labels and
// panel", 10 permission table; examples 09p "Working-row collapse"; AC-EZD-122-2 to -7, -9): the Versions tab, the
// inspector of an open version and the status bar text. Loaded lazily when the tab first opens (11 Budgets).
// - The list: the Working copy row, then Sent, Named snapshots and Working versions (three rows, then "+ K older ·
//   unsent versions clean up at N days", N from Defaults). A project with no checkpoint shows the Working copy only.
// - A row opens its version read-only (version-view.ts); the Working copy row goes back.
// - The inspector: label, date and time, author, cause and parent; Name snapshot (working rows, Edit model) and
//   Revert to this (Edit model and the lock). Controls the user lacks are hidden (S20 Permissions).
// EZD-2036 (Q-0915; S20 Entry points): a Project history link at the foot of the tab opens the project's read-only
// history page; every member who sees the tab has View projects, the page's permission.
// EZD-3092 (2.5D build spec "Versions"; AC-EZD-3092-3): while a version is open, the compare list under the Working
// copy row: Added, Removed, Moved and Changed, each with its count and its items by name (compare-items.ts). Choosing
// an item fits the plan to it (DiffLayer zoomToDiffItem): an added or moved item at its place in the working copy.
import { useState, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import type { VersionRow } from '../../lib/versions/versions';
import touch from '../../styles/touch.module.css';
import {
  causeText,
  groupVersions,
  versionDate,
  versionDetail,
  versionTitle,
  type Text,
} from './versions-list';
import styles from './VersionsPanel.module.css';
import type { VersionDiff, VersionCompare } from './version-diff';
import { PanelButton } from '../../components/panel/PanelParts';
import {
  compareGroups,
  type CompareGroup,
  type CompareItem,
} from '../../lib/versions/compare-items';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { FloorChoice } from '../floors/floors';
import { zoomToDiffItem } from './DiffLayer';

// EZD-139: the diff layer loads with this module, when the Versions tab or a version first shows.
export { DiffLayer } from './DiffLayer';

type TFn = ReturnType<typeof useT>;

export function textOf(t: TFn, x: Text): string {
  return 'text' in x ? x.text : t(x.key, x.params);
}

export type VersionsPanelProps = {
  // Null while the first list read is on its way.
  rows: VersionRow[] | null;
  failed: boolean;
  // The last row pressed could not be opened.
  openFailed: boolean;
  viewingId: string | null;
  openingId: string | null;
  cleanupAgeDays: number;
  onOpen: (row: VersionRow) => void;
  onBack: () => void;
  timeZone?: string;
  // EZD-139 (Q-0703): the open version's diff against the working copy and the Show changes switch.
  diff?: VersionDiff | null;
  showChanges?: boolean;
  onShowChanges?: (on: boolean) => void;
  // EZD-2036: the Project history page's address; no link without it.
  historyHref?: string;
  // EZD-3092: the open version's objects and the working copy, which name the compare list's items, and what
  // choosing one does.
  compare?: VersionCompare | null;
  objects?: ReadonlyMap<string, ObjectValue> | null;
  working?: ReadonlyMap<string, ObjectValue> | null;
  onShowItem?: (item: CompareItem) => void;
  // EZD-3092: the plan a chosen item is shown on, when no onShowItem is given.
  plan?: { handle: ZoomHandle; floors?: FloorChoice | null } | null;
};

type ZoomHandle = Parameters<typeof zoomToDiffItem>[0];

// EZD-3092: choosing a listed item fits the plan to it, on the chosen floor.
export function showItemOnPlan(
  plan: { handle: ZoomHandle; floors?: FloorChoice | null },
  objects: ReadonlyMap<string, ObjectValue> | null,
  working: ReadonlyMap<string, ObjectValue> | null,
): (item: CompareItem) => void {
  return (item) => {
    if (objects === null) return;
    zoomToDiffItem(plan.handle, item, objects, working, plan.floors?.getState().chosenId ?? null);
  };
}

const GROUP_KEY = {
  added: 'office.versions.compare.added',
  removed: 'office.versions.compare.removed',
  moved: 'office.versions.compare.moved',
  changed: 'office.versions.compare.changed',
} as const;

const GROUP_CLASS = {
  added: styles.cmpAdded,
  removed: styles.cmpRemoved,
  moved: styles.cmpMoved,
  changed: styles.cmpChanged,
} as const;

// EZD-3092: the compare list. A plain function of its groups and t, so a test can press an item.
export function CompareList({
  groups,
  t,
  onShowItem,
}: {
  groups: readonly CompareGroup[];
  t: TFn;
  onShowItem?: (item: CompareItem) => void;
}): ReactElement {
  const none = groups.every((g) => g.items.length === 0);
  return (
    <div className={styles.compare} data-testid="versions-compare">
      <span className={`${styles.lbl} ${styles.lblRule}`}>{t('office.versions.compare.title')}</span>
      {none ? (
        <p className={styles.note} data-testid="versions-compare-none">
          {t('office.versions.compare.none')}
        </p>
      ) : (
        groups.map((g) => (
          <div key={g.kind} className={styles.cmpGroup} data-testid={`versions-compare-${g.kind}`}>
            <div className={styles.cmpHead}>
              <span className={`${styles.cmpDot} ${GROUP_CLASS[g.kind]}`} aria-hidden="true" />
              <span className={styles.cmpName}>{t(GROUP_KEY[g.kind])}</span>
              <span className={styles.cmpCount} data-testid="versions-compare-count">
                {g.items.length}
              </span>
            </div>
            {g.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`${styles.cmpItem} ${touch.target}`}
                data-testid="versions-compare-item"
                data-item-id={item.id}
                onClick={() => onShowItem?.(item)}
              >
                {textOf(t, item.name)}
              </button>
            ))}
          </div>
        ))
      )}
    </div>
  );
}

function Row({
  row,
  on,
  icon,
  onOpen,
  t,
  timeZone,
}: {
  row: VersionRow;
  on: boolean;
  icon: ReactNode;
  onOpen: (row: VersionRow) => void;
  t: TFn;
  timeZone?: string;
}) {
  const detail = versionDetail(row, timeZone)
    .map((x) => textOf(t, x))
    .join(' · ');
  return (
    <button
      type="button"
      className={`${styles.vr} ${on ? styles.vrOn : ''} ${touch.target}`}
      aria-pressed={on}
      data-testid="version-row"
      data-version-id={row.id}
      onClick={() => onOpen(row)}
    >
      {icon}
      <span className={styles.vt}>
        <span
          className={row.isSent || row.isSnapshot ? styles.title : `${styles.title} ${styles.mono}`}
        >
          {textOf(t, versionTitle(row, timeZone))}
        </span>
        {detail === '' ? null : <span className={styles.vs}>{detail}</span>}
      </span>
      {row.isSent ? (
        <span className={styles.lock}>
          <Icon name="lock" size={16} />
        </span>
      ) : null}
    </button>
  );
}

export function VersionsPanel({
  rows,
  failed,
  openFailed,
  viewingId,
  openingId,
  cleanupAgeDays,
  onOpen,
  onBack,
  timeZone,
  historyHref,
  compare = null,
  objects = null,
  working = null,
  onShowItem,
  plan = null,
}: VersionsPanelProps): ReactElement {
  const t = useT();
  const groups = rows === null ? null : groupVersions(rows);
  const row = (r: VersionRow, icon: ReactNode) => (
    <Row
      key={r.id}
      row={r}
      on={viewingId === r.id || openingId === r.id}
      icon={icon}
      onOpen={onOpen}
      t={t}
      timeZone={timeZone}
    />
  );
  return (
    <div className={styles.panel} data-testid="versions-panel">
      <div className={styles.top}>
        <button
          type="button"
          className={`${styles.vr} ${styles.working} ${viewingId === null ? styles.vrOn : ''} ${touch.target}`}
          aria-pressed={viewingId === null}
          data-testid="version-working-copy"
          onClick={onBack}
        >
          <span className={`${styles.ic} ${styles.icWorking}`}>
            <Icon name="edit" size={14} />
          </span>
          <span className={styles.vt}>
            <span className={styles.titleStrong}>{t('office.versions.working_copy')}</span>
          </span>
        </button>
      </div>
      {viewingId !== null && compare !== null ? (
        <CompareList
          groups={compareGroups(compare, objects, working)}
          t={t}
          onShowItem={onShowItem ?? (plan === null ? undefined : showItemOnPlan(plan, objects, working))}
        />
      ) : null}
      {failed ? (
        <p className={styles.note} role="alert">
          {t('office.versions.load_failed')}
        </p>
      ) : null}
      {openFailed ? (
        <p className={styles.note} role="alert" data-testid="versions-open-failed">
          {t('office.versions.open_failed')}
        </p>
      ) : null}
      {groups !== null && rows !== null && rows.length > 0 ? (
        <>
          <span className={styles.lbl} data-testid="versions-group-sent">
            {t('office.versions.group.sent')}
          </span>
          <div className={styles.list}>
            {groups.sent.map((r) =>
              row(
                r,
                <span className={`${styles.ic} ${styles.icSent}`}>
                  {r.versionNo === null ? '' : `V${r.versionNo}`}
                </span>,
              ),
            )}
          </div>
          <span
            className={`${styles.lbl} ${styles.lblRule}`}
            data-testid="versions-group-snapshots"
          >
            {t('office.versions.group.snapshots')}
          </span>
          <div className={styles.list}>
            {groups.snapshots.map((r) =>
              row(
                r,
                <span className={`${styles.ic} ${styles.icSnapshot}`}>
                  <Icon name="library_add_check" size={14} />
                </span>,
              ),
            )}
          </div>
          <span className={`${styles.lbl} ${styles.lblRule}`} data-testid="versions-group-working">
            {t('office.versions.group.working')}
          </span>
          <div className={styles.list}>
            {groups.working.map((r) =>
              row(
                r,
                <span className={`${styles.ic} ${styles.icHistory}`}>
                  <Icon name="history" size={14} />
                </span>,
              ),
            )}
            {groups.older > 0 ? (
              <div className={styles.older} data-testid="versions-older">
                {t('office.versions.older', { count: groups.older, days: cleanupAgeDays })}
              </div>
            ) : null}
          </div>
        </>
      ) : null}
      {historyHref === undefined ? null : (
        <a className={`${styles.historyLink} ${touch.target}`} href={historyHref} data-testid="versions-history-link">
          <Icon name="history" size={14} />
          <span>{t('office.history.link')}</span>
        </a>
      )}
    </div>
  );
}

export type VersionInspectorProps = {
  row: VersionRow;
  rows: VersionRow[];
  // Edit model granted (Name snapshot needs no lock, Q-0700 10).
  canEditModel: boolean;
  // Edit model and holding the lock (Revert, Q-0700 10).
  canRevert: boolean;
  onName: (name: string) => Promise<string | null>;
  onRevert: () => void;
  reverting: boolean;
  error: string | null;
  timeZone?: string;
};

export function VersionInspector({
  row,
  rows,
  canEditModel,
  canRevert,
  onName,
  onRevert,
  reverting,
  error,
  timeZone,
}: VersionInspectorProps): ReactElement {
  const t = useT();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const title = textOf(t, versionTitle(row, timeZone));
  const when = versionDate(row.createdAt, timeZone);
  const cause = row.isSent ? { key: 'office.versions.cause.send' as const } : causeText(row);
  const parent = rows.find((r) => r.id === row.parentId);
  const working = !row.isSent && !row.isSnapshot;
  const kv = (k: string, v: string, id: string) => (
    <div className={styles.kv} data-testid={`version-detail-${id}`}>
      <span className={styles.k}>{k}</span>
      <span>{v}</span>
    </div>
  );
  const none = t('office.versions.detail.none');
  return (
    <div className={styles.inspector} data-testid="version-inspector">
      <h2 className={styles.h}>{title}</h2>
      {kv(t('office.versions.detail.when'), t('office.versions.when', when), 'when')}
      {kv(t('office.versions.detail.author'), row.author ?? none, 'author')}
      {kv(t('office.versions.detail.cause'), cause === null ? none : textOf(t, cause), 'cause')}
      {kv(
        t('office.versions.detail.parent'),
        parent === undefined ? none : textOf(t, versionTitle(parent, timeZone)),
        'parent',
      )}
      {canEditModel && working ? (
        <form
          className={styles.nameForm}
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() === '' || saving) return;
            setSaving(true);
            void onName(name).then((err) => {
              setSaving(false);
              if (err === null) setName('');
            });
          }}
        >
          <label className={styles.k} htmlFor="version-snapshot-name">
            {t('office.versions.name_label')}
          </label>
          <input
            id="version-snapshot-name"
            className={styles.input}
            data-testid="version-snapshot-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <PanelButton
            size="panel"
            submit
            className={`${styles.btn} ${touch.target}`}
            data-testid="version-name-snapshot"
            disabled={name.trim() === '' || saving}
          >
            {t('office.versions.name_snapshot')}
          </PanelButton>
        </form>
      ) : null}
      {canRevert ? (
        <div className={styles.actions}>
          <PanelButton
            size="panel"
            className={`${styles.btn} ${touch.target}`}
            data-testid="version-revert"
            disabled={reverting}
            onClick={onRevert}
          >
            <Icon name="history" size={18} />
            {t('office.versions.revert')}
          </PanelButton>
          <p className={styles.note}>{t('office.versions.revert_note', { label: title })}</p>
        </div>
      ) : null}
      {error === null ? null : (
        <p className={styles.error} role="alert" data-testid="version-error">
          {error}
        </p>
      )}
    </div>
  );
}

export type VersionsStatusProps = {
  rows: VersionRow[] | null;
  viewing: VersionRow | null;
  onBack: () => void;
  timeZone?: string;
  // EZD-139 (Q-0703): the open version's diff against the working copy and the Show changes switch.
  diff?: (VersionDiff & { readonly moved?: readonly string[] }) | null;
  showChanges?: boolean;
  onShowChanges?: (on: boolean) => void;
};

// The status bar while the Versions tab is open or a version is shown: "Viewing <label> · read-only" with Back to
// working copy, then "Sent N · Snapshots N · Working N". EZD-139 (Q-0703): while a version is open, the chip
// "N changed · N removed · N added since" and the Show changes switch, on by default.
export function VersionsStatus({
  rows,
  viewing,
  onBack,
  timeZone,
  diff = null,
  showChanges = true,
  onShowChanges,
}: VersionsStatusProps): ReactElement {
  const t = useT();
  const counts = rows === null ? null : groupVersions(rows).counts;
  return (
    <span className={styles.status} data-testid="versions-status">
      {viewing === null ? null : (
        <>
          <span data-testid="versions-viewing">
            {t('office.versions.viewing', { label: textOf(t, versionTitle(viewing, timeZone)) })}
          </span>
          <button
            type="button"
            className={`${styles.back} ${touch.target}`}
            data-testid="versions-back"
            onClick={onBack}
          >
            {t('office.versions.back')}
          </button>
          {diff === null ? null : (
            <>
              <span className={styles.diffChip} data-testid="versions-diff-counts">
                {t('office.versions.diff_counts', {
                  // EZD-3092: a moved item is a change too; the chip's words stay as Q-0703 gave them.
                  changed: diff.changed.length + (diff.moved?.length ?? 0),
                  removed: diff.removed.length,
                  added: diff.added.length,
                })}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showChanges}
                className={`${styles.diffSwitch} ${touch.hitArea}`}
                data-testid="versions-show-changes"
                onClick={() => onShowChanges?.(!showChanges)}
              >
                <span className={styles.diffKnob} aria-hidden="true" />
                <span>{t('office.versions.show_changes')}</span>
              </button>
            </>
          )}
        </>
      )}
      {counts === null ? null : (
        <span data-testid="versions-counts">
          {t('office.versions.counts', {
            sent: counts.sent,
            snapshots: counts.snapshots,
            working: counts.working,
          })}
        </span>
      )}
    </span>
  );
}
