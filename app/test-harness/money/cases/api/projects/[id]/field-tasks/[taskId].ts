// EZD-2074: the money-scan cases of api/projects/[id]/field-tasks/[taskId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1409: the phone's Edit text of a field task; a task id the project does not have answers 404.
  {
    order: 1080,
    file: `${API}projects/[id]/field-tasks/[taskId]/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-tasks/[taskId]/route'),
    request: async (env) => {
      const taskId = randomUUID();
      return {
        ...(await sendJson('PATCH', `/api/projects/${env.projectId}/field-tasks/${taskId}`, {
          text: 'Remove upper cabinets',
        })()),
        params: { id: env.projectId, taskId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1409: edits a field task text; 200 { textEn, textEs, editedAt } (no money)',
  },
  // EZD-1420: the office's edit and delete of a field task; a task id the project does not have answers 404.
  {
    order: 1083,
    file: `${API}projects/[id]/field-tasks/[taskId]/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-tasks/[taskId]/route'),
    request: async (env) => {
      const taskId = randomUUID();
      return {
        ...(await sendJson('PUT', `/api/projects/${env.projectId}/field-tasks/${taskId}`, {
          text: 'Remove upper cabinets',
        })()),
        params: { id: env.projectId, taskId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1420: edits a field task; 200 {} (no money)',
  },
  {
    order: 1084,
    file: `${API}projects/[id]/field-tasks/[taskId]/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-tasks/[taskId]/route'),
    request: async (env) => {
      const taskId = randomUUID();
      return {
        ...(await sendJson('DELETE', `/api/projects/${env.projectId}/field-tasks/${taskId}`, {})()),
        params: { id: env.projectId, taskId },
      };
    },
    expectStatus: 404,
    note: 'EZD-1420: deletes a field task; 204 (no money)',
  },
];
