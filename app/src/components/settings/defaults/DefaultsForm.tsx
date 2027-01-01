'use client';

// EZD-116 (S15d; board S15dDefaults; Q-0697 decisions 03 "Defaults data", 05 "Settings → Defaults"; ARCH
// Settings shell and Unsaved edits page contracts): the Settings > Defaults page body. Rows come from the one
// registry in the board's three columns, then the Keyboard shortcuts table (EZD-222, ShortcutsTable). An empty row with
// no registry default reads "Not set". Each edited value is checked on its row (S15d Validation; Q-0561;
// Q-0706); a refused row keeps Save off, so nothing saves. Save writes only the edited keys.
import { DXF_MAX_ENTITIES_KEY, DXF_MAX_MB_KEY } from '../../../lib/defaults/dxf-limits';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState, type ChangeEvent } from 'react';
import {
  DEFAULTS_REGISTRY,
  DEFAULT_COLUMNS,
  GROUP_LABEL,
  HEADER_TABLE_KEY,
  RENDER_WORKER_TIMEOUT_KEY,
  STUD_SPACING_KEY,
  TAKEOFF_DEFAULT_KEYS,
  type DefaultGroup,
  type DefaultRow,
} from '../../../lib/defaults/registry';
import {
  crossCheck,
  effectiveDefaults,
  formValueOf,
  parseFormValue,
  applyChanges,
  type Changes,
  type FormValue,
  type HeaderRowForm,
  type StoredDefaults,
} from '../../../lib/defaults/values';
import { useT } from '../../../lib/messages';
import { useOnline } from '../../../lib/network';
import type { MessageKey } from '../../../server/messages/catalog';
import { Icon } from '../../icon/Icon';
import { InlineError } from '../../states/InlineError';
import { OfflineBanner } from '../../states/OfflineBanner';
import { StateButton } from '../../states/StateButton';
import { SettingsMain, useSettingsStatus, type SettingsStatusEntry } from '../SettingsShell';
import { useSettingsDraft, useUnsavedChanges } from '../unsaved-changes';
import styles from './DefaultsForm.module.css';
import { HeaderTable, headerTableErrorKey } from './HeaderTable';
import { ShortcutsTable } from './ShortcutsTable';
import { SHORTCUT_COMMANDS } from '../../../lib/defaults/shortcuts';
import { commandLabel } from '../../../lib/defaults/sheet-key-labels';
import type { ShortcutMap } from '../../../lib/defaults/registry';

export type DefaultsForm = Record<string, FormValue>;

// A choice value as a message key part (KEY_PATTERN: lower case, digits and _).
const keyPart = (v: string) => v.replace(/[^a-z0-9]+/g, '_');

// EZD-509: a 'values' row is edited once its fields are named (Light target per room type, Q-0710).
const EDITABLE = DEFAULTS_REGISTRY.filter(
  (r) => r.type !== 'fixed' && (r.type !== 'values' || r.fields !== undefined),
);
const ROWS_BY_GROUP = new Map<DefaultGroup, DefaultRow[]>();
for (const r of DEFAULTS_REGISTRY) {
  ROWS_BY_GROUP.set(r.group, [...(ROWS_BY_GROUP.get(r.group) ?? []), r]);
}
const TEXT_TYPES = new Set(['length', 'length_choice', 'percent', 'minutes', 'days', 'count', 'factor']);
// EZD-509 (Q-0710; Q-0762): a 'values' row's popover: each field's label, the row's text and the fields' unit.
const VALUES_POPOVER: Partial<
  Record<string, { field: (k: string) => MessageKey; summary: MessageKey; unit: MessageKey }>
