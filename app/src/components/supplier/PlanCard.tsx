'use client';

// EZD-917 (S12 Controls "Plan card box click | Selects box; with Link tool, completes a link. | Linked boxes tinted;
// mismatch amber; ghost dashed", "Amber Not in plan tag ... Selecting it shows a dashed ghost box in the plan", "Plan
// legend ... Linked to a tag; Mismatch or missing; Wall cabinet above; Appliance, not tagged"; board S12 plan card;
// vault/build/assumptions/EZD-917.md Settled "Plan card", "The ghost box for Not in plan"): the read-only plan card.
// Each cabinet run is drawn as an EZD-404 plan strip (run inches: the wall face on top, base boxes toward the room,
// wall cabinets dashed over them), the runs stacked and the whole drawing fitted to the card.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { PlanCallout } from '../../lib/supplier/compare';
import type { GhostBox, PlanBox, SupplierPlan, TagStatus } from '../../lib/supplier/tags';
import { Icon } from '../icon/Icon';
import styles from './SupplierTags.module.css';

const RUN_GAP = 30;
const LABEL = 14;
const MARGIN = 6;
// EZD-919 mismatch callout (board S12: an amber rounded box under the box, two lines, a leader up to the box).
const CALLOUT_H = 13;
const CALLOUT_LEAD = 4;
const CALLOUT_CHAR = 2.3;

export type PlanCardProps = {
  plan: SupplierPlan;
  // Each box's tag state in the open file, by box id (lower case).
  boxStatus: ReadonlyMap<string, TagStatus>;
  selectedBoxId: string | null;
  ghost: GhostBox | null;
  onBox: (id: string) => void;
  // EZD-919 (S12 Controls "Mismatch callout on plan"): the open mismatches' callouts by box id (lower case).
  callouts?: ReadonlyMap<string, PlanCallout>;
};

const key = (id: string) => id.toLowerCase();

