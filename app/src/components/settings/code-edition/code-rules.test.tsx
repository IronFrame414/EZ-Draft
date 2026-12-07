// EZD-1710 (S15g; board S15gCode; vault/build/assumptions/EZD-1710.md Settled "Filter chips and columns", "Rule
// detail (board panel)", "Long list", wording rows): the rule list and the rule panel markup. Expected values: the
// board's columns, chips and panel labels, and the Settled wording.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/code-edition',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import type { RuleListRow } from '../../../lib/code-check/rule-list';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import { CodeEditionPage } from './CodeEditionForm';
import { LIST_PX, ROW_PX, RuleDetail, RuleTable, windowOf, type CodeRulesState } from './CodeRules';

const render = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>
        <UnsavedChangesProvider draftScope="m1">{el}</UnsavedChangesProvider>
      </StateHost>
    </MessagesProvider>,
  );
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

const F8 = 'fbc8_nec2020';
const F9 = 'fbc9_nec2023';
const row = (over: Partial<RuleListRow>): RuleListRow => ({
  id: 'R3-049',
  group: 'Florida Residential: building planning (Ch. 3)',
  code: 'FBC-R',
  title: 'Minimum room area',
  editions: [F8, F9],
  sectionNow: 'R304.1',
  sectionNext: 'R304.1',
  sectionNextCatalog: 'R304.1',
  type: 'automatic',
  source: 'code_text',
  url: 'https://codes.iccsafe.org/content/FLRC2023P1',
  check: 'Floor area at least 70 sq ft.',
  appliesTo: 'Habitable rooms except kitchens',
  needs: null,
  catalogNote: null,
  verifiedAt: null,
  verifiedByName: null,
  reviewNote: null,
  ...over,
});
const RULES: RuleListRow[] = [
  row({ verifiedAt: '2026-10-11T15:00:00Z', verifiedByName: 'Josh Bishop' }),
  row({
    id: 'NE1-010',
    group: 'NEC: general, branch circuits, feeders, services (Art. 100-230)',
    code: 'NEC',
    title: 'Island receptacles',
    editions: [F9],
    sectionNow: null,
    sectionNext: '210.52(C)(2)',
    source: 'unverified',
    type: 'needs_data',
    needs: 'Island length',
  }),
  row({
    id: 'BC-001',
    group: null,
    code: 'company',
    title: 'Side clearance',
    sectionNow: null,
    sectionNext: null,
    source: 'company',
    type: 'needs_data',
  }),
];
const ready = (rules: RuleListRow[]): CodeRulesState => ({
  status: 'ready',
  rules,
  userName: 'Josh Bishop',
  reload: () => {},
  update: () => {},
});

