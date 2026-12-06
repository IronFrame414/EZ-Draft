// EZD-1420: the money-scan cases of api/projects/[id]/field-tasks/route.ts. `order` is the run position across all
// case files (cases/index.ts sorts by it). Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1420: the office's field task list.
  {
    order: 1081,
    file: `${API}projects/[id]/field-tasks/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-tasks/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/field-tasks`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1420: the field task list; 200 { canEdit, tasks, templates, lastIssue } (no money)',
  },
  // EZD-1420: Add task.
  {
    order: 1082,
    file: `${API}projects/[id]/field-tasks/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-tasks/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/field-tasks`, {
        roomId: randomUUID(),
        room: 'Kitchen',
        phase: 'Demo',
        phasePosition: 0,
        text: 'Remove upper cabinets',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 201,
    note: 'EZD-1420: adds a draft field task; 201 { id } (no money)',
  },
];
