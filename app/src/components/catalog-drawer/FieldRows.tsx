// EZD-1605, EZD-1607 (S09 Field rows): the rows of the Add product card and the item detail card, moved out of
// lazy/catalog-drawer/AddProductCard.tsx (EZD-1609) so the company catalog page (Settings > Catalog > Open catalog),
// which shows the item detail card and never the Add product card, does not load the card's reads, its photo worker or
// the plan placement code. No behaviour change.
import { type ReactNode } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useCatalogLists } from './catalog-lists';
import {
  CATALOG_CATEGORIES,
  CATEGORY_LABELS,
  isCatalogCategory,
  isCustomCategoryKey,
  type ItemFileKind,
  type ItemFileProblem,
} from '../../lib/catalog/catalog';
import {
  type ConfidenceLevel,
  type FieldConfidence,
  type ReadRow,
} from '../../lib/catalog/catalog-read';
import {
  UTILITIES,
  confirmRow,
  draftSellCents,
  editCategory,
  editField,
  fieldProblem,
  hasApplianceRows,
  hasTileRows,
  moneyText,
  rowConfirmed,
  rowLevel,
  visibleRows,
  type FieldDraft,
  type FieldProblem,
  type MoneyView,
  type TextField,
  type Utility,
  type Volts,
} from './add-product-fields';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import { fixedSubcategories } from './drawer-filter';
import styles from './AddProductCard.module.css';

const LEVEL_LABELS: Readonly<Record<ConfidenceLevel, MessageKey>> = {
  high: 'office.add_product.confidence.high',
  check: 'office.add_product.confidence.check',
  guess: 'office.add_product.confidence.guess',
};

type T = ReturnType<typeof useT>;

const ROW_LABELS: Readonly<Record<ReadRow, MessageKey>> = {
  name: 'office.add_product.field.name',
  brand: 'office.add_product.field.brand',
  model: 'office.add_product.field.model',
  size: 'office.add_product.field.size',
  finish: 'office.add_product.field.finish',
  price: 'office.add_product.field.price',
  leadTime: 'office.add_product.field.lead_time',
  category: 'office.add_product.field.category',
};

const PROBLEM_TEXT: Readonly<Record<FieldProblem, MessageKey>> = {
  length: 'office.add_product.problem.length',
  money: 'office.add_product.problem.money',
  markup: 'office.add_product.problem.markup',
  amps: 'office.add_product.problem.amps',
  coverage: 'office.add_product.problem.box_coverage',
};

// The dot's hover text: green says where it was read; amber and red give the read's reason.
function dotReason(t: T, level: ConfidenceLevel, reason: string | null | undefined): string {
  if (level === 'high') return t('office.add_product.confidence.high');
  if (reason) {
    return t(
      level === 'check' ? 'office.add_product.reason.check' : 'office.add_product.reason.guess',
      { reason },
    );
  }
  return t(LEVEL_LABELS[level]);
}

function Problem({ draft, field }: { draft: FieldDraft; field: TextField }) {
  const t = useT();
  const problem = fieldProblem(draft, field);
  if (problem === null) return null;
  return (
    <dd className={styles.problem} data-testid={`add-product-problem-${field}`} role="alert">
      {t(PROBLEM_TEXT[problem])}
    </dd>
  );
}

// EZD-1607: the item detail card shows the same rows, filled from the saved item (its saved confidence).
export type FieldRowsProps = {
  confidence: Partial<Record<ReadRow, FieldConfidence>>;
  draft: FieldDraft;
  money: MoneyView;
  onDraft: (draft: FieldDraft) => void;
  pickSpecSheet: () => void;
  pickTexture: () => void;
  // EZD-2117 (AC-EZD-2117-1): the saved item's spec sheet link (the item detail's Open link), and why a chosen file
  // was refused (its row says so and keeps no file).
  files?: ItemFilesView;
};

export type ItemFilesView = {
  specSheetUrl?: string | null;
  problems?: Partial<Record<ItemFileKind, ItemFileProblem>>;
};

const FILE_PROBLEM_TEXT: Record<ItemFileKind, Record<ItemFileProblem, MessageKey>> = {
  specSheet: {
    type: 'office.add_product.file_problem.spec_sheet_type',
    size: 'office.add_product.file_problem.spec_sheet_size',
  },
  texture: {
    type: 'office.add_product.file_problem.texture_type',
    size: 'office.add_product.file_problem.texture_size',
  },
};

