// EZD-2074: the money-scan cases of api/dev/notifications/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { DEV_SAMPLE_PARAMS } from '../../../../../src/app/dev/notifications/NotificationsProbe';
import { API, field, KIND, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 100,
    file: `${API}dev/notifications/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/dev/notifications/route'),
    request: sendJson('POST', '/api/dev/notifications', {
      kind: KIND,
      params: DEV_SAMPLE_PARAMS[KIND],
    }),
    expectStatus: 201,
    after: (body, env) => env.created.set('notificationId', field(body, 'notification', 'id')),
  },
];
