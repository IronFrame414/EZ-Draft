// EZD-1119: the money-scan case of api/projects/[id]/finish-renders/route.ts. `order` is the run position across all
// case files (cases/index.ts sorts by it). Test-only.
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1119: R1.0's catalog items (name, brand, model, finish, group) and client-ready renders; no price, no cost.
  {
    order: 961,
    file: `${API}projects/[id]/finish-renders/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/finish-renders/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/finish-renders`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-1119: R1.0 finish schedule items and client-ready renders; 200 { items, renders } (no money)',
  },
];
