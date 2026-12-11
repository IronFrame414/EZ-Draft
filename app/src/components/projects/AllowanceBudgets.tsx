'use client';
// EZD-1618 (Q-0793 "Budgets are typed per project by members with See sell prices"; Q-0790: no board, built in the
// style of the Project settings dialog; assumptions EZD-1618 Settled "Allowance budgets (Q-0793)" and "Wording for
// Josh to confirm"): Project settings › Allowances, one Budget field per allowance category of the company (EZD-1609).
// The dialog renders it only when /api/projects/[id]/allowance-budgets answered, so a member without See sell prices
// never sees it. An empty field means no budget.
import type { ReactElement } from 'react';
import type { AllowanceBudgetRow } from '../../lib/projects/allowance-budgets';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import styles from './NewProject.module.css';
import own from './ProjectSettings.module.css';

export type AllowanceBudgetsProps = {
  categories: readonly AllowanceBudgetRow[];
  /** The typed text per allowance category id. */
  texts: Readonly<Record<string, string>>;
  /** Category ids whose text is not an amount. */
  invalid: readonly string[];
  onChange: (id: string, text: string) => void;
};

export function AllowanceBudgets({ categories, texts, invalid, onChange }: AllowanceBudgetsProps): ReactElement {
  const t = useT();
  return (
    <section className={styles.block} data-testid="project-settings-allowances">
      <div className={styles.blockHead}>
        <span className={styles.blockTitle}>{t('office.project_settings.allowances_title')}</span>
      </div>
      {categories.length === 0 ? (
        <p className={styles.hint} data-testid="project-settings-allowances-empty">
          {t('office.project_settings.allowances_empty')}
        </p>
      ) : (
        <div className={own.grid}>
          {categories.map((c) => (
            <label key={c.id} className={styles.field} data-testid="project-settings-allowance" data-id={c.id}>
              {c.name}
              <input
                data-testid="project-settings-allowance-budget"
                className={`${styles.input} ${touch.target}`}
                type="text"
                inputMode="decimal"
                aria-label={`${c.name} ${t('office.project_settings.allowance_budget')}`}
                placeholder={t('office.project_settings.allowance_budget')}
                value={texts[c.id] ?? ''}
                onChange={(e) => onChange(c.id, e.target.value)}
              />
              {invalid.includes(c.id) ? (
                <p className={styles.error} data-testid="project-settings-allowance-error">
                  {t('office.project_settings.allowance_budget_invalid')}
                </p>
              ) : null}
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
