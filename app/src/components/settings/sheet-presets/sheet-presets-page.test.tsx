// EZD-712 (S15c; board S15cSubmittal). Renders the Sheet presets page inside MessagesProvider > StateHost >
// UnsavedChangesProvider as code-edition-form.test.tsx does. Expected values: board S15cSubmittal and S15c
// Controls (title "Sheet presets", the subtitle, New profile, "New profiles copy the default", one profile marked
// Default and listed first, "Not used", the inspector fields Department name, Submittal type Electronic / Paper,
// Permit sheet size "24x36 (ARCH D)", Electrical signature None / Electrical contractor / Architect, the naming
// tokens {address} {description} {rev} {date}, the output line "Vector PDF, not password-locked; markup and
// stamping allowed", Save disabled with no edits), S15c Validation (warn when {rev} is missing), S15c States
// (empty, loading, error).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/sheet-presets',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import { MessagesProvider } from '../../../lib/messages';
import { profileOf, type SubmittalProfile } from '../../../lib/submittal-profiles/profiles';
import { catalogFor } from '../../../server/messages/catalog';
import { en } from '../../../server/messages/catalogs/en';
import { es } from '../../../server/messages/catalogs/es';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import { SheetPresetsLoadError, SheetPresetsPage } from './SheetPresetsPage';
import Loading from '../../../app/(office)/settings/sheet-presets/loading';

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
const isDisabled = (tag: string | null) => /\sdisabled(=""|\s|>|\/)/.test(tag ?? '');
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');

