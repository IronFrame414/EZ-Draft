// EZD-131 (S15h Layout, Controls, Decisions 1; 03e library_item; mockup S15hLibraries). Expected values: the
// tab list and order of S15h Layout and the mockup tab labels; library_item kinds of 03e; S15h Decisions 1
// (abbreviations editable, symbols read-only) and Saved groups "rename or delete".
import { describe, expect, it } from 'vitest';
import { catalogFor } from '../../server/messages/catalog';
import {
  CREATABLE_KINDS,
  EDITABLE_KINDS,
  LIBRARY_KINDS,
  LIBRARY_TABS,
  checkLibraryDraft,
  isLibraryKind,
  matchesSearch,
  type LibraryItem,
} from './libraries';

const en = catalogFor('office', 'en') as Record<string, unknown>;

describe('EZD-131 library tabs and items', () => {
  it('the seven S15h tabs in order with the mockup labels; Details has no library_item kind', () => {
    expect(LIBRARY_TABS.map((t) => en[t.label])).toEqual([
      'Notes',
      'Symbols + abbreviations',
      'Details',
      'Hatches',
      'Parts',
      'Saved groups',
      'Field task templates',
    ]);
    expect(LIBRARY_TABS.map((t) => t.kind)).toEqual([
      'note',
      'abbreviation',
      null,
      'hatch',
      'part',
      'saved_group',
      'task_template',
    ]);
    for (const t of LIBRARY_TABS) {
      expect(typeof en[t.empty], t.id).toBe('string');
      expect(typeof en[t.search], t.id).toBe('string');
    }
  });

  it('the 03e kinds; only abbreviations are added here; abbreviations and saved groups change', () => {
    expect([...LIBRARY_KINDS]).toEqual([
      'note',
      'abbreviation',
      'hatch',
      'part',
      'saved_group',
      'task_template',
    ]);
    expect(isLibraryKind('saved_group')).toBe(true);
    expect(isLibraryKind('detail')).toBe(false);
    // EZD-1408 (S15h Field task templates: editable, one per room type): templates are added and changed.
    // EZD-817 (S15h Hatches "custom editable", Parts "Editable"): custom hatches and parts are added and changed too.
    expect([...CREATABLE_KINDS]).toEqual(['note', 'abbreviation', 'task_template', 'hatch', 'part']);
    expect([...EDITABLE_KINDS]).toEqual([
      'note',
      'abbreviation',
      'saved_group',
      'task_template',
      'hatch',
      'part',
    ]);
  });

  it('checkLibraryDraft names the first problem in field order', () => {
    expect(checkLibraryDraft({ name: ' ', meaning: '' })).toBe('library_name_required');
    expect(checkLibraryDraft({ name: 'x'.repeat(121), meaning: 'y' })).toBe(
      'library_name_too_long',
    );
    expect(checkLibraryDraft({ name: 'x'.repeat(120), meaning: ' ' })).toBe(
      'library_meaning_required',
    );
    expect(checkLibraryDraft({ name: 'GFCI', meaning: 'm'.repeat(201) })).toBe(
      'library_meaning_too_long',
    );
    expect(
      checkLibraryDraft({ name: 'GFCI', meaning: 'Ground-fault circuit interrupter' }),
    ).toBeNull();
    // A saved group has no meaning field.
    expect(checkLibraryDraft({ name: 'Vanity set', meaning: null })).toBeNull();
  });

  it('search matches the name or the meaning, ignoring case', () => {
    const item: LibraryItem = {
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'abbreviation',
      name: 'GFCI',
      meaning: 'Ground-fault circuit interrupter',
      updatedAt: '2026-11-13T00:00:00Z',
    };
    expect(matchesSearch(item, '')).toBe(true);
    expect(matchesSearch(item, 'gfc')).toBe(true);
    expect(matchesSearch(item, 'CIRCUIT')).toBe(true);
    expect(matchesSearch(item, 'AFCI')).toBe(false);
  });
});

// EZD-817 (S15h Parts "name and size", Hatches; Settled "Custom hatch fields"; vault/build/assumptions/EZD-817.md:
// angle whole degrees 0 to 179, spacing 0.5 to 25 mm on paper, new hatch lines at 45° every 2 mm).
describe('EZD-817 parts and custom hatches', () => {
  it('a part needs a name; its size is free text up to 120 characters, blank allowed', async () => {
    const { checkPartDraft, partDataOf } = await import('./libraries');
    expect(checkPartDraft('Steel bracket', '')).toBeNull();
    expect(checkPartDraft(' ', '1/2"')).toBe('library_name_required');
    expect(checkPartDraft('Rod', 'x'.repeat(120))).toBeNull();
    expect(checkPartDraft('Rod', 'x'.repeat(121))).toBe('library_part_size_too_long');
    expect(partDataOf({ size: '1/2" dia' })).toEqual({ size: '1/2" dia' });
    expect(partDataOf(null)).toEqual({ size: '' });
  });

  it('a hatch angle is 0 to 179 whole degrees and its spacing 0.5 to 25 mm', async () => {
    const { checkHatchDraft, hatchDataOf, NEW_HATCH } = await import('./libraries');
    expect(checkHatchDraft('Cork', 0, 0.5)).toBeNull();
    expect(checkHatchDraft('Cork', 179, 25)).toBeNull();
    expect(checkHatchDraft('Cork', 180, 2)).toBe('library_hatch_angle_invalid');
    expect(checkHatchDraft('Cork', -1, 2)).toBe('library_hatch_angle_invalid');
    expect(checkHatchDraft('Cork', 22.5, 2)).toBe('library_hatch_angle_invalid');
    expect(checkHatchDraft('Cork', 45, 0.4)).toBe('library_hatch_spacing_invalid');
    expect(checkHatchDraft('Cork', 45, Number.NaN)).toBe('library_hatch_spacing_invalid');
    expect(checkHatchDraft('', 45, 2)).toBe('library_name_required');
    expect(NEW_HATCH).toEqual({ family: 'lines', angle: 45, spacing: 2 });
    expect(hatchDataOf({ family: 'dots', angle: 30, spacing: 3 })).toEqual({
      family: 'dots',
      angle: 30,
      spacing: 3,
    });
    expect(hatchDataOf({ family: 'waves', angle: 400 })).toEqual(NEW_HATCH);
  });
});

describe('EZD-817 standard hatches', () => {
  it('match the detail schema hatches without custom, in order; library titles share the detail title limit', async () => {
    const { DETAIL_HATCHES, DETAIL_TITLE_MAX } = await import('@ezdraft/geometry');
    const { STANDARD_HATCHES, LIBRARY_NAME_MAX } = await import('./libraries');
    expect([...STANDARD_HATCHES]).toEqual(DETAIL_HATCHES.filter((h) => h !== 'custom'));
    expect(LIBRARY_NAME_MAX).toBe(DETAIL_TITLE_MAX);
  });
});