describe('EZD-1710 Code check rules list', () => {
  it('the board columns, the counts, and every rule a row with its reference, source and status', () => {
    const html = render(<RuleTable state={ready(RULES)} selectedId="NE1-010" onSelect={() => {}} />);
    const plain = text(html);
    expect(plain).toContain('Code check rules');
    expect(plain).toContain('1 verified');
    expect(plain).toContain('2 draft');
    for (const col of ['ID', 'Check', 'Reference', 'Source', 'Status']) expect(plain).toContain(col);
    expect(html).toContain('data-rows="3"');
    expect([...html.matchAll(/data-rule-id="([^"]+)"/g)].map((m) => m[1])).toEqual(['R3-049', 'NE1-010', 'BC-001']);
    expect(plain).toContain('FBC-R 8th / 9th');
    expect(plain).toContain('NEC 2023 only');
    expect(plain).toContain('Company rule');
    expect(plain).toContain('Verified 10/11/2026');
    expect(plain).toContain('210.52(C)(2)');
    expect(html).toMatch(/data-rule-id="NE1-010"[^>]*aria-current="true"|aria-current="true"[^>]*data-rule-id="NE1-010"/);
    expect(plain).toContain('Print rules');
    expect(html).toContain('href="/settings/code-edition/print"');
  });

  it('chips: All, one per catalog group, Company, Needs check first and Draft, each with its count', () => {
    const html = render(<RuleTable state={ready(RULES)} selectedId={null} onSelect={() => {}} />);
    const chips = [...html.matchAll(/data-testid="code-rules-chip"[^>]*>(.*?)<\/button>/g)].map((m) => text(m[1]!).trim());
    expect(chips).toEqual([
      'All 3',
      'Florida Residential: building planning (Ch. 3) 1',
      'NEC: general, branch circuits, feeders, services (Art. 100-230) 1',
      'Company 1',
      'Needs check first 1',
      'Draft 2',
    ]);
  });

  it('a long list draws only a window of rows', () => {
    const many = Array.from({ length: 1257 }, (_, i) => row({ id: `R-${i}` }));
    const html = render(<RuleTable state={ready(many)} selectedId={null} onSelect={() => {}} />);
    expect(html).toContain('data-rows="1257"');
    const drawn = [...html.matchAll(/data-testid="code-rule-row"/g)].length;
    expect(drawn).toBeLessThan(40);
    expect(drawn).toBeGreaterThanOrEqual(Math.ceil(LIST_PX / ROW_PX));
    expect(windowOf(1257, 600 * ROW_PX)).toEqual([592, 622]);
  });

  it('the load error with Retry, and "No rules match" when nothing matches', () => {
    const failed = render(
      <RuleTable state={{ ...ready([]), status: 'failed' }} selectedId={null} onSelect={() => {}} />,
    );
    expect(text(failed)).toContain("Couldn't load the code rules. Try again.");
    const none = render(<RuleTable state={ready([])} selectedId={null} onSelect={() => {}} />);
    expect(text(none)).toContain('No rules match');
  });
});

describe('EZD-1710 rule panel', () => {
  const detail = (rule: RuleListRow, readOnly = false) =>
    render(
      <RuleDetail rule={rule} userName="Josh Bishop" readOnly={readOnly} onSaved={() => {}} onClose={() => {}} />,
    );

  it('shows the check, inputs, warns-when line, both sections, the source and the Verified by fields', () => {
    const plain = text(detail(RULES[1]!));
    expect(plain).toContain('Island receptacles');
    expect(plain).toContain('Habitable rooms except kitchens · Island length');
    expect(plain).toContain('When the value is entered and does not meet the check (until then: needs a value)');
    expect(plain).toContain('9th Edition 210.52(C)(2)');
    expect(plain).not.toContain('8th Edition');
    expect(plain).toContain('Needs check first');
    expect(plain).toContain('Code viewer');
    expect(plain).toContain(
      'Check the section and threshold against your licensed NFPA 70 (2023 and 2020). Our wording, no code text.',
    );
    expect(plain).not.toContain('Rules ship to Check only when Verified');
    expect(plain).toContain('Verified by');
    expect(detail(RULES[1]!)).toContain('value="Josh Bishop"');
    expect(plain).toContain('Note (optional)');
    expect(plain).toContain('Edit rule');
    expect(plain).toContain('Mark verified');
  });

  it('an FBC rule names the Florida Building Code; a company rule has no code line', () => {
    const fbc = text(detail(RULES[0]!));
    expect(fbc).toContain('8th Edition R304.1');
    expect(fbc).toContain('When the drawing does not meet the check');
    expect(fbc).toContain(
      'Check the section and threshold against the Florida Building Code text. Our wording, no code text.',
    );
    expect(text(detail(RULES[2]!))).not.toContain('Our wording, no code text.');
  });

  it('offline the buttons are off', () => {
    const html = detail(RULES[0]!, true);
    expect(html).toMatch(/data-testid="code-rule-mark-verified"[^>]*disabled|disabled[^>]*data-testid="code-rule-mark-verified"/);
  });
});

describe('EZD-1710 rule counts on the rule sets card', () => {
  it('each edition shows its registered rule count', () => {
    const html = render(
      <CodeEditionPage
        initial={{ edition: 'fbc9_nec2023', optionalLoadCalc: false, available: ['fbc9_nec2023', 'fbc8_nec2020'] }}
        ruleCounts={{ fbc9_nec2023: 12, fbc8_nec2020: 1 }}
      />,
    );
    expect(text(html)).toContain('FBC 9th ed. · NEC 2023 12 rules');
    expect(text(html)).toContain('FBC 8th ed. · NEC 2020 1 rule');
  });
});
