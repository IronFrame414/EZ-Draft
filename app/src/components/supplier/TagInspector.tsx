'use client';

// EZD-919 (S12 Layout "Inspector: tag header; linked box card; 2020 report vs plan comparison; mismatches list; info
// note; mismatch actions"; S12 Controls Linked box card open, Comparison table, Mismatch row, Update plan to match, Keep
// plan, flag to supplier; S12 States "View-only (lock elsewhere): ... Update plan disabled", "Offline: ... Flag disabled
// with a Needs connection note"; Decisions 9; board S12 inspector; vault/build/assumptions/EZD-919.md Settled rows): the
// selected tag against its order line and plan box, the file's open mismatches and the two ways to resolve one. Pure
// view: the screen owns the calls.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { formatUserDate } from '../../lib/users/users';
import {
  compareTag,
  fillerWidth,
  inchesText as formatInches,
  isFaceLayout,
  tagBox,
  tagLine,
  type CompareData,
  type CompareRow,
  type Comparison,
  type PlanSlot,
} from '../../lib/supplier/compare';
import { boxPlace, type PlanRunFit, type SupplierPlan, type SupplierTag, type TagStatus } from '../../lib/supplier/tags';
import { Icon } from '../icon/Icon';
import styles from './TagInspector.module.css';

const inch = (n: number) => `${formatInches(n)}"`;

export type InspectorActions = {
  // Edit model held and the lock writable (S12 Permissions "Update plan to match: Edit model, plus edit lock").
  canUpdate: boolean;
  // Flag to supplier held (Decisions 6).
  canFlag: boolean;
  online: boolean;
  busy: 'update' | 'flag' | null;
  // The link of the flag just sent for this tag (Copy link exists only in the flag's answer, as Q-0700's send).
  link: string | null;
  notice: MessageKey | null;
  onUpdate: () => void;
  onFlag: () => void;
  onCopy: () => void;
};

function faceText(t: ReturnType<typeof useT>, layout: string | null, raw: string | null): string {
  if (layout !== null && isFaceLayout(layout)) return t(`office.supplier.face.${layout}` as MessageKey);
  return raw ?? '—';
}

function cells(t: ReturnType<typeof useT>, row: CompareRow): { report: string; plan: string } {
  switch (row.key) {
    case 'code':
      return { report: row.report, plan: row.plan ?? '—' };
    case 'width':
      return {
        report: row.report === null ? '—' : inch(row.report),
        plan: row.plan === null ? '—' : inch(row.plan),
      };
    case 'face':
      // An unmapped face shows "—" (Settled "Comparison rows").
      return { report: row.report === null ? '—' : faceText(t, row.report, null), plan: faceText(t, row.plan, null) };
    case 'finish':
      return { report: row.report ?? '—', plan: row.plan ?? '—' };
    case 'order_line':
      return { report: row.report === null ? '—' : t('office.supplier.compare.line_no', { n: row.report }), plan: '—' };
  }
}

/** The fit chip of the run the box stands in (EZD-407 wording and colours). */
export function FitChip({ fit }: { fit: PlanRunFit }): ReactElement {
  const t = useT();
  const params = {
    run: inch(fit.total),
    wall: inch(fit.wallLength),
    scribe: inch(fit.scribe),
    gap: inch(Math.abs(fit.gap)),
  };
  const text = fit.fits
    ? t('office.cabinets.fit.fits', params)
    : fit.gap < 0
      ? t('office.cabinets.fit.long', params)
      : t('office.cabinets.fit.short', params);
  return (
    <p
      className={fit.fits ? styles.fit : `${styles.fit} ${styles.fitMismatch}`}
      role="status"
      data-testid="supplier-fit-chip"
      data-fit={fit.fits ? 'fits' : 'mismatch'}
    >
      <Icon name={fit.fits ? 'check' : 'error'} size={16} />
      {text}
    </p>
  );
}

// The mismatch row's title as the board writes it: '2020 report says B18 + 3" filler, plan has B21'. A filler is
// written by its width, on the report side and on the plan side alike; the "B18 + F3" form is the plan callout's.
function mismatchTitle(t: ReturnType<typeof useT>, tag: SupplierTag, c: Comparison): string {
  if (tag.status === 'not_in_plan') return t('office.supplier.not_in_plan', { code: tag.code });
  const code = c.line?.code ?? tag.code;
  const report =
    c.filler === null ? code : t('office.supplier.mismatch_filler', { code, width: inch(fillerWidth(c.filler)) });
  const plan =
    c.planBoxCode === null
      ? '—'
      : c.planFillerWidth === null
        ? c.planBoxCode
        : t('office.supplier.mismatch_filler', { code: c.planBoxCode, width: inch(c.planFillerWidth) });
  return t('office.supplier.mismatch_says', { report, plan });
}

