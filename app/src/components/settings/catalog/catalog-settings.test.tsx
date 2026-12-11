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
  supplierLeadDays,
} from './CatalogSettingsPage';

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
    expect(rows).toHaveLength(11);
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
