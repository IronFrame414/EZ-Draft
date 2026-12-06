// EZD-2074: the money-scan cases of api/projects/[id]/objects/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1560,
    file: `${API}projects/[id]/objects/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/objects/route'),
    // EZD-202 E1: the saved object is a valid wall on the project's first floor.
    request: async (env) => {
      const floor = await adminDb()
        .from('model_object')
        .select('object_id')
        .eq('project_id', env.projectId)
        .eq('type', 'floor')
        .single();
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/objects`, {
          method: 'POST',
          headers: {
            ...JSON_HEADERS,
            'x-ezdraft-membership': env.member.membershipId,
            // EZD-299a D-Order: a save names its app build; Vitest leaves the build at 0.
            'x-ezdraft-app-build': '0',
          },
          body: JSON.stringify({
            lockEpoch: 0,
            changes: [
              {
                id: randomUUID(),
                baseSeq: 0,
                deleted: false,
                type: 'wall',
                schemaVersion: 1,
                data: {
                  geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
                  status: 'new',
                  level: floor.data?.object_id,
                  attributes: {
                    thickness: 4.5,
                    thicknessSide: 'right',
                    height: 96,
                    topCutToCeiling: false,
                    bearing: false,
                  },
                },
              },
            ],
          }),
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    note: 'EZD-120a: saves one object; 200 { objects: [{ id, updatedSeq }] } (no money)',
  },
];
