// EZD-2074: the money-scan cases of api/settings/sheet-presets/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, field, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-712: Settings > Sheet presets. The case company has no profile, so POST makes its first one, the
  // default; PATCH renames it; DELETE of the default is refused (409 profile_is_default).
  {
    order: 860,
    file: `${API}settings/sheet-presets/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/sheet-presets/route'),
    request: get('/api/settings/sheet-presets'),
    expectStatus: 200,
    note: 'EZD-712: the company submittal profiles; 200 { profiles } (no money)',
  },
  {
    order: 870,
    file: `${API}settings/sheet-presets/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/settings/sheet-presets/route'),
    request: sendJson('POST', '/api/settings/sheet-presets', { department: 'Palm Beach County' }),
    expectStatus: 201,
    after: (body, env) => env.created.set('submittalProfileId', field(body, 'profile', 'id')),
    note: 'EZD-712: New profile; 201 { profile } (no money)',
  },
];
