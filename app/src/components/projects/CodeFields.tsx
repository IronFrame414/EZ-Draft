// EZD-620 (phase-06 EZD-620 "Project fields the rules need, in the New project wizard and Project settings"; 03e
// project added fields; vault/build/assumptions/EZD-620.md Settled rows 1, 3, 6): the Code section. A folded section
// (closed until opened, so the wizard's step 1 stays short) with one row per project code field in registry order:
// County first, with the climate zone and HVHZ flag it gives; then the other fields. A yes/no or a choice is a select
// with Not set; a number or text is a text box, a number with its unit. Project settings also shows the alteration
// level, worked out from the plan (read only). Read-only rows show the value as text.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import {
  UNITLESS_UNITS,
  countyFacts,
  type CodeFieldsDraft,
  type CodeProblem,
} from '../../lib/projects/code-fields';
import { codeProblemMessage, codeUnitLabel } from '../../lib/projects/code-field-labels';
import type { CodeField } from '@ezdraft/geometry/code-check';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import styles from './CodeFields.module.css';

const UNITLESS: ReadonlySet<string> = UNITLESS_UNITS;
const codeFieldLabel = (f: CodeField) => `office.code_project.field.${f.key}` as MessageKey;
const codeOptionLabel = (_f: CodeField, o: string) => `office.code_project.option.${o}` as MessageKey;

export type CodeFieldsProps = {
  idPrefix: string;
  fields: readonly CodeField[];
  draft: CodeFieldsDraft;
  onChange: (key: string, text: string) => void;
  readOnly?: boolean;
  errors?: Readonly<Record<string, MessageKey | undefined>>;
  /** The wizard's values that do not fit, worded here. */
  problems?: Readonly<Record<string, CodeProblem>>;
  /** Project settings: the alteration level from the plan; absent in the wizard (no plan yet). */
  alterationLevel?: 1 | 2 | 3 | null;
  open?: boolean;
};

export function CodeFields({
  idPrefix,
  fields,
  draft,
  onChange,
  readOnly = false,
  errors: given = {},
  problems = {},
  alterationLevel,
  open = false,
}: CodeFieldsProps): ReactElement {
  const t = useT();
  const facts = countyFacts(draft.county ?? '');
  const errors: Record<string, MessageKey | undefined> = { ...given };
  for (const [k, p] of Object.entries(problems)) errors[k] = codeProblemMessage(p);

  const shown = (f: CodeField, text: string): string => {
    if (text === '') return t('office.code.not_set');
    const input = f.input;
    if (input?.kind === 'yes_no') return t(text === 'yes' ? 'office.code.yes' : 'office.code.no');
    if (input?.kind === 'select' && f.key !== 'county') return t(codeOptionLabel(f, text));
    if (input?.kind === 'number' && !UNITLESS.has(input.unit)) return `${text} ${t(codeUnitLabel(input.unit))}`;
    return text;
  };

  const control = (f: CodeField): ReactElement => {
    const text = draft[f.key] ?? '';
    const id = `${idPrefix}-code-${f.key}`;
    const common = {
      id,
      'data-testid': `${idPrefix}-code-field`,
      'data-key': f.key,
      className: `${styles.input} ${touch.target}`,
      'aria-invalid': errors[f.key] !== undefined ? true : undefined,
    };
    const input = f.input;
    if (readOnly || input === undefined) {
      return (
        <span data-testid={`${idPrefix}-code-value`} data-key={f.key}>
          {shown(f, text)}
        </span>
      );
    }
    if (input.kind === 'yes_no' || input.kind === 'select') {
      const options = input.kind === 'yes_no' ? ['yes', 'no'] : input.options;
      return (
        <select {...common} value={text} onChange={(e) => onChange(f.key, e.target.value)}>
          <option value="">{t('office.code.not_set')}</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {input.kind === 'yes_no'
                ? t(o === 'yes' ? 'office.code.yes' : 'office.code.no')
                : f.key === 'county'
                  ? o
                  : t(codeOptionLabel(f, o))}
            </option>
          ))}
        </select>
      );
    }
    const box = (
      <input
        {...common}
        type="text"
        inputMode={input.kind === 'number' ? 'decimal' : undefined}
        maxLength={200}
        value={text}
        onChange={(e) => onChange(f.key, e.target.value)}
      />
    );
    if (input.kind === 'number' && !UNITLESS.has(input.unit)) {
      return (
        <span className={styles.row}>
          {box}
          <span className={styles.unit}>{t(codeUnitLabel(input.unit))}</span>
        </span>
      );
    }
    return box;
  };

  return (
    <details className={styles.section} open={open} data-testid={`${idPrefix}-code`}>
      <summary className={`${styles.summary} ${touch.target}`}>{t('office.code.section')}</summary>
      <p className={styles.hint}>{t('office.code.hint')}</p>
      <div className={styles.grid}>
        {fields.map((f) => {
          const error = errors[f.key];
          const row = (
            <label key={f.key} className={styles.field} htmlFor={`${idPrefix}-code-${f.key}`}>
              {t(codeFieldLabel(f))}
              {control(f)}
              {error !== undefined ? <span className={styles.error}>{t(error)}</span> : null}
            </label>
          );
          if (f.key !== 'county') return row;
          return [
            row,
            <p key="county-facts" className={styles.facts} data-testid={`${idPrefix}-code-county-facts`}>
              {facts === null
                ? null
                : `${t('office.code.climate_zone_n', { n: facts.climateZone })} · ${t(
                    facts.hvhz ? 'office.code.hvhz_yes' : 'office.code.hvhz_no',
                  )}`}
            </p>,
          ];
        })}
        {alterationLevel !== undefined ? (
          <p className={styles.facts} data-testid={`${idPrefix}-code-alteration-level`}>
            {`${t('office.code.alteration_level')}: ${
              alterationLevel === null ? t('office.code.not_set') : t(`office.code.level_${alterationLevel}`)
            }`}
          </p>
        ) : null}
      </div>
    </details>
  );
}