const row = (department: string, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(department.length).padStart(12, '0')}`,
  department,
  is_default: false,
  archived_at: null,
  submittal_type: 'electronic',
  naming_template: '{address} {description}',
  stamp_box_width_in: 3,
  stamp_box_height_in: 3,
  stamp_box_position: 'bottom_right',
  signer: 'none',
  revision_naming: 'version_in_name',
  ...extra,
});
const PBC: SubmittalProfile = profileOf(row('Palm Beach County', { is_default: true }), 6);
const BROWARD: SubmittalProfile = profileOf(row('Broward County'), 0);

describe('EZD-712 Sheet presets page markup', () => {
  it('lists the profiles with the default first and marked; the inspector shows the default', () => {
    const html = render(<SheetPresetsPage initial={[BROWARD, PBC]} />);
    const plain = text(html);
    expect(html).toContain('data-settings-page="sheet_presets"');
    expect(plain).toContain('Sheet presets');
    expect(plain).toContain(
      'One submittal profile per building department. A new department rule is a setting here, not code.',
    );
    expect(plain).toContain('New profile');
    expect(plain).toContain('New profiles copy the default');
    const names = [...html.matchAll(/data-testid="sheet-presets-row-name">([^<]*)</g)].map(
      (m) => m[1],
    );
    expect(names).toEqual(['Palm Beach County', 'Broward County']);
    expect([...html.matchAll(/data-testid="sheet-presets-default-badge"/g)]).toHaveLength(1);
    expect(plain).toContain('6 projects');
    expect(plain).toContain('Not used');

    expect(openTag(html, 'sheet-presets-inspector-name')).not.toBeNull();
    expect(plain).toContain('Used by 6 projects · company default for new projects');
    expect(openTag(html, 'sheet-presets-department')).toContain('value="Palm Beach County"');
    expect(plain).toContain('Electronic');
    expect(plain).toContain('Paper');
    expect(openTag(html, 'sheet-presets-type-electronic')).toContain('aria-checked="true"');
    expect(plain).toContain('24x36 (ARCH D)');
    const signers = [...html.matchAll(/<option value="([a-z_]+)"[^>]*>([^<]*)<\/option>/g)]
      .map((m) => m[1])
      .filter((v) => ['none', 'electrical_contractor', 'architect', 'engineer'].includes(v));
    expect(signers).toEqual(['none', 'electrical_contractor', 'architect']);
    const tokens = [...html.matchAll(/data-testid="sheet-presets-token"[^>]*>([^<]*)</g)].map(
      (m) => m[1],
    );
    expect(tokens).toEqual(['{address}', '{description}', '{rev}', '{date}', '{sheet}', '{discipline}']);
    expect(plain).toContain('336 Golfview Rd buildingplans.pdf');
    expect(plain).toContain('Vector PDF, not password-locked; markup and stamping allowed');
    expect(openTag(html, 'sheet-presets-stamp-width')).toContain('value="3"');
    expect(isDisabled(openTag(html, 'sheet-presets-save'))).toBe(true);
  });

  it('warns when the pattern has no {rev} while the version stays in the name', () => {
    const html = render(<SheetPresetsPage initial={[PBC]} />);
    expect(text(html)).toContain(
      'This name has no {rev}, so each version gets the same file name.',
    );
    const withRev = profileOf(
      row('Palm Beach County', { is_default: true, naming_template: '{address} {rev}' }),
    );
    expect(render(<SheetPresetsPage initial={[withRev]} />)).not.toContain(
      'sheet-presets-naming-warning',
    );
  });

  it('empty, loading and error states', () => {
    const empty = render(<SheetPresetsPage initial={[]} />);
    expect(empty).toContain('data-testid="sheet-presets-empty"');
    expect(empty).toContain('data-testid="sheet-presets-inspector-empty"');
    expect(render(<Loading />)).toContain('data-testid="sheet-presets-loading"');
    const err = render(<SheetPresetsLoadError />);
    expect(text(err)).toContain("Couldn't load sheet presets.");
  });

  // EZD-714 (S15c Required notes: "Notes added to sets for this department", a multi-select from the notes
  // library, linked to 15h).
  it('the inspector has Required notes with its line and a link to Libraries', () => {
    const html = render(<SheetPresetsPage initial={[PBC, BROWARD]} />);
    const section = openTag(html, 'sheet-presets-required-notes');
    expect(section).not.toBeNull();
    expect(text(html)).toContain('Required notes');
    expect(text(html)).toContain('Notes added to sets for this department.');
    expect(openTag(html, 'sheet-presets-required-notes-link')).toContain(
      'href="/settings/libraries"',
    );
    expect(text(html)).toContain('Edit notes in Libraries');
  });
});

// EZD-2245 (2.5D build spec "Paper sizes: 11x17 by default, 24x36 as an option"; audit decision 4 "Lift the forced
// 24x36 on permit sets" and Spec Q1 "Three sizes: 8 1/2 x 11 (letter), 11x17 (default), 24x36"; AC-EZD-2245-1).
describe('EZD-2245 Sheet presets permit sheet size', () => {
  const sizesOf = (html: string) =>
    [...html.matchAll(/<button\b[^>]*data-testid="sheet-presets-size-([^"]+)"[^>]*>([^<]*)</g)].map((m) => [
      m[1],
      /aria-checked="(\w+)"/.exec(m[0])?.[1],
      m[2],
    ]);

  it('AC-EZD-2245-1: the inspector names letter, 11x17 and 24x36 with 11x17 as the default', () => {
    const html = render(<SheetPresetsPage initial={[PBC]} />);
    const plain = text(html);
    expect(plain).toContain('Permit sheet size · 11x17 is the default');
    expect(openTag(html, 'sheet-presets-sheet-size')).toContain('role="radiogroup"');
    // PBC's row has no stored size, read as 24x36 (every profile stored before EZD-2245).
    expect(sizesOf(html)).toEqual([
      ['8.5x11', 'false', 'Letter (8.5x11)'],
      ['11x17', 'false', '11x17 (ANSI B)'],
      ['24x36', 'true', '24x36 (ARCH D)'],
    ]);
    expect(plain).not.toContain('client/field only');
    expect(plain).not.toContain('always 24x36');
    expect(plain).toContain('Seal box and stamp area are on every permit sheet.');
  });

  it('a profile at letter or 11x17 shows that size checked and on its row', () => {
    const letter = profileOf(row('Palm Beach County', { is_default: true, sheet_size: '8.5x11' }), 6);
    const tabloid = profileOf(row('Broward County', { sheet_size: '11x17' }), 0);
    const html = render(<SheetPresetsPage initial={[letter, tabloid]} />);
    expect(sizesOf(html).map(([v, c]) => [v, c])).toEqual([
      ['8.5x11', 'true'],
      ['11x17', 'false'],
      ['24x36', 'false'],
    ]);
    const chipsOf = (id: string) => {
      const start = html.indexOf(`data-profile-id="${id}"`);
      const li = html.slice(start, html.indexOf('</li>', start));
      return [...li.matchAll(/<span class="[^"]*chip[^"]*">([^<]*)<\/span>/g)].map((m) => m[1]);
    };
    expect(chipsOf(letter.id)).toContain('8.5x11');
    expect(chipsOf(tabloid.id)).toContain('11x17');
    expect(chipsOf(tabloid.id)).not.toContain('24x36');
  });

  it('no text in any language file says a permit set is always 24x36', () => {
    const permit24 = [
      /always\s+24\s*[x×]\s*36/i,
      /permit[^.]*(always|only|print)[^.]*24\s*[x×]\s*36/i,
      /24\s*[x×]\s*36[^.]*·\s*permit sets/i,
      /11\s*[x×]\s*17[^.]*(client\/field only|is for client and field)/i,
      /siempre\s+(en\s+)?24\s*[x×]\s*36/i,
    ];
    for (const [lang, catalog] of [
      ['en', en],
      ['es', es],
    ] as const) {
      // Plural messages are objects: their forms are read as one text.
      const bad = Object.entries(catalog as Record<string, unknown>).filter(([, v]) =>
        permit24.some((re) => re.test(typeof v === 'string' ? v : JSON.stringify(v))),
      );
      expect(bad, lang).toEqual([]);
    }
  });
});
