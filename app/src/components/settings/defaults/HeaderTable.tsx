'use client';

// EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: ... sized by opening width from a header table";
// AC-EZD-3109-4; vault/build/assumptions/EZD-3109.md): the header table under the Header table row of Settings >
// Defaults. One line per row, "Openings up to" a width and the "Header size" they take, in rising width; "Add row"
// adds an empty line at the end and each line can be removed. The rows are checked and saved with the rest of the page
// (values.ts parseFormValue: a row with no size, or widths not rising, is refused on the row with its own message).
import { LENGTH_REFUSED_MESSAGE_KEY } from '@ezdraft/geometry';
import { headerFormProblem, type HeaderRowForm } from '../../../lib/defaults/values';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import { Icon } from '../../icon/Icon';
import styles from './HeaderTable.module.css';

const K = (k: string) => `office.takeoff_defaults.header_table.${k}` as MessageKey;

// The refusal shown on the Header table row: a row with no size and widths not rising have their own words; a width
// that does not read as a length keeps the length message it was refused with; any other refusal (as one the save
// route sends for rows it will not store) reads the table's own words.
export function headerTableErrorKey(rows: unknown, sent: MessageKey): MessageKey {
  const problem = headerFormProblem(rows);
  if (problem === 'size') return 'office.takeoff_defaults.error.header_size' as MessageKey;
  if (problem === 'rising') return 'office.takeoff_defaults.error.header_rising' as MessageKey;
  if (sent === LENGTH_REFUSED_MESSAGE_KEY) return sent;
  return 'office.takeoff_defaults.error.header_table' as MessageKey;
}

export function HeaderTable({
  rows,
  onChange,
  readOnly,
  invalid,
}: {
  rows: readonly HeaderRowForm[];
  onChange: (next: readonly HeaderRowForm[]) => void;
  readOnly: boolean;
  invalid: boolean;
}) {
  const t = useT();
  const setRow = (i: number, part: Partial<HeaderRowForm>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...part } : r)));
  const inputClass = [styles.input, invalid ? styles.inputError : ''].filter(Boolean).join(' ');
  return (
    <div className={styles.panel} data-testid="header-table">
      {rows.length === 0 ? (
        <p className={styles.empty} data-testid="header-table-empty">
          {t(K('empty'))}
        </p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t(K('width'))}</th>
              <th scope="col">{t(K('size'))}</th>
              <th scope="col" aria-label={t(K('remove'))} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} data-testid="header-table-row">
                <td>
                  <input
                    data-testid={`header-table-width-${i}`}
                    aria-label={`${t(K('width'))} ${i + 1}`}
                    aria-invalid={invalid ? true : undefined}
                    className={inputClass}
                    value={r.width}
                    readOnly={readOnly}
                    onChange={(e) => setRow(i, { width: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    data-testid={`header-table-size-${i}`}
                    aria-label={`${t(K('size'))} ${i + 1}`}
                    aria-invalid={invalid ? true : undefined}
                    className={inputClass}
                    value={r.size}
                    readOnly={readOnly}
                    onChange={(e) => setRow(i, { size: e.target.value })}
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid={`header-table-remove-${i}`}
                    aria-label={`${t(K('remove'))} ${i + 1}`}
                    disabled={readOnly}
                    onClick={() => onChange(rows.filter((_, j) => j !== i))}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button
        type="button"
        className={`${styles.button} ${styles.add}`}
        data-testid="header-table-add"
        disabled={readOnly}
        onClick={() => onChange([...rows, { width: '', size: '' }])}
      >
        {t(K('add'))}
      </button>
    </div>
  );
}
