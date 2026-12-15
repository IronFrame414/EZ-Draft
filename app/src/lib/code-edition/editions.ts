// EZD-613 (S15g; Q-0220; Q-0765; Q-0697 03 "Defaults data"; vault/build/assumptions.md EZD-613, EZD-643): the code
// editions the app knows, the company default and each project's effective edition. Browser and server.
// EZD-643 (Q-0220; Q-0765; board S15gCode): FBC 8th ed. with NEC 2020 joins FBC 9th ed. with NEC 2023, and the
// company default may be "By permit date (automatic)": a permit application date on or after 12/31/2026 gives the
// 9th Edition, an earlier one the 8th; with no date, the project's creation date (Florida time) decides. The
// migration holds the same lists and date (20261123164300_code_edition_by_permit_date.sql; editions-sql.test.ts).
// EZD-2109: the rules live in edition-rules.ts (no message key) and are re-exported here; this file adds the labels.
import type { MessageKey } from '../../server/messages/catalog';
import type { CodeEdition, CompanyEditionDefault } from './edition-rules';

export * from './edition-rules';

export const editionLabel = (e: CodeEdition): MessageKey => `office.code_edition.edition.${e}`;
export const companyEditionLabel = (e: CompanyEditionDefault): MessageKey => `office.code_edition.edition.${e}`;
