// EZD-620 (AC-EZD-620-1; vault/build/assumptions/EZD-620.md Settled rows 1, 3, 5): the project code fields as the
// wizard and Project settings hold them. Expected values: Settled row 1 (Palm Beach: climate zone 1, not HVHZ;
// Miami-Dade: HVHZ), the registry's inputs (year built a whole number; flood zone one of its zones; money a number of 0
// or more) and the save rules (only changed fields sent, '' clears to null).
import { describe, expect, it } from 'vitest';
import {
  MONEY_CODE_FIELDS,
  PROJECT_CODE_FIELDS,
  codeChangesOf,
  codeDraftOf,
  codeFieldValuesOf,
  countyFacts,
  newProjectCodeFields,
  parseCodeText,
} from './code-fields';
import { draftOf, toPatchBody, type ProjectSettings } from './project-settings';

const field = (key: string) => PROJECT_CODE_FIELDS.find((f) => f.key === key)!;

describe('EZD-620 project code fields', () => {
  it('AC-1: Palm Beach shows climate zone 1 and no HVHZ; Miami-Dade is HVHZ; no county shows nothing', () => {
    expect(countyFacts('Palm Beach')).toEqual({ climateZone: 1, hvhz: false });
    expect(countyFacts('Miami-Dade')).toEqual({ climateZone: 1, hvhz: true });
    expect(countyFacts('Alachua')).toEqual({ climateZone: 2, hvhz: false });
    expect(countyFacts('')).toBeNull();
  });

  it('the ticket’s fields are in the section, county first; money fields are the two money values', () => {
    expect(PROJECT_CODE_FIELDS[0]?.key).toBe('county');
    expect(field('county').input).toMatchObject({ kind: 'select' });
    expect(MONEY_CODE_FIELDS).toEqual(['renovation_cost', 'assessed_value']);
  });

  it('parses form text by input: yes/no, whole numbers, money with $ and commas, choices', () => {
    expect(parseCodeText(field('wind_borne_debris'), 'yes')).toEqual({ ok: true, value: true });
    expect(parseCodeText(field('wind_borne_debris'), 'no')).toEqual({ ok: true, value: false });
    expect(parseCodeText(field('year_built'), '1972')).toEqual({ ok: true, value: 1972 });
    expect(parseCodeText(field('year_built'), '1972.5')).toEqual({ ok: false, problem: 'whole_number' });
    expect(parseCodeText(field('renovation_cost'), '$85,000')).toEqual({ ok: true, value: 85000 });
    expect(parseCodeText(field('renovation_cost'), '-5')).toEqual({ ok: false, problem: 'number_invalid' });
    expect(parseCodeText(field('flood_zone'), 'ae')).toEqual({ ok: true, value: 'ae' });
    expect(parseCodeText(field('flood_zone'), 'zz')).toEqual({ ok: false, problem: 'invalid' });
    expect(parseCodeText(field('county'), 'Cook')).toEqual({ ok: false, problem: 'invalid' });
    expect(parseCodeText(field('county'), '  ')).toEqual({ ok: true, value: null });
  });

  it('sends only what changed; blank clears', () => {
    const stored = { county: 'Palm Beach', year_built: 1972 };
    const draft = { ...codeDraftOf(stored), year_built: '', flood_zone: 'x' };
    expect(codeChangesOf(stored, draft)).toEqual({ ok: true, changes: { year_built: null, flood_zone: 'x' } });
    expect(codeChangesOf(stored, codeDraftOf(stored))).toEqual({ ok: true, changes: {} });
  });

  it('the wizard creates with the set values and refuses one that does not fit', () => {
    expect(newProjectCodeFields({ county: 'Palm Beach', year_built: '', sewer_or_septic: 'septic' })).toEqual({
      ok: true,
      values: { county: 'Palm Beach', sewer_or_septic: 'septic' },
    });
    expect(newProjectCodeFields({ year_built: 'old' })).toEqual({
      ok: false,
      fields: { year_built: 'number_invalid' },
    });
  });

  it('reads stored values back, dropping unknown keys and values that do not fit', () => {
    expect(codeFieldValuesOf({ county: 'Broward', bogus: 1, year_built: 'x', vult: 170 })).toEqual({
      county: 'Broward',
      vult: 170,
    });
    expect(codeFieldValuesOf(null)).toEqual({});
  });
});

describe('EZD-620 Project settings save body', () => {
  const settings = (canCode: boolean, codeFields = {}): ProjectSettings => ({
    project: { id: 'p1', name: 'Lee kitchen', address: '1 Oak St', type: 'kitchen', scopeOfWork: '' },
    client: null,
    defaults: {},
    codeEdition: { own: null, effective: 'fbc9_nec2023' },
    codeFields,
    can: { details: false, client: false, typeAndDefaults: false, codeFields: canCode },
  });
  const editable = { details: false, client: false, locked: false };

  it('carries the changed code fields with Edit model or Create projects', () => {
    const s = settings(true, { county: 'Duval' });
    const d = draftOf(s);
    d.code = { ...d.code, county: 'Palm Beach' };
    expect(toPatchBody(s, d, editable, null)).toEqual({ ok: true, body: { codeFields: { county: 'Palm Beach' } } });
  });

  it('a value that does not fit is refused on its row; without the right nothing is sent', () => {
    const s = settings(true);
    const d = draftOf(s);
    d.code = { ...d.code, year_built: 'old' };
    expect(toPatchBody(s, d, editable, null)).toEqual({ ok: false, fields: { year_built: 'error.invalid_input' } });
    const ro = settings(false);
    const d2 = draftOf(ro);
    d2.code = { ...d2.code, county: 'Palm Beach' };
    expect(toPatchBody(ro, d2, editable, null)).toEqual({ ok: true, body: {} });
  });
});
