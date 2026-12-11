'use client';

// EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1 "A custom category in use cannot be removed";
// vault/build/assumptions/EZD-1609.md Settled rows): the Settings > Catalog page. Header with Open catalog (the item
// count); Categories + pricing (standard categories locked, custom ones named and removable when no item uses them,
// each with its allowance category or None); Allowance categories (add, rename, remove when unused); Suppliers (add,
// edit, archive; lead time "3 wk" or "10 days"); and the EZD-614 Appliance rating defaults card. One footer saves the
// page (S15e "Save | Footer | Disabled with no edits").
// EZD-1617 (S15e Pricing "Default markup % | One markup % per category ... Hidden without See sell prices"; Validation
// "Markup must be a number of 0 or more"; board S15eCatalog "Default markup", "was 20%", "Unsaved: Counter markup 20%
// to 22%", "Markup shown with See sell prices only", "Edge profile library"; vault/build/assumptions/EZD-1617.md
// Settled rows): the Default markup column (only with See sell prices) and the Edge profile library card.
import { useCallback, useMemo, useState } from 'react';
import { CATEGORY_LABELS } from '../../../lib/catalog/catalog';
import {
  cleanName,
  isStandardCategory,
  LEAD_TIME_MAX_DAYS,
  leadTimeParts,
  nameTaken,
  parseLeadTimeDays,
  SETTINGS_NAME_MAX,
  SUPPLIER_CONTACT_MAX,
  SUPPLIER_EMAIL_MAX,
  SUPPLIER_PHONE_MAX,
  parseMarkup,
  type CatalogSettings,
  type CatalogSettingsSave,
  type SupplierRow,
} from '../../../lib/catalog/settings';
import type { ApplianceRating } from '../../../lib/appliance-ratings/ratings';
import { useT } from '../../../lib/messages';
import { useOnline } from '../../../lib/network';
import { Icon } from '../../icon/Icon';
import { InlineError } from '../../states/InlineError';
import { OfflineBanner } from '../../states/OfflineBanner';
import { SettingsMain } from '../SettingsShell';
import { GuardedLink, useUnsavedChanges } from '../unsaved-changes';
import {
  ApplianceRatingsCard,
  CatalogSettingsFooter,
  useApplianceRatingsDraft,
} from './ApplianceRatingsPage';
import styles from './CatalogSettings.module.css';
import { EdgeProfileLibrary, type EdgeLibraryProfile } from './EdgeProfileLibrary';

/** A category row as edited. `allowance` is the local id of an allowance draft. */
export type CategoryDraft = {
  key: string | null;
  local: string;
  custom: boolean;
  name: string;
  allowance: string | null;
  items: number;
  /** EZD-1617: the typed default markup ('' for none); null when the member cannot see sell prices. */
  markup: string | null;
};
export type AllowanceDraft = { id: string | null; local: string; name: string; items: number };
export type SupplierDraft = {
  id: string | null;
  local: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  lead: string;
  unit: 'days' | 'weeks';
  archived: boolean;
};
export type CatalogDraft = {
  categories: CategoryDraft[];
  allowances: AllowanceDraft[];
  suppliers: SupplierDraft[];
};

export function catalogDraftOf(s: CatalogSettings): CatalogDraft {
  const allowances: AllowanceDraft[] = s.allowanceCategories.map((a) => ({
    id: a.id,
    local: a.id ?? a.name,
    name: a.name,
    items: a.items,
  }));
  const localOf = (name: string | null) =>
    name === null
      ? null
      : (allowances.find((a) => a.name.toLowerCase() === name.toLowerCase())?.local ?? null);
  return {
    categories: s.categories.map((c) => ({
      key: c.key,
      local: c.key ?? '',
      custom: c.custom,
      name: c.name ?? '',
      allowance: localOf(c.allowance),
      items: c.items,
      markup: c.markupPct === undefined ? null : c.markupPct === null ? '' : String(c.markupPct),
    })),
    allowances,
    suppliers: s.suppliers.map(supplierDraftOf),
  };
}

function supplierDraftOf(s: SupplierRow): SupplierDraft {
  const weeks = s.leadTimeDays !== null && leadTimeParts(s.leadTimeDays).unit === 'wk';
  return {
    id: s.id,
    local: s.id ?? s.name,
    name: s.name,
    contact: s.contact ?? '',
    phone: s.phone ?? '',
    email: s.email ?? '',
    lead: s.leadTimeDays === null ? '' : String(weeks ? s.leadTimeDays / 7 : s.leadTimeDays),
    unit: weeks ? 'weeks' : 'days',
    archived: s.archived,
  };
}

