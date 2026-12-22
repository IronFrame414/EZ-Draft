// EZD-1609 (S15e Settings: Catalog; board S15eCatalog; AC-EZD-1609-1; vault/build/assumptions/EZD-1609.md Settled
// rows). Expected values: the board ("Open catalog 426", the lock on standard categories, "Custom", "3 wk",
// "10 days", "2 archived · Show", "None"), the Settled rows (names 1-60 and unique ignoring case; lead time whole days
// 0-365; a category falls under one allowance category or None) and S15e ("Save ... Disabled with no edits").
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/catalog',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import { leadTimeParts, parseCatalogSettingsBody, type CatalogSettings } from '../../../lib/catalog/settings';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import {
  catalogDraftOf,
  catalogSaveOf,
  CatalogSettingsPage,
  markupChanges,
  supplierLeadDays,
} from './CatalogSettingsPage';
import { EdgeProfileLibrary, edgeLength, type EdgeLibraryProfile } from './EdgeProfileLibrary';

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
const openTag = (html: string, testId: string) =>
  new RegExp(`<[a-z]+\\b[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? null;
const isDisabled = (tag: string | null) => /\sdisabled(=""|\s|>|\/)/.test(tag ?? '');

const STANDARD = [
  'cabinets',
  'countertops',
  'tile',
  'plumbing_fixtures',
  'lighting',
  'appliances',
  'hardware',
  'paint',
  'windows_doors',
  'trim_beams',
  'electrical',
] as const;
const STANDARD_NAMES = [
  'Cabinets',
  'Countertops',
  'Tile',
  'Plumbing fixtures',
  'Lighting',
  'Appliances',
  'Hardware',
  'Paint',
  'Windows and doors',
  'Trim and beams',
  'Electrical',
];

const SETTINGS: CatalogSettings = {
  categories: [
    ...STANDARD.map((key) => ({
      key,
      custom: false,
      name: null,
      allowance: key === 'cabinets' ? 'Cabinets' : null,
      items: key === 'cabinets' ? 118 : 0,
    })),
    { key: 'custom_shelving', custom: true, name: 'Shelving + brackets', allowance: 'Cabinets', items: 2 },
  ],
  allowanceCategories: [
    { id: '11111111-1111-4111-8111-111111111111', name: 'Cabinets', items: 120 },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Tile', items: 0 },
  ],
  suppliers: [
    { id: '33333333-3333-4333-8333-333333333333', name: 'Coastal cabinets', contact: 'Dana', phone: '555-0100', email: null, leadTimeDays: 21, archived: false },
    { id: '44444444-4444-4444-8444-444444444444', name: 'Stone yard', contact: null, phone: null, email: null, leadTimeDays: 10, archived: false },
    { id: '55555555-5555-4555-8555-555555555555', name: 'Old tile', contact: null, phone: null, email: null, leadTimeDays: 5, archived: true },
    { id: '66666666-6666-4666-8666-666666666666', name: 'Old stone', contact: null, phone: null, email: null, leadTimeDays: null, archived: true },
  ],
  itemCount: 426,
};

describe('EZD-1609 Catalog settings page', () => {
  it('shows Open catalog with the item count, the categories with their counts, locks and allowance', () => {
    const html = render(<CatalogSettingsPage initialRatings={[]} initialSettings={SETTINGS} canOpenCatalog />);
    const plain = text(html);
    expect(plain).toContain('Categories, allowances, markup, suppliers and appliance ratings. Items themselves live in the catalog.');
    expect(openTag(html, 'catalog-settings-open')).toContain('href="/settings/catalog/items"');
    expect(plain).toContain('Open catalog 426');
    expect(plain).toContain('Categories + pricing');
    const rows = html.match(/data-testid="catalog-category-row"/g) ?? [];
    expect(rows).toHaveLength(12);
    for (const name of STANDARD_NAMES) expect(plain).toContain(name);
    // Standard rows have no remove control; the custom one does, with its name editable and the Custom badge.
    expect(html.match(/data-testid="catalog-category-remove"/g)).toHaveLength(1);
    expect(html).toContain('value="Shelving + brackets"');
    expect(plain).toContain('Custom');
    expect(plain).toContain(
      'Standard categories cannot be removed. Custom ones can when no item uses them. Markup can be changed per item in the catalog.',
    );
    expect(plain).toContain('None');
    expect(plain).toContain('Allowance categories');
    expect(plain).toContain('Used by items and the selections PDF allowance add-on');
  });

  it('suppliers show "3 wk" for whole weeks and "10 days" otherwise; archived ones are counted under Show', () => {
    const plain = text(render(<CatalogSettingsPage initialRatings={[]} initialSettings={SETTINGS} canOpenCatalog />));
    expect(plain).toContain('Coastal cabinets');
    expect(plain).toContain('Dana · 555-0100');
    expect(plain).toContain('3 wk');
    expect(plain).toContain('10 days');
    expect(plain).not.toContain('Old tile');
    expect(plain).toContain('2 archived');
    expect(plain).toContain('Show');
  });

  it('Save and Discard are off with no edits; Open catalog is hidden without Edit catalog or View projects', () => {
    const html = render(<CatalogSettingsPage initialRatings={[]} initialSettings={SETTINGS} canOpenCatalog={false} />);
    expect(isDisabled(openTag(html, 'appliance-ratings-save'))).toBe(true);
    expect(isDisabled(openTag(html, 'appliance-ratings-discard'))).toBe(true);
    expect(openTag(html, 'catalog-settings-open')).toBeNull();
    expect(html).toContain('data-testid="appliance-ratings"');
  });

  it('shows "No suppliers yet." for a company with none', () => {
    const plain = text(
      render(
        <CatalogSettingsPage initialRatings={[]} initialSettings={{ ...SETTINGS, suppliers: [] }} canOpenCatalog />,
      ),
    );
    expect(plain).toContain('No suppliers yet.');
  });
});

describe('EZD-1609 catalog settings drafts', () => {
  it('round-trips the settings into the save body with allowance names', () => {
    const body = catalogSaveOf(catalogDraftOf(SETTINGS), STANDARD_NAMES);
    expect(body?.categories?.find((c) => c.key === 'cabinets')).toEqual({ key: 'cabinets', name: null, allowance: 'Cabinets' });
    expect(body?.categories?.find((c) => c.key === 'custom_shelving')).toEqual({
      key: 'custom_shelving',
      name: 'Shelving + brackets',
      allowance: 'Cabinets',
    });
    expect(body?.suppliers?.map((s) => s.leadTimeDays)).toEqual([21, 10, 5, null]);
    expect(parseCatalogSettingsBody(body).ok).toBe(true);
  });

  it('a renamed allowance category carries its categories along', () => {
    const d = catalogDraftOf(SETTINGS);
    d.allowances[0]!.name = 'Cabinetry';
    const body = catalogSaveOf(d, STANDARD_NAMES);
    expect(body?.categories?.find((c) => c.key === 'cabinets')?.allowance).toBe('Cabinetry');
    expect(body?.allowanceCategories?.[0]).toEqual({ id: '11111111-1111-4111-8111-111111111111', name: 'Cabinetry' });
  });

  it('refuses a blank, 61-character or repeated name (ignoring case), standard names included', () => {
    const blank = catalogDraftOf(SETTINGS);
    blank.categories.at(-1)!.name = '  ';
    expect(catalogSaveOf(blank, STANDARD_NAMES)).toBeNull();
    const long = catalogDraftOf(SETTINGS);
    long.categories.at(-1)!.name = 'x'.repeat(61);
    expect(catalogSaveOf(long, STANDARD_NAMES)).toBeNull();
    const standard = catalogDraftOf(SETTINGS);
    standard.categories.at(-1)!.name = 'tile';
    expect(catalogSaveOf(standard, STANDARD_NAMES)).toBeNull();
    const supplier = catalogDraftOf(SETTINGS);
    supplier.suppliers[1]!.name = ' COASTAL CABINETS ';
    expect(catalogSaveOf(supplier, STANDARD_NAMES)).toBeNull();
    const allowance = catalogDraftOf(SETTINGS);
    allowance.allowances[1]!.name = 'cabinets';
    expect(catalogSaveOf(allowance, STANDARD_NAMES)).toBeNull();
  });

  it('lead time: whole days 0-365, weeks times 7', () => {
    expect(supplierLeadDays({ lead: '3', unit: 'weeks' })).toBe(21);
    expect(supplierLeadDays({ lead: '10', unit: 'days' })).toBe(10);
    expect(supplierLeadDays({ lead: '', unit: 'days' })).toBeNull();
    expect(supplierLeadDays({ lead: '0', unit: 'days' })).toBe(0);
    expect(supplierLeadDays({ lead: '365', unit: 'days' })).toBe(365);
    expect(supplierLeadDays({ lead: '366', unit: 'days' })).toBe('invalid');
    expect(supplierLeadDays({ lead: '53', unit: 'weeks' })).toBe('invalid');
    expect(supplierLeadDays({ lead: '1.5', unit: 'days' })).toBe('invalid');
    expect(leadTimeParts(21)).toEqual({ n: 3, unit: 'wk' });
    expect(leadTimeParts(10)).toEqual({ n: 10, unit: 'days' });
    expect(leadTimeParts(0)).toEqual({ n: 0, unit: 'days' });
  });
});

// EZD-1617 (S15e Pricing "Default markup % | One markup % per category ... Hidden without See sell prices"; Validation
// "Markup must be a number of 0 or more"; board S15eCatalog "Default markup", "Sell = cost x (1 + markup)", "25%",
// "Unsaved: Counter markup 20% to 22%", "Markup shown with See sell prices only", "Edge profile library", "Standard",
// "Custom", "Custom profile", "Replace drawing", "Offered on 3 tops in 2 projects"; vault/build/assumptions/EZD-1617.md
// Settled rows and wording).
const WITH_MARKUP: CatalogSettings = {
  ...SETTINGS,
  categories: SETTINGS.categories.map((c) => ({
    ...c,
    markupPct: c.key === 'countertops' ? 20 : c.key === 'tile' ? 30 : null,
  })),
};

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="M0 10 H60 V30 H0 Z"/></svg>';
const EDGES: EdgeLibraryProfile[] = [
  ...['Eased', 'Bevel', 'Half bullnose', 'Full bullnose', 'Ogee', 'Mitered apron'].map((name, i) => ({
    id: `e${i}`,
    key: name.toLowerCase().replace(' ', '_'),
    name,
    sectionSvg: SVG,
    custom: false,
    thickness: null,
    radius: null,
    tops: 0,
    projects: 0,
  })),
  { id: 'c1', key: 'custom', name: 'Hendricks island', sectionSvg: SVG, custom: true, thickness: 1.25, radius: 0.625, tops: 3, projects: 2 },
];

describe('EZD-1617 Default markup', () => {
  it('with See sell prices the Default markup column shows each category markup, the formula and the note', () => {
    const html = render(
      <CatalogSettingsPage initialRatings={[]} initialSettings={WITH_MARKUP} canOpenCatalog canSeeSell />,
    );
    const plain = text(html);
    expect(plain).toContain('Default markup');
    expect(plain).toContain('Sell = cost x (1 + markup)');
    expect(plain).toContain('Markup shown with See sell prices only');
    expect(html.match(/data-testid="catalog-category-markup"/g)).toHaveLength(12);
    expect(html).toContain('value="30"');
    expect(html).toContain('value="20"');
  });

  it('without See sell prices there is no markup column, value or note', () => {
    const html = render(<CatalogSettingsPage initialRatings={[]} initialSettings={SETTINGS} canOpenCatalog />);
    const plain = text(html);
    expect(plain).not.toContain('Default markup');
    expect(plain).not.toContain('Markup shown with See sell prices only');
    expect(html).not.toContain('data-testid="catalog-category-markup"');
    expect(catalogDraftOf(SETTINGS).categories.every((c) => c.markup === null)).toBe(true);
    // The save body then carries no markup, so the saved markups are kept.
    const body = catalogSaveOf(catalogDraftOf(SETTINGS), STANDARD_NAMES);
    expect(body?.categories?.every((c) => !('markup' in c))).toBe(true);
  });

  it('the save body carries each markup; empty is none; text that is not 0 or more blocks the save', () => {
    const d = catalogDraftOf(WITH_MARKUP);
    d.categories.find((c) => c.key === 'countertops')!.markup = '22';
    const body = catalogSaveOf(d, STANDARD_NAMES);
    expect(body?.categories?.find((c) => c.key === 'countertops')).toEqual({
      key: 'countertops',
      name: null,
      allowance: null,
      markup: 22,
    });
    expect(body?.categories?.find((c) => c.key === 'hardware')?.markup).toBeNull();
    expect(parseCatalogSettingsBody(body).ok).toBe(true);
    for (const bad of ['-5', 'ten', '1.234']) {
      const b = catalogDraftOf(WITH_MARKUP);
      b.categories.find((c) => c.key === 'tile')!.markup = bad;
      expect(catalogSaveOf(b, STANDARD_NAMES), bad).toBeNull();
    }
  });

  it('the Unsaved line lists the changed markups (board "Counter markup 20% to 22%")', () => {
    const saved = catalogDraftOf(WITH_MARKUP);
    const d = catalogDraftOf(WITH_MARKUP);
    const counter = d.categories.find((c) => c.key === 'countertops')!;
    counter.markup = '22';
    expect(markupChanges(d, saved)).toEqual([{ local: counter.local, from: 20, to: 22 }]);
    d.categories.find((c) => c.key === 'paint')!.markup = '15';
    expect(markupChanges(d, saved).map((m) => [m.from, m.to])).toEqual([
      [20, 22],
      [null, 15],
    ]);
    // "20" and "20.0" are the same markup.
    const same = catalogDraftOf(WITH_MARKUP);
    same.categories.find((c) => c.key === 'countertops')!.markup = '20.0';
    expect(markupChanges(same, saved)).toEqual([]);
  });
});

describe('EZD-1617 Edge profile library card', () => {
  it('lists every profile as Standard or Custom with Custom profile to add one', () => {
    const html = render(<EdgeProfileLibrary initial={EDGES} readOnly={false} />);
    const plain = text(html);
    expect(plain).toContain('Edge profile library');
    expect(plain).toContain(
      'Profiles offered on countertops. Price per LF is set per top in Countertops, Edit offered edges.',
    );
    expect(html.match(/data-testid="edge-library-row"/g)).toHaveLength(7);
    expect(plain.match(/Standard/g)).toHaveLength(6);
    expect(plain).toContain('Hendricks island Custom');
    expect(plain).toContain('Custom profile');
    expect(openTag(html, 'edge-library')).toContain('data-standard="6"');
    expect(openTag(html, 'edge-library')).toContain('data-custom="1"');
    // The first profile is selected: a standard one shows its drawing and name, no fields to edit.
    expect(plain).toContain('Section drawing');
    expect(html).not.toContain('data-testid="edge-name"');
    expect(html).not.toContain('data-testid="edge-replace-drawing"');
  });

  it('a selected custom profile shows Name, Thickness, Radius, Replace drawing and its offer count; Remove is off', () => {
    const custom = EDGES.at(-1)!;
    const html = render(<EdgeProfileLibrary initial={[custom, ...EDGES.slice(0, 6)]} readOnly={false} />);
    const plain = text(html);
    expect(openTag(html, 'edge-name')).toContain('value="Hendricks island"');
    expect(openTag(html, 'edge-thickness')).toContain('value="1 1/4&quot;"');
    expect(openTag(html, 'edge-radius')).toContain('value="5/8&quot;"');
    expect(plain).toContain('Replace drawing');
    expect(plain).toContain('Offered on 3 tops in 2 projects');
    expect(isDisabled(openTag(html, 'edge-remove'))).toBe(true);
    expect(isDisabled(openTag(html, 'edge-save'))).toBe(true);
  });

  it('offline (read only) there is no Custom profile button and no edit buttons', () => {
    const custom = EDGES.at(-1)!;
    const html = render(<EdgeProfileLibrary initial={[{ ...custom, tops: 1, projects: 1 }]} readOnly />);
    expect(html).not.toContain('data-testid="edge-library-add"');
    expect(html).not.toContain('data-testid="edge-remove"');
    expect(text(html)).toContain('Offered on 1 top in 1 project');
  });

  it('thickness and radius read as lengths (Q-0561): thickness above 0, radius 0 or more, at most 12"', () => {
    expect(edgeLength('1 1/4"', 'thickness')).toBe(1.25);
    expect(edgeLength('1.25', 'thickness')).toBe(1.25);
    expect(edgeLength('5/8', 'radius')).toBe(0.625);
    expect(edgeLength('0', 'radius')).toBe(0);
    expect(edgeLength('0', 'thickness')).toBeNull();
    expect(edgeLength("1'1", 'thickness')).toBeNull();
    expect(edgeLength('13', 'radius')).toBeNull();
    expect(edgeLength('abc', 'radius')).toBeNull();
  });

  it('the page shows the card beside the others', () => {
    const html = render(
      <CatalogSettingsPage initialRatings={[]} initialSettings={SETTINGS} initialEdgeProfiles={EDGES} canOpenCatalog />,
    );
    expect(html).toContain('data-testid="edge-library"');
  });
});
