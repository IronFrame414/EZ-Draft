'use client';

// EZD-1710 (S15g; board S15gCode; R26 R19; vault/build/assumptions/EZD-1710.md Settled rows): the Code check rules
// card and the rule panel of Settings > Code edition. The list is every rule the engine registry holds, read from
// /api/settings/code-rules after the page shows (the page's own code carries no rule set; CLAUDE.md rule 11), drawn a
// window of rows at a time. Chips: All, one per catalog group, Company, Needs check first and Draft; the search box
// matches id, title and section. The panel shows the rule and does Mark verified and Edit rule (the 9th Edition
// section and the note). Offline: read only.
import { GuardedLink } from '../unsaved-changes';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import {
  filterRules,
  isCompanyRule,
  numericDate,
  ruleCounts,
  ruleGroups,
  sourceLabel,
  type RuleFilter,
  type RuleListRow,
} from '../../../lib/code-check/rule-list';
import { useT } from '../../../lib/messages';
import { Icon } from '../../icon/Icon';
import { InlineError } from '../../states/InlineError';
import { StateButton } from '../../states/StateButton';
import styles from './CodeRules.module.css';

const ENDPOINT = '/api/settings/code-rules';

export type CodeRulesState = {
  status: 'loading' | 'failed' | 'ready';
  rules: readonly RuleListRow[];
  userName: string | null;
  reload: () => void;
  // Puts a saved review into the list.
  update: (ruleId: string, patch: Partial<RuleListRow>) => void;
};

export function useCodeRules(fetchImpl?: typeof fetch): CodeRulesState {
  const [status, setStatus] = useState<CodeRulesState['status']>('loading');
  const [rules, setRules] = useState<readonly RuleListRow[]>([]);
  const [userName, setUserName] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await (fetchImpl ?? fetch)(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
        if (res.status !== 200) throw new Error(`http_${res.status}`);
        const body = (await res.json()) as { rules: RuleListRow[]; userName: string | null };
        if (!live) return;
        setRules(body.rules);
        setUserName(body.userName);
        setStatus('ready');
      } catch {
        if (live) setStatus('failed');
      }
    })();
    return () => {
      live = false;
    };
  }, [fetchImpl, attempt]);

  const reload = useCallback(() => {
    setStatus('loading');
    setAttempt((a) => a + 1);
  }, []);
  const update = useCallback((ruleId: string, patch: Partial<RuleListRow>) => {
    setRules((rs) => rs.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)));
  }, []);
  return { status, rules, userName, reload, update };
}

// Fixed-height rows drawn a window at a time (the reference diff list's way, by hand; no new dependency).
export const ROW_PX = 33;
// On a touch screen a row is a 44 px target (11 Accessibility "at least 44 px").
export const TOUCH_ROW_PX = 44;
export const LIST_PX = ROW_PX * 14;
const OVERSCAN = 8;

export function windowOf(count: number, top: number, height = LIST_PX, rowPx = ROW_PX): [number, number] {
  const from = Math.max(0, Math.floor(top / rowPx) - OVERSCAN);
  const to = Math.min(count, Math.ceil((top + height) / rowPx) + OVERSCAN);
  return [from, to];
}

const COARSE = '(any-pointer: coarse)';
const watchCoarse = (onChange: () => void) => {
  const mq = window.matchMedia(COARSE);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
};
function useRowPx(): number {
  const coarse = useSyncExternalStore(
    watchCoarse,
    () => window.matchMedia(COARSE).matches,
    () => false,
  );
  return coarse ? TOUCH_ROW_PX : ROW_PX;
}

const sameFilter = (a: RuleFilter, b: RuleFilter) =>
  a.kind === b.kind && (a.kind !== 'group' || (b.kind === 'group' && a.group === b.group));

function SourceText({ rule }: { rule: Pick<RuleListRow, 'code' | 'editions'> }) {
  const t = useT();
  const s = sourceLabel(rule);
  if (s.key === 'company') return <>{t('office.code_rules.source_company')}</>;
  return (
    <>
      {t(s.key === 'both' ? 'office.code_rules.source_both' : 'office.code_rules.source_only', {
        code: s.code,
        editions: s.editions,
      })}
    </>
  );
}

