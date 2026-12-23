'use client';
// EZD-612 (S03 Check "opens the warning list; click a warning to zoom to the object"; S06 Check "Results list in a
// panel: each warning with rule, NEC reference, device, and Go to"; phase-06 EZD-612 row: Warnings, Needs a value and
// Checklist groups, the code and section, the link, the not-yet-verified tag and the closing line; AC-EZD-612-1, -3):
// the code check results list in the canvas column. Warnings only, never an auto-fix. No board: built in the style of
// the conflict list (Q-0769). Wording: assumptions EZD-612.
import { formatLength, type CheckResult } from '@ezdraft/geometry';
import { useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import { acceptAllowed } from '../../lib/code-check/no-accept';
import { notCheckedRuleIds } from '../../lib/code-check/not-checked';
import { editionLabel, CODE_EDITIONS, type CodeEdition } from '../../lib/code-edition/editions';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import {
  CHECK_GROUPS,
  groupResults,
  openCount,
  type CheckGroup,
  type CheckItem,
  type CodeCheckRun,
} from './check-status';
import styles from './CheckResultsPanel.module.css';
import { EmptyState, PanelButton } from '../../components/panel/PanelParts';

export type CheckResultsPanelProps = {
  status: 'loading' | 'running' | 'failed' | 'ready';
  run: CodeCheckRun | null;
  changedSinceRun: boolean;
  canRun: boolean;
  canAccept: boolean;
  // The object's name as the plan shows it (a room's name, a device's kind), or null when it is not in the model.
  objectName: (id: string) => string | null;
  // EZD-3120: a Needs a value result also names its rule and need, so the inspector opens at the field it needs.
  onGoTo: (objectId: string, ask?: { ruleId: string; need: string | null }) => void;
  onRun: () => void;
  onAccept: (item: { ruleId: string; objectId: string; note: string }) => Promise<boolean>;
  onClose: () => void;
};

const button = `${styles.button} ${touch.target}`;

const GROUP_KEY: Record<CheckGroup, MessageKey> = {
  warnings: 'office.check.group.warnings',
  needs_value: 'office.check.group.needs_value',
  checklist: 'office.check.group.checklist',
  notes: 'office.check.group.notes',
};

const ruleKey = (ruleId: string) => `office.check.rule.${ruleId.toLowerCase().replace(/-/g, '_')}`;

const inches = (v: unknown): string | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? formatLength(v, 16) : null;

// EZD-2064 (AC-EZD-2064-1): a rule's own detail line comes from the catalog, office.check_detail.<rule_id>.<status>
// (rule id lower case, dashes as underscores), filled with { object } and, when the result has them, { need },
// { measured } and { required } (inches). Without such a key, today's lines. A rule ticket adds catalog keys only and
// tests them in its own test file; it does not edit this file (see app/src/lib/code-check/registry.ts).
// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position", "Which circuit an appliance or HVAC unit is
// on"): a cannot-check result may have a line for its need alone, office.check_detail.<rule_id>.cannot_check.<need>
// (need lower case, each run of other characters an underscore, e.g. ...ne2_022.cannot_check.panel_position), which
// wins over the rule and status line; a rule whose cannot-check covers several values words each one its own way.
export const detailKey = (ruleId: string, status: string, need?: string): string =>
  `office.check_detail.${ruleId.toLowerCase().replace(/-/g, '_')}.${status}` +
  (need === undefined ? '' : `.${need.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`);

// EZD-631 (Settled wording "Voltage drop {p}% (advisory; the NEC recommends 3%)", NE2-072): a rule's own line may also
// use the result's other text and number values by name (e.g. {percent}); measured and required stay inches.
const otherValues = (r: CheckResult): Record<string, string | number> => {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(r.values ?? {}))
    if (k !== 'measured' && k !== 'required' && (typeof v === 'string' || typeof v === 'number')) out[k] = v;
  return out;
};

export function checkDetail(t: ReturnType<typeof useT>, r: CheckResult, object: string): string | null {
  const measured = inches(r.values?.measured);
  const required = inches(r.values?.required);
  const needKey = r.need === undefined ? null : detailKey(r.ruleId, r.status, r.need);
  const key = needKey !== null && t.has(needKey) ? needKey : detailKey(r.ruleId, r.status);
  // EZD-2163 (wording review 2026-12-17, NE4-087 "1 other outlet" / "{others} other outlets"): a result that counts
  // other things ({others}) gives that number as the line's count, so its catalog line may be a one / other pair.
  const others = r.values?.others;
  if (t.has(key))
    return t(key as MessageKey, {
      ...(typeof others === 'number' ? { count: others } : {}),
      ...otherValues(r),
      object,
      ...(r.need !== undefined ? { need: r.need } : {}),
      ...(measured !== null ? { measured } : {}),
      ...(required !== null ? { required } : {}),
    });
  if (r.status === 'cannot_check' && r.need !== undefined)
    return r.code === 'company'
      ? t('office.check.need_defaults', { need: r.need })
      : t('office.check.need_object', { need: r.need, object });
  if (r.status === 'fail' && measured !== null && required !== null)
    return t('office.check.measured', { measured, required });
  return null;
}

