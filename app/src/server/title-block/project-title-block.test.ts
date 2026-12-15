// EZD-2109 (AC-EZD-2109-2; Q-0765): the title block's code edition is the one the code check runs with, in the words
// of the English catalog's edition labels. Expected: Q-0765 "a date on or after 12/31/2026 gives FBC 9th ed. with NEC
// 2023 and an earlier date gives FBC 8th ed. with NEC 2020 ...; with no date, the project's creation date decides. A
// project whose edition was picked by hand keeps it."
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS, editionLabel } from '../../lib/code-edition/editions';
import { en } from '../messages/catalogs/en';
import { EDITION_SHEET_WORDS, projectTitleBlockOf, type TitleBlockSource } from './project-title-block';

const source = (project: Partial<TitleBlockSource['project']>, tenantEdition: unknown): TitleBlockSource => ({
  settings: null,
  project: {
    name: 'Golfview kitchen',
    address: null,
    scope_of_work: null,
    code_edition: null,
    permit_application_date: null,
    created_at: '2026-06-01T12:00:00Z',
    ...project,
  },
  tenantEdition,
  record: null,
  drawn: 'JB',
});

describe('EZD-2109 projectTitleBlockOf', () => {
  it('the sheet words are the English catalog edition labels', () => {
    for (const e of CODE_EDITIONS) expect(EDITION_SHEET_WORDS[e]).toBe(en[editionLabel(e)]);
  });

  it('AC-EZD-2109-2 an 8th Edition project prints the 8th Edition text; a hand-picked edition is kept', () => {
    expect(projectTitleBlockOf(source({ code_edition: 'fbc8_nec2020' }, 'fbc9_nec2023')).codeEdition).toBe(
      'FBC 8th ed. · NEC 2020',
    );
    expect(projectTitleBlockOf(source({ code_edition: 'fbc9_nec2023' }, 'by_permit_date')).codeEdition).toBe(
      'FBC 9th ed. · NEC 2023',
    );
  });

  it('AC-EZD-2109-2 with no stored edition, By permit date picks by the permit application date, else the creation date', () => {
    const by = (project: Partial<TitleBlockSource['project']>) =>
      projectTitleBlockOf(source(project, 'by_permit_date')).codeEdition;
    expect(by({ permit_application_date: '2026-12-30' })).toBe('FBC 8th ed. · NEC 2020');
    expect(by({ permit_application_date: '2026-12-31' })).toBe('FBC 9th ed. · NEC 2023');
    expect(by({ created_at: '2026-06-01T12:00:00Z' })).toBe('FBC 8th ed. · NEC 2020');
    expect(by({ created_at: '2027-01-15T12:00:00Z' })).toBe('FBC 9th ed. · NEC 2023');
  });
});
