// EZD-2074: the money-scan cases of api/projects/[id]/supplier-files/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-914: the Supplier files panel. Supplier files are cost files, so a member without See company costs is refused
  // (403, no body). The answers are source_file ids, names, kinds, sizes, supplier name and email, and a signed
  // upload (no money). The complete case makes its own unfinished row and object, so it runs for both members.
  {
    order: 430,
    file: `${API}projects/[id]/supplier-files/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/supplier-files/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/supplier-files`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-914: the project supplier files (no money)',
  },
  {
    order: 440,
    file: `${API}projects/[id]/supplier-files/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/supplier-files/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/supplier-files`, {
        kind: 'order_report',
        originalName: '2020_order_report.pdf',
        contentType: 'application/pdf',
        size: 100,
        supplierName: 'Cabinet Co',
        supplierContactEmail: 'orders@cabinet.example',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-914: source_file view and signed upload (no money)',
  },
];