/** EZD-3120: what Go to asks of the inspector: a Needs a value result its rule and need; any other result nothing. */
export function goToAsk(
  r: Pick<CheckResult, 'status' | 'ruleId' | 'need'>,
): { ruleId: string; need: string | null } | undefined {
  return r.status === 'cannot_check' ? { ruleId: r.ruleId, need: r.need ?? null } : undefined;
}

function Item({
  item,
  canAccept,
  objectName,
  onGoTo,
  onAccept,
}: {
  item: CheckItem;
  canAccept: boolean;
  objectName: (id: string) => string | null;
  onGoTo: CheckResultsPanelProps['onGoTo'];
  onAccept: CheckResultsPanelProps['onAccept'];
}): ReactElement {
  const t = useT();
  const r: CheckResult = item.result;
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  // EZD-641: a scope of work mismatch is about the project, so it names no object and has no Go to. Its words
  // load with this list (office.scope_match.*), not with the page.
  const onProject = r.objectType === 'project';
  const key = onProject
    ? `office.scope_match.${r.ruleId.toLowerCase().replace(/-/g, '_')}`
    : ruleKey(r.ruleId);
  // EZD-635: a catalog rule's title that loads with this list (office.check_panel.rule.*, check-panel screen) rather
  // than inline on the editor page (office.check.rule.*), so the page stays within its message budget.
  const listKey = `office.check_panel.rule.${r.ruleId.toLowerCase().replace(/-/g, '_')}`;
  const title = !onProject && t.has(listKey) ? t(listKey as MessageKey) : t.has(key) ? t(key as MessageKey) : r.ruleId;
  const object = objectName(r.objectId) ?? r.objectType;
  const reference =
    r.code === 'company' ? t('office.check.company_rule') : `${r.code} ${r.section ?? ''}`.trim();
  const detail = checkDetail(t, r, object);
  const save = async () => {
    const text = note.trim();
    if (text === '' || saving) return;
    setSaving(true);
    setError(false);
    const ok = await onAccept({ ruleId: r.ruleId, objectId: r.objectId, note: text });
    setSaving(false);
    if (ok) setNoting(false);
    else setError(true);
  };
  return (
    <li
      className={item.accepted ? `${styles.item} ${styles.accepted}` : styles.item}
      data-testid="check-item"
      data-rule-id={r.ruleId}
      data-object-id={r.objectId}
      data-accepted={item.accepted ? 'true' : 'false'}
    >
      <div className={styles.itemHead}>
        <span className={styles.itemTitle} data-testid="check-item-title">
          {title}
        </span>
        {onProject ? null : (
          <>
            <span className={styles.object}>· {object}</span>
            <PanelButton
              size="panel"
              className={button}
              data-testid="check-go-to"
              onClick={() => {
                const ask = goToAsk(r);
                if (ask === undefined) onGoTo(r.objectId);
                else onGoTo(r.objectId, ask);
              }}
            >
              {t('office.check.go_to')}
            </PanelButton>
          </>
        )}
      </div>
      <div className={styles.meta}>
        {r.url ? (
          <a className={styles.link} href={r.url} target="_blank" rel="noreferrer noopener">
            {reference}
          </a>
        ) : (
          <span>{reference}</span>
        )}
        <span className={styles.ruleId}>{r.ruleId}</span>
        {r.unverified ? (
          <span className={styles.tag} data-testid="check-unverified">
            {t('office.check.unverified')}
          </span>
        ) : null}
      </div>
      {detail === null ? null : (
        <p className={styles.detail} data-testid="check-item-detail">
          {detail}
        </p>
      )}
      {item.accepted ? (
        <div className={styles.acceptedNote} data-testid="check-accepted">
          <span className={styles.acceptedBy}>
            {item.accepted.byName
              ? t('office.check.accepted_by', {
                  name: item.accepted.byName,
                  date: new Date(item.accepted.at).toLocaleDateString('en-US'),
                })
              : t('office.check.accepted_by_unknown', {
                  date: new Date(item.accepted.at).toLocaleDateString('en-US'),
                })}
          </span>
          <span data-testid="check-accepted-note">{item.accepted.note}</span>
        </div>
      ) : canAccept && r.status === 'fail' && r.severity === 'warning' && acceptAllowed(r.ruleId) ? (
        noting ? (
          <div className={styles.noteForm}>
            <label className={styles.noteLabel}>
              {t('office.check.note')}
              <textarea
                className={styles.noteInput}
                data-testid="check-note"
                value={note}
                maxLength={2000}
                rows={2}
                onChange={(e) => setNote(e.target.value)}
                autoFocus
              />
            </label>
            {error ? (
              <p className={styles.error} role="alert">
                {t('office.check.accept_failed')}
              </p>
            ) : null}
            <div className={styles.noteActions}>
              <PanelButton
                size="panel"
                className={`${button} ${styles.primary}`}
                data-testid="check-accept-save"
                disabled={note.trim() === '' || saving}
                onClick={() => void save()}
              >
                {t('office.check.accept_save')}
              </PanelButton>
              <PanelButton size="panel" className={button} onClick={() => setNoting(false)}>
                {t('office.check.accept_cancel')}
              </PanelButton>
            </div>
          </div>
        ) : (
          <PanelButton
            size="panel"
            className={button}
            data-testid="check-accept"
            onClick={() => setNoting(true)}
          >
            {t('office.check.accept')}
          </PanelButton>
        )
      ) : null}
    </li>
  );
}