export function FieldRows({
  confidence,
  draft,
  money,
  onDraft,
  pickSpecSheet,
  pickTexture,
  files,
}: FieldRowsProps) {
  const t = useT();
  const edit = (field: TextField) => (e: { target: { value: string } }) =>
    onDraft(editField(draft, field, e.target.value));
  const fixedSubs = fixedSubcategories(draft.category);
  // EZD-1609: the company's custom categories follow the standard ones in the Category list.
  const customCategories = useCatalogLists().categories;
  return (
    <>
      <dl className={styles.fields} data-testid="add-product-fields">
        {visibleRows(money).map((row) => {
          const level = rowLevel(draft, row);
          const confirmed = rowConfirmed(draft, row);
          const reason = level === null ? undefined : dotReason(t, level, confidence[row]?.reason);
          const tint =
            level === 'check' || level === 'guess' ? (confirmed ? '' : ` ${styles[level]}`) : '';
          const label = t(ROW_LABELS[row]);
          return (
            <div
              key={row}
              className={styles.row}
              data-testid={`add-product-row-${row}`}
              data-level={level ?? 'none'}
              data-confirmed={confirmed ? 'true' : 'false'}
            >
              <dt className={styles.rowLabel}>
                <label htmlFor={`add-product-value-${row}`}>{label}</label>
              </dt>
              <dd className={`${styles.value}${tint}`}>
                {row === 'category' ? (
                  <span className={styles.categoryCell}>
                    <select
                      id="add-product-value-category"
                      className={styles.input}
                      data-testid="add-product-value-category"
                      value={draft.category ?? ''}
                      onChange={(e) =>
                        onDraft(
                          editCategory(
                            draft,
                            isCatalogCategory(e.target.value) || isCustomCategoryKey(e.target.value)
                              ? e.target.value
                              : null,
                          ),
                        )
                      }
                    >
                      <option value="">—</option>
                      {CATALOG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(CATEGORY_LABELS[c])}
                        </option>
                      ))}
                      {customCategories.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.name}
                        </option>
                      ))}
                      {/* An item's own custom category shows before the list has arrived. */}
                      {draft.category !== null &&
                      isCustomCategoryKey(draft.category) &&
                      !customCategories.some((c) => c.key === draft.category) ? (
                        <option value={draft.category} />
                      ) : null}
                    </select>
                    <span aria-hidden="true">›</span>
                    {fixedSubs !== undefined ? (
                      <select
                        className={styles.input}
                        data-testid="add-product-value-subcategory"
                        aria-label={t('office.add_product.field.subcategory')}
                        value={draft.values.subcategory}
                        onChange={edit('subcategory')}
                      >
                        <option value="">—</option>
                        {fixedSubs.map(([key, labelKey]) => (
                          <option key={key} value={key}>
                            {t(labelKey)}
                          </option>
                        ))}
                        {draft.values.subcategory !== '' &&
                        !fixedSubs.some(([key]) => key === draft.values.subcategory) ? (
                          <option value={draft.values.subcategory}>
                            {draft.values.subcategory}
                          </option>
                        ) : null}
                      </select>
                    ) : (
                      <input
                        className={styles.input}
                        data-testid="add-product-value-subcategory"
                        aria-label={t('office.add_product.field.subcategory')}
                        value={draft.values.subcategory}
                        onChange={edit('subcategory')}
                      />
                    )}
                  </span>
                ) : (
                  <>
                    <input
                      id={`add-product-value-${row}`}
                      className={styles.input}
                      data-testid={`add-product-value-${row}`}
                      value={draft.values[row]}
                      aria-invalid={fieldProblem(draft, row) !== null}
                      inputMode={row === 'price' ? 'decimal' : undefined}
                      autoComplete="off"
                      onChange={edit(row)}
                    />
                    {row === 'price' && level !== null && !draft.edited.includes('price') ? (
                      <span className={styles.list} data-testid="add-product-price-list">
                        {t('office.add_product.price_list')}
                      </span>
                    ) : null}
                  </>
                )}
              </dd>
              <dd className={styles.dotCell}>
                {level === 'high' ? (
                  <span
                    className={`${styles.dot} ${styles.dot_high}`}
                    data-testid={`add-product-dot-${row}`}
                    data-level={level}
                    title={reason}
                    aria-label={reason}
                    role="img"
                  />
                ) : level !== null ? (
                  <button
                    type="button"
                    className={`${styles.dot} ${styles.dotButton} ${touch.hitArea} ${styles[`dot_${level}`]}`}
                    data-testid={`add-product-dot-${row}`}
                    data-level={level}
                    data-confirmed={confirmed ? 'true' : 'false'}
                    title={reason}
                    aria-label={t('office.add_product.confirm_row', {
                      field: label,
                      reason: reason ?? '',
                    })}
                    aria-pressed={confirmed}
                    onClick={() => onDraft(confirmRow(draft, row))}
                  />
                ) : null}
              </dd>
              {row !== 'category' ? <Problem draft={draft} field={row} /> : null}
            </div>
          );
        })}
      </dl>
      <ul className={styles.legend} data-testid="add-product-legend">
        {(['high', 'check', 'guess'] as const).map((l) => (
          <li key={l}>
            <span className={`${styles.dot} ${styles[`dot_${l}`]}`} aria-hidden="true" />
            {t(LEVEL_LABELS[l])}
          </li>
        ))}
      </ul>
      <MoreRows
        draft={draft}
        money={money}
        onDraft={onDraft}
        pickSpecSheet={pickSpecSheet}
        pickTexture={pickTexture}
        files={files}
      />
    </>
  );
}