function StatusBadge({ rule }: { rule: Pick<RuleListRow, 'verifiedAt'> }) {
  const t = useT();
  return rule.verifiedAt === null ? (
    <span className={styles.draft} data-testid="code-rule-status" data-verified="false">
      {t('office.code_rules.status_draft')}
    </span>
  ) : (
    <span className={styles.verified} data-testid="code-rule-status" data-verified="true">
      <Icon name="check_circle" size={14} />
      {t('office.code_rules.status_verified', { date: numericDate(rule.verifiedAt) })}
    </span>
  );
}

export function RuleTable({
  state,
  selectedId,
  onSelect,
}: {
  state: CodeRulesState;
  selectedId: string | null;
  onSelect: (id: string) => void;
}): ReactElement {
  const t = useT();
  const [filter, setFilter] = useState<RuleFilter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [top, setTop] = useState(0);
  const { rules } = state;
  const shown = useMemo(() => filterRules(rules, filter, query), [rules, filter, query]);
  const counts = useMemo(() => ruleCounts(rules), [rules]);
  const chips = useMemo(() => {
    const n = (f: RuleFilter) => filterRules(rules, f, '').length;
    const list: { filter: RuleFilter; label: string; flag?: boolean }[] = [
      { filter: { kind: 'all' }, label: t('office.code_rules.chip_all') },
      ...ruleGroups(rules).map((group) => ({ filter: { kind: 'group', group } as RuleFilter, label: group })),
      { filter: { kind: 'company' }, label: t('office.code_rules.chip_company') },
      { filter: { kind: 'needs_check' }, label: t('office.code_rules.chip_needs_check'), flag: true },
      { filter: { kind: 'draft' }, label: t('office.code_rules.chip_draft') },
    ];
    return list.map((c) => ({ ...c, count: n(c.filter) }));
  }, [rules, t]);
  const rowPx = useRowPx();
  const [from, to] = windowOf(shown.length, top, LIST_PX, rowPx);

  return (
    <section className={styles.rules} data-testid="code-rules" aria-labelledby="code-rules-title">
      <div className={styles.rulesHead}>
        <h2 className={styles.rulesTitle} id="code-rules-title">
          {t('office.code_rules.rules_title')}
        </h2>
        {state.status === 'ready' ? (
          <>
            <span className={styles.countVerified} data-testid="code-rules-verified">
              {t('office.code_rules.rules_verified', { count: counts.verified })}
            </span>
            <span className={styles.countDraft} data-testid="code-rules-draft">
              {t('office.code_rules.rules_draft', { count: counts.draft })}
            </span>
          </>
        ) : null}
        <label className={styles.search}>
          <Icon name="search" size={16} />
          <input
            type="search"
            data-testid="code-rules-search"
            aria-label={t('office.code_rules.rules_search')}
            placeholder={t('office.code_rules.rules_search')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setTop(0);
            }}
          />
        </label>
        <GuardedLink href="/settings/code-edition/print" className={styles.printLink} data-testid="code-rules-print">
          <Icon name="description" size={16} />
          {t('office.code_rules.print_rules')}
        </GuardedLink>
      </div>
      {state.status === 'failed' ? (
        <div data-testid="code-rules-load-error">
          <InlineError message="office.code_rules.rules_load_failed" onRetry={state.reload} />
        </div>
      ) : state.status === 'loading' ? (
        <div className={styles.loading} data-testid="code-rules-loading" aria-busy="true" />
      ) : (
        <>
          <div className={styles.chips} role="group" aria-label={t('office.code_rules.rules_title')}>
            {chips.map((c) => (
              <button
                key={c.filter.kind === 'group' ? `group:${c.filter.group}` : c.filter.kind}
                type="button"
                className={styles.chip}
                data-testid="code-rules-chip"
                data-filter={c.filter.kind}
                aria-pressed={sameFilter(filter, c.filter)}
                onClick={() => {
                  setFilter(c.filter);
                  setTop(0);
                }}
              >
                {c.flag ? <Icon name="report" size={14} /> : null}
                {c.label}
                <span className={styles.chipCount}>{c.count}</span>
              </button>
            ))}
          </div>
          <div className={`${styles.row} ${styles.headRow}`} role="presentation">
            <span>{t('office.code_rules.col_id')}</span>
            <span>{t('office.code_rules.col_check')}</span>
            <span>{t('office.code_rules.col_reference')}</span>
            <span>{t('office.code_rules.col_source')}</span>
            <span>{t('office.code_rules.col_status')}</span>
          </div>
          {shown.length === 0 ? (
            <p className={styles.empty} data-testid="code-rules-empty">
              {t('office.code_rules.no_rules')}
            </p>
          ) : (
            <div
              className={styles.list}
              style={{ height: Math.min(LIST_PX, shown.length * rowPx) }}
              data-testid="code-rules-list"
              data-rows={shown.length}
              onScroll={(e) => setTop(e.currentTarget.scrollTop)}
            >
              <ul className={styles.rows} style={{ height: shown.length * rowPx }}>
                {shown.slice(from, to).map((r, i) => (
                  <li key={r.id} className={styles.rowItem} style={{ top: (from + i) * rowPx, height: rowPx }}>
                    <button
                      type="button"
                      className={styles.row}
                      data-testid="code-rule-row"
                      data-rule-id={r.id}
                      aria-current={r.id === selectedId ? 'true' : undefined}
                      onClick={() => onSelect(r.id)}
                    >
                      <span className={styles.mono}>{r.id}</span>
                      <span className={styles.title}>
                        <span className={styles.titleText}>{r.title}</span>
                        {r.source === 'unverified' ? (
                          <span className={styles.flag} title={t('office.code_rules.needs_check_flag')}>
                            <Icon name="report" size={14} />
                          </span>
                        ) : null}
                        {isCompanyRule(r) ? (
                          <span className={styles.companyTag}>{t('office.code_rules.company_rule')}</span>
                        ) : null}
                      </span>
                      <span className={styles.mono}>{r.sectionNext ?? '—'}</span>
                      <span className={styles.mono}>
                        <SourceText rule={r} />
                      </span>
                      <span>
                        <StatusBadge rule={r} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function RuleDetail({
  rule,
  userName,
  readOnly,
  fetchImpl,
  onSaved,
  onClose,
}: {
  rule: RuleListRow;
  userName: string | null;
  readOnly: boolean;
  fetchImpl?: typeof fetch;
  onSaved: (patch: Partial<RuleListRow>) => void;
  onClose: () => void;
}): ReactElement {
  const t = useT();
  const [note, setNote] = useState(rule.reviewNote ?? '');
  const [editing, setEditing] = useState(false);
  const [section, setSection] = useState(rule.sectionNext ?? '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const send = async (method: 'POST' | 'PATCH', body: unknown) => {
    setSaving(true);
    setFailed(false);
    try {
      const res = await (fetchImpl ?? fetch)(`${ENDPOINT}/${encodeURIComponent(rule.id)}`, {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status !== 200) throw new Error(`http_${res.status}`);
      const out = (await res.json()) as { verifiedAt: string | null; note: string | null; sectionNext: string | null };
      onSaved({
        verifiedAt: out.verifiedAt,
        verifiedByName: out.verifiedAt === null ? null : userName,
        reviewNote: out.note,
        sectionNext: out.sectionNext ?? rule.sectionNextCatalog,
      });
      setEditing(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const markVerified = () => void send('POST', { note });
  // '' (or the catalog's own section) keeps the catalog's section.
  const saveEdit = () =>
    void send('PATCH', { sectionNext: section.trim() === (rule.sectionNextCatalog ?? '') ? '' : section, note });
  const today = numericDate(new Date().toISOString());
  const inputs = [rule.appliesTo, rule.needs].filter((s): s is string => s !== null && s !== '').join(' · ');

  return (
    <aside className={styles.detail} data-testid="code-rule-detail" data-rule-id={rule.id} aria-label={rule.title}>
      <div className={styles.detailHead}>
        <div className={styles.detailText}>
          <span className={styles.detailId}>
            <span className={styles.mono}>{rule.id}</span>
            <StatusBadge rule={rule} />
          </span>
          <h2 className={styles.detailTitle}>{rule.title}</h2>
          <span className={styles.detailSub}>{rule.group ?? t('office.code_rules.company_rule')}</span>
        </div>
        <button
          type="button"
          className={styles.close}
          aria-label={t('office.code_rules.detail_close')}
          data-testid="code-rule-detail-close"
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className={styles.detailScroll}>
        {rule.check !== '' ? (
          <Field label={t('office.code_rules.detail_check')}>{rule.check}</Field>
        ) : null}
        {inputs !== '' ? <Field label={t('office.code_rules.detail_inputs')}>{inputs}</Field> : null}
        <Field label={t('office.code_rules.detail_warns_when')}>
          {t(`office.code_rules.warns_when.${rule.type}`)}
        </Field>
        <div className={styles.fieldPair}>
          <Field label={t('office.code_rules.detail_reference')}>
            <span className={styles.mono} data-testid="code-rule-sections">
              {rule.sectionNow !== null ? (
                <span className={styles.block}>{t('office.code_rules.section_8', { section: rule.sectionNow })}</span>
              ) : null}
              {rule.sectionNext !== null ? (
                <span className={styles.block}>{t('office.code_rules.section_9', { section: rule.sectionNext })}</span>
              ) : null}
            </span>
          </Field>
          <Field label={t('office.code_rules.detail_source')}>
            <span className={styles.block}>{t(`office.code_rules.source.${rule.source}`)}</span>
            {rule.url !== null ? (
              <a className={styles.link} href={rule.url} target="_blank" rel="noreferrer noopener">
                {t('office.code_rules.source_link')}
              </a>
            ) : null}
          </Field>
        </div>
        {rule.catalogNote !== null ? (
          <Field label={t('office.code_rules.detail_note')}>{rule.catalogNote}</Field>
        ) : null}
      </div>
      <div className={styles.detailFoot}>
        {isCompanyRule(rule) ? null : (
          <p className={styles.callout}>
            <Icon name="library_books" size={16} />
            {t(rule.code === 'NEC' ? 'office.code_rules.reference_nec' : 'office.code_rules.reference_fbc')}
          </p>
        )}
        {failed ? (
          <div data-testid="code-rule-save-error">
            <InlineError message="office.code_rules.rule_save_failed" />
          </div>
        ) : null}
        <div className={styles.formPair}>
          <label className={styles.formField}>
            {t('office.code_rules.verified_by')}
            <input className={styles.input} readOnly value={userName ?? ''} data-testid="code-rule-verified-by" />
          </label>
          <label className={styles.formField}>
            {t('office.code_rules.verified_date')}
            <input className={styles.input} readOnly value={today} data-testid="code-rule-verified-date" />
          </label>
        </div>
        {editing ? (
          <label className={styles.formField}>
            {t('office.code_rules.edit_section')}
            <input
              className={styles.input}
              data-testid="code-rule-section-input"
              maxLength={200}
              value={section}
              disabled={readOnly}
              onChange={(e) => setSection(e.target.value)}
            />
          </label>
        ) : null}
        <label className={styles.formField}>
          {t('office.code_rules.verify_note')}
          <input
            className={styles.input}
            data-testid="code-rule-note"
            maxLength={4000}
            placeholder={t('office.code_rules.verify_note_placeholder')}
            value={note}
            disabled={readOnly}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {editing ? (
          <div className={styles.actions}>
            <StateButton
              variant="secondary"
              data-testid="code-rule-edit-cancel"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setSection(rule.sectionNext ?? '');
              }}
            >
              {t('office.code_rules.edit_cancel')}
            </StateButton>
            <StateButton
              variant="primary"
              data-testid="code-rule-edit-save"
              disabled={readOnly || saving}
              onClick={saveEdit}
            >
              {t('office.code_rules.edit_save')}
            </StateButton>
          </div>
        ) : (
          <div className={styles.actions}>
            <StateButton
              variant="secondary"
              data-testid="code-rule-edit"
              disabled={readOnly || saving}
              onClick={() => setEditing(true)}
            >
              {t('office.code_rules.edit_rule')}
            </StateButton>
            <StateButton
              variant="primary"
              data-testid="code-rule-mark-verified"
              disabled={readOnly || saving}
              onClick={markVerified}
            >
              <Icon name="verified_user" size={16} />
              {t('office.code_rules.mark_verified')}
            </StateButton>
          </div>
        )}
      </div>
    </aside>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.fieldValue}>{children}</div>
    </div>
  );
}