/** A supplier draft's lead time in days; null for none; 'invalid' when not whole days 0-365. */
export function supplierLeadDays(
  d: Pick<SupplierDraft, 'lead' | 'unit'>,
): number | null | 'invalid' {
  const n = parseLeadTimeDays(d.lead);
  if (n === null || n === 'invalid') return n;
  const days = d.unit === 'weeks' ? n * 7 : n;
  return days <= LEAD_TIME_MAX_DAYS ? days : 'invalid';
}

/** The save body for the draft, or null while something is not valid. `standardNames` are the standard
 * categories' labels, which a custom name may not repeat. */
export function catalogSaveOf(
  d: CatalogDraft,
  standardNames: readonly string[],
): CatalogSettingsSave | null {
  const allowanceNames = d.allowances.map((a) => cleanName(a.name));
  if (allowanceNames.some((n) => n === null)) return null;
  if (
    d.allowances.some((a, i) =>
      nameTaken(
        a.name,
        d.allowances.slice(0, i).map((o) => o.name),
      ),
    )
  )
    return null;
  const nameOfLocal = (local: string | null) => {
    if (local === null) return null;
    const i = d.allowances.findIndex((a) => a.local === local);
    return i < 0 ? null : (allowanceNames[i] ?? null);
  };
  const customs = d.categories.filter((c) => c.custom);
  for (const [i, c] of customs.entries()) {
    if (cleanName(c.name) === null) return null;
    const others = [...standardNames, ...customs.slice(0, i).map((o) => o.name)];
    if (nameTaken(c.name, others)) return null;
  }
  const markups = d.categories.map((c) => (c.markup === null ? undefined : parseMarkup(c.markup)));
  if (markups.some((m) => m === 'invalid')) return null;
  const suppliers: SupplierRow[] = [];
  for (const [i, s] of d.suppliers.entries()) {
    const name = cleanName(s.name);
    const lead = supplierLeadDays(s);
    if (name === null || lead === 'invalid') return null;
    if (
      nameTaken(
        s.name,
        d.suppliers.slice(0, i).map((o) => o.name),
      )
    )
      return null;
    const opt = (v: string) => (v.trim() === '' ? null : v.trim());
    suppliers.push({
      id: s.id,
      name,
      contact: opt(s.contact),
      phone: opt(s.phone),
      email: opt(s.email),
      leadTimeDays: lead,
      archived: s.archived,
    });
  }
  return {
    categories: d.categories.map((c, i) => {
      const markup = markups[i];
      return {
        key: c.key,
        name: c.custom ? (cleanName(c.name) ?? '') : null,
        allowance: nameOfLocal(c.allowance),
        ...(markup === undefined || markup === 'invalid' ? {} : { markup }),
      };
    }),
    allowanceCategories: d.allowances.map((a, i) => ({ id: a.id, name: allowanceNames[i]! })),
    suppliers,
  };
}

const sameDraft = (a: CatalogDraft, b: CatalogDraft) => JSON.stringify(a) === JSON.stringify(b);

/** EZD-1617: a typed markup as a number for comparing ('' and invalid text compare as themselves). */
const markupValue = (v: string | null) => {
  if (v === null) return null;
  const n = parseMarkup(v);
  return n === 'invalid' ? v : n;
};

/** EZD-1617 (board "Unsaved: Counter markup 20% to 22%"): the saved categories whose markup the draft changes. */
export function markupChanges(
  draft: CatalogDraft,
  saved: CatalogDraft,
): { local: string; from: number | null; to: number | null }[] {
  const out: { local: string; from: number | null; to: number | null }[] = [];
  for (const c of draft.categories) {
    if (c.markup === null || c.key === null) continue;
    const before = saved.categories.find((o) => o.key === c.key);
    if (!before || before.markup === null) continue;
    const from = markupValue(before.markup);
    const to = markupValue(c.markup);
    if (from === to || typeof from === 'string' || typeof to === 'string') continue;
    out.push({ local: c.local, from, to });
  }
  return out;
}

type InUse = { kind: 'category' | 'allowance' | 'mapped'; local: string; items: number } | null;

