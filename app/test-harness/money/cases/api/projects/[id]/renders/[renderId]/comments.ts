// EZD-1112: the money-scan cases of api/projects/[id]/renders/[renderId]/comments/route.ts (comment pins on the Render
// view). An unknown render answers 404 render_not_found on POST; an unknown pin answers 404 comment_not_found on PATCH
// and DELETE. Pins hold no money. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../../../route-cases';

const FILE = `${API}projects/[id]/renders/[renderId]/comments/route.ts`;
const load = () =>
  import('../../../../../../../../src/app/api/projects/[id]/renders/[renderId]/comments/route');

function call(method: 'POST' | 'PATCH' | 'DELETE', body: unknown) {
  return async (env: { projectId: string }) => {
    const renderId = randomUUID();
    return {
      request: new Request(`${BASE}/api/projects/${env.projectId}/renders/${renderId}/comments`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      params: { id: env.projectId, renderId },
    };
  };
}

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2293,
    file: FILE,
    method: 'POST',
    load,
    request: call('POST', { x: 0.5, y: 0.5, text: 'Move the pendant left' }),
    expectStatus: 404,
    note: 'EZD-1112: a pin on an unknown render; 404 render_not_found (no money)',
  },
  {
    order: 2294,
    file: FILE,
    method: 'PATCH',
    load,
    request: call('PATCH', { commentId: randomUUID(), resolved: true }),
    expectStatus: 404,
    note: 'EZD-1112: resolving an unknown pin; 404 comment_not_found (no money)',
  },
  {
    order: 2295,
    file: FILE,
    method: 'DELETE',
    load,
    request: call('DELETE', { commentId: randomUUID() }),
    expectStatus: 404,
    note: 'EZD-1112: deleting an unknown pin; 404 comment_not_found (no money)',
  },
];
