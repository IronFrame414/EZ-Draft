// EZD-2109 (AC-EZD-2109-1 to -4; S13 Data shown "Title block"; S15b Decisions 1-3; 09h Sheet set rules "Title block";
// Q-0765): a project's title block as a background job prints it. With the secret key (no RLS), so every query is
// filtered by the job's tenant. The values are put together by projectTitleBlockOf, as the Sheets preview's reader
// (sheet-title-block.ts) puts them, from the same rows: the company's name, license, contact, logo and title block
// switch, the project's name, address, scope of work and code edition (the code check's, Q-0765), the owner and parcel
// number of its property record, and the initials of the user the print is drawn by.
//
// A PDF cannot print a link, so the logo is read from the media bucket and turned into a plain PNG (an SVG logo
// rasterised; vault/build/assumptions/EZD-2109.md). A logo that cannot be read or decoded prints no logo.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import type { CompanyContact } from '../../lib/company/company';
import { titleBlockOf } from '../../lib/title-block/title-block';
import { initialsFor } from '../../lib/users/initials';
import type { Database, Json } from '../db/database.types';
import { projectTitleBlockOf } from './project-title-block';

type Db = SupabaseClient<Database>;

// The SVG logo's raster width in pixels: the logo box is 4.3" x 0.6" at 24x36, so 1200 px is about 280 dpi across.
export const LOGO_RASTER_PX = 1200;

export type PrintTitleBlock = { titleBlock: ProjectTitleBlock; logo: Uint8Array | null };

async function readLogo(db: Db, path: string): Promise<Uint8Array | null> {
  try {
    const { data, error } = await db.storage.from('media').download(path);
    if (error || data === null) return null;
    const bytes = Buffer.from(await data.arrayBuffer());
    const { default: sharp } = await import('sharp');
    const image = sharp(bytes);
    const svg = path.endsWith('.svg');
    return new Uint8Array(
      await (svg ? image.resize({ width: LOGO_RASTER_PX }) : image).toColorspace('srgb').png().toBuffer(),
    );
  } catch {
    return null;
  }
}

// The tenant's contact as the company settings read it (server/company/company.ts), with no signed logo link.
// The keys are listed here, not imported: lib/company/company.ts is browser code with its own messages, and a value
// import would pull those into every page that can queue a job (page-messages-coverage.test.ts).
const CONTACT_KEYS = ['phone', 'email', 'website', 'address'] as const satisfies readonly (keyof CompanyContact)[];
function contactOf(value: Json): CompanyContact {
  const contact: CompanyContact = {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return contact;
  for (const key of CONTACT_KEYS) {
    const v = value[key];
    if (typeof v === 'string') contact[key] = v;
  }
  return contact;
}

export async function loadPrintTitleBlock(
  db: Db,
  input: { tenantId: string; projectId: string; userId: string | null },
): Promise<PrintTitleBlock | null> {
  const { tenantId, projectId, userId } = input;
  const [tenant, project, user] = await Promise.all([
    db
      .from('tenant')
      .select('name, logo_path, license_no, contact, code_edition, title_block')
      .eq('id', tenantId)
      .maybeSingle(),
    db
      .from('project')
      .select('name, address, scope_of_work, code_edition, permit_application_date, created_at, property_record_id')
      .eq('tenant_id', tenantId)
      .eq('id', projectId)
      .maybeSingle(),
    userId === null
      ? Promise.resolve({ data: null, error: null })
      : db.from('app_user').select('name, email').eq('id', userId).maybeSingle(),
  ]);
  if (tenant.error) throw tenant.error;
  if (project.error) throw project.error;
  if (user.error) throw user.error;
  if (tenant.data === null || project.data === null) return null;
  const p = project.data;
  const t = tenant.data;

  const [record, logo] = await Promise.all([
    p.property_record_id === null
      ? Promise.resolve({ data: null, error: null })
      : db
          .from('property_record')
          .select('parcel_no, owner')
          .eq('tenant_id', tenantId)
          .eq('id', p.property_record_id)
          .maybeSingle(),
    t.logo_path === null ? Promise.resolve(null) : readLogo(db, t.logo_path),
  ]);
  if (record.error) throw record.error;

  const titleBlock = projectTitleBlockOf({
    settings: {
      config: titleBlockOf(t.title_block),
      company: {
        name: t.name,
        licenseNo: t.license_no,
        contact: contactOf(t.contact),
        // The block keeps room for the logo when there is one to print.
        logoUrl: logo === null ? null : (t.logo_path ?? null),
      },
      codeEdition: null,
    },
    project: p,
    tenantEdition: t.code_edition,
    record: record.data,
    drawn: user.data === null ? '' : initialsFor(user.data.name, user.data.email),
  });
  return { titleBlock, logo: titleBlock.company === null ? null : logo };
}