type MoreRow =
  | {
      kind: 'text';
      field: TextField;
      label: MessageKey;
      placeholder?: MessageKey;
      mode?: 'decimal' | 'url';
    }
  | { kind: 'sell' }
  | { kind: 'file'; file: 'specSheet' | 'texture'; label: MessageKey }
  | { kind: 'volts' }
  | { kind: 'utility'; utility: Utility; label: MessageKey };

const UTILITY_LABELS: Readonly<Record<Utility, MessageKey>> = {
  gas: 'office.add_product.field.gas',
  water: 'office.add_product.field.water',
  drain: 'office.add_product.field.drain',
};

// S09 "Field rows: SKU, Cost, Sell price, Markup, Supplier, Rough-in, Cutout size, Spec sheet PDF, Allowance category,
// Texture/photo for rendering, Source URL", in that order (Cost is the Price row above, Settled "One row labelled
// Price"), then the appliance rows.
function moreRows(draft: FieldDraft, money: MoneyView): MoreRow[] {
  const rows: MoreRow[] = [{ kind: 'text', field: 'sku', label: 'office.add_product.field.sku' }];
  if (money.sell) {
    rows.push({ kind: 'sell' });
    rows.push({
      kind: 'text',
      field: 'markup',
      label: 'office.add_product.field.markup',
      placeholder: 'office.add_product.markup_placeholder',
      mode: 'decimal',
    });
  }
  rows.push(
    { kind: 'text', field: 'supplier', label: 'office.add_product.field.supplier' },
    {
      kind: 'text',
      field: 'roughIn',
      label: 'office.add_product.field.rough_in',
      placeholder: 'office.add_product.two_placeholder',
    },
    {
      kind: 'text',
      field: 'cutout',
      label: 'office.add_product.field.cutout',
      placeholder: 'office.add_product.two_placeholder',
    },
    { kind: 'file', file: 'specSheet', label: 'office.add_product.field.spec_sheet' },
    {
      kind: 'text',
      field: 'allowanceCategory',
      label: 'office.add_product.field.allowance_category',
    },
    { kind: 'file', file: 'texture', label: 'office.add_product.field.texture' },
    { kind: 'text', field: 'sourceUrl', label: 'office.add_product.field.source_url', mode: 'url' },
  );
  if (hasTileRows(draft.category)) {
    rows.push({
      kind: 'text',
      field: 'boxCoverage',
      label: 'office.add_product.field.box_coverage',
      mode: 'decimal',
    });
  }
  if (hasApplianceRows(draft.category, draft.values.subcategory)) {
    rows.push(
      { kind: 'volts' },
      { kind: 'text', field: 'amps', label: 'office.add_product.field.amps', mode: 'decimal' },
      ...UTILITIES.map((utility): MoreRow => ({
        kind: 'utility',
        utility,
        label: UTILITY_LABELS[utility],
      })),
    );
  }
  return rows;
}

function moreKey(row: MoreRow): string {
  switch (row.kind) {
    case 'text':
      return row.field;
    case 'file':
      return row.file;
    case 'utility':
      return row.utility;
    default:
      return row.kind;
  }
}