export function CatalogSettingsPage({
  initialRatings,
  initialSettings,
  initialEdgeProfiles = [],
  canOpenCatalog,
  canSeeSell = false,
  fetchImpl,
}: {
  initialRatings: readonly ApplianceRating[];
  initialSettings: CatalogSettings;
  initialEdgeProfiles?: readonly EdgeLibraryProfile[];
  canOpenCatalog: boolean;
  /** See sell prices: the Default markup column and the markup part of the Unsaved line (13b R2). */
  canSeeSell?: boolean;
  fetchImpl?: typeof fetch;
}) {
  const t = useT();
  const online = useOnline();
  const readOnly = !online;
  const ratings = useApplianceRatingsDraft(initialRatings, fetchImpl);
  const [itemCount, setItemCount] = useState(initialSettings.itemCount);
  const [saved, setSaved] = useState<CatalogDraft>(() => catalogDraftOf(initialSettings));
  const [draft, setDraft] = useState<CatalogDraft>(() => catalogDraftOf(initialSettings));
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [inUse, setInUse] = useState<InUse>(null);
  const [nameError, setNameError] = useState(false);
  const [openSupplier, setOpenSupplier] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [seq, setSeq] = useState(0);

  const standardNames = useMemo(
    () =>
      draft.categories
        .filter((c) => !c.custom && c.key !== null && isStandardCategory(c.key))
        .map((c) => t(CATEGORY_LABELS[c.key as keyof typeof CATEGORY_LABELS])),
    [draft.categories, t],
  );
  const catalogDirty = !sameDraft(draft, saved);
  const body = catalogSaveOf(draft, standardNames);
  const dirty = catalogDirty || ratings.dirty;
  const valid = body !== null && ratings.valid;

  const saveCatalog = useCallback(async (): Promise<boolean> => {
    if (!catalogDirty) return true;
    if (body === null) return false;
    try {
      const res = await (fetchImpl ?? fetch)('/api/settings/catalog', {
        method: 'PUT',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 200) {
        const next = (await res.json()) as { settings: CatalogSettings };
        const d = catalogDraftOf(next.settings);
        setSaved(d);
        setDraft(d);
        setItemCount(next.settings.itemCount);
        return true;
      }
      if (res.status === 409) {
        const e = (await res.json()) as {
          error?: { code?: string; items?: number; which?: string };
        };
        const which = e.error?.which ?? '';
        if (e.error?.code === 'category_in_use') {
          // Put the category back so the page shows what was refused.
          const back = saved.categories.find((c) => c.key === which);
          if (back) setDraft((d) => ({ ...d, categories: [...d.categories, back] }));
          setInUse({ kind: 'category', local: which, items: e.error.items ?? 0 });
          return false;
        }
        if (e.error?.code === 'allowance_in_use') {
          const back = saved.allowances.find((a) => a.name.toLowerCase() === which.toLowerCase());
          if (back) setDraft((d) => ({ ...d, allowances: [...d.allowances, back] }));
          setInUse({
            kind: (e.error.items ?? 0) > 0 ? 'allowance' : 'mapped',
            local: back?.local ?? which,
            items: e.error.items ?? 0,
          });
          return false;
        }
        if (e.error?.code === 'name_taken') {
          setNameError(true);
          return false;
        }
      }
      setSaveFailed(true);
      return false;
    } catch {
      setSaveFailed(true);
      return false;
    }
  }, [catalogDirty, body, fetchImpl, saved]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!valid) return false;
    setSaving(true);
    setSaveFailed(false);
    setNameError(false);
    const okCatalog = await saveCatalog();
    const okRatings = await ratings.save();
    if (!okRatings) setSaveFailed(true);
    setSaving(false);
    return okCatalog && okRatings;
  }, [valid, saveCatalog, ratings]);

  useUnsavedChanges(dirty, save);

  const next = () => {
    setSeq((n) => n + 1);
    return `new-${seq + 1}`;
  };
  const editCategory = (local: string, patch: Partial<CategoryDraft>) =>
    setDraft((d) => ({
      ...d,
      categories: d.categories.map((c) => (c.local === local ? { ...c, ...patch } : c)),
    }));
  const removeCategory = (c: CategoryDraft) => {
    if (c.items > 0) return setInUse({ kind: 'category', local: c.local, items: c.items });
    setInUse(null);
    setDraft((d) => ({ ...d, categories: d.categories.filter((o) => o.local !== c.local) }));
  };
  const removeAllowance = (a: AllowanceDraft) => {
    if (a.items > 0) return setInUse({ kind: 'allowance', local: a.local, items: a.items });
    if (draft.categories.some((c) => c.allowance === a.local)) {
      return setInUse({ kind: 'mapped', local: a.local, items: 0 });
    }
    setInUse(null);
    setDraft((d) => ({ ...d, allowances: d.allowances.filter((o) => o.local !== a.local) }));
  };
  const editSupplier = (local: string, patch: Partial<SupplierDraft>) =>
    setDraft((d) => ({
      ...d,
      suppliers: d.suppliers.map((s) => (s.local === local ? { ...s, ...patch } : s)),
    }));

  const inUseText = (kind: 'category' | 'allowance' | 'mapped', local: string) =>
    inUse !== null && inUse.kind === kind && inUse.local === local
      ? kind === 'category'
        ? t('office.catalog_settings.category_in_use', { count: inUse.items })
        : kind === 'allowance'
          ? t('office.catalog_settings.allowance_in_use', { count: inUse.items })
          : t('office.catalog_settings.allowance_mapped')
      : null;

  const active = draft.suppliers.filter((s) => !s.archived);
  const archived = draft.suppliers.filter((s) => s.archived);
  const shownSuppliers = showArchived ? draft.suppliers : active;
  const buttonsOff = readOnly || saving || !dirty;

  const customNameBad = (c: CategoryDraft, i: number) => {
    if (cleanName(c.name) === null) return 'office.catalog_settings.name_invalid' as const;
    const earlier = draft.categories
      .slice(0, i)
      .filter((o) => o.custom)
      .map((o) => o.name);
    return nameTaken(c.name, [...standardNames, ...earlier])
      ? ('office.catalog_settings.name_taken' as const)
      : null;
  };

  const labelOf = (c: CategoryDraft) =>
    !c.custom && c.key !== null && isStandardCategory(c.key) ? t(CATEGORY_LABELS[c.key]) : c.name;
  const percent = (n: number | null) =>
    n === null ? t('office.catalog_settings.markup_none') : t('office.catalog_settings.markup_percent', { n });
  const changes = canSeeSell ? markupChanges(draft, saved) : [];
  const unsavedText =
    changes.length > 0
      ? t('office.catalog_settings.unsaved_markup', {
          changes: changes
            .map((m) => {
              const c = draft.categories.find((o) => o.local === m.local);
              return t('office.catalog_settings.markup_change', {
                category: c ? labelOf(c) : '',
                from: percent(m.from),
                to: percent(m.to),
              });
            })
            .join(', '),
        })
      : null;

  return (
    <SettingsMain section="catalog" title="office.settings.section.catalog" flush>
      <div className={styles.page} data-testid="catalog-settings-page">
        <div className={styles.header}>
          <p className={styles.subtitle}>{t('office.catalog_settings.subtitle')}</p>
          {canOpenCatalog ? (
            <GuardedLink
              href="/settings/catalog/items"
              className={styles.openCatalog}
              data-testid="catalog-settings-open"
            >
              <Icon name="open_in_full" size={16} />
              {t('office.catalog_settings.open_catalog')}
              <span className={styles.count} data-testid="catalog-settings-count">
                {itemCount}
              </span>
            </GuardedLink>
          ) : null}
        </div>
        <div className={styles.body}>
          {online ? null : (
            <div data-testid="appliance-ratings-offline">
              <OfflineBanner message="office.appliance_ratings.offline" />
            </div>
          )}
          {saveFailed ? (
            <div data-testid="appliance-ratings-save-error">
              <InlineError
                message="office.appliance_ratings.save_failed"
                onRetry={() => void save()}
              />
            </div>
          ) : null}
          {nameError ? (
            <p className={styles.error} role="alert" data-testid="catalog-settings-name-taken">
              {t('office.catalog_settings.name_taken')}
            </p>
          ) : null}
          <div className={styles.columns}>
            <div className={styles.column}>
              <section
                className={styles.card}
                data-testid="catalog-categories"
                aria-labelledby="catalog-categories-title"
              >
                <div className={styles.head}>
                  <h2 className={styles.title} id="catalog-categories-title">
                    {t('office.catalog_settings.categories_title')}
                  </h2>
                  {canSeeSell ? (
                    <span className={styles.hint}>{t('office.catalog_settings.sell_formula')}</span>
                  ) : null}
                </div>
                <div className={styles.tableBox}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">{t('office.catalog_settings.col_category')}</th>
                        <th scope="col" className={styles.numCol}>
                          {t('office.catalog_settings.col_items')}
                        </th>
                        <th scope="col">{t('office.catalog_settings.col_allowance')}</th>
                        {canSeeSell ? (
                          <th scope="col">{t('office.catalog_settings.col_markup')}</th>
                        ) : null}
                        {readOnly ? null : <th className={styles.removeCol} aria-hidden="true" />}
                      </tr>
                    </thead>
                    <tbody>
                      {draft.categories.map((c, i) => {
                        const bad = c.custom ? customNameBad(c, i) : null;
                        const label =
                          !c.custom && c.key !== null && isStandardCategory(c.key)
                            ? t(CATEGORY_LABELS[c.key])
                            : c.name;
                        const note = inUseText('category', c.local);
                        return (
                          <tr
                            key={c.local}
                            data-testid="catalog-category-row"
                            data-key={c.key ?? ''}
                            data-custom={c.custom || undefined}
                          >
                            <td>
                              <span className={styles.categoryCell}>
                                <Icon name={c.custom ? 'edit' : 'lock'} size={15} />
                                {c.custom ? (
                                  <>
                                    <input
                                      className={`${styles.input} ${bad ? styles.invalid : ''}`}
                                      data-testid="catalog-category-name"
                                      aria-label={t('office.catalog_settings.category_name')}
                                      aria-invalid={bad !== null || undefined}
                                      maxLength={SETTINGS_NAME_MAX}
                                      disabled={readOnly}
                                      value={c.name}
                                      onChange={(e) =>
                                        editCategory(c.local, { name: e.target.value })
                                      }
                                    />
                                    <span className={styles.badge}>
                                      {t('office.catalog_settings.custom')}
                                    </span>
                                  </>
                                ) : (
                                  <span>{label}</span>
                                )}
                              </span>
                              {bad ? <span className={styles.rowError}>{t(bad)}</span> : null}
                              {note ? (
                                <span
                                  className={styles.rowError}
                                  role="alert"
                                  data-testid="catalog-category-in-use"
                                >
                                  {note}
                                </span>
                              ) : null}
                            </td>
                            <td className={styles.numCol} data-testid="catalog-category-items">
                              {c.items}
                            </td>
                            <td>
                              <select
                                className={styles.select}
                                data-testid="catalog-category-allowance"
                                aria-label={`${label} ${t('office.catalog_settings.col_allowance')}`}
                                disabled={readOnly}
                                value={c.allowance ?? ''}
                                onChange={(e) =>
                                  editCategory(c.local, {
                                    allowance: e.target.value === '' ? null : e.target.value,
                                  })
                                }
                              >
                                <option value="">{t('office.catalog_settings.none')}</option>
                                {draft.allowances.map((a) => (
                                  <option key={a.local} value={a.local}>
                                    {a.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            {canSeeSell && c.markup !== null ? (
                              <td data-testid="catalog-category-markup-cell">
                                <MarkupCell
                                  value={c.markup}
                                  saved={
                                    saved.categories.find((o) => c.key !== null && o.key === c.key)
                                      ?.markup ?? null
                                  }
                                  label={`${label} ${t('office.catalog_settings.col_markup')}`}
                                  readOnly={readOnly}
                                  onChange={(markup) => editCategory(c.local, { markup })}
                                />
                              </td>
                            ) : canSeeSell ? (
                              <td />
                            ) : null}
                            {readOnly ? null : (
                              <td className={styles.removeCol}>
                                {c.custom ? (
                                  <button
                                    type="button"
                                    className={styles.remove}
                                    data-testid="catalog-category-remove"
                                    aria-label={t('office.catalog_settings.remove', {
                                      name: label,
                                    })}
                                    onClick={() => removeCategory(c)}
                                  >
                                    <Icon name="close" size={14} />
                                  </button>
                                ) : null}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {readOnly ? null : (
                  <div className={styles.addRow}>
                    <button
                      type="button"
                      className={styles.add}
                      data-testid="catalog-category-add"
                      onClick={() => {
                        const local = next();
                        setDraft((d) => ({
                          ...d,
                          categories: [
                            ...d.categories,
                            {
                              key: null,
                              local,
                              custom: true,
                              name: '',
                              allowance: null,
                              items: 0,
                              markup: canSeeSell ? '' : null,
                            },
                          ],
                        }));
                      }}
                    >
                      <Icon name="add" size={15} />
                      {t('office.catalog_settings.add_category')}
                    </button>
                  </div>
                )}
                <p className={styles.note}>
                  <Icon name="lock" size={14} />
                  {t('office.catalog_settings.standard_note')}
                </p>
              </section>

              <section
                className={styles.card}
                data-testid="catalog-allowances"
                aria-labelledby="catalog-allowances-title"
              >
                <div className={styles.head}>
                  <h2 className={styles.title} id="catalog-allowances-title">
                    {t('office.catalog_settings.allowance_title')}
                  </h2>
                  <span className={styles.hint}>{t('office.catalog_settings.allowance_hint')}</span>
                </div>
                <div className={styles.chips}>
                  {draft.allowances.map((a, i) => {
                    const bad =
                      cleanName(a.name) === null ||
                      nameTaken(
                        a.name,
                        draft.allowances.slice(0, i).map((o) => o.name),
                      );
                    const note = inUseText('allowance', a.local) ?? inUseText('mapped', a.local);
                    return (
                      <span key={a.local} className={styles.chipBox}>
                        <span
                          className={`${styles.chip} ${bad ? styles.invalid : ''}`}
                          data-testid="catalog-allowance"
                        >
                          <input
                            className={styles.chipInput}
                            data-testid="catalog-allowance-name"
                            aria-label={t('office.catalog_settings.allowance_name')}
                            aria-invalid={bad || undefined}
                            maxLength={SETTINGS_NAME_MAX}
                            size={Math.max(4, a.name.length)}
                            disabled={readOnly}
                            value={a.name}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                allowances: d.allowances.map((o) =>
                                  o.local === a.local ? { ...o, name: e.target.value } : o,
                                ),
                              }))
                            }
                          />
                          {readOnly ? null : (
                            <button
                              type="button"
                              className={styles.chipRemove}
                              data-testid="catalog-allowance-remove"
                              aria-label={t('office.catalog_settings.remove', { name: a.name })}
                              onClick={() => removeAllowance(a)}
                            >
                              <Icon name="close" size={12} />
                            </button>
                          )}
                        </span>
                        {note ? (
                          <span
                            className={styles.rowError}
                            role="alert"
                            data-testid="catalog-allowance-in-use"
                          >
                            {note}
                          </span>
                        ) : null}
                      </span>
                    );
                  })}
                  {readOnly ? null : (
                    <button
                      type="button"
                      className={styles.addChip}
                      data-testid="catalog-allowance-add"
                      onClick={() => {
                        const local = next();
                        setDraft((d) => ({
                          ...d,
                          allowances: [...d.allowances, { id: null, local, name: '', items: 0 }],
                        }));
                      }}
                    >
                      <Icon name="add" size={14} />
                      {t('office.catalog_settings.add')}
                    </button>
                  )}
                </div>
              </section>
            </div>

            <div className={styles.column}>
              <section
                className={styles.card}
                data-testid="catalog-suppliers"
                aria-labelledby="catalog-suppliers-title"
              >
                <div className={styles.head}>
                  <h2 className={styles.title} id="catalog-suppliers-title">
                    {t('office.catalog_settings.suppliers_title')}
                  </h2>
                  {readOnly ? null : (
                    <button
                      type="button"
                      className={styles.add}
                      data-testid="catalog-supplier-add"
                      onClick={() => {
                        const local = next();
                        setDraft((d) => ({
                          ...d,
                          suppliers: [
                            ...d.suppliers,
                            {
                              id: null,
                              local,
                              name: '',
                              contact: '',
                              phone: '',
                              email: '',
                              lead: '',
                              unit: 'days',
                              archived: false,
                            },
                          ],
                        }));
                        setOpenSupplier(local);
                      }}
                    >
                      <Icon name="add" size={15} />
                      {t('office.catalog_settings.add')}
                    </button>
                  )}
                </div>
                {draft.suppliers.length === 0 ? (
                  <p className={styles.empty} data-testid="catalog-suppliers-empty">
                    {t('office.catalog_settings.no_suppliers')}
                  </p>
                ) : null}
                <ul className={styles.suppliers}>
                  {shownSuppliers.map((s) => {
                    const lead = supplierLeadDays(s);
                    const nameBad =
                      cleanName(s.name) === null
                        ? ('office.catalog_settings.name_invalid' as const)
                        : nameTaken(
                              s.name,
                              draft.suppliers.filter((o) => o.local !== s.local).map((o) => o.name),
                            )
                          ? ('office.catalog_settings.name_taken' as const)
                          : null;
                    const leadText =
                      typeof lead === 'number'
                        ? leadTimeParts(lead).unit === 'wk'
                          ? t('office.catalog_settings.lead_wk', { n: leadTimeParts(lead).n })
                          : t('office.catalog_settings.lead_days', { count: lead })
                        : '';
                    const sub = [s.contact.trim(), s.phone.trim()]
                      .filter((x) => x !== '')
                      .join(' · ');
                    const open = openSupplier === s.local;
                    return (
                      <li
                        key={s.local}
                        className={`${styles.supplier} ${s.archived ? styles.archived : ''}`}
                        data-testid="catalog-supplier"
                        data-archived={s.archived || undefined}
                      >
                        <button
                          type="button"
                          className={styles.supplierRow}
                          data-testid="catalog-supplier-toggle"
                          aria-expanded={open}
                          aria-label={t('office.catalog_settings.edit_supplier', { name: s.name })}
                          disabled={readOnly}
                          onClick={() => setOpenSupplier(open ? null : s.local)}
                        >
                          <Icon name="home_work" size={17} />
                          <span className={styles.supplierText}>
                            <span className={styles.supplierName}>{s.name}</span>
                            {sub ? <span className={styles.supplierSub}>{sub}</span> : null}
                          </span>
                          <span className={styles.lead} data-testid="catalog-supplier-lead">
                            {leadText}
                          </span>
                        </button>
                        {(nameBad || lead === 'invalid') && !open ? (
                          <span className={styles.rowError}>
                            {t(nameBad ?? 'office.catalog_settings.lead_invalid')}
                          </span>
                        ) : null}
                        {open && !readOnly ? (
                          <div className={styles.supplierForm} data-testid="catalog-supplier-form">
                            <label className={styles.field}>
                              <span>{t('office.catalog_settings.supplier_name')}</span>
                              <input
                                className={`${styles.input} ${nameBad ? styles.invalid : ''}`}
                                data-testid="catalog-supplier-name"
                                aria-invalid={nameBad !== null || undefined}
                                maxLength={SETTINGS_NAME_MAX}
                                value={s.name}
                                onChange={(e) => editSupplier(s.local, { name: e.target.value })}
                              />
                              {nameBad ? (
                                <span className={styles.rowError}>{t(nameBad)}</span>
                              ) : null}
                            </label>
                            <label className={styles.field}>
                              <span>{t('office.catalog_settings.supplier_contact')}</span>
                              <input
                                className={styles.input}
                                data-testid="catalog-supplier-contact"
                                maxLength={SUPPLIER_CONTACT_MAX}
                                value={s.contact}
                                onChange={(e) => editSupplier(s.local, { contact: e.target.value })}
                              />
                            </label>
                            <label className={styles.field}>
                              <span>{t('office.catalog_settings.supplier_phone')}</span>
                              <input
                                className={styles.input}
                                data-testid="catalog-supplier-phone"
                                type="tel"
                                maxLength={SUPPLIER_PHONE_MAX}
                                value={s.phone}
                                onChange={(e) => editSupplier(s.local, { phone: e.target.value })}
                              />
                            </label>
                            <label className={styles.field}>
                              <span>{t('office.catalog_settings.supplier_email')}</span>
                              <input
                                className={styles.input}
                                data-testid="catalog-supplier-email"
                                type="email"
                                maxLength={SUPPLIER_EMAIL_MAX}
                                value={s.email}
                                onChange={(e) => editSupplier(s.local, { email: e.target.value })}
                              />
                            </label>
                            <div className={styles.field}>
                              <span id={`lead-${s.local}`}>
                                {t('office.catalog_settings.lead_time')}
                              </span>
                              <span className={styles.leadInputs}>
                                <input
                                  className={`${styles.input} ${styles.leadInput} ${lead === 'invalid' ? styles.invalid : ''}`}
                                  data-testid="catalog-supplier-lead-input"
                                  aria-labelledby={`lead-${s.local}`}
                                  aria-invalid={lead === 'invalid' || undefined}
                                  inputMode="numeric"
                                  value={s.lead}
                                  onChange={(e) => editSupplier(s.local, { lead: e.target.value })}
                                />
                                <select
                                  className={styles.select}
                                  data-testid="catalog-supplier-lead-unit"
                                  aria-labelledby={`lead-${s.local}`}
                                  value={s.unit}
                                  onChange={(e) =>
                                    editSupplier(s.local, {
                                      unit: e.target.value === 'weeks' ? 'weeks' : 'days',
                                    })
                                  }
                                >
                                  <option value="days">
                                    {t('office.catalog_settings.lead_days_unit')}
                                  </option>
                                  <option value="weeks">
                                    {t('office.catalog_settings.lead_weeks_unit')}
                                  </option>
                                </select>
                              </span>
                              {lead === 'invalid' ? (
                                <span className={styles.rowError}>
                                  {t('office.catalog_settings.lead_invalid')}
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              className={styles.plain}
                              data-testid="catalog-supplier-archive"
                              onClick={() => {
                                editSupplier(s.local, { archived: !s.archived });
                                setOpenSupplier(null);
                              }}
                            >
                              {t(
                                s.archived
                                  ? 'office.catalog_settings.restore'
                                  : 'office.catalog_settings.archive',
                              )}
                            </button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {archived.length > 0 ? (
                  <div className={styles.archivedRow}>
                    <span>
                      <Icon name="schedule" size={15} />
                      {t('office.catalog_settings.archived', { n: archived.length })}
                    </span>
                    <button
                      type="button"
                      className={styles.add}
                      data-testid="catalog-suppliers-show-archived"
                      onClick={() => setShowArchived((v) => !v)}
                    >
                      {t(
                        showArchived
                          ? 'office.catalog_settings.hide'
                          : 'office.catalog_settings.show',
                      )}
                    </button>
                  </div>
                ) : null}
              </section>

              <ApplianceRatingsCard draft={ratings} readOnly={readOnly} />
            </div>
            <div className={styles.column}>
              <EdgeProfileLibrary
                initial={initialEdgeProfiles}
                readOnly={readOnly}
                {...(fetchImpl ? { fetchImpl } : {})}
              />
            </div>
          </div>
        </div>
        <CatalogSettingsFooter
          dirty={dirty}
          buttonsOff={buttonsOff}
          saveOff={!valid}
          onDiscard={() => {
            setDraft(saved);
            ratings.discard();
            setSaveFailed(false);
            setInUse(null);
            setNameError(false);
          }}
          onSave={() => void save()}
          unsavedText={unsavedText}
          note={canSeeSell ? t('office.catalog_settings.markup_note') : null}
        />
      </div>
    </SettingsMain>
  );
}

/** EZD-1617: one Default markup input, "%" after it, with "was 20%" under it while changed and the error when the text
 * is not a number of 0 or more. */
function MarkupCell({
  value,
  saved,
  label,
  readOnly,
  onChange,
}: {
  value: string;
  saved: string | null;
  label: string;
  readOnly: boolean;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const parsed = parseMarkup(value);
  const before = saved === null ? undefined : parseMarkup(saved);
  const changed = before !== undefined && before !== 'invalid' && parsed !== 'invalid' && parsed !== before;
  return (
    <span className={styles.markupCell}>
      <span className={styles.markupInput}>
        <input
          className={`${styles.input} ${parsed === 'invalid' ? styles.invalid : ''}`}
          data-testid="catalog-category-markup"
          aria-label={label}
          aria-invalid={parsed === 'invalid' || undefined}
          inputMode="decimal"
          maxLength={9}
          disabled={readOnly}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span aria-hidden="true">%</span>
      </span>
      {changed ? (
        <span className={styles.was} data-testid="catalog-category-markup-was">
          {t('office.catalog_settings.markup_was', {
            value:
              before === null
                ? t('office.catalog_settings.markup_none')
                : t('office.catalog_settings.markup_percent', { n: before }),
          })}
        </span>
      ) : null}
      {parsed === 'invalid' ? (
        <span className={styles.rowError} data-testid="catalog-category-markup-error">
          {t('office.catalog_settings.markup_invalid')}
        </span>
      ) : null}
    </span>
  );
}