> = {
  light_targets: {
    field: (k) => `office.left_panel.room_type.${k}` as MessageKey,
    summary: 'office.defaults.light_targets_value',
    unit: 'office.defaults.unit.fc',
  },
};
const UNIT_KEY: Partial<Record<string, MessageKey>> = {
  days: 'office.defaults.unit.days',
  min: 'office.defaults.unit.min',
  '%': 'office.defaults.unit.percent',
  MB: 'office.defaults.unit.mb',
};
// EZD-2034 (Q-0913): the Company rules rows' own words (office.company_rules.row.<key>, .hint.<key>); the registry gives
// them one short label so the project pages, which also send office.defaults.*, stay within their message budgets.
const companyWords = (r: DefaultRow, part: 'row' | 'hint'): MessageKey | null =>
  r.group === 'company_rules' ? (`office.company_rules.${part}.${r.key}` as MessageKey) : null;
// EZD-1702: the DXF limits rows' own words (office.dxf_limits.row.<key>, .error.<key>), sent by Settings only.
const DXF_LIMIT_KEYS: readonly string[] = [DXF_MAX_MB_KEY, DXF_MAX_ENTITIES_KEY];
const dxfWords = (r: DefaultRow, part: 'row' | 'error'): MessageKey | null =>
  DXF_LIMIT_KEYS.includes(r.key) ? (`office.dxf_limits.${part}.${r.key}` as MessageKey) : null;
// EZD-1104a: the render worker timeout row's own words (office.render_models.defaults.timeout_*), sent by Settings only.
const workerWords = (r: DefaultRow, part: 'row' | 'hint' | 'error'): MessageKey | null =>
  r.key === RENDER_WORKER_TIMEOUT_KEY
    ? (`office.render_models.defaults.timeout_${part}` as MessageKey)
    : null;
// EZD-3106: the Diagonal tile waste and Stud spacing rows' own words (office.takeoff_defaults.row.<key>; the stud
// spacing's refusal office.takeoff_defaults.error.stud_spacing, which names its three choices), sent by Settings only.
const takeoffWords = (r: DefaultRow, part: 'row' | 'error'): MessageKey | null =>
  TAKEOFF_DEFAULT_KEYS.includes(r.key) && (part === 'row' || r.key === STUD_SPACING_KEY)
    ? (`office.takeoff_defaults.${part}.${r.key}` as MessageKey)
    : null;
export const labelKey = (r: DefaultRow): MessageKey =>
  companyWords(r, 'row') ?? dxfWords(r, 'row') ?? workerWords(r, 'row') ?? takeoffWords(r, 'row') ?? r.label;
// A refusal on a DXF limits row reads its own bounds; any other row shows the refusal as sent.
export const errorKey = (r: DefaultRow, sent: MessageKey): MessageKey =>
  dxfWords(r, 'error') ?? workerWords(r, 'error') ?? takeoffWords(r, 'error') ?? sent;
const hintKey = (r: DefaultRow): MessageKey | undefined =>
  companyWords(r, 'hint') ?? workerWords(r, 'hint') ?? r.hint;
const groupLabelKey = (g: DefaultGroup): MessageKey =>
  g === 'company_rules' ? ('office.company_rules.group' as MessageKey) : GROUP_LABEL[g];

const GROUP_NOTE: Partial<Record<DefaultGroup, MessageKey>> = {
  units: 'office.defaults.fixed_note',
  waste: 'office.defaults.per_project_note',
};

export function formOf(stored: StoredDefaults): DefaultsForm {
  const eff = effectiveDefaults(stored);
  const out: DefaultsForm = {};
  for (const r of EDITABLE) out[r.key] = formValueOf(r, eff[r.key]);
  return out;
}

