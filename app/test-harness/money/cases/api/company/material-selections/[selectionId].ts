// EZD-3131: the money-scan cases of api/company/material-selections/[selectionId]/route.ts. They use the company row
// the company POST case made (order 2521). Test-only.
import { API, get, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';
import { TILE } from '../../projects/[id]/material-selections';

const load = () =>
  import('../../../../../../src/app/api/company/material-selections/[selectionId]/route');
const FILE = `${API}company/material-selections/[selectionId]/route.ts`;

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2523,
    file: FILE,
    method: 'GET',
    load,
    request: async (env) => {
      const selectionId = made(env, 'companySelectionId');
      return {
        ...(await get(`/api/company/material-selections/${selectionId}`)()),
        params: { selectionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-3131: one company selection; 200 { selection } (no money)',
  },
  {
    order: 2525,
    file: FILE,
    method: 'PATCH',
    load,
    request: async (env) => {
      const selectionId = made(env, 'companySelectionId');
      return {
        ...(await sendJson('PATCH', `/api/company/material-selections/${selectionId}`, {
          ...TILE,
          data: { ...TILE.data, pattern: 'stack' },
        })()),
        params: { selectionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-3131: replace a company selection; 200 { selection } (no money)',
  },
  {
    order: 2526,
    file: FILE,
    method: 'DELETE',
    load,
    request: async (env) => {
      const selectionId = made(env, 'companySelectionId');
      return {
        ...(await sendJson('DELETE', `/api/company/material-selections/${selectionId}`, {})()),
        params: { selectionId },
      };
    },
    expectStatus: 200,
    note: 'EZD-3131: delete a company selection; 200 (no money)',
  },
];
