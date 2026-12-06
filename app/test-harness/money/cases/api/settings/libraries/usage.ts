// EZD-2074: the money-scan cases of api/settings/libraries/usage/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-817: Settings > Libraries usage count and the company detail library (Details tab). POST duplicates a library
  // detail the case inserts; PATCH renames the copy and DELETE removes it.
  {
    order: 790,
    file: `${API}settings/libraries/usage/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/settings/libraries/usage/route'),
    request: get(`/api/settings/libraries/usage?kind=part&id=${randomUUID()}`),
    expectStatus: 200,
    note: 'EZD-817: projects holding a copy; 200 { count } (no money)',
  },
];