export function CheckResultsPanel(props: CheckResultsPanelProps): ReactElement {
  const t = useT();
  const { status, run } = props;
  const groups = run === null ? null : groupResults(run);
  const count = run === null ? 0 : openCount(run);
  const edition =
    run !== null && (CODE_EDITIONS as readonly string[]).includes(run.edition)
      ? t(editionLabel(run.edition as CodeEdition))
      : (run?.edition ?? null);
  return (
    <section
      className={styles.panel}
      data-testid="check-panel"
      aria-label={t('office.check.title')}
    >
      <header className={styles.head}>
        <div className={styles.headText}>
          <div className={styles.titleRow}>
            <h2 className={styles.title}>{t('office.check.title')}</h2>
            {run !== null ? (
              <span
                className={count === 0 ? styles.countPass : styles.count}
                data-testid="check-open-count"
              >
                {count}
              </span>
            ) : null}
          </div>
          {edition !== null ? (
            <span className={styles.note}>{t('office.check.edition', { edition })}</span>
          ) : null}
        </div>
        {props.canRun ? (
          <PanelButton
            size="panel"
            className={button}
            data-testid="check-run-again"
            disabled={status === 'running'}
            onClick={props.onRun}
          >
            {t('office.check.run_again')}
          </PanelButton>
        ) : null}
        <button
          type="button"
          className={`${button} ${styles.close}`}
          aria-label={t('office.check.close')}
          data-testid="check-close"
          onClick={props.onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className={styles.body}>
        {status === 'running' || status === 'loading' ? (
          <p className={styles.state} role="status">
            {t('office.check.running')}
          </p>
        ) : null}
        {status === 'failed' ? (
          <p className={styles.error} role="alert" data-testid="check-failed">
            {t('office.check.failed')}
          </p>
        ) : null}
        {status === 'ready' && run === null ? (
          <p className={styles.state}>{t('office.check.not_run_yet')}</p>
        ) : null}
        {run !== null && props.changedSinceRun ? (
          <p className={styles.state} data-testid="check-changed">
            {t('office.check.changed')}
          </p>
        ) : null}
        {groups === null
          ? null
          : CHECK_GROUPS.filter((g) => g !== 'notes' || groups.notes.length > 0).map((g) => (
              <div key={g} className={styles.group} data-testid={`check-group-${g}`}>
                <h3 className={styles.groupHead}>
                  {t(GROUP_KEY[g])}
                  <span className={styles.groupCount}>{groups[g].length}</span>
                </h3>
                {groups[g].length === 0 ? (
                  <EmptyState size="list" className={styles.empty}>
                    {t('office.check.group_empty')}
                  </EmptyState>
                ) : (
                  <ul className={styles.list}>
                    {groups[g].map((item) => (
                      <Item
                        key={item.key}
                        item={item}
                        canAccept={props.canAccept}
                        objectName={props.objectName}
                        onGoTo={props.onGoTo}
                        onAccept={props.onAccept}
                      />
                    ))}
                  </ul>
                )}
              </div>
            ))}
        {run !== null ? <p className={styles.closing}>{t('office.check.not_checked')}</p> : null}
        {run !== null ? (
          // EZD-622 (Settled row 1): RC-081 reads where an attic hatch is; the headroom above it is not in the model.
          <p className={styles.closing} data-testid="check-not-checked-attic-headroom">
            {t('office.check_panel.attic_headroom')}
          </p>
        ) : null}
        {run !== null ? (
          // EZD-625 (Settled "M-089 balanced return air"): M-089 tests only that a return is there; its size needs the
          // supply airflow, a duct design output (v2, Q-0780).
          <p className={styles.closing} data-testid="check-not-checked-return-sizing">
            {t('office.check_panel.return_sizing')}
          </p>
        ) : null}
        {run !== null ? (
          // EZD-625 (EZD-616 Settled M-066 row): M-066 checks only the rows of Table M1506.2 its check text lists.
          <p className={styles.closing} data-testid="check-not-checked-fan-duct">
            {t('office.check_panel.fan_duct_table')}
          </p>
        ) : null}
        {run !== null && notCheckedRuleIds(run.edition).length > 0 ? (
          // EZD-611b (Settled rows 5 and 6): the catalog rules registered but never run, by id.
          <p className={styles.closing} data-testid="check-not-checked-rules">
            {t('office.check_panel.not_checked_rules', { rules: notCheckedRuleIds(run.edition).join(', ') })}
          </p>
        ) : null}
      </div>
    </section>
  );
}
