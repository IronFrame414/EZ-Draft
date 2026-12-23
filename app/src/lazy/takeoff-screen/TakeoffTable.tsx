// EZD-1613 (S19 Controls "Group by Room / Trade", "Line row ... click highlights source objects on plan"; S19 Data
// shown; S19 States; AC-EZD-1613-1; board S19; vault/build/assumptions/EZD-1613.md Settled "Line click", "Unit cost and
// Cost columns", "States", "Source picker"): the table in the plan's place while the Takeoff tab is open.
// - A line press selects the line's source objects on the plan and shows the first (highlightLine), and makes the
//   line the inspector's. "Show on plan" (inspector) puts the plan in the table's place with that selection, and
//   "Back to takeoff" brings the table back.
// - Unit cost and Cost only with See company costs; a line with no item shows "—".
// - No Push to EZ Binder estimate (Q-0919).
// EZD-1615 (S19 Controls "Export CSV | Header or table | Material list CSV. | Export permission."; S19 Decision 4;
// AC-EZD-1615-1; vault/build/assumptions/EZD-1615.md Settled "Format", "Cost columns"): with Export only, "Export CSV"
// in the table's head downloads every line of the shown source (not only the filtered rows), built in the browser;
// Unit cost and Cost columns only with See company costs. Off until the shown source's lines are worked out.
// EZD-3097 (audit decision 7: the takeoff counts every non-demo wall; "new work only" stays as a view option;
// vault/build/assumptions/EZD-3097.md): "Show  All work | New work only" in the head sets the working copy's scope for
// the page's session (never a model change). A sent version's stored takeoff is all work, so with a version shown the
// control rests on All work and is off; "{n} lines differ" compares only all-work lines with the stored takeoff.
import type { TakeoffScope } from '@ezdraft/geometry/takeoff';
import { useEffect, type ReactElement } from 'react';
import { Tab, Tabs } from '../../components/panel/Tabs';
import { downloadCsv } from '../../components/shell/export-actions';
import { useT } from '../../lib/messages';
import {
  differingLines,
  filterLines,
  groupLines,
  lineCost,
  lineItemId,
  moneyText,
  qtyText,
  unitKey,
  type TakeoffViewLine,
} from '../../lib/takeoff/takeoff-lines';
import { highlightLine } from '../../lib/takeoff/takeoff-ui';
import {
  lineLabel,
  orderText,
  roomLabel,
  takeoffCsvFile,
  timeText,
  tradeLabel,
  type T,
} from './labels';
import {
  useTakeoffScreen,
  useTakeoffUi,
  useUnitCosts,
  versionLabelOf,
  type TakeoffPartProps,
} from './use-takeoff-screen';
import styles from './TakeoffScreen.module.css';

/** AC-EZD-1613-1: the line becomes the inspector's, and its objects are selected and shown on the plan. */
export function pressLine(p: Pick<TakeoffPartProps, 'ui' | 'ready'>, line: TakeoffViewLine): void {
  p.ui.update({ lineId: line.id });
  const { selection, plan } = p.ready.controllers;
  highlightLine(line, { select: selection.select, showObject: plan.handle.showObject });
}

/** EZD-3097: the working copy's scope; a view choice only, so the model is not touched. */
export function chooseScope(p: Pick<TakeoffPartProps, 'ui'>, scope: TakeoffScope): void {
  if (p.ui.get().scope === scope) return;
  p.ui.update({ scope, lineId: null });
}

export function showOnPlan(p: Pick<TakeoffPartProps, 'ui' | 'ready'>, line: TakeoffViewLine): void {
  pressLine(p, line);
  p.ui.update({ planShown: true });
}

/** EZD-1615: the shown source's CSV, handed to `save` (the browser's download outside tests). */
export function exportTakeoffCsv(
  p: Pick<TakeoffPartProps, 'ui' | 'ready' | 'canSeeCosts'>,
  unitCostOf: (line: TakeoffViewLine) => number | null,
  t: T,
  save: (name: string, csv: string) => void = downloadCsv,
): void {
  const s = p.ui.get();
  if (s.lines === null) return;
  const file = takeoffCsvFile(
    {
      lines: s.lines,
      source: s.source,
      projectName: p.ready.session.model.project.name,
      costs: p.canSeeCosts ? { unitCostOf } : null,
    },
    t,
  );
  save(file.name, file.csv);
}

function WasteCell({ line, t }: { line: TakeoffViewLine; t: T }): ReactElement {
  if (line.waste === null) return <span className={styles.muted}>{t('office.takeoff.na')}</span>;
  if (line.waste.pct === null)
    return (
      <span className={`${styles.waste} ${styles.wasteMissing}`}>{t('office.takeoff.set')}</span>
    );
  return <span className={styles.waste}>{`${line.waste.pct}%`}</span>;
}

