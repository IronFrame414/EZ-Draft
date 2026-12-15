// EZD-2118 (AC-EZD-2118-2; Q-0765): the title block's code edition (the Sheets preview, sheet-title-block.ts, and the
// PDF, print-title-block.ts, both through projectTitleBlockOf) is the edition the code check runs with
// (server/code-check/check-run.ts: projectEdition over the project's code_edition, permit application date and
// creation date and the company default), and the electrical status bar names the same edition. Expected values:
// Q-0765 (before 12/31/2026 FBC 8th ed. with NEC 2020, on or after it FBC 9th ed. with NEC 2023; no date: the
// creation date decides; a hand-picked edition is kept), in the title block words "FBC 8th ed. · NEC 2020" and
// "FBC 9th ed. · NEC 2023" (EZD-2109) and the status bar words "NEC 2020 · FBC 8th ed." and "NEC 2023 · FBC 9th ed."
// (board S06Electrical; assumptions EZD-2118).
import { describe, expect, it } from 'vitest';
import { projectEdition } from '../../lib/code-edition/edition-rules';
import { en } from '../messages/catalogs/en';
import { projectTitleBlockOf, type TitleBlockSource } from './project-title-block';

type Row = Pick<TitleBlockSource['project'], 'code_edition' | 'permit_application_date' | 'created_at'>;

const CASES: { name: string; row: Row; tenant: unknown; title: string; status: string }[] = [
  {
    name: 'automatic, permit date 12/30/2026',
    row: { code_edition: null, permit_application_date: '2026-12-30', created_at: '2026-06-01T12:00:00Z' },
    tenant: 'by_permit_date',
    title: 'FBC 8th ed. · NEC 2020',
    status: 'NEC 2020 · FBC 8th ed.',
  },
  {
    name: 'automatic, permit date 12/31/2026',
    row: { code_edition: null, permit_application_date: '2026-12-31', created_at: '2026-06-01T12:00:00Z' },
    tenant: 'by_permit_date',
    title: 'FBC 9th ed. · NEC 2023',
    status: 'NEC 2023 · FBC 9th ed.',
  },
  {
    name: 'automatic, no date, made 1/15/2027',
    row: { code_edition: null, permit_application_date: null, created_at: '2027-01-15T12:00:00Z' },
    tenant: 'by_permit_date',
    title: 'FBC 9th ed. · NEC 2023',
    status: 'NEC 2023 · FBC 9th ed.',
  },
  {
    name: 'hand-picked 8th Edition with a 2027 date',
    row: { code_edition: 'fbc8_nec2020', permit_application_date: '2027-01-05', created_at: '2027-01-05T12:00:00Z' },
    tenant: 'by_permit_date',
    title: 'FBC 8th ed. · NEC 2020',
    status: 'NEC 2020 · FBC 8th ed.',
  },
];

describe('EZD-2118 the title block shows the edition the code check ran with', () => {
  for (const c of CASES) {
    it(`AC-2: ${c.name}`, () => {
      const checked = projectEdition(c.row.code_edition, c.tenant, {
        permitDate: c.row.permit_application_date,
        createdAt: c.row.created_at,
      });
      const block = projectTitleBlockOf({
        settings: null,
        project: { name: 'Golfview kitchen', address: null, scope_of_work: null, ...c.row },
        tenantEdition: c.tenant,
        record: null,
        drawn: 'JB',
      });
      expect(block.codeEdition).toBe(c.title);
      expect(en[`office.code_edition.edition.${checked}`]).toBe(c.title);
      expect(en[`office.electrical.status.code.${checked}`]).toBe(c.status);
    });
  }
});