export function TagInspector({
  tag,
  tags,
  plan,
  data,
  boxes,
  mismatches,
  supplierName,
  projectHref,
  actions,
  onSelectTag,
}: {
  tag: SupplierTag | null;
  tags: readonly SupplierTag[];
  plan: SupplierPlan;
  data: CompareData;
  boxes: ReadonlyMap<string, PlanSlot>;
  mismatches: readonly { tag: SupplierTag; comparison: Comparison }[];
  supplierName: string | null;
  projectHref: string;
  actions: InspectorActions;
  onSelectTag: (id: string) => void;
}): ReactElement {
  const t = useT();
  const slot = tag === null ? null : tagBox(tag, boxes);
  const comparison =
    tag === null ? null : compareTag(tag, tagLine(tag, data), data.lines, slot);
  const flaggedAt = tag === null ? undefined : data.flags[tag.id];
  const open = tag !== null && mismatches.some((m) => m.tag.id === tag.id);
  const status: TagStatus | null =
    tag === null ? null : open ? (tag.status === 'not_in_plan' ? 'not_in_plan' : 'mismatch') : tag.status;
  const place = tag === null ? null : boxPlace(plan, tag.boxId);
  const run =
    slot === null
      ? null
      : (plan.runs.find((r) => r.boxes.some((b) => b.id.toLowerCase() === slot.box.id.toLowerCase())) ?? null);
  const box = slot?.box ?? null;
  // The info note (S12 Layout "info note"; Settled "Field measure in the note and info line"): the host wall's model
  // length labelled as measured, the same value as the flag note's wall line, with the run's scribe when it has one.
  const infoWall = open && run !== null && run.wall !== null ? run.wall.to - run.wall.from : null;
  const infoScribe = run?.fit?.scribe ?? 0;

  const lineOf = (m: { tag: SupplierTag; comparison: Comparison }) => {
    const parts: string[] = [];
    const p = boxPlace(plan, m.tag.boxId);
    if (p !== null) parts.push(t('office.supplier.tag_location', { run: p.run, n: p.n }));
    if (m.comparison.line !== null) parts.push(t('office.supplier.mismatch_line', { n: m.comparison.line.lineNo }));
    const width = m.comparison.rows[1];
    if (m.comparison.sameOverall && width?.key === 'width' && width.report !== null) {
      parts.push(t('office.supplier.mismatch_same', { width: inch(width.report) }));
    }
    return parts.join(' · ');
  };

  const flagNote: MessageKey | null = !data.supplierEmail
    ? 'office.supplier.flag_no_email'
    : !actions.online
      ? 'office.supplier.flag_needs_connection'
      : null;
  const flagged = flaggedAt !== undefined ? formatUserDate(flaggedAt, new Date()) : null;
  const canAct = tag !== null && open;
  const updateOff =
    !canAct || !actions.canUpdate || actions.busy !== null || box === null || comparison?.line === null;
  const flagOff = !canAct || !actions.canFlag || actions.busy !== null || flagNote !== null;

  return (
    <div className={styles.inspector} data-testid="supplier-inspector">
      {tag === null ? (
        <p className={styles.empty}>{t('office.supplier.inspector_empty')}</p>
      ) : (
        <>
          <header className={styles.header}>
            <h2 className={styles.title}>{t('office.supplier.tag_title', { code: tag.code })}</h2>
            {status !== null ? (
              <span
                className={status === 'linked' ? styles.pillLinked : status === 'unlinked' ? styles.pill : styles.pillWarn}
                data-testid="supplier-inspector-status"
                data-status={status}
              >
                {t(`office.supplier.status.${status}` as MessageKey)}
              </span>
            ) : null}
          </header>
          <p className={styles.sub}>
            {t('office.supplier.tag_sub', {
              n: tags.findIndex((x) => x.id === tag.id) + 1,
              of: tags.length,
              view: tag.view,
            })}
          </p>
          {box !== null ? (
            <div className={styles.boxCard} data-testid="supplier-linked-box">
              <div>
                <p className={styles.boxName}>
                  {place === null ? box.code : t('office.supplier.tag_location', { run: place.run, n: place.n })}
                </p>
                <p className={styles.boxSize}>
                  {t('office.supplier.box_size', {
                    code: box.code,
                    size: [box.width, box.depth, box.height ?? null]
                      .filter((n): n is number => n !== null)
                      .map((n) => formatInches(n))
                      .join(' × '),
                  })}
                </p>
              </div>
              <a className={styles.open} href={projectHref} title={t('office.supplier.open_box')}>
                <Icon name="arrow_forward" size={18} />
                <span className={styles.srOnly}>{t('office.supplier.open_box')}</span>
              </a>
            </div>
          ) : null}
          {run?.fit ? <FitChip fit={run.fit} /> : null}
          {comparison !== null && box !== null ? (
            <table className={styles.compare} data-testid="supplier-compare">
              <thead>
                <tr>
                  <th />
                  <th scope="col">{t('office.supplier.compare_report')}</th>
                  <th scope="col">{t('office.supplier.compare_plan')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((row) => {
                  const c = cells(t, row);
                  return (
                    <tr
                      key={row.key}
                      className={row.ok === false ? styles.rowMismatch : undefined}
                      data-testid={`supplier-compare-${row.key}`}
                      data-ok={row.ok === null ? 'none' : String(row.ok)}
                    >
                      <th scope="row">{t(`office.supplier.compare.${row.key}` as MessageKey)}</th>
                      <td>{c.report}</td>
                      <td>{c.plan}</td>
                      <td className={styles.mark}>
                        {row.ok === true ? (
                          <span className={styles.ok} title={t('office.supplier.compare.agrees')}>
                            <Icon name="check" size={16} />
                          </span>
                        ) : row.ok === false ? (
                          <span className={styles.bad} title={t('office.supplier.compare.differs')}>
                            <Icon name="error" size={16} />
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : null}
        </>
      )}

      <section className={styles.section} data-testid="supplier-mismatches">
        <h3 className={styles.sectionTitle}>
          {t('office.supplier.mismatches_title')}
          <span className={styles.count}>{mismatches.length}</span>
        </h3>
        {mismatches.length === 0 ? (
          <p className={styles.muted}>{t('office.supplier.mismatches_none')}</p>
        ) : (
          <ul className={styles.mismatchList}>
            {mismatches.map((m) => (
              <li key={m.tag.id}>
                <button
                  type="button"
                  className={styles.mismatch}
                  aria-pressed={tag?.id === m.tag.id}
                  data-testid="supplier-mismatch-row"
                  onClick={() => onSelectTag(m.tag.id)}
                >
                  <Icon name={m.tag.status === 'not_in_plan' ? 'help' : 'error'} size={16} />
                  <span>
                    <span className={styles.mismatchTitle}>{mismatchTitle(t, m.tag, m.comparison)}</span>
                    <span className={styles.mismatchLine}>{lineOf(m)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {infoWall !== null ? (
        <p className={styles.info} data-testid="supplier-info-note">
          <Icon name="info" size={16} />
          <span>
            {infoScribe > 0
              ? t('office.supplier.info_wall_scribe', { length: inch(infoWall), scribe: inch(infoScribe) })
              : t('office.supplier.info_wall', { length: inch(infoWall) })}
          </span>
        </p>
      ) : null}

      {tag !== null ? (
        <section className={styles.actions} data-testid="supplier-actions">
          <p className={styles.muted}>{t('office.supplier.for_selected')}</p>
          {flagged !== null ? (
            <p className={styles.flagged} data-testid="supplier-flagged">
              <Icon name="report" size={16} />
              {t('office.supplier.flagged_on', { date: t(flagged.key, flagged.params) })}
            </p>
          ) : null}
          <button
            type="button"
            className={styles.primary}
            disabled={updateOff}
            data-testid="supplier-update-plan"
            onClick={actions.onUpdate}
          >
            <Icon name="compare_arrows" size={18} />
            {t('office.supplier.update_plan')}
          </button>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondary}
              disabled={flagOff}
              data-testid="supplier-flag"
              onClick={actions.onFlag}
            >
              <Icon name="report" size={18} />
              {t('office.supplier.keep_flag')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={actions.link === null}
              data-testid="supplier-copy-link"
              onClick={actions.onCopy}
            >
              <Icon name="content_copy" size={18} />
              {t('office.supplier.copy_link')}
            </button>
          </div>
          {flagNote !== null && canAct ? (
            <p className={styles.note} data-testid="supplier-flag-note">
              {t(flagNote)}
            </p>
          ) : null}
          {actions.notice !== null ? (
            <p className={styles.notice} role="status" data-testid="supplier-action-notice">
              {t(actions.notice)}
            </p>
          ) : null}
          <p className={styles.muted}>
            {t('office.supplier.flag_line', { supplier: supplierName ?? t('office.supplier.the_supplier') })}
          </p>
        </section>
      ) : null}
    </div>
  );
}
