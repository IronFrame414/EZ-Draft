'use client';
// EZD-620 (phase-06 EZD-620 "every per-object value named in the catalog's needs column (for example fan cfm, tempered
// glass, IC-rated light, backer type, product approval number), shown in the inspector under a Code section only for
// objects a rule asks about"; AC-EZD-620-3; vault/build/assumptions/EZD-620.md Settled rows 4 and 6): the Code
// section of one selected object. Its fields are the registry's for the object's type and kind
// (objectCodeFields); an object no rule asks about shows no section. Values are kept in the object's `data.code`;
// each change is one undo step. Folded until opened, under the object's own panel. Without Edit model the values
// show as text. A room's section is in the Rooms tab (RoomFields), as the inspector never edits a room (EZD-218).
import { useState, type ReactElement, type ReactNode } from 'react';
import { objectCodeFields, type CodeField } from '@ezdraft/geometry/code-check';
import type { ModelObject } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import { UNITLESS_UNITS, formTextOf, parseCodeText, type CodeFieldValue } from '../../lib/projects/code-fields';
import { codeProblemMessage, codeUnitLabel } from '../../lib/projects/code-field-labels';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';
import styles from './CodeSection.module.css';

const UNITLESS: ReadonlySet<string> = UNITLESS_UNITS;
const codeFieldLabel = (f: CodeField) => `office.code_object.field.${f.key}` as MessageKey;
const codeOptionLabel = (_f: CodeField, o: string) => `office.code_object.option.${o}` as MessageKey;
// EZD-616 (Settled row "Exterior wall and exterior opening"): a wall's Exterior wall not set is decided by the plan.
const notSetLabel = (f: CodeField): MessageKey =>
  f.key === 'exterior_wall' ? 'office.code_object.from_plan' : 'office.code.not_set';

function find(objects: Objects, id: string) {
  const key = idKey(id);
  for (const [k, v] of objects) if (idKey(k) === key) return { id: k, value: v };
  return null;
}

/** The object's stored code values. */
export function codeValuesOf(data: Record<string, unknown>): Record<string, CodeFieldValue> {
  const code = data.code;
  return typeof code === 'object' && code !== null && !Array.isArray(code)
    ? (code as Record<string, CodeFieldValue>)
    : {};
}

/** The fields the Code section shows for the object `id`; [] when it is gone or no rule asks about it. */
export function codeFieldsFor(objects: Objects, id: string): CodeField[] {
  const found = find(objects, id);
  if (found === null) return [];
  return objectCodeFields({ id: found.id, type: found.value.type, data: found.value.data } as ModelObject);
}

/** The change that sets (or, with null, clears) one code value; null when nothing changes or the object is gone. */
export function codeValueChange(
  objects: Objects,
  id: string,
  key: string,
  value: CodeFieldValue | null,
): Change | null {
  const found = find(objects, id);
  if (found === null) return null;
  const before = codeValuesOf(found.value.data);
  if ((before[key] ?? null) === value) return null;
  const code = { ...before };
  if (value === null) delete code[key];
  else code[key] = value;
  const data: Record<string, unknown> = { ...found.value.data };
  if (Object.keys(code).length === 0) delete data.code;
  else data.code = code;
  return { id: found.id, value: { ...found.value, data } };
}

export type CodeSectionProps = {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  objects: Objects;
  id: string;
  canEdit: boolean;
  // EZD-670: fields kept on the object itself (a Sunroom's Sunroom category), shown first in the section.
  children?: ReactNode;
};

export function CodeSection({ store, objects, id, canEdit, children }: CodeSectionProps): ReactElement | null {
  const t = useT();
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, MessageKey>>({});
  const [shownFor, setShownFor] = useState(id);
  // Reset on a selection change while rendering, not in an effect (react-hooks/set-state-in-effect).
  if (shownFor !== id) {
    setShownFor(id);
    setTexts({});
    setErrors({});
  }
  const fields = codeFieldsFor(objects, id);
  if (fields.length === 0 && !children) return null;
  const values = codeValuesOf(find(objects, id)?.value.data ?? {});

  const commit = (f: CodeField, text: string) => {
    const parsed = parseCodeText(f, text);
    if (!parsed.ok) {
      setErrors((e) => ({ ...e, [f.key]: codeProblemMessage(parsed.problem) }));
      return;
    }
    setErrors(({ [f.key]: _gone, ...rest }) => rest);
    setTexts(({ [f.key]: _gone, ...rest }) => rest);
    const change = codeValueChange(store.getState().objects, id, f.key, parsed.value);
    if (change !== null) store.applyEdit([change]);
  };

  const shown = (f: CodeField): string => {
    const v = values[f.key];
    if (v === undefined) return t(notSetLabel(f));
    const input = f.input;
    if (input?.kind === 'yes_no') return t(v === true ? 'office.code.yes' : 'office.code.no');
    if (input?.kind === 'select') return t(codeOptionLabel(f, String(v)));
    if (input?.kind === 'number' && !UNITLESS.has(input.unit)) return `${v} ${t(codeUnitLabel(input.unit))}`;
    return String(v);
  };

  const control = (f: CodeField): ReactElement => {
    const input = f.input;
    const common = {
      'data-testid': 'inspector-code-field',
      'data-key': f.key,
      className: styles.input,
      'aria-invalid': errors[f.key] !== undefined ? true : undefined,
    };
    if (!canEdit || input === undefined) {
      return (
        <span className={styles.value} data-testid="inspector-code-value" data-key={f.key}>
          {shown(f)}
        </span>
      );
    }
    const stored = formTextOf(f, values[f.key]);
    if (input.kind === 'yes_no' || input.kind === 'select') {
      const options = input.kind === 'yes_no' ? ['yes', 'no'] : input.options;
      return (
        <select {...common} value={stored} onChange={(e) => commit(f, e.target.value)}>
          <option value="">{t(notSetLabel(f))}</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {input.kind === 'yes_no'
                ? t(o === 'yes' ? 'office.code.yes' : 'office.code.no')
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
        value={texts[f.key] ?? stored}
        onChange={(e) => {
          const value = e.target.value;
          setTexts((x) => ({ ...x, [f.key]: value }));
        }}
        onBlur={(e) => commit(f, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(f, e.currentTarget.value);
        }}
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
    <details className={styles.section} data-testid="inspector-code">
      <summary className={styles.summary}>{t('office.code.section')}</summary>
      <div className={styles.grid}>
        {children}
        {fields.map((f) => (
          <label key={f.key} className={styles.field}>
            {t(codeFieldLabel(f))}
            {control(f)}
            {errors[f.key] !== undefined ? (
              <span className={styles.error} role="alert">
                {t(errors[f.key] as MessageKey)}
              </span>
            ) : null}
          </label>
        ))}
      </div>
    </details>
  );
}