export function PlanCard({ plan, boxStatus, selectedBoxId, ghost, onBox, callouts }: PlanCardProps): ReactElement {
  const t = useT();
  const runs = plan.runs.map((run) => {
    const right = Math.max(run.wall?.to ?? 0, ...run.boxes.map((b) => b.x + b.width), 1);
    const left = Math.min(run.wall?.from ?? 0, ...run.boxes.map((b) => b.x), 0);
    const depth = Math.max(24, ...run.boxes.map((b) => b.depth));
    return { run, left, right, depth };
  });
  const width = Math.max(1, ...runs.map((r) => r.right - r.left)) + 2 * MARGIN;
  // Each run's top: the runs above it, each a label, its depth and the gap.
  const tops = runs.map((_, i) =>
    runs.slice(0, i).reduce((y, r) => y + LABEL + r.depth + RUN_GAP, MARGIN) + LABEL,
  );
  const placed = runs.map((r, i) => ({ ...r, top: tops[i] ?? MARGIN + LABEL }));
  const last = placed[placed.length - 1];
  // A callout under the last run needs its own room; the other runs' callouts sit in the gap between runs.
  const lastCallout =
    last !== undefined && callouts !== undefined && last.run.boxes.some((b) => callouts.has(key(b.id)));
  const height = Math.max(
    1,
    last === undefined ? 1 : last.top + last.depth + MARGIN + (lastCallout ? CALLOUT_LEAD + CALLOUT_H : 0),
  );
  const selected = selectedBoxId === null ? null : key(selectedBoxId);

  const box = (b: PlanBox, top: number, x0: number) => {
    const status = boxStatus.get(key(b.id));
    const upper = b.row === 'upper';
    return (
      <g
        key={b.id}
        data-testid="supplier-plan-box"
        data-box-id={b.id}
        data-code={b.code}
        data-row={b.row}
        data-status={status}
        data-selected={selected === key(b.id) ? 'true' : undefined}
        className={[
          styles.planBox,
          upper ? styles.planUpper : '',
          b.appliance ? styles.planAppliance : '',
          status === 'linked' ? styles.planLinked : '',
          status === 'mismatch' ? styles.planMismatch : '',
          selected === key(b.id) ? styles.planSelected : '',
        ].join(' ')}
        onClick={b.isBox ? () => onBox(b.id) : undefined}
      >
        <rect x={b.x - x0} y={top} width={b.width} height={b.depth} />
        <text x={b.x - x0 + b.width / 2} y={top + Math.min(b.depth, 24) / 2} className={styles.planCode}>
          {b.code}
        </text>
      </g>
    );
  };

  const callout = (b: PlanBox, top: number, x0: number) => {
    const c = callouts?.get(key(b.id));
    if (c === undefined) return null;
    const lines = [
      t('office.supplier.callout_report', { code: c.report }),
      t('office.supplier.callout_plan', { code: c.plan }),
    ];
    const w = Math.max(...lines.map((l) => l.length)) * CALLOUT_CHAR + 6;
    const mid = b.x - x0 + b.width / 2;
    const x = Math.min(Math.max(mid - w / 2, 1), Math.max(1, width - w - 1));
    const y = top + b.depth + CALLOUT_LEAD;
    return (
      <g key={`callout-${b.id}`} data-testid="supplier-plan-callout" data-box-id={b.id} className={styles.planCallout}>
        <line x1={mid} y1={top + b.depth} x2={mid} y2={y} />
        <rect x={x} y={y} width={w} height={CALLOUT_H} rx={2.5} />
        <text x={x + w / 2} y={y + 4.5}>
          {lines[0]}
        </text>
        <text x={x + w / 2} y={y + 10}>
          {lines[1]}
        </text>
      </g>
    );
  };

  return (
    <section className={styles.card} data-testid="supplier-plan-card">
      <header className={styles.cardHeader}>
        <Icon name="grid_view" size={16} />
        <span className={styles.cardName}>{t('office.supplier.plan_title')}</span>
        <span className={styles.cardMeta}>{t('office.supplier.plan_sub')}</span>
      </header>
      <div className={styles.planBody}>
        {plan.runs.length === 0 ? (
          <p className={styles.muted} data-testid="supplier-plan-empty">
            {t('office.supplier.plan_empty')}
          </p>
        ) : (
          <svg
            className={styles.planSvg}
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="xMidYMin meet"
            data-testid="supplier-plan"
          >
            {placed.map(({ run, left, top }) => {
              const x0 = left - MARGIN;
              // Base boxes first, wall cabinets over them, as the board draws them.
              const base = run.boxes.filter((b) => b.row === 'base');
              const upper = run.boxes.filter((b) => b.row === 'upper');
              return (
                <g key={run.id} data-testid="supplier-plan-run" data-run-id={run.id}>
                  <text x={MARGIN} y={top - 4} className={styles.planRunName}>
                    {run.name}
                  </text>
                  {run.wall !== null ? (
                    <rect
                      x={run.wall.from - x0}
                      y={top - 3}
                      width={run.wall.to - run.wall.from}
                      height={3}
                      className={styles.planWall}
                    />
                  ) : null}
                  {base.map((b) => box(b, top, x0))}
                  {upper.map((b) => box(b, top, x0))}
                  {run.boxes.map((b) => callout(b, top, x0))}
                  {ghost !== null && key(ghost.runId) === key(run.id) ? (
                    <g data-testid="supplier-plan-ghost" data-code={ghost.code} className={styles.planGhost}>
                      <rect x={ghost.x - x0} y={top} width={ghost.width} height={ghost.depth} />
                      <text x={ghost.x - x0 + ghost.width / 2} y={top + ghost.depth / 2} className={styles.planCode}>
                        ?
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <footer className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={`${styles.swatch} ${styles.swatchLinked}`} />
          {t('office.supplier.legend_linked')}
        </span>
        <span className={styles.legendItem}>
          <span className={`${styles.swatch} ${styles.swatchMismatch}`} />
          {t('office.supplier.legend_mismatch')}
        </span>
        <span className={styles.legendItem}>
          <span className={`${styles.swatch} ${styles.swatchWall}`} />
          {t('office.supplier.legend_wall')}
        </span>
        <span className={styles.legendItem}>
          <span className={`${styles.swatch} ${styles.swatchAppliance}`} />
          {t('office.supplier.legend_appliance')}
        </span>
      </footer>
    </section>
  );
}
