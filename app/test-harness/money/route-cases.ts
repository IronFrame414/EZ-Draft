// EZD-133 section 3 harness row `money/route-cases.ts` (vault/plans/EZD-133.md; C1, M1, M2): the money-scan case
// types and the helpers the cases share. Each request is the success request of that route's own route.test.ts unless
// the plan says otherwise; the status is the plan's (200 when not shown). `after` keeps the ids a later case needs in
// env.created. Test-only.
// EZD-2074: the cases themselves live one file per route in cases/ (cases/<route folder below app/src/app>.ts, for
// example cases/api/health.ts for app/src/app/api/health/route.ts), each exporting CASES; cases/index.ts collects every
// file in that folder and builds MONEY_ROUTE_CASES. A new route's ticket adds its own case file there, with an `order`
// above the case that sets any env.created id it reads (above the highest order in use when it reads none), and does
// not edit this file or app/src/server/db/money-routes.test.ts.
import { adminDb, harnessSql, type Member } from '../rls/fixtures';
import { NOTIFICATION_KINDS } from '../../src/lib/notifications/kinds';
import type { HttpMethod } from './routes';

export type CaseEnv = {
  tenantId: string;
  projectId: string;
  member: Member;
  created: Map<string, string>;
};

export type MoneyRouteCase = {
  file: string;
  method: HttpMethod;
  load: () => Promise<Record<string, unknown>>;
  request: (env: CaseEnv) => Promise<{ request: Request; params?: Record<string, string> }>;
  expectStatus: number;
  // EZD-914: the status for a member without this switch, when the route refuses that member (supplier files are
  // cost files, so a member without See company costs gets 403 and no body to scan).
  expectStatusWithout?: { permission: string; status: number };
  after?: (body: unknown, env: CaseEnv) => void;
  note?: string;
};

/** A case as a case file lists it: `order` is its run position across all case files (lowest first). */
export type MoneyCaseEntry = MoneyRouteCase & { order: number };

/** The status a case expects for a member holding `granted`. */
export function expectedStatus(c: MoneyRouteCase, granted: readonly string[]): number {
  const w = c.expectStatusWithout;
  return w !== undefined && !granted.includes(w.permission) ? w.status : c.expectStatus;
}

export const BASE = 'http://localhost';
export const API = 'app/src/app/api/';
export const JSON_HEADERS = { 'content-type': 'application/json' };
export const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const PNG_100 = Uint8Array.from([...PNG_SIG, ...new Array(92).fill(0)]);

export const get = (path: string) => async () => ({ request: new Request(`${BASE}${path}`) });
export const sendJson = (method: string, path: string, body: unknown) => async () => ({
  request: new Request(`${BASE}${path}`, {
    method,
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  }),
});
export const made = (env: CaseEnv, key: string): string => {
  const v = env.created.get(key);
  if (v === undefined) throw new Error(`money case needs ${key} from an earlier case`);
  return v;
};
// EZD-1603: a finished Add product read of the case's member (a done ai_read job and its catalog_read row, with a page
// price), as the read job writes it.
export async function catalogReadFor(env: CaseEnv): Promise<string> {
  const [job] = await harnessSql()<{ id: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
    values (${env.tenantId}::uuid, ${env.projectId}::uuid, 'ai_read', '{}'::jsonb, 'done', 3,
      ${env.member.appUserId}::uuid)
    returning id`;
  const [read] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_read (tenant_id, project_id, created_by, job_id, mode, source_url, fields, page_cost)
    values (${env.tenantId}::uuid, ${env.projectId}::uuid, ${env.member.appUserId}::uuid, ${job.id}::uuid, 'link',
      'https://shop.example.com/p', ${harnessSql().json({ name: 'Faucet' })}, 289)
    returning id`;
  return read.id;
}

// EZD-1607: a company catalog item of the case's company holding every money column (cost 200, markup 35, sell 270) and a
// Price row reason that states the price, for the item detail route. A new item per request: DELETE hides it.
export async function catalogItemFor(env: CaseEnv): Promise<string> {
  const [item] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, subcategory, name, unit_cost, markup_pct, sell_price,
      ai_confidence)
    values (${env.tenantId}::uuid, 'plumbing_fixtures', 'faucet', 'Faucet', 200, 35, 270,
      ${harnessSql().json({ price: { level: 'check', reason: 'List $289.00' } })})
    returning id`;
  return item.id;
}

// EZD-1608: a company catalog item with a source link (cost 200, markup 35, sell 270), its snapshot in the case's
// project, and a pending price check reading $289.00, as the check job writes it. A new set per request: Accept decides
// the check.
export async function priceCheckFor(env: CaseEnv): Promise<{ itemId: string; checkId: string }> {
  const [item] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, subcategory, name, unit_cost, markup_pct, sell_price, source_url)
    values (${env.tenantId}::uuid, 'plumbing_fixtures', 'faucet', 'Faucet', 200, 35, 270, 'https://shop.example.com/p')
    returning id`;
  await harnessSql()`
    insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
    values (${env.tenantId}::uuid, ${env.projectId}::uuid, ${item.id}::uuid, 200, 270)`;
  const [job] = await harnessSql()<{ id: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
    values (${env.tenantId}::uuid, ${env.projectId}::uuid, 'ai_read', '{}'::jsonb, 'done', 3,
      ${env.member.appUserId}::uuid)
    returning id`;
  const [check] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_price_check (tenant_id, project_id, catalog_item_id, job_id, read_unit_cost)
    values (${env.tenantId}::uuid, ${env.projectId}::uuid, ${item.id}::uuid, ${job.id}::uuid, 289)
    returning id`;
  return { itemId: item.id, checkId: check.id };
}

export const field = (body: unknown, ...keys: string[]): string => {
  let v: unknown = body;
  for (const k of keys) v = (v as Record<string, unknown>)[k];
  if (typeof v !== 'string') throw new Error(`response has no string at ${keys.join('.')}`);
  return v;
};

// EZD-1201: the project's newest sent package (the share link the send case made).
export async function latestSentPackage(
  env: CaseEnv,
): Promise<{ id: string; model_version_id: string; recipients: unknown }> {
  const { data, error } = await adminDb()
    .from('sent_package')
    .select('id, model_version_id, recipients')
    .eq('project_id', env.projectId)
    .order('created_at', { ascending: false })
    .limit(1)
    .single();
  if (error || !data) throw new Error(`sent_package read failed: ${error?.code}`);
  return data as { id: string; model_version_id: string; recipients: unknown };
}

export const KIND = NOTIFICATION_KINDS[0];
export const ALL_ON = NOTIFICATION_KINDS.map((kind) => ({ kind, inApp: true, email: true }));
export const SETTINGS_CHANGED = ALL_ON.map((s) =>
  s.kind === 'edit_request' ? { ...s, inApp: false } : s,
);
export const ANN = {
  name: 'Ann Lee',
  email: 'ann@example.test',
  phone: '561-555-0100',
  address: '1 Main St',
};
export const ANN_EDIT = { name: 'Ann', email: 'ann@example.test', phone: '561-555-0199', address: '' };
export const COMPANY = {
  name: 'EZD-112 T5 Renamed',
  licenseNo: '',
  contact: { phone: '', email: '', website: '', address: '' },
  logo: { action: 'keep' },
};
