// EZD-3106 (2.5D build spec "Takeoff > Building materials": "Waste factors and spacings are editable defaults in
// settings"; AC-EZD-3106-1 to -3; vault/build/assumptions/EZD-3106.md): Settings > Defaults shows the six takeoff rows
// with their spec values when nothing is entered (drywall 12%, plank 10%, tile on a diagonal 15%, studs at 16", 2
// coats, 350 SF per gallon), each can be changed, and a value outside its range is refused with its message.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/defaults',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));

import { defaultRow } from '../../../lib/defaults/registry';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor, type MessageKey } from '../../../server/messages/catalog';
import { StateHost } from '../../states/StateHost';
import { UnsavedChangesProvider } from '../unsaved-changes';
import { DefaultsPage, checkForm, errorKey, formOf, labelKey } from './DefaultsForm';

const en = catalogFor('office', 'en') as Readonly<Record<string, unknown>>;
const render = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>
        <UnsavedChangesProvider draftScope="m1">{el}</UnsavedChangesProvider>
      </StateHost>
    </MessagesProvider>,
  );
const value = (html: string, key: string) =>
  new RegExp(`<input\\b[^>]*data-testid="defaults-input-${key}"[^>]*>`)
    .exec(html)?.[0]
    .match(/\svalue="([^"]*)"/)?.[1] ?? null;

describe('EZD-3106 the takeoff rows on Settings > Defaults', () => {
  it('AC-EZD-3106-1: with nothing entered the six rows show 12, 10, 15, 16", 2 and 350; the other waste rows are empty', () => {
    const html = render(<DefaultsPage initial={{}} />);
    expect(value(html, 'waste_drywall')).toBe('12');
    expect(value(html, 'waste_lvp')).toBe('10');
    expect(value(html, 'waste_tile_diagonal')).toBe('15');
    // A length shows in feet and inches, as every Defaults length does (16" is 1' 4").
    expect(value(html, 'stud_spacing')).toBe('1&#x27; 4&quot;');
    expect(value(html, 'paint_coats')).toBe('2');
    expect(value(html, 'paint_coverage')).toBe('350');
    for (const k of ['waste_tile', 'waste_paint', 'waste_trim', 'waste_countertop']) expect(value(html, k), k).toBe('');
    expect(html).toContain('Tile on a diagonal');
    expect(html).toContain('Stud spacing');
  });

  it('the two new rows read their own words', () => {
    expect(en[labelKey(defaultRow('waste_tile_diagonal')!)]).toBe('Tile on a diagonal');
    expect(en[labelKey(defaultRow('stud_spacing')!)]).toBe('Stud spacing');
  });

  it('AC-EZD-3106-3: a saved value is shown', () => {
    const html = render(<DefaultsPage initial={{ waste_drywall: 8, stud_spacing: 24, waste_tile_diagonal: 20 }} />);
    expect(value(html, 'waste_drywall')).toBe('8');
    expect(value(html, 'stud_spacing')).toBe('2&#x27; 0&quot;');
    expect(value(html, 'waste_tile_diagonal')).toBe('20');
  });

  it('AC-EZD-3106-2: each changes; a value outside its range is refused with a message', () => {
    const saved = {};
    const savedForm = formOf(saved);
    const ok = checkForm(saved, savedForm, {
      ...savedForm,
      waste_drywall: '0',
      waste_lvp: '8',
      waste_tile_diagonal: '20',
      stud_spacing: '12',
      paint_coats: '3',
      paint_coverage: '400',
    });
    expect(ok.errors).toEqual({});
    expect(ok.changes).toEqual({
      waste_drywall: 0,
      waste_lvp: 8,
      waste_tile_diagonal: 20,
      stud_spacing: 12,
      paint_coats: 3,
      paint_coverage: 400,
    });

    const bad = checkForm(saved, savedForm, {
      ...savedForm,
      waste_drywall: '101',
      waste_lvp: '-1',
      waste_tile_diagonal: '150',
      stud_spacing: '18',
      paint_coats: '6',
      paint_coverage: '99',
    });
    expect(Object.keys(bad.changes)).toEqual([]);
    const shown = Object.fromEntries(
      Object.entries(bad.errors).map(([k, sent]) => [k, en[errorKey(defaultRow(k)!, sent as MessageKey)]]),
    );
    expect(shown).toEqual({
      waste_drywall: 'Enter a percent from 0 to 100',
      waste_lvp: 'Enter a percent from 0 to 100',
      waste_tile_diagonal: 'Enter a percent from 0 to 100',
      stud_spacing: 'Pick 12", 16" or 24"',
      paint_coats: 'Enter a whole number from 1 to 5',
      paint_coverage: 'Enter a whole number from 100 to 1,000',
    });
  });
});