function MoreRows({
  draft,
  money,
  onDraft,
  pickSpecSheet,
  pickTexture,
  files,
}: Omit<FieldRowsProps, 'confidence'>) {
  const t = useT();
  // EZD-1609: Supplier picks from the company's active suppliers and Allowance category from its list (Settings >
  // Catalog); the rows still take text, so a read's supplier is kept.
  const lists = useCatalogLists();
  const pickList: Partial<Record<TextField, readonly string[]>> = {
    supplier: lists.suppliers.map((x) => x.name),
    allowanceCategory: lists.allowanceCategories,
  };
  const sell = draftSellCents(draft);
  return (
    <dl className={styles.fields} data-testid="add-product-more">
      {moreRows(draft, money).map((row) => {
        const key = moreKey(row);
        const id = `add-product-input-${key}`;
        let label: MessageKey;
        let cell: ReactNode;
        switch (row.kind) {
          case 'text': {
            label = row.label;
            const options = pickList[row.field] ?? [];
            cell = (
              <>
                <input
                  id={id}
                  className={styles.input}
                  data-testid={id}
                  list={options.length > 0 ? `${id}-list` : undefined}
                  value={draft.values[row.field]}
                  placeholder={row.placeholder ? t(row.placeholder) : undefined}
                  inputMode={row.mode}
                  aria-invalid={fieldProblem(draft, row.field) !== null}
                  autoComplete="off"
                  spellCheck={row.mode === 'url' ? false : undefined}
                  onChange={(e) => onDraft(editField(draft, row.field, e.target.value))}
                />
                {options.length > 0 ? (
                  <datalist id={`${id}-list`} data-testid={`${id}-list`}>
                    {options.map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                ) : null}
              </>
            );
            break;
          }
          case 'sell':
            label = 'office.add_product.field.sell';
            cell = (
              <output id={id} data-testid="add-product-sell">
                {sell === null || !money.cost ? '—' : moneyText(sell / 100)}
              </output>
            );
            break;
          case 'file': {
            label = row.label;
            const chosen = draft[row.file];
            const problem = files?.problems?.[row.file];
            const saved = row.file === 'specSheet' ? (files?.specSheetUrl ?? null) : null;
            cell = (
              <span className={styles.fileCell}>
                <button
                  id={id}
                  type="button"
                  className={styles.chip}
                  data-testid={`add-product-choose-${row.file}`}
                  onClick={row.file === 'specSheet' ? pickSpecSheet : pickTexture}
                >
                  <Icon name="upload" size={16} />
                  {t('office.add_product.choose_file')}
                </button>
                {chosen !== null ? (
                  <span
                    className={styles.fileName}
                    data-testid={`add-product-file-${row.file}`}
                    title={chosen.name}
                  >
                    {chosen.name}
                  </span>
                ) : saved !== null ? (
                  <a
                    className={styles.fileName}
                    href={saved}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`add-product-open-${row.file}`}
                  >
                    {t('office.add_product.open_file')}
                  </a>
                ) : null}
                {problem !== undefined ? (
                  <span className={styles.problem} role="alert" data-testid={`add-product-file-problem-${row.file}`}>
                    {t(FILE_PROBLEM_TEXT[row.file][problem])}
                  </span>
                ) : null}
              </span>
            );
            break;
          }
          case 'volts':
            label = 'office.add_product.field.volts';
            cell = (
              <select
                id={id}
                className={styles.input}
                data-testid={id}
                value={draft.volts}
                onChange={(e) => onDraft({ ...draft, volts: e.target.value as Volts })}
              >
                <option value="">—</option>
                <option value="120">{t('office.add_product.volts', { volts: 120 })}</option>
                <option value="240">{t('office.add_product.volts', { volts: 240 })}</option>
              </select>
            );
            break;
          case 'utility':
            label = row.label;
            cell = (
              <input
                id={id}
                type="checkbox"
                data-testid={id}
                checked={draft.utilities[row.utility]}
                onChange={(e) =>
                  onDraft({
                    ...draft,
                    utilities: { ...draft.utilities, [row.utility]: e.target.checked },
                  })
                }
              />
            );
            break;
        }
        const boxed = row.kind === 'text' || row.kind === 'volts';
        return (
          <div key={key} className={styles.row} data-testid={`add-product-extra-${key}`}>
            <dt className={styles.rowLabel}>
              <label htmlFor={id}>{t(label)}</label>
            </dt>
            <dd className={boxed ? styles.value : styles.plain}>{cell}</dd>
            <dd className={styles.dotCell} />
            {row.kind === 'text' ? <Problem draft={draft} field={row.field} /> : null}
          </div>
        );
      })}
    </dl>
  );
}
