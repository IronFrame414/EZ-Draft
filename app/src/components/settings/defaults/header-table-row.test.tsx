// EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: ... sized by opening width from a header table";
// AC-EZD-3109-4; vault/build/assumptions/EZD-3109.md): the Header table row on Settings > Defaults (Walls group) reads
// Not set until rows are entered, the table edits its rows, the edit is saved with the page, and a row with no size or
// widths not rising is refused on the row with its own message.
import { LENGTH_REFUSED_MESSAGE_KEY } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/defaults',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import { HEADER_TABLE_KEY, defaultRow } from '../../../lib/defaults/registry';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor, type MessageKey } from '../../../server/messages/catalog';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import { DefaultsPage, checkForm, formOf, labelKey } from './DefaultsForm';
import { HeaderTable, headerTableErrorKey } from './HeaderTable';

const en = catalogFor('office', 'en') as Readonly<Record<string, unknown>>;
const render = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>
        <UnsavedChangesProvider draftScope="m1">{el}</UnsavedChangesProvider>
      </StateHost>
    </MessagesProvider>,
  );
const shown = (html: string, testId: string) =>
  new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`).exec(html)?.[1] ?? null;
const TABLE = [
  { width: 36, size: '2-2x6' },
  { width: 72, size: '2-2x10' },
];

describe('EZD-3109 the Header table row on Settings > Defaults', () => {
  it('reads Not set with nothing entered, and the row count once saved, in the Walls group', () => {
    const empty = render(<DefaultsPage initial={{}} />);
    expect(en[labelKey(defaultRow(HEADER_TABLE_KEY)!)]).toBe('Header table');
    expect(empty).toMatch(
      /data-group="walls"[\s\S]*data-key="stud_spacing"[\s\S]*data-key="header_table"/,
    );
    expect(shown(empty, 'defaults-value-header_table')).toBe('Not set');
    expect(shown(empty, 'defaults-edit-header_table')).toBe('Edit');
    const saved = render(<DefaultsPage initial={{ header_table: TABLE }} />);
    expect(shown(saved, 'defaults-value-header_table')).toBe('2 rows');
  });

  it('the table shows each row as a width and a size, with Add row and Remove row', () => {
    const html = render(
      <HeaderTable
        rows={formOf({ header_table: TABLE }).header_table as never}
        onChange={() => {}}
        readOnly={false}
        invalid={false}
      />,
    );
    expect(html).toContain('Openings up to');
    expect(html).toContain('Header size');
    expect(html.match(/data-testid="header-table-row"/g)).toHaveLength(2);
    expect(html).toMatch(/data-testid="header-table-width-0"[^>]*value="3&#x27; 0&quot;"/);
    expect(html).toMatch(/data-testid="header-table-size-1"[^>]*value="2-2x10"/);
    expect(html).toContain('aria-label="Remove row 1"');
    expect(shown(html, 'header-table-add')).toBe('Add row');
    const none = render(
      <HeaderTable rows={[]} onChange={() => {}} readOnly={false} invalid={false} />,
    );
    expect(shown(none, 'header-table-empty')).toBe(
      en['office.takeoff_defaults.header_table.empty'],
    );
  });

  it('AC-EZD-3109-4: edited rows in rising width are saved with the page', () => {
    const saved = {};
    const savedForm = formOf(saved);
    const { changes, errors } = checkForm(saved, savedForm, {
      ...savedForm,
      header_table: [
        { width: '36', size: '2-2x6' },
        { width: '72', size: '2-2x10' },
      ],
    });
    expect(errors).toEqual({});
    expect(changes).toEqual({ header_table: TABLE });
    // Every row removed clears the saved table.
    const stored = { header_table: TABLE };
    const cleared = checkForm(stored, formOf(stored), { ...formOf(stored), header_table: [] });
    expect(cleared.changes).toEqual({ header_table: null });
  });

  it('AC-EZD-3109-4: a row with no size, or widths not rising, is refused with its message and nothing is saved', () => {
    const saved = {};
    const savedForm = formOf(saved);
    const cases: [{ width: string; size: string }[], string][] = [
      [[{ width: '36', size: '' }], 'Enter a header size for each row'],
      [
        [
          { width: '72', size: '2-2x10' },
          { width: '36', size: '2-2x6' },
        ],
        'Each row must be wider than the row above',
      ],
    ];
    for (const [rows, words] of cases) {
      const { changes, errors } = checkForm(saved, savedForm, { ...savedForm, header_table: rows });
      expect(changes).toEqual({});
      expect(Object.keys(errors)).toEqual(['header_table']);
      expect(en[headerTableErrorKey(rows, errors.header_table!)]).toBe(words);
    }
    // A width that is not a length keeps the length message; a refusal the save route sends reads the table's words.
    const wide = [{ width: 'wide', size: 'A' }];
    const { errors } = checkForm(saved, savedForm, { ...savedForm, header_table: wide });
    expect(headerTableErrorKey(wide, errors.header_table!)).toBe(LENGTH_REFUSED_MESSAGE_KEY);
    expect(
      en[
        headerTableErrorKey(
          [{ width: '36', size: 'A' }],
          'office.defaults.error.choice' as MessageKey,
        )
      ],
    ).toBe('Each row needs a width and a header size, widths going up');
  });
});