function LineRow({
  line,
  selected,
  costs,
  unitCost,
  t,
  onPress,
}: {
  line: TakeoffViewLine;
  selected: boolean;
  costs: boolean;
  unitCost: number | null;
  t: T;
  onPress: () => void;
}): ReactElement {
  const order = orderText(line, t);
  const cost = lineCost(line, unitCost);
  const none = t('office.takeoff.no_value');
  return (
    <tr
      className={styles.line}
      aria-selected={selected}
      data-testid="takeoff-line"
      data-line-id={line.id}
      data-source-ids={line.sourceIds.join(' ')}
      tabIndex={0}
      onClick={onPress}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPress();
        }
      }}
    >
      <td>{lineLabel(line, t)}</td>
      <td className={styles.muted}>
        {t('office.takeoff.objects', { count: line.sourceIds.length })}
      </td>
      <td className={styles.num}>{qtyText(line.qty, line.unit)}</td>
      <td className={styles.muted}>{t(unitKey(line.unit))}</td>
      <td className={styles.num}>
        <WasteCell line={line} t={t} />
      </td>
      <td className={styles.num}>
        {line.total === null ? (
          <span className={styles.muted}>{t('office.takeoff.na')}</span>
        ) : (
          qtyText(line.total, line.unit)
        )}
      </td>
      <td>
        {order ??
          (line.order !== null ? (
            <span className={styles.muted}>{t('office.takeoff.set_in_defaults')}</span>
          ) : null)}
      </td>
      {costs ? (
        <>
          <td className={styles.num} data-testid="takeoff-unit-cost">
            {unitCost === null ? none : moneyText(unitCost)}
          </td>
          <td className={styles.num} data-testid="takeoff-cost">
            {cost === null ? none : moneyText(cost)}
          </td>
        </>
      ) : null}
    </tr>
  );
}

