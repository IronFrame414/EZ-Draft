// EZD-2074: the money-scan cases of api/catalog/read-text/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1604: the Paste text and Screenshot reads, 202 { jobId } like the link read; the read itself is GET read-link.
  {
    order: 730,
    file: `${API}catalog/read-text/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/catalog/read-text/route'),
    request: (env) =>
      sendJson('POST', '/api/catalog/read-text', {
        projectId: env.projectId,
        text: 'Pull-down kitchen faucet, 1 handle. Larkspur 7594-MB. $289.00',
        sourceUrl: 'https://shop.example.com/kitchen/faucets/pull-down-kitchen-faucet',
      })(),
    expectStatus: 202,
    note: 'EZD-1604: 202 { jobId } (no money)',
  },
];
