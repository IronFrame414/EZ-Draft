// EZD-620 (AC-EZD-620-1, -2; vault/build/assumptions/EZD-620.md Settled rows 1, 2, 6). Static markup of the Code
// section. Expected values: Palm Beach shows "Climate zone 1" and not HVHZ (Settled row 1); Broward is HVHZ; the
// wording is Settled row 6 ("Code", "County", "Wind-borne debris region", "Flood zone", "Year built", "Alteration
// level" with "Level 3").
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { PROJECT_CODE_FIELDS, codeDraftOf } from '../../lib/projects/code-fields';
import { catalogFor } from '../../server/messages/catalog';
import { CodeFields } from './CodeFields';

const one = (html: string, id: string) => {
  const found = elements(html, id);
  expect(found).toHaveLength(1);
  return found[0]!;
};

const wrap = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const render = (values: Record<string, string | number | boolean>, more: object = {}) =>
  wrap(
    <CodeFields
      idPrefix="t"
      fields={PROJECT_CODE_FIELDS}
      draft={codeDraftOf(values)}
      onChange={() => {}}
      {...more}
    />,
  );

describe('EZD-620 Code section (wizard and Project settings)', () => {
  it('AC-1: Palm Beach County shows climate zone 1 and not the HVHZ', () => {
    const html = render({ county: 'Palm Beach' });
    expect(textOf(one(html, 't-code-county-facts').inner)).toBe(
      'Climate zone 1 · Not in the High-Velocity Hurricane Zone',
    );
    expect(textOf(one(render({ county: 'Broward' }), 't-code-county-facts').inner)).toBe(
      'Climate zone 1 · High-Velocity Hurricane Zone',
    );
    expect(textOf(one(render({}), 't-code-county-facts').inner)).toBe('');
  });

  it('one row per project field, county a select of the 67 counties', () => {
    const html = render({});
    const keys = elements(html, 't-code-field').map((e) => attr(e.attrs, 'data-key'));
    expect(keys).toEqual(PROJECT_CODE_FIELDS.map((f) => f.key));
    const county = elements(html, 't-code-field')[0]!;
    expect(county.tag).toBe('select');
    expect((county.inner.match(/<option/g) ?? []).length).toBe(68);
    expect(html).toContain('>Code</summary>');
    for (const label of ['County', 'Wind-borne debris region', 'Flood zone', 'Base flood elevation', 'Year built',
      'Sewer or septic', 'Renovation cost', 'Assessed structure value']) {
      expect(html).toContain(label);
    }
  });

  it('read only: values as text; AC-2: the alteration level shows as Level 3', () => {
    const html = render({ county: 'Palm Beach', wind_borne_debris: true, year_built: 1972 }, {
      readOnly: true,
      alterationLevel: 3,
    });
    const shown = Object.fromEntries(
      elements(html, 't-code-value').map((e) => [attr(e.attrs, 'data-key'), textOf(e.inner)]),
    );
    expect(shown.county).toBe('Palm Beach');
    expect(shown.wind_borne_debris).toBe('Yes');
    expect(shown.year_built).toBe('1972');
    expect(shown.flood_zone).toBe('Not set');
    expect(textOf(one(html, 't-code-alteration-level').inner)).toBe('Alteration level: Level 3');
    expect(elements(html, 't-code-field')).toEqual([]);
  });

  it('a value that does not fit shows its message', () => {
    const html = render({}, { problems: { year_built: 'whole_number' } });
    expect(html).toContain('Enter a whole number.');
  });
});
