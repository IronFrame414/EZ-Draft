// EZD-2109 (AC-EZD-2109-1, -2; Q-0765; S13 Data shown "Title block"): a project's title block put together from its
// rows, the same for the Sheets preview (sheet-title-block.ts, under the member's session) and the export job
// (print-title-block.ts, with the secret key), so the PDF prints what the preview shows. Pure.
//
// The job's code is reached by every page's message check (page-messages-coverage.test.ts), so this file names no
// message key and imports none: the code edition is picked by lib/code-edition/edition-rules.ts and printed in the
// sheet words below.
import { projectEdition, type CodeEdition } from '../../lib/code-edition/edition-rules';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import type { TitleBlockSettings } from '../../lib/title-block/title-block';

// The code edition as a sheet prints it. Permit sheets are English only (S13 Decision 7), so these are sheet words,
// not catalog messages (as lib/title-block/sheet-title-block.ts); they are the edition labels of the English catalog
// (board S15gCode, S06 "FBC 9th ed. · NEC 2023"), and project-title-block.test.ts fails if the two differ.
export const EDITION_SHEET_WORDS: Readonly<Record<CodeEdition, string>> = {
  fbc9_nec2023: 'FBC 9th ed. · NEC 2023',
  fbc8_nec2020: 'FBC 8th ed. · NEC 2020',
};

// What a project's title block is made from: the company's title block settings, the project row, the company's code
// edition default, the property record and the drawing user's initials.
export type TitleBlockSource = {
  settings: TitleBlockSettings | null;
  project: {
    name: string;
    address: string | null;
    scope_of_work: string | null;
    code_edition: string | null;
    permit_application_date: string | null;
    created_at: string;
  };
  tenantEdition: unknown;
  record: { owner: string | null; parcel_no: string | null } | null;
  drawn: string;
};

export function projectTitleBlockOf({ settings, project: p, tenantEdition, record, drawn }: TitleBlockSource): ProjectTitleBlock {
  const edition = projectEdition(p.code_edition, tenantEdition, {
    permitDate: p.permit_application_date,
    createdAt: p.created_at,
  });
  return {
    company:
      settings !== null && settings.config.showCompany
        ? {
            name: settings.company.name,
            licenseNo: settings.company.licenseNo,
            contact: settings.company.contact,
            logoUrl: settings.company.logoUrl,
          }
        : null,
    companyName: settings?.company.name ?? null,
    licenseNo: settings?.company.licenseNo ?? null,
    projectName: p.name,
    address: p.address,
    codeEdition: EDITION_SHEET_WORDS[edition],
    scopeOfWork: p.scope_of_work,
    owner: record?.owner ?? null,
    parcel: record?.parcel_no ?? null,
    drawn,
  };
}
