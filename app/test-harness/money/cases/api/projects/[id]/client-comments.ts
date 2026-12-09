// EZD-1204: the money-scan cases of api/projects/[id]/client-comments/route.ts (the office Client comments list).
// Comments hold no money. Test-only.
import { randomUUID } from 'node:crypto';
import { API, BASE, type MoneyCaseEntry } from '../../../../route-cases';

const FILE = `${API}projects/[id]/client-comments/route.ts`;
const load = () => import('../../../../../../src/app/api/projects/[id]/client-comments/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2416,
    file: FILE,
    method: 'GET',
    load,
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/client-comments`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1204: the open client pins, newest first; 200 { comments } (no money)',
  },
  {
    order: 2417,
    file: FILE,
    method: 'PATCH',
    load,
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/client-comments`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: randomUUID() }),
      }),
      params: { id: env.projectId },
    }),
    expectStatus: 404,
    note: 'EZD-1204: resolving an unknown client pin; 404 comment_not_found (no money)',
  },
];
