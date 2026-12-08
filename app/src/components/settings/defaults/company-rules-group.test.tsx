// EZD-2034 (AC-EZD-2034-1; Q-0913 "each with an on/off switch, on by default"): Settings > Defaults gets a Company rules
// group with one switch for each of C-01 to C-10, all on by default, plus "Dishwasher and disposal may share a circuit"
// (C-03, C-04) and the spare panel spaces (C-06). C-05 uses the Electrical group's Voltage-drop warning, which is not
// repeated. Rendered as defaults-form.test.tsx renders the page; a switch change is an edit Save sends (Q-0697 03).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/defaults',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import { MessagesProvider } from '../../../lib/messages';
import { DEFAULT_COLUMNS, DEFAULTS_REGISTRY, PER_PROJECT_KEYS, STORABLE_KEYS } from '../../../lib/defaults/registry';
import { catalogFor } from '../../../server/messages/catalog';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import { DefaultsPage, checkForm, formOf } from './DefaultsForm';

const render = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>
        <UnsavedChangesProvider draftScope="m1">{el}</UnsavedChangesProvider>
      </StateHost>
    </MessagesProvider>,
  );
const openTag = (html: string, testId: string) =>
  new RegExp(`<[a-z]+\\b[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? null;
const attr = (tag: string | null, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag ?? '')?.[1] ?? null;

const SWITCHES = [
  'company_rule_c01',
  'company_rule_c02',
  'company_rule_c03',
  'company_rule_c04',
  'company_rule_c05',
  'company_rule_c06',
  'company_rule_c07',
  'company_rule_c08',
  'company_rule_c09',
  'company_rule_c10',
];
const KEYS = [...SWITCHES, 'company_rule_dw_disposal_shared', 'company_rule_spare_spaces'];

// The group's section of the page markup.
const groupHtml = (html: string) => {
  const start = html.indexOf('data-group="company_rules"');
  const end = html.indexOf('data-testid="defaults-group"', start);
  return html.slice(start, end === -1 ? undefined : end);
};

describe('EZD-2034 AC-EZD-2034-1 the Company rules group in Defaults', () => {
  it('holds one switch per rule C-01 to C-10, then the share switch and the spare spaces, company only', () => {
    expect(DEFAULTS_REGISTRY.filter((r) => r.group === 'company_rules').map((r) => r.key)).toEqual(KEYS);
    for (const k of KEYS) {
      expect(STORABLE_KEYS, k).toContain(k);
      expect(PER_PROJECT_KEYS, k).not.toContain(k);
    }
    expect(DEFAULT_COLUMNS[2]).toContain('company_rules');
  });

  it('shows the group with every rule switched on by default, sharing off, 2 spare spaces', () => {
    const group = groupHtml(render(<DefaultsPage initial={{}} />));
    expect(group).toContain('Company rules');
    expect(group).toContain('C-01 Dedicated refrigerator circuit');
    expect(group).toContain('C-10 Fixture not on a circuit');
    expect(group).toContain('Dishwasher and disposal may share a circuit');
    expect(group).toContain('Spare panel spaces');
    for (const k of SWITCHES) {
      const tag = openTag(group, `defaults-input-${k}`);
      expect(attr(tag, 'role'), k).toBe('switch');
      expect(attr(tag, 'aria-checked'), k).toBe('true');
    }
    expect(attr(openTag(group, 'defaults-input-company_rule_dw_disposal_shared'), 'aria-checked')).toBe('false');
    expect(attr(openTag(group, 'defaults-input-company_rule_spare_spaces'), 'value')).toBe('2');
    // C-05 reads the Electrical group's threshold: no second threshold row.
    expect(group).not.toContain('defaults-input-voltage_drop_warning');
  });

  it('a stored switch off reads off', () => {
    const group = groupHtml(render(<DefaultsPage initial={{ company_rule_c03: false }} />));
    expect(attr(openTag(group, 'defaults-input-company_rule_c03'), 'aria-checked')).toBe('false');
    expect(attr(openTag(group, 'defaults-input-company_rule_c04'), 'aria-checked')).toBe('true');
  });

  it('Save sends only the edited switch and refuses spare spaces outside 0 to 10', () => {
    const saved = {};
    const savedForm = formOf(saved);
    expect(checkForm(saved, savedForm, { ...savedForm, company_rule_c07: false })).toEqual({
      changes: { company_rule_c07: false },
      errors: {},
    });
    expect(checkForm(saved, savedForm, { ...savedForm, company_rule_spare_spaces: '4' }).changes).toEqual({
      company_rule_spare_spaces: 4,
    });
    expect(checkForm(saved, savedForm, { ...savedForm, company_rule_spare_spaces: '11' }).errors).toEqual({
      company_rule_spare_spaces: 'office.defaults.error.count',
    });
  });
});