const same = (a: FormValue | undefined, b: FormValue | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

// The edited keys with their values and the refusals on their rows.
export function checkForm(
  saved: StoredDefaults,
  savedForm: DefaultsForm,
  form: DefaultsForm,
): { changes: Changes; errors: Record<string, MessageKey> } {
  const changes: Changes = {};
  const errors: Record<string, MessageKey> = {};
  for (const r of EDITABLE) {
    if (same(form[r.key], savedForm[r.key])) continue;
    const p = parseFormValue(r, form[r.key]);
    if (p.ok) changes[r.key] = p.value;
    else errors[r.key] = p.messageKey;
  }
  if (Object.keys(errors).length === 0) {
    Object.assign(errors, crossCheck(effectiveDefaults(applyChanges(saved, changes))));
  }
  return { changes, errors };
}

// EZD-1978 (found by e2e keyboard-shortcuts "Reset shortcut clears a row; Reset to default map fills it again"): the
// form after a save comes back. A row edited while the save was on its way (its value differs from what was sent)
// keeps the edit, so it is not lost and Save stays on for it; every other row shows the stored value.
export function formAfterSave(
  stored: StoredDefaults,
  sent: DefaultsForm,
  current: DefaultsForm,
): DefaultsForm {
  const next = formOf(stored);
  for (const r of EDITABLE) {
    if (!same(current[r.key], sent[r.key])) next[r.key] = current[r.key] as FormValue;
  }
  return next;
}

async function fieldsOf(res: Response): Promise<Record<string, MessageKey> | null> {
  const body: unknown = await res.json().catch(() => null);
  const fields = (body as { error?: { fields?: unknown } } | null)?.error?.fields;
  return fields && typeof fields === 'object' ? (fields as Record<string, MessageKey>) : null;
}

export function DefaultsPage({ initial }: { initial: StoredDefaults }) {
  const t = useT();
  const router = useRouter();
  const online = useOnline();

  const [saved, setSaved] = useState<StoredDefaults>(initial);
  const savedForm = useMemo(() => formOf(saved), [saved]);
  const [form, setForm] = useState<DefaultsForm>(savedForm);
  const [serverErrors, setServerErrors] = useState<Record<string, MessageKey>>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  // EZD-509: the 'values' row whose popover is open.
  const [openValues, setOpenValues] = useState<string | null>(null);

  const { changes, errors: localErrors } = useMemo(
    () => checkForm(saved, savedForm, form),
    [saved, savedForm, form],
  );
  const changedKeys = EDITABLE.filter((r) => !same(form[r.key], savedForm[r.key])).map((r) => r.key);
  const dirty = changedKeys.length > 0;
  const errors = { ...serverErrors, ...localErrors };
  const hasErrors = Object.keys(localErrors).length > 0;

  const draft = useMemo<DefaultsForm | null>(() => (dirty ? form : null), [dirty, form]);
  const restore = useCallback((d: DefaultsForm) => {
    setForm((f) => ({ ...f, ...d }));
  }, []);
  useSettingsDraft<DefaultsForm>('defaults', draft, restore);

  const save = useCallback(async (): Promise<boolean> => {
    if (Object.keys(localErrors).length > 0) return false;
    setSaving(true);
    setSaveFailed(false);
    setServerErrors({});
    try {
      const res = await fetch('/api/settings/defaults', {
        method: 'PATCH',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changes }),
      });
      if (res.status === 200) {
        const body = (await res.json()) as { stored: StoredDefaults };
        setSaved(body.stored);
        setForm((current) => formAfterSave(body.stored, form, current));
        router.refresh();
        return true;
      }
      if (res.status === 400) {
        const fields = await fieldsOf(res);
        if (fields && Object.keys(fields).length > 0) {
          setServerErrors(fields);
          return false;
        }
      }
      setSaveFailed(true);
      return false;
    } catch {
      setSaveFailed(true);
      return false;
    } finally {
      setSaving(false);
    }
  }, [changes, form, localErrors, router]);

  useUnsavedChanges(dirty, save);

  const discard = () => {
    setForm(savedForm);
    setServerErrors({});
    setSaveFailed(false);
  };

  const notSetCount = useMemo(() => {
    const eff = effectiveDefaults(saved);
    return DEFAULTS_REGISTRY.filter((r) => r.type !== 'fixed' && eff[r.key] === null).length;
  }, [saved]);
  const statusItems = useMemo<readonly SettingsStatusEntry[]>(
    () => [
      { id: 'units', label: 'office.defaults.status_units', value: t('office.defaults.units_value') },
      {
        id: 'not_set',
        label: 'office.defaults.status_not_set',
        value: t('office.defaults.status_not_set_value', { count: notSetCount }),
      },
    ],
    [t, notSetCount],
  );
  useSettingsStatus(statusItems);

  const readOnly = !online;
  const q = query.trim().toLowerCase();
  const shown = (r: DefaultRow) => q === '' || t(labelKey(r)).toLowerCase().includes(q);
  const set = (key: string, value: FormValue) => {
    setServerErrors((e) => {
      if (!(key in e)) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
    setForm((f) => ({ ...f, [key]: value }));
  };

  const inputClass = (key: string) =>
    [styles.input, errors[key] ? styles.inputError : '', readOnly ? styles.offline : '']
      .filter(Boolean)
      .join(' ');

  const textInput = (key: string, value: string, onChange: (v: string) => void, testId: string, label: string) => (
    <input
      data-testid={testId}
      aria-label={label}
      aria-invalid={errors[key] ? true : undefined}
      className={inputClass(key)}
      value={value}
      placeholder={t('office.defaults.not_set')}
      readOnly={readOnly}
      onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
    />
  );

  const control = (r: DefaultRow) => {
    const label = t(labelKey(r));
    const v = form[r.key];
    if (r.type === 'fixed') {
      return <span className={styles.mono}>{t('office.defaults.units_value')}</span>;
    }
    // EZD-228: Bath clearances read the code minimums (09d:34) until the Q-0710 editor has Josh's values.
    if (r.key === 'bath_clearances') {
      return (
        <span data-testid={`defaults-value-${r.key}`} className={styles.mono}>
          {t('office.defaults.bath_clearances_value')}
        </span>
      );
    }
    const popover = VALUES_POPOVER[r.key];
    if (r.type === 'values' && popover !== undefined && r.fields !== undefined) {
      return (
        <>
          <span data-testid={`defaults-value-${r.key}`} className={styles.mono}>
            {t(popover.summary, { count: r.fields.length })}
          </span>
          <button
            type="button"
            className={styles.chip}
            data-testid={`defaults-edit-${r.key}`}
            aria-expanded={openValues === r.key}
            onClick={() => setOpenValues(openValues === r.key ? null : r.key)}
          >
            {t('office.defaults.values_edit')}
          </button>
        </>
      );
    }
    // EZD-3109: the header table's row count (Not set with none) and Edit, which opens the table under the row.
    if (r.type === 'header_table') {
      const count = (v as readonly HeaderRowForm[]).length;
      return (
        <>
          <span
            data-testid={`defaults-value-${r.key}`}
            className={count === 0 ? styles.notSet : styles.mono}
          >
            {count === 0
              ? t('office.defaults.not_set')
              : t('office.takeoff_defaults.header_table.summary' as MessageKey, { count })}
          </span>
          <button
            type="button"
            className={styles.chip}
            data-testid={`defaults-edit-${r.key}`}
            aria-expanded={openValues === r.key}
            onClick={() => setOpenValues(openValues === r.key ? null : r.key)}
          >
            {t('office.defaults.values_edit')}
          </button>
        </>
      );
    }
    if (r.type === 'values') {
      return (
        <span data-testid={`defaults-not-set-${r.key}`} className={styles.notSet}>
          {t('office.defaults.not_set')}
        </span>
      );
    }
    if (TEXT_TYPES.has(r.type)) {
      const unit = r.unit ? UNIT_KEY[r.unit] : undefined;
      return (
        <>
          {textInput(r.key, v as string, (s) => set(r.key, s), `defaults-input-${r.key}`, label)}
          {unit ? <span className={styles.unit}>{t(unit)}</span> : null}
          {r.key === 'overhang_against_wall' ? (
            <span className={styles.unit}>{t('office.defaults.splash')}</span>
          ) : null}
        </>
      );
    }
    if (r.type === 'length_range') {
      const range = v as { min: string; max: string };
      return (
        <>
          {textInput(r.key, range.min, (s) => set(r.key, { ...range, min: s }), `defaults-input-${r.key}-min`, label)}
          <span className={styles.unit}>{t('office.defaults.range_to')}</span>
          {textInput(r.key, range.max, (s) => set(r.key, { ...range, max: s }), `defaults-input-${r.key}-max`, label)}
        </>
      );
    }
    if (r.type === 'choice') {
      return (
        <div className={styles.segment} role="group" aria-label={label} data-testid={`defaults-input-${r.key}`}>
          {(r.choices ?? []).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={v === c}
              disabled={readOnly}
              onClick={() => set(r.key, c)}
            >
              {t(`office.defaults.choice.${keyPart(c)}` as MessageKey)}
            </button>
          ))}
        </div>
      );
    }
    if (r.type === 'switch') {
      return (
        <button
          type="button"
          role="switch"
          aria-checked={v === true}
          aria-label={label}
          data-testid={`defaults-input-${r.key}`}
          className={styles.chip}
          disabled={readOnly}
          onClick={() => set(r.key, v !== true)}
        >
          {v === true ? t('office.defaults.on') : t('office.defaults.off')}
        </button>
      );
    }
    // scales
    const list = v as readonly string[];
    return (
      <div className={styles.chips} role="group" aria-label={label} data-testid={`defaults-input-${r.key}`}>
        {(r.choices ?? []).map((c) => (
          <button
            key={c}
            type="button"
            className={styles.chip}
            aria-pressed={list.includes(c)}
            disabled={readOnly}
            onClick={() =>
              set(
                r.key,
                list.includes(c)
                  ? list.filter((x) => x !== c)
                  : (r.choices ?? []).filter((x) => x === c || list.includes(x)),
              )
            }
          >
            {t(`office.defaults.scale.${keyPart(c)}` as MessageKey)}
          </button>
        ))}
      </div>
    );
  };

  // EZD-509 (Q-0710): the popover under a 'values' row, one field per value; an empty field is Not set.
  const valuesPopover = (r: DefaultRow) => {
    const popover = VALUES_POPOVER[r.key];
    if (popover === undefined) return null;
    const v = (form[r.key] ?? {}) as Readonly<Record<string, string>>;
    return (
      <div className={styles.valuesPopover} data-testid={`defaults-popover-${r.key}`}>
        {(r.fields ?? []).map((k) => (
          <div key={k} className={styles.row}>
            <div className={styles.rowText}>
              <span>{t(popover.field(k))}</span>
            </div>
            <div className={styles.control}>
              {textInput(
                r.key,
                v[k] ?? '',
                (text) => set(r.key, { ...v, [k]: text }),
                `defaults-input-${r.key}-${k}`,
                t(popover.field(k)),
              )}
              <span className={styles.unit}>{t(popover.unit)}</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const groupView = (g: DefaultGroup) => {
    const rows = (ROWS_BY_GROUP.get(g) ?? []).filter(shown);
    if (rows.length === 0) return null;
    const note = GROUP_NOTE[g];
    return (
      <section key={g} className={styles.group} data-testid="defaults-group" data-group={g}>
        <h2>
          {t(groupLabelKey(g))}
          {note ? <span className={styles.groupNote}>{t(note)}</span> : null}
        </h2>
        {rows.map((r) => (
          <div key={r.key}>
            <div className={styles.row} data-testid="defaults-row" data-key={r.key}>
              <div className={styles.rowText}>
                <span>{t(labelKey(r))}</span>
                {hintKey(r) !== undefined && t.has(hintKey(r) as string) ? (
                  <span className={styles.hint}>{t(hintKey(r) as MessageKey)}</span>
                ) : null}
              </div>
              <div className={styles.control}>{control(r)}</div>
            </div>
            {openValues === r.key && r.key === HEADER_TABLE_KEY ? (
              <HeaderTable
                rows={form[r.key] as readonly HeaderRowForm[]}
                onChange={(next) => set(r.key, next)}
                readOnly={readOnly}
                invalid={errors[r.key] !== undefined}
              />
            ) : openValues === r.key ? (
              valuesPopover(r)
            ) : null}
            {errors[r.key] ? (
              <div data-testid="defaults-row-error" data-key={r.key} role="alert" className={styles.rowError}>
                {t(
                  r.key === HEADER_TABLE_KEY
                    ? headerTableErrorKey(form[r.key], errors[r.key])
                    : errorKey(r, errors[r.key]),
                )}
              </div>
            ) : null}
          </div>
        ))}
      </section>
    );
  };

  const columns = DEFAULT_COLUMNS.map((col) => col.map(groupView));
  // EZD-222: the Keyboard shortcuts table matches on its title or a command name.
  const shortcutsShown =
    q === '' ||
    t(GROUP_LABEL.keyboard_shortcuts).toLowerCase().includes(q) ||
    SHORTCUT_COMMANDS.some((c) => t(commandLabel(c)).toLowerCase().includes(q));
  const anyShown = shortcutsShown || columns.some((col) => col.some((g) => g !== null));
  const buttonsOff = !dirty || saving || !online;

  const search = (
    <div className={styles.search}>
      <Icon name="search" size={17} />
      <input
        data-testid="defaults-search"
        className={styles.searchInput}
        placeholder={t('office.defaults.search')}
        aria-label={t('office.defaults.search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {query !== '' ? (
        <button
          type="button"
          data-testid="defaults-search-clear"
          aria-label={t('office.defaults.search_clear')}
          className={styles.searchClear}
          onClick={() => setQuery('')}
        >
          <Icon name="close" size={16} />
        </button>
      ) : null}
    </div>
  );

  return (
    <SettingsMain
      section="defaults"
      title="office.settings.section.defaults"
      subtitle="office.defaults.subtitle"
      actions={search}
      flush
    >
      <div data-testid="defaults-form" className={styles.form}>
        <div className={styles.body}>
          {online ? null : (
            <div data-testid="defaults-offline">
              <OfflineBanner message="office.defaults.offline" />
            </div>
          )}
          {saveFailed ? (
            <div data-testid="defaults-save-error">
              <InlineError message="office.defaults.save_failed" onRetry={() => void save()} />
            </div>
          ) : null}
          {anyShown ? (
            <>
              <div className={styles.columns}>
                {columns.map((col, i) => (
                  <div key={i} className={styles.column}>
                    {col}
                  </div>
                ))}
              </div>
              {shortcutsShown ? (
                <ShortcutsTable
                  value={form.keyboard_shortcuts as ShortcutMap}
                  onChange={(next) => set('keyboard_shortcuts', next)}
                  readOnly={readOnly}
                  query={query}
                  error={errors.keyboard_shortcuts}
                />
              ) : null}
            </>
          ) : (
            <p data-testid="defaults-no-match" className={styles.noMatch}>
              {t('office.defaults.no_match')}
            </p>
          )}
        </div>
        <div className={styles.footer}>
          {dirty ? (
            <span data-testid="defaults-unsaved" className={styles.unsaved}>
              <span aria-hidden="true" className={styles.dot} />
              {t('office.defaults.unsaved', {
                count: changedKeys.length,
                fields: changedKeys
                  .map((k) => t(labelKey(DEFAULTS_REGISTRY.find((r) => r.key === k)!)))
                  .join(', '),
              })}
            </span>
          ) : null}
          <span className={styles.lengthsHint}>{t('office.defaults.lengths_hint')}</span>
          <span className={styles.spacer} />
          <StateButton
            className={styles.plainButton}
            data-testid="defaults-discard"
            disabled={buttonsOff}
            onClick={discard}
          >
            {t('office.defaults.discard')}
          </StateButton>
          <StateButton
            variant="primary"
            className={styles.saveButton}
            data-testid="defaults-save"
            disabled={buttonsOff || hasErrors}
            onClick={() => void save()}
          >
            {t('office.defaults.save')}
          </StateButton>
        </div>
      </div>
    </SettingsMain>
  );
}

export function DefaultsLoadError() {
  const router = useRouter();
  return (
    <SettingsMain section="defaults" title="office.settings.section.defaults">
      <div data-testid="defaults-load-error">
        <InlineError message="office.defaults.load_failed" onRetry={() => router.refresh()} />
      </div>
    </SettingsMain>
  );
}