export function TakeoffTable(p: TakeoffPartProps): ReactElement {
  const t = useT() as T;
  useTakeoffScreen(p, (row) => versionLabelOf(row, t));
  const s = useTakeoffUi(p.ui);
  const unitCosts = useUnitCosts(p.projectId, p.canSeeCosts);
  // The table comes back each time the tab opens.
  useEffect(() => p.ui.update({ planShown: false }), [p.ui]);

  if (s.planShown)
    return (
      <button
        type="button"
        className={styles.back}
        data-testid="takeoff-back"
        onClick={() => p.ui.update({ planShown: false })}
      >
        {t('office.takeoff.back')}
      </button>
    );

  const all = s.lines ?? [];
  const lines = filterLines(all, { room: s.room, hiddenTrades: s.hiddenTrades });
  const groups = groupLines(lines, s.groupBy);
  const objects = p.ready.session.store.getState().objects;
  const unitCostOf = (line: TakeoffViewLine): number | null => {
    if (!p.canSeeCosts) return null;
    const item = lineItemId(line, (id) => objects.get(id));
    return item === null ? null : (unitCosts.get(item) ?? null);
  };
  let total = 0;
  if (p.canSeeCosts) for (const l of lines) total += lineCost(l, unitCostOf(l)) ?? 0;
  const version = s.source.kind === 'version';
  const scope: TakeoffScope = version ? 'all' : s.scope;
  const differ =
    s.newest !== null &&
    s.lines !== null &&
    scope === 'all' &&
    !(s.source.kind === 'version' && s.source.id === s.newest.versionId)
      ? differingLines(s.lines, s.newest.lines)
      : 0;
  const columns = 7 + (p.canSeeCosts ? 2 : 0);

  return (
    // The plan's edit keys (Delete, arrows) stay with the plan: a key pressed in the table, with the plan hidden behind
    // it, does not reach them.
    <section
      className={styles.screen}
      data-testid="takeoff-table"
      aria-label={t('office.takeoff.title')}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className={styles.head}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>{t('office.takeoff.title')}</h2>
          <span className={styles.sub} data-testid="takeoff-summary">
            {s.status === 'computing'
              ? t('office.takeoff.recomputing')
              : `${t('office.takeoff.lines', { count: all.length })}${
                  s.computedAt === null
                    ? ''
                    : ` · ${t('office.takeoff.recomputed', { time: timeText(s.computedAt) })}`
                }`}
          </span>
        </div>
        {differ > 0 && s.newest !== null ? (
          <span className={styles.differ} data-testid="takeoff-differ">
            {t('office.takeoff.differ', { count: differ, label: s.newest.label })}
          </span>
        ) : null}
        <span className={styles.spacer} />
        <div className={styles.groupBy}>
          <span>{t('office.takeoff.scope')}</span>
          <Tabs kind="radio" look="segments" label={t('office.takeoff.scope')}>
            <Tab
              selected={scope === 'all'}
              disabled={version}
              data-testid="takeoff-scope-all"
              onClick={() => chooseScope(p, 'all')}
            >
              {t('office.takeoff.scope_all')}
            </Tab>
            <Tab
              selected={scope === 'new'}
              disabled={version}
              data-testid="takeoff-scope-new"
              onClick={() => chooseScope(p, 'new')}
            >
              {t('office.takeoff.scope_new')}
            </Tab>
          </Tabs>
        </div>
        <div className={styles.groupBy}>
          <span>{t('office.takeoff.group_by')}</span>
          <Tabs kind="radio" look="segments" label={t('office.takeoff.group_by')}>
            <Tab
              selected={s.groupBy === 'room'}
              data-testid="takeoff-group-room"
              onClick={() => p.ui.update({ groupBy: 'room' })}
            >
              {t('office.takeoff.group_room')}
            </Tab>
            <Tab
              selected={s.groupBy === 'trade'}
              data-testid="takeoff-group-trade"
              onClick={() => p.ui.update({ groupBy: 'trade' })}
            >
              {t('office.takeoff.group_trade')}
            </Tab>
          </Tabs>
        </div>
        {p.canExport === true ? (
          <button
            type="button"
            className={styles.exportButton}
            data-testid="takeoff-export-csv"
            disabled={s.status !== 'ready' || s.lines === null || all.length === 0}
            onClick={() => exportTakeoffCsv(p, unitCostOf, t)}
          >
            {t('office.takeoff.export_csv')}
          </button>
        ) : null}
      </div>
      <div className={styles.body}>
        {s.status === 'failed' ? (
          <p className={styles.message} role="alert">
            {t('office.takeoff.failed')}
          </p>
        ) : s.lines !== null && all.length === 0 ? (
          <p className={styles.message} data-testid="takeoff-empty">
            {t('office.takeoff.empty')}
          </p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t('office.takeoff.col.item')}</th>
                <th>{t('office.takeoff.col.source')}</th>
                <th className={styles.num}>{t('office.takeoff.col.qty')}</th>
                <th>{t('office.takeoff.col.unit')}</th>
                <th className={styles.num}>{t('office.takeoff.col.waste')}</th>
                <th className={styles.num}>{t('office.takeoff.col.total')}</th>
                <th>{t('office.takeoff.col.order')}</th>
                {p.canSeeCosts ? (
                  <>
                    <th className={styles.num}>{t('office.takeoff.col.each')}</th>
                    <th className={styles.num}>{t('office.takeoff.col.cost')}</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows
                  key={g.id}
                  head={g.kind === 'room' ? roomLabel(g.roomName, t) : tradeLabel(g.trade ?? '', t)}
                  parts={g.parts.map((part) => ({
                    id: part.id,
                    label:
                      g.kind === 'room'
                        ? tradeLabel(part.label ?? '', t)
                        : roomLabel(part.label, t),
                    lines: part.lines,
                  }))}
                  columns={columns}
                  render={(line) => (
                    <LineRow
                      key={line.id}
                      line={line}
                      selected={line.id === s.lineId}
                      costs={p.canSeeCosts}
                      unitCost={unitCostOf(line)}
                      t={t}
                      onPress={() => pressLine(p, line)}
                    />
                  )}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
      {p.canSeeCosts ? (
        <div className={styles.foot} data-testid="takeoff-cost-note">
          <span>{t('office.takeoff.cost_note')}</span>
          <span className={styles.spacer} />
          <span>{t('office.takeoff.total')}</span>
          <strong>{moneyText(total)}</strong>
        </div>
      ) : null}
    </section>
  );
}

function GroupRows({
  head,
  parts,
  columns,
  render,
}: {
  head: string;
  parts: { id: string; label: string; lines: readonly TakeoffViewLine[] }[];
  columns: number;
  render: (line: TakeoffViewLine) => ReactElement;
}): ReactElement {
  return (
    <>
      <tr className={styles.groupRow} data-testid="takeoff-group">
        <td colSpan={columns}>{head}</td>
      </tr>
      {parts.map((part) => (
        <PartRows
          key={part.id}
          label={part.label}
          lines={part.lines}
          columns={columns}
          render={render}
        />
      ))}
    </>
  );
}

function PartRows({
  label,
  lines,
  columns,
  render,
}: {
  label: string;
  lines: readonly TakeoffViewLine[];
  columns: number;
  render: (line: TakeoffViewLine) => ReactElement;
}): ReactElement {
  return (
    <>
      <tr className={styles.partRow}>
        <td colSpan={columns}>{label}</td>
      </tr>
      {lines.map(render)}
    </>
  );
}
