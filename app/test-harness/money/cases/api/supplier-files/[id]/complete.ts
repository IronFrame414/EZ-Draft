// EZD-2074: the money-scan cases of api/supplier-files/[id]/complete/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, type MoneyCaseEntry, PNG_100 } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 450,
    file: `${API}supplier-files/[id]/complete/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/supplier-files/[id]/complete/route'),
    request: async (env) => {
      const id = randomUUID();
      const path = `${env.tenantId}/${env.projectId}/${id}`;
      const row = await adminDb().from('source_file').insert({
        id,
        tenant_id: env.tenantId,
        project_id: env.projectId,
        kind: 'image',
        storage_path: path,
        original_name: '2020_persp_02.png',
        content_type: 'image/png',
        size_bytes: 100,
        uploaded_by: env.member.appUserId,
        supplier_name: 'Cabinet Co',
      });
      if (row.error) throw new Error(`insert failed: ${row.error.message}`);
      const { error } = await adminDb()
        .storage.from('sources')
        .upload(path, PNG_100, { contentType: 'image/png' });
      if (error) throw new Error(`upload failed: ${error.message}`);
      env.created.set('supplierCompletePath', path);
      return {
        request: new Request(`${BASE}/api/supplier-files/${id}/complete`, { method: 'POST' }),
        params: { id },
      };
    },
    expectStatus: 200,
    // EZD-2005: Storage hides a supplier-named object from a member without See company costs, so their complete
    // finds no upload (400 upload_missing); the app never gets them here (the start route answers 403).
    expectStatusWithout: { permission: 'see_company_costs', status: 400 },
    note: 'EZD-914: source_file view (no money)',
  },
];
